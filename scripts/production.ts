import { spawn } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import type { ChildProcess } from 'node:child_process';
import type { Server } from 'node:https';
import { publicOriginValid } from '../src/server/admission.ts';
import { httpsIngress } from '../src/server/https-ingress.ts';
import { operation } from '../src/server/operations.ts';

const env = process.env;
let child: ChildProcess | undefined;
let edge: Server | undefined;
let stopping = false;

function stop(exitCode: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  edge?.close();
  edge?.closeAllConnections();
  child?.kill();
  operation('ingress_stopped');
}

function port(value: string) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('Invalid listener port');
  return Number(value);
}

async function start() {
  const { FOXY_PUBLIC_ORIGIN: origin, FOXY_TRUSTED_EDGE_KEY: key } = env;
  if (env.FOXY_ACCESS_MODE !== 'public-single' || !origin || !key || !publicOriginValid(origin, key)) {
    throw new Error('Invalid production configuration');
  }
  const expiry = env.FOXY_COINGECKO_EXPIRES_AT;
  if (!expiry || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(expiry) ||
      !Number.isFinite(Date.parse(expiry)) || new Date(Date.parse(expiry)).toISOString() !== expiry.replace('Z', '.000Z')) {
    throw new Error('Configure the authorized provider cutoff');
  }
  const publicUrl = new URL(origin);
  const cert = readFileSync(env.FOXY_TLS_CERT_FILE ?? '');
  const leaf = new X509Certificate(cert);
  const hostname = publicUrl.hostname.replace(/^\[|\]$/g, '');
  if (!(isIP(hostname) ? leaf.checkIP(hostname) : leaf.checkHost(hostname)) ||
      Date.now() < Date.parse(leaf.validFrom) || Date.now() >= Date.parse(leaf.validTo)) throw new Error('Invalid TLS certificate');

  const originPort = port(env.FOXY_ORIGIN_PORT ?? '3000');
  const tlsPort = port(env.FOXY_TLS_PORT ?? (publicUrl.port || '443'));
  if (originPort === tlsPort) throw new Error('Origin and TLS listener ports must differ');
  edge = httpsIngress({ origin, key, originPort, tls: { cert, key: readFileSync(env.FOXY_TLS_KEY_FILE ?? '') } });
  const originMarker = randomBytes(32).toString('hex');
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(originPort)], {
    env: { ...env, FOXY_ORIGIN_START_MARKER: originMarker, NEXT_TELEMETRY_DISABLED: '1' }, stdio: 'inherit', windowsHide: true,
  });
  child.on('error', () => { operation('origin_unavailable'); stop(1); });
  child.once('exit', () => { if (!stopping) { operation('origin_unavailable'); stop(1); } });
  process.once('SIGTERM', () => stop(0));
  process.once('SIGINT', () => stop(0));

  for (let i = 0; i < 50 && !stopping; i++) {
    const health = await fetch(`http://127.0.0.1:${originPort}/api/health`, {
      headers: { 'X-Foxy-Origin-Check': 'startup' }, signal: AbortSignal.timeout(500), redirect: 'error',
    }).catch(() => null);
    if (stopping) return;
    // A degraded origin still serves the synthetic workspace. The live route checks quota readiness.
    if ((health?.status === 200 || health?.status === 503) && health.headers.get('x-foxy-origin-marker') === originMarker) {
      await health.body?.cancel();
      edge.listen(tlsPort, env.FOXY_TLS_BIND ?? '0.0.0.0');
      await once(edge, 'listening');
      operation('ingress_ready');
      return;
    }
    await health?.body?.cancel();
    await setTimeout(200);
  }
  if (!stopping) throw new Error('Origin unavailable');
}

try { await start(); }
catch { operation('origin_unavailable'); stop(1); }
