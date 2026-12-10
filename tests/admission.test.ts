import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createAdmission } from '../src/server/admission.ts';

const secret = 'synthetic-admission-key-with-over-32-bytes';
const publicOrigin = 'https://example.invalid';
const start = Date.parse('2026-12-03T10:00:00.000Z');
const client = (index: number) => index.toString(16).padStart(64, '0');
const request = (id?: string, expires = (start + 30_000) / 1000, key = secret) => {
  const headers = new Headers({ 'x-forwarded-for': '203.0.113.45', 'x-real-ip': '203.0.113.46' });
  if (id) {
    const signature = createHmac('sha256', key).update(`foxy:investigation:v1:${expires}:${id}`).digest('hex');
    headers.set('x-foxy-client-proof', `v1.${expires}.${id}.${signature}`);
  }
  return new Request('https://example.invalid/api/investigations', { headers });
};

test('public admission verifies short-lived ingress attestations and ignores forwarded identity claims', () => {
  const admit = createAdmission({ now: () => start, mode: 'public-single', ingressKey: secret, publicOrigin });
  for (const invalid of [request(), request(client(1), start / 1000), request(client(1), (start + 61_000) / 1000),
    request(client(1), undefined, 'fake')]) {
    const result = admit(invalid);
    assert('rejection' in result);
    assert.equal(result.rejection.status, 403);
  }
  const allowed = admit(request(client(1)));
  assert('release' in allowed);
  allowed.release();
});

test('verified clients have independent quotas, active leases and a shared global ceiling', () => {
  const admit = createAdmission({ now: () => start, mode: 'public-single', ingressKey: secret, publicOrigin });
  const submit = (id: number) => admit(request(client(id)));
  const first = submit(1);
  const second = submit(1);
  assert('release' in first && 'release' in second);
  const busy = submit(1);
  assert('rejection' in busy && busy.rejection.error.code === 'busy');
  first.release();
  first.release();
  second.release();
  for (let index = 0; index < 3; index++) {
    const allowed = submit(1);
    assert('release' in allowed);
    allowed.release();
  }
  const limited = submit(1);
  assert('rejection' in limited && limited.rejection.retryAfter === 60);
  for (let id = 2; id <= 16; id++) {
    const allowed = submit(id);
    assert('release' in allowed);
    allowed.release();
  }
  const globallyLimited = submit(17);
  assert('rejection' in globallyLimited && globallyLimited.rejection.error.code === 'rate_limited');
});

test('replicated mode and public mode without an ingress key fail closed', () => {
  for (const [mode, ingressKey, origin] of [['public-single', '', publicOrigin], ['public-single', 'short', publicOrigin], ['public-replicated', secret, publicOrigin],
    ['typo', secret, publicOrigin], ['public-single', secret, 'http://example.invalid']]) {
    const admit = createAdmission({ mode, ingressKey, publicOrigin: origin, now: () => start });
    const result = admit(request(client(1)));
    assert('rejection' in result && result.rejection.status === 503);
  }
});
