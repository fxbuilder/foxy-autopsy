import { localListenConfigured, publicOriginValid } from '../../../src/server/admission.ts';
import { quotaReady } from '../../../src/server/operations.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const mode = process.env.FOXY_ACCESS_MODE;
  const bound = localListenConfigured(process.argv);
  const ok = (mode === 'local' && (bound || (process.env.NODE_ENV === 'development' && process.env.FOXY_LOOPBACK_DEV === '1'))) ||
    (mode === 'public-single' && bound && publicOriginValid(process.env.FOXY_PUBLIC_ORIGIN, process.env.FOXY_TRUSTED_EDGE_KEY) && quotaReady());
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const marker = process.env.FOXY_ORIGIN_START_MARKER;
  if (bound && mode === 'public-single' && marker && request.headers.get('x-foxy-origin-check') === 'startup') {
    headers.set('X-Foxy-Origin-Marker', marker);
  }
  return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503, headers });
}
