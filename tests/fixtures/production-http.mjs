// _synthetic: loopback-only process and HTTPS fixtures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { checkServerIdentity } from 'node:tls';
import { setTimeout } from 'node:timers/promises';
import { URL } from 'node:url';
import { initializeQuota, quotaConfig } from '../../src/server/durable-quota.ts';
import { liveAgreementVersion } from '../../src/shared/legal.ts';
import { mint } from './synthetic.ts';

const preload = new URL('./production-provider-mock.mjs', import.meta.url).href;
const cert = process.env.FOXY_TEST_TLS_CERT;
const key = process.env.FOXY_TEST_TLS_KEY;
let ca;
const agreements = new Map();

async function ephemeralPort() {
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  return port;
}

export function fixtureState(limit = '40') {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'foxy-http-'));
  const quotaEnv = { FOXY_QUOTA_DB: join(dir, 'attempts.sqlite'), FOXY_QUOTA_CG_LIMIT: limit, FOXY_QUOTA_CG_WINDOW_S: '86400',
    FOXY_QUOTA_RPC_LIMIT: '35', FOXY_QUOTA_RPC_WINDOW_S: '86400' };
  const audit = join(dir, 'mock-events.jsonl');
  writeFileSync(audit, '');
  initializeQuota(quotaConfig(quotaEnv));
  return { quotaEnv, audit,
    events: () => readFileSync(audit, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
    close() { for (const file of readdirSync(dir)) unlinkSync(join(dir, file)); rmdirSync(dir); },
  };
}

export async function waitFor(check, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (; Date.now() < end; await setTimeout(35)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error('Timed out waiting for the offline fixture');
}

export async function startProduction(state, fixtureMode, options = {}) {
  assert(cert && key, 'Set FOXY_TEST_TLS_CERT and FOXY_TEST_TLS_KEY for an offline certificate for 127.0.0.1');
  ca ??= readFileSync(cert);
  const edgePort = await ephemeralPort();
  let originPort = await ephemeralPort();
  while (originPort === edgePort) originPort = await ephemeralPort();
  const base = 'https://127.0.0.1:' + edgePort;
  const keyValue = randomBytes(32).toString('hex');
  const expiresAt = new Date(Math.floor((Date.now() + (options.expiryMs ?? 300_000)) / 1000) * 1000).toISOString().replace('.000Z', 'Z');
  const env = { ...process.env, ...state.quotaEnv,
    FOXY_LEGAL_ADOPTED_VERSION: liveAgreementVersion, FOXY_LEGAL_OPERATOR_NAME: 'Synthetic fixture operator',
    FOXY_LEGAL_PRIVACY_EMAIL: 'privacy@example.invalid', FOXY_LEGAL_JURISDICTION: 'Synthetic fixture jurisdiction',
    FOXY_LEGAL_EFFECTIVE_DATE: '2026-01-01', FOXY_LEGAL_LOG_POLICY: 'Temporary synthetic acceptance fixture; no real provider traffic.',
    ...options.env, NODE_OPTIONS: '--import=' + preload,
    FOXY_ACCESS_MODE: options.mode ?? 'public-single', FOXY_PUBLIC_ORIGIN: base, FOXY_TRUSTED_EDGE_KEY: keyValue,
    FOXY_TLS_CERT_FILE: cert, FOXY_TLS_KEY_FILE: key, FOXY_TLS_PORT: String(edgePort), FOXY_TLS_BIND: '127.0.0.1',
    FOXY_ORIGIN_PORT: String(originPort), FOXY_FIXTURE_AUDIT: state.audit, FOXY_FIXTURE_MODE: fixtureMode,
    FOXY_COINGECKO_EXPIRES_AT: expiresAt, COINGECKO_API_KEY: 'offline-fixture-provider-key', FOXY_SOLANA_RPC: 'solana',
    FOXY_HELIUS_RPC_KEY: '', FOXY_TOP_HOLDERS: '0', FOXY_RPC_INTERVAL_MS: '1100',
  };
  const child = spawn(process.execPath, ['scripts/production.ts'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let diagnostics = '';
  child.stdout.on('data', bytes => { diagnostics += bytes; });
  child.stderr.on('data', bytes => { diagnostics += bytes; });
  const stopped = once(child, 'exit');
  const stop = async () => {
    agreements.delete(base);
    if (child.exitCode !== null || child.signalCode !== null) return;
    const records = state.events().filter(item => item.event === 'boot');
    const myBoot = records.findIndex(item => item.pid === child.pid && item.component === 'edge');
    const ownedOrigin = myBoot >= 0 && records[myBoot + 1]?.component === 'origin' ? records[myBoot + 1].pid : null;
    if (ownedOrigin) {
      try { process.kill(ownedOrigin); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    } else child.kill();
    await stopped;
  };
  try {
    await waitFor(async () => {
      assert(child.exitCode === null && child.signalCode === null, 'Production startup exited: ' + diagnostics);
      const health = await requestOn(base, '/api/health').catch(() => null);
      if (!health) return false;
      const status = health.statusCode;
      health.resume();
      return status === (options.health ?? 200);
    }, 13_000);
    if (!options.skipAgreement) agreements.set(base, await acceptAgreementOn(base));
  } catch (error) {
    await stop();
    throw error;
  }
  return { base, originPort, expiresAt, stop, agreementCookie: agreements.get(base), diagnostics: () => diagnostics };
}

export function requestOn(base, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, base), { ca, agent: false, checkServerIdentity: (_name, certificate) =>
      checkServerIdentity('127.0.0.1', certificate), ...options, timeout: 55000 }, res => {
      res.on('error', () => {});
      resolve(res);
    });
    req.on('error', reject);
    req.once('timeout', () => req.destroy());
    req.end(options.body);
  });
}

export function investigateOn(base, headers = {}, profile) {
  return requestOn(base, '/api/investigations', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, Accept: 'application/x-ndjson',
      ...(agreements.has(base) ? { Cookie: agreements.get(base) } : {}), ...headers },
    body: JSON.stringify({ mint, profile }) });
}

export async function acceptAgreementOn(base) {
  const response = await requestOn(base, '/api/legal/acceptance', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ accepted: true, version: liveAgreementVersion }) });
  const cookie = response.headers['set-cookie']?.[0];
  response.resume();
  assert.equal(response.statusCode, 200);
  assert(cookie);
  assert.match(cookie, /; HttpOnly; SameSite=Strict; Secure$/);
  return cookie.split(';')[0];
}

export function eventsFrom(res) {
  const lines = [];
  let pending = '';
  let ended = false;
  res.setEncoding('utf8');
  res.on('data', chunk => {
    pending += chunk;
    const complete = pending.split('\n');
    pending = complete.pop();
    for (const value of complete.filter(Boolean)) lines.push({ at: Date.now(), data: JSON.parse(value) });
  });
  res.once('close', () => { ended = true; });
  return { lines, ended: () => ended, find: (type, options) => waitFor(() => lines.find(item => item.data.type === type), options) };
}
