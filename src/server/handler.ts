import { z } from 'zod';
import { isSolanaAddress } from '../shared/solana.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import type { ApiError, InvestigationEvent } from '../shared/contract.ts';
import { profileIds } from '../shared/profiles.ts';
import { BusyError } from './service.ts';
import type { createInvestigationService } from './service.ts';
import { createAdmission } from './admission.ts';

export const requestBody = z.strictObject({ mint: z.string().max(44), profile: z.enum(profileIds).optional() });
const maxBytes = 1024;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const invalid: ApiError = { code: 'invalid_request', message: 'Send a JSON object with a mint and optional standard, quick or deep profile.' };
const internal: ApiError = { code: 'internal_error', message: 'The investigation could not be completed.' };
const busy: ApiError = { code: 'busy', message: 'The local investigation service is at capacity. Try again shortly.' };
export const error = (value: ApiError, status: number) => Response.json({ error: value }, { status, headers });

function permitsOrigin(request: Request, env: NodeJS.ProcessEnv) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  if (env.FOXY_ACCESS_MODE === 'public-single') return origin === env.FOXY_PUBLIC_ORIGIN;
  const internal = new URL(request.url);
  // These checks corroborate the local request URL only after the server has a loopback bind.
  if (!URL.canParse(origin) || !['localhost', '127.0.0.1', '[::1]'].includes(internal.hostname)) return false;
  const browser = new URL(origin);
  return origin === browser.origin && ['localhost', '127.0.0.1', '[::1]'].includes(browser.hostname) &&
    browser.protocol === internal.protocol && browser.port === internal.port &&
    browser.host === (request.headers.get('host') ?? internal.host);
}

async function parseBody<S extends z.ZodType>(request: Request, schema: S, env = process.env): Promise<z.output<S> | undefined> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return;
  if (!permitsOrigin(request, env)) return;
  if (Number(request.headers.get('content-length')) > maxBytes || !request.body) return;
  const reader = request.body.getReader();
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(3000)]);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  deadline.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    if (deadline.aborted) { cancel(); return; }
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) { void reader.cancel().catch(() => {}); return; }
      text += decoder.decode(chunk.value, { stream: true });
    }
    if (!deadline.aborted) return schema.safeParse(JSON.parse(text + decoder.decode())).data;
  } catch {
    return;
  } finally {
    deadline.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export { parseBody, headers, busy, internal };

export function investigationHandler(service: ReturnType<typeof createInvestigationService>, now = Date.now, admit = createAdmission({ now })) {
  return async (request: Request) => {
    const payload = await parseBody(request, requestBody);
    if (!payload) return error(invalid, 400);
    const { mint, profile = 'standard' } = payload;
    if (!isSolanaAddress(mint)) return error({ code: 'invalid_mint', message: 'Enter a base58-encoded Solana public key.' }, 400);
    if (isExampleIdentifier(mint)) return error({ code: 'invalid_mint', message: 'Enter a live mint address. Demonstration identifiers cannot be investigated.' }, 400);
    const admission = admit(request);
    if ('rejection' in admission) {
      const { error, status, retryAfter } = admission.rejection;
      return Response.json({ error }, { status, headers: { ...headers, ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}) } });
    }
    const stream = request.headers.get('accept')?.split(',').some(value => value.trim() === 'application/x-ndjson');
    try {
      if (!stream) {
        const run = service.start(mint, undefined, profile);
        const cleanup = () => { run.unsubscribe(); admission.release(); };
        request.signal.addEventListener('abort', cleanup, { once: true });
        if (request.signal.aborted) cleanup();
        try {
          const report = await run.promise;
          if (!service.authorized()) return Response.json(service.expiredReport(run.id, mint, run.usage(), profile), { headers });
          const response = Response.json(report, { headers });
          if (!service.authorized()) return Response.json(service.expiredReport(run.id, mint, run.usage(), profile), { headers });
          if (!request.signal.aborted) service.rememberLifecycle(admission.client, report);
          return response;
        } finally { request.signal.removeEventListener('abort', cleanup); cleanup(); }
      }
      const encoder = new TextEncoder();
      const events: InvestigationEvent[] = [];
      let wake: (() => void) | undefined;
      let done = false;
      let stopped = false;
      const emit = (event: InvestigationEvent) => { events.push(event); wake?.(); };
      const run = service.start(mint, emit, profile);
      const stop = () => {
        stopped = true;
        events.length = 0;
        wake?.();
        request.signal.removeEventListener('abort', stop);
        run.unsubscribe();
        admission.release();
      };
      request.signal.addEventListener('abort', stop, { once: true });
      if (request.signal.aborted) stop();
      void run.promise.catch(() => { if (!stopped) emit({ type: 'error', error: internal }); }).finally(() => {
        done = true;
        wake?.();
        admission.release();
      });
      const serialize = (event: InvestigationEvent) => encoder.encode(JSON.stringify(event) + '\n');
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (!events.length && !done && !stopped && service.authorized()) await new Promise<void>(resolve => { wake = resolve; });
          wake = undefined;
          if (stopped) return;
          const event = events.shift();
          const bytes = event && service.authorized() ? serialize(event) : undefined;
          if (!service.authorized()) {
            controller.enqueue(serialize({ type: 'report', id: run.id, report: service.expiredReport(run.id, mint, run.usage(), profile) }));
            controller.close();
            stop();
          } else if (bytes) {
            if (event?.type === 'report') service.rememberLifecycle(admission.client, event.report);
            controller.enqueue(bytes);
          }
          else if (done) { controller.close(); stop(); }
        },
        cancel: stop,
      }, { highWaterMark: 0 });
      return new Response(body, { headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' } });
    } catch (caught) {
      admission.release();
      return caught instanceof BusyError ? error(busy, 429) : error(internal, 500);
    }
  };
}
