import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { liveAgreementCookie, liveAgreementCookieValue, liveAgreementLifetimeSeconds, liveAgreementVersion } from '../shared/legal.ts';
import { localListenConfigured, loopbackRequest, publicOriginValid, verifiedClient } from './admission.ts';
import { parseBody } from './handler.ts';

const owner = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.email().max(254),
  jurisdiction: z.string().trim().min(1).max(160),
  effectiveDate: z.iso.date(),
  logPolicy: z.string().trim().min(1).max(1200),
});

export function legalStatus(env = process.env, now = Date.now()) {
  const details = owner.safeParse({
    name: env.FOXY_LEGAL_OPERATOR_NAME,
    email: env.FOXY_LEGAL_PRIVACY_EMAIL,
    jurisdiction: env.FOXY_LEGAL_JURISDICTION,
    effectiveDate: env.FOXY_LEGAL_EFFECTIVE_DATE,
    logPolicy: env.FOXY_LEGAL_LOG_POLICY,
  });
  const adopted = details.success && env.FOXY_LEGAL_ADOPTED_VERSION === liveAgreementVersion &&
    Date.parse(details.data.effectiveDate) <= now;
  return adopted ? { adopted: true as const, operator: details.data } : { adopted: false as const };
}

const localKeySlot = Symbol.for('foxy.local-live-agreement-key');
const localKeys = globalThis as typeof globalThis & { [localKeySlot]?: string };
const headers = { 'Cache-Control': 'no-store' };
const reject = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status, headers });
const agreementBody = z.strictObject({ accepted: z.literal(true), version: z.literal(liveAgreementVersion) });

export function createLiveAgreement(options: {
  env?: NodeJS.ProcessEnv; now?: () => number; localBound?: boolean;
} = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  const localBound = options.localBound ?? (localListenConfigured(process.argv) ||
    (env.NODE_ENV === 'development' && env.FOXY_LOOPBACK_DEV === '1'));

  function context(request: Request, at: number) {
    if (env.FOXY_ACCESS_MODE === 'public-single') {
      const origin = env.FOXY_PUBLIC_ORIGIN;
      const key = env.FOXY_TRUSTED_EDGE_KEY;
      if (!key || !publicOriginValid(origin, key) || !localBound) return;
      const client = verifiedClient(request, key, at);
      if (client && request.headers.get('Origin') === origin) return { client, key, origin, secure: true };
    } else if (env.FOXY_ACCESS_MODE === 'local' && localBound && loopbackRequest(request)) {
      const url = new URL(request.url);
      const origin = `${url.protocol}//${request.headers.get('host') ?? url.host}`;
      if (request.headers.get('Origin') === origin) {
        return { client: 'loopback', key: localKeys[localKeySlot] ??= randomBytes(32).toString('hex'),
          origin, secure: origin.startsWith('https://') };
      }
    }
  }

  function authorize(request: Request, at: number) {
    const client = context(request, at);
    if (!client) return reject(403, 'client_unverified', 'Live access requires a verified same-origin client.');
    const legal = legalStatus(env, at);
    if (!legal.adopted) {
      return reject(503, 'legal_not_adopted', 'Live access is unavailable until FOXY adopts its user agreement and privacy policy.');
    }
    return { ...client, operator: legal.operator };
  }

  function proof(client: Exclude<ReturnType<typeof authorize>, Response>, expiry: number) {
    return createHmac('sha256', client.key).update(JSON.stringify([
      'foxy:live-agreement:v1', liveAgreementVersion, client.operator, client.origin, client.client, expiry,
    ])).digest();
  }

  return {
    async accept(request: Request) {
      const at = now();
      const client = authorize(request, at);
      if (client instanceof Response) return client;
      if (!await parseBody(request, agreementBody, env)) {
        return reject(400, 'invalid_request', 'Confirm acceptance of the current Terms of Use and Privacy Policy.');
      }
      const expiry = Math.floor(at / 1000) + liveAgreementLifetimeSeconds;
      const value = 'v1.' + expiry + '.' + proof(client, expiry).toString('hex');
      return Response.json({ version: liveAgreementVersion }, { headers: {
        ...headers, 'Set-Cookie': `${liveAgreementCookie}=${value}; Path=/api; Max-Age=${liveAgreementLifetimeSeconds}; HttpOnly; SameSite=Strict${client.secure ? '; Secure' : ''}`,
      } });
    },
    require(request: Request) {
      const at = now();
      const client = authorize(request, at);
      if (client instanceof Response) return client;
      const value = liveAgreementCookieValue(request.headers.get('Cookie'));
      if (value) {
        const [, expires, digest] = value.split('.');
        const expiry = Number(expires);
        const remaining = expiry * 1000 - at;
        if (remaining > 0 && remaining <= liveAgreementLifetimeSeconds * 1000 &&
            timingSafeEqual(proof(client, expiry), Buffer.from(digest, 'hex'))) return;
      }
      return reject(403, 'agreement_required', 'Accept the current Terms of Use and Privacy Policy before using live investigations.');
    },
  };
}

export const liveAgreement = createLiveAgreement();
