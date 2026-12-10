import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import { initializeQuota, openQuota, quotaConfig } from '../src/server/durable-quota.ts';
import { Budget, DailyBudget, Transport } from '../src/providers/transport.ts';
import { CoinGecko } from '../src/providers/coingecko.ts';

const start = Date.UTC(2026, 11, 4);

function fixture(t: TestContext, limit = '2') {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'foxy-quota-'));
  t.after(() => {
    for (const file of readdirSync(directory)) unlinkSync(join(directory, file));
    rmdirSync(directory);
  });
  const config = quotaConfig({ FOXY_QUOTA_DB: join(directory, 'attempts.sqlite'), FOXY_QUOTA_CG_LIMIT: limit,
    FOXY_QUOTA_CG_WINDOW_S: '60', FOXY_QUOTA_RPC_LIMIT: '1', FOXY_QUOTA_RPC_WINDOW_S: '120' });
  return { config, directory };
}

test('durable counters survive reopening and use separate windows and limits', t => {
  const { config } = fixture(t);
  assert.throws(() => openQuota(config));
  initializeQuota(config);
  assert.throws(() => initializeQuota(config));
  const first = openQuota(config);
  try {
    assert(first.reserve('coingecko', start).allowed);
    assert(first.reserve('solana_rpc', start).allowed);
  } finally { first.close(); }

  const second = openQuota(config);
  try {
    assert(second.reserve('coingecko', start).allowed);
    assert.deepEqual(second.reserve('coingecko', start + 59_999), { allowed: false, retryAt: new Date(start + 60_000).toISOString() });
    assert(second.reserve('coingecko', start + 60_000).allowed);
    assert.equal(second.reserve('solana_rpc', start + 60_000).allowed, false);
    assert(second.reserve('solana_rpc', start + 120_000).allowed);
    assert.throws(() => second.reserve('coingecko', start));
  } finally { second.close(); }
});

test('concurrent SQLite writers never exceed the provider limit', async t => {
  const { config } = fixture(t, '7');
  initializeQuota(config);
  const source = `import { parentPort, workerData } from 'node:worker_threads';
    import { setTimeout } from 'node:timers/promises';
    const { openQuota } = await import(workerData.module);
    const quota = openQuota(workerData.config);
    parentPort.postMessage('ready');
    parentPort.once('message', async () => {
      try {
        let accepted = 0;
        let completed = 0;
        for (let attempt = 0; attempt < 25 && completed < 10; attempt++) {
          try {
            if (quota.reserve('coingecko', workerData.now).allowed) accepted++;
            completed++;
          } catch (error) {
            if (error.errcode !== 5) throw error;
            await setTimeout(15);
          }
        }
        if (completed !== 10) throw new Error('Test database remained busy');
        parentPort.postMessage(accepted);
      } finally { quota.close(); }
    });`;
  const workers = Array.from({ length: 4 }, () => new Worker(source, { eval: true, workerData: {
    module: new URL('../src/server/durable-quota.ts', import.meta.url).href, config, now: start,
  } }));
  try {
    await Promise.all(workers.map(worker => once(worker, 'message')));
    const accepted = workers.map(worker => once(worker, 'message'));
    for (const worker of workers) worker.postMessage('go');
    assert.equal((await Promise.all(accepted)).reduce((sum, [count]) => sum + Number(count), 0), 7);
    const opened = openQuota(config);
    try { assert.equal(opened.reserve('coingecko', start).allowed, false); }
    finally { opened.close(); }
  } finally { await Promise.all(workers.map(worker => worker.terminate())); }
});

test('missing, corrupt, busy or changed storage fails closed', t => {
  const { config, directory } = fixture(t);
  writeFileSync(config.path, 'synthetic invalid database');
  assert.throws(() => openQuota(config));
  unlinkSync(config.path);
  initializeQuota(config);
  const invalid = { ...config, limits: { ...config.limits, coingecko: { limit: 2, windowMs: 90_000 } } };
  assert.throws(() => openQuota(invalid));
  const opened = openQuota(config);
  const locked = new DatabaseSync(config.path);
  try {
    locked.exec('BEGIN IMMEDIATE');
    assert.throws(() => opened.reserve('coingecko', start));
    locked.exec('ROLLBACK');
    assert(opened.reserve('coingecko', start).allowed);
  } finally { locked.close(); opened.close(); }
  renameSync(config.path, join(directory, 'saved.sqlite'));
  assert.throws(() => openQuota(config));
  assert.throws(() => quotaConfig({ FOXY_QUOTA_DB: join(process.cwd(), 'would-be-public.sqlite') }));
  assert.throws(() => quotaConfig({ FOXY_QUOTA_DB: 'relative.sqlite' }));
});

test('transport charges failed attempts and retries and denies dispatch after exhaustion or storage failure', async t => {
  const { config } = fixture(t, '3');
  initializeQuota(config);
  const quota = openQuota(config);
  let calls = 0;
  const now = () => start;
  const transport = new Transport({ now, quota, daily: new DailyBudget(0), secret: 'mock-credential-only', wait: async () => {},
    fetch: async () => {
      calls++;
      if (calls === 1) throw new Error('Mock network failure');
      return calls === 2 ? new Response('{}', { status: 429 }) : Response.json({ gecko_says: 'synthetic' });
    } });
  const cg = new CoinGecko(transport, { live: 0, metadata: 0 });
  const budget = new Budget(now);
  try {
    assert.equal((await cg.call('ping', undefined, {}, budget)).source.error?.code, 'network_error');
    assert.equal((await cg.call('ping', undefined, {}, budget)).source.error, undefined);
    assert.equal((await cg.call('ping', undefined, {}, budget)).source.error?.code, 'quota_exhausted');
    assert.equal(budget.count.coingecko, 3);
    assert.equal(calls, 3);
    quota.close();
    assert.equal((await cg.call('ping', undefined, {}, budget)).source.error?.code, 'quota_unavailable');
    assert.equal(calls, 3);
  } finally { transport.close(); }
});
