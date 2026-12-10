import { z } from 'zod';
import { parseLifecycleOptions, unavailableLifecycle } from '../engine/lifecycle.ts';
import type { ApiError } from '../shared/contract.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { lifecycleTimeframes } from '../shared/lifecycle.ts';
import { isSolanaAddress } from '../shared/solana.ts';
import { createAdmission } from './admission.ts';
import { error, headers, internal, parseBody } from './handler.ts';
import type { createInvestigationService } from './service.ts';

const lifecycleBody = z.strictObject({ mint: z.string().max(44), reportId: z.uuid().optional(), timeframe: z.enum(lifecycleTimeframes).optional(),
  aggregate: z.number().int().optional(), limit: z.number().int().optional(), currency: z.enum(['usd', 'quote']).optional() });
const invalid: ApiError = { code: 'invalid_request', message: 'Send a JSON object with a mint, investigation report ID and optional timeframe, aggregate, limit and currency.' };

/** POST: use the caller's delivered investigation projection to fetch one bounded pool OHLCV series. */
export function lifecycleHandler(service: ReturnType<typeof createInvestigationService>, now = Date.now, admit = createAdmission({ now })) {
  return async (request: Request) => {
    const payload = await parseBody(request, lifecycleBody);
    if (!payload) return error(invalid, 400);
    const { mint, reportId = null, ...rest } = payload;
    if (!isSolanaAddress(mint)) return error({ code: 'invalid_mint', message: 'Enter a base58-encoded Solana public key.' }, 400);
    if (isExampleIdentifier(mint)) return error({ code: 'invalid_mint', message: 'Enter a live mint address. Demonstration identifiers cannot be investigated.' }, 400);
    const options = parseLifecycleOptions(rest);
    if (!options) return error(invalid, 400);
    const admission = admit(request);
    if ('rejection' in admission) {
      const { error: rejected, status, retryAfter } = admission.rejection;
      return Response.json({ error: rejected }, { status, headers: { ...headers, ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}) } });
    }
    request.signal.addEventListener('abort', admission.release, { once: true });
    try {
      const lifecycle = await service.lifecycle(admission.client, mint, reportId, options, request.signal);
      const response = Response.json(lifecycle, { headers });
      return service.authorized() ? response : Response.json(unavailableLifecycle(mint, reportId, 'grant_expired', now(), lifecycle.meta.coingeckoRequests), { headers });
    } catch {
      return error(internal, 500);
    } finally {
      request.signal.removeEventListener('abort', admission.release);
      admission.release();
    }
  };
}
