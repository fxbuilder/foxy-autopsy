import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ApiError } from '../shared/contract.ts';

const windowMs = 60_000;
const clientLimit = 5;
const globalLimit = 20;
type Rejection = { status: number; error: ApiError; retryAfter?: number };
type Entry = { starts: number[]; active: number };
const unavailable: Rejection = { status: 503,
  error: { code: 'public_unavailable', message: 'Public investigation access is unavailable.' } };

const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);
export function localListenConfigured(args: readonly string[]): boolean {
  const end = args.indexOf('--');
  const cli = end === -1 ? args : args.slice(0, end);
  const hostnames = cli.flatMap((arg, i) => arg === '--hostname' || arg === '-H' ? [cli[i + 1]]
    : arg.startsWith('--hostname=') ? [arg.slice('--hostname='.length)] : []);
  return hostnames.length === 1 && (hostnames[0] === '127.0.0.1' || hostnames[0] === '::1');
}

export function loopbackRequest(request: Request): boolean {
  const url = new URL(request.url);
  const host = request.headers.get('host') ?? url.host;
  return loopback.has(url.hostname) && /^(?:127\.0\.0\.1|\[::1\]|localhost)(?::\d{1,5})?$/.test(host);
}

export function verifiedClient(request: Request, secret: string, now: number) {
  const proof = request.headers.get('x-foxy-client-proof');
  if (!proof || proof.length > 144) return;
  const match = /^v1\.(\d{10})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(proof);
  if (!match) return;
  const [, expires, client, digest] = match;
  const remaining = Number(expires) * 1000 - now;
  if (remaining <= 0 || remaining > windowMs) return;
  const expected = createHmac('sha256', secret).update(`foxy:investigation:v1:${expires}:${client}`).digest();
  if (timingSafeEqual(expected, Buffer.from(digest, 'hex'))) return client;
}

export function publicOriginValid(origin: string | undefined, key: string | undefined) {
  return !!key && Buffer.byteLength(key) >= 32 && !!origin && URL.canParse(origin) &&
    new URL(origin).origin === origin && origin.startsWith('https://');
}

export function createAdmission(options: { now?: () => number; mode?: string; ingressKey?: string; publicOrigin?: string;
  localBound?: boolean } = {}) {
  const now = options.now ?? Date.now;
  const mode = options.mode ?? process.env.FOXY_ACCESS_MODE;
  const localBound = options.localBound ?? (localListenConfigured(process.argv) ||
    (process.env.NODE_ENV === 'development' && process.env.FOXY_LOOPBACK_DEV === '1'));
  const key = options.ingressKey ?? process.env.FOXY_TRUSTED_EDGE_KEY ?? '';
  const origin = options.publicOrigin ?? process.env.FOXY_PUBLIC_ORIGIN;
  const validPublicOrigin = publicOriginValid(origin, key);
  const global: number[] = [];
  const clients = new Map<string, Entry>();
  const rejected = (status: number, error: ApiError, retryAfter?: number) => ({ rejection: { status, error, retryAfter } });
  const trim = (timestamps: number[], current: number) => {
    while (timestamps.length && current - timestamps[0] >= windowMs) timestamps.shift();
  };

  return (request: Request): { client: string; release: () => void } | { rejection: Rejection } => {
    if (mode === 'local' ? !localBound || !loopbackRequest(request)
      : mode !== 'public-single' || !validPublicOrigin) return { rejection: unavailable };
    const current = now();
    const client = mode === 'local' ? 'loopback' : verifiedClient(request, key, current);
    if (!client) return rejected(403, { code: 'client_unverified', message: 'Investigation access requires a verified client.' });
    trim(global, current);
    for (const [id, entry] of clients) {
      trim(entry.starts, current);
      if (!entry.starts.length && !entry.active) clients.delete(id);
    }
    const entry = clients.get(client) ?? { starts: [], active: 0 };
    const delayed = [global.length >= globalLimit ? global[0] : undefined,
      entry.starts.length >= clientLimit ? entry.starts[0] : undefined];
    const blockedUntil = Math.max(...delayed.map(start => start === undefined ? 0 : start + windowMs));
    if (blockedUntil > current) return rejected(429, {
      code: 'rate_limited', message: 'Too many investigation requests. Try again shortly.',
    }, Math.ceil((blockedUntil - current) / 1000));
    if (mode === 'public-single' && entry.active >= 2) return rejected(429, {
      code: 'busy', message: 'This client already has active investigations. Try again shortly.',
    }, 1);
    entry.active++;
    entry.starts.push(current);
    global.push(current);
    clients.set(client, entry);
    let released = false;
    return { client, release: () => { if (!released) { released = true; entry.active--; } } };
  };
}
