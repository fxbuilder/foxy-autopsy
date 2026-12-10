import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createLiveAgreement, legalStatus } from '../src/server/live-agreement.ts';
import { liveAgreementLifetimeSeconds, liveAgreementVersion } from '../src/shared/legal.ts';

const at = Date.parse('2026-12-10T00:00:00Z');
const origin = 'https://foxy.example.invalid';
const key = 'synthetic-ingress-key-for-legal-fixture';
const env = {
  NODE_ENV: 'test' as const,
  FOXY_ACCESS_MODE: 'public-single',
  FOXY_PUBLIC_ORIGIN: origin,
  FOXY_TRUSTED_EDGE_KEY: key,
  FOXY_LEGAL_ADOPTED_VERSION: liveAgreementVersion,
  FOXY_LEGAL_OPERATOR_NAME: 'Synthetic operator',
  FOXY_LEGAL_PRIVACY_EMAIL: 'privacy@example.invalid',
  FOXY_LEGAL_JURISDICTION: 'Synthetic jurisdiction',
  FOXY_LEGAL_EFFECTIVE_DATE: '2026-12-09',
  FOXY_LEGAL_LOG_POLICY: 'Synthetic test log policy.',
};

function request({ now = at, client = 'a'.repeat(64), cookie = '', requestOrigin = origin,
  body = { accepted: true, version: liveAgreementVersion }, trusted = true } = {}) {
  const expires = Math.floor(now / 1000) + 30;
  const mac = createHmac('sha256', key).update(`foxy:investigation:v1:${expires}:${client}`).digest('hex');
  return new Request('http://127.0.0.1:3000/api/legal/acceptance', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Origin: requestOrigin, Cookie: cookie,
      ...(trusted ? { 'x-foxy-client-proof': `v1.${expires}.${client}.${mac}` } : {}) },
  });
}

test('legal adoption requires the current version, complete operator disclosures and an effective date', () => {
  assert.equal(legalStatus(env, at).adopted, true);
  for (const override of [{ FOXY_LEGAL_ADOPTED_VERSION: 'old' }, { FOXY_LEGAL_OPERATOR_NAME: '' },
    { FOXY_LEGAL_PRIVACY_EMAIL: 'not-an-email' }, { FOXY_LEGAL_LOG_POLICY: '' },
    { FOXY_LEGAL_EFFECTIVE_DATE: '2027-01-01' }, { FOXY_LEGAL_EFFECTIVE_DATE: '2026-02-30' }]) {
    assert.deepEqual(legalStatus({ ...env, ...override }, at), { adopted: false });
  }
});

test('only explicit current consent from a verified same-origin peer issues a bounded signed cookie', async () => {
  let now = at;
  const gate = createLiveAgreement({ env, localBound: true, now: () => now });
  assert.equal(gate.require(request())?.status, 403);
  assert.equal((await gate.accept(request({ trusted: false }))).status, 403);
  assert.equal((await gate.accept(request({ requestOrigin: 'https://other.example.invalid' }))).status, 403);
  assert.equal((await gate.accept(request({ body: { accepted: false, version: liveAgreementVersion } }))).status, 400);
  assert.equal((await gate.accept(request({ body: { accepted: true, version: 'previous' } }))).status, 400);
  const accepted = await gate.accept(request());
  const full = accepted.headers.get('Set-Cookie')!;
  assert.equal(accepted.status, 200);
  assert.match(full, /; Path=\/api; Max-Age=28800; HttpOnly; SameSite=Strict; Secure$/);
  assert.equal(accepted.headers.get('Cache-Control'), 'no-store');
  const cookie = full.split(';')[0];
  assert(!cookie.includes('a'.repeat(64)));
  assert.equal(gate.require(request({ cookie })), undefined);
  assert.equal(gate.require(request({ cookie, client: 'b'.repeat(64) }))?.status, 403);
  assert.equal(gate.require(request({ cookie: `${cookie}; ${cookie}` }))?.status, 403);
  assert.equal(gate.require(request({ cookie: cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a') }))?.status, 403);
  assert.equal(createLiveAgreement({ env, localBound: false, now: () => now }).require(request({ cookie }))?.status, 403);
  assert.equal(createLiveAgreement({ env: { ...env, FOXY_LEGAL_ADOPTED_VERSION: '' }, localBound: true, now: () => now })
    .require(request({ cookie }))?.status, 503);
  now += liveAgreementLifetimeSeconds * 1000;
  assert.equal(gate.require(request({ cookie, now }))?.status, 403);
});
