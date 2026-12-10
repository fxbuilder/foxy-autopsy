// _synthetic: replaces fixed provider fetches and blocks other network destinations.
import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setInterval } from 'node:timers';
import { setTimeout } from 'node:timers/promises';
import { URL } from 'node:url';
import { accountInfo, extended, legacyProgram, mintBytes, permanentDelegate, token2022, tokenSupply } from './mint.ts';
import { creation, creator, mint, observedAt, page, quote, signatures, single, synthetic } from './synthetic.ts';
import { createReleaseBrowserFixture } from './release-browser-provider.mjs';

const audit = process.env.FOXY_FIXTURE_AUDIT;
const fixtureMode = process.env.FOXY_FIXTURE_MODE;
if (!audit || !fixtureMode) throw new Error('Offline fixture configuration is required');
const append = event => appendFileSync(audit, JSON.stringify({ at: Date.now(), ...event }) + '\n');
const origin = process.argv.some(value => value.endsWith('/next/dist/bin/next') || value.endsWith('\\next\\dist\\bin\\next'));
append({ event: 'boot', component: origin ? 'origin' : 'edge', pid: process.pid });
const usage = setInterval(() => {
  const { maxRSS, userCPUTime, systemCPUTime } = process.resourceUsage();
  append({ event: 'usage', component: origin ? 'origin' : 'edge', maxRSS, cpuMs: Math.round((userCPUTime + systemCPUTime) / 1000) });
}, 1000);
usage.unref();
const fetchLocal = globalThis.fetch;
const fixtures = synthetic();
const releaseBrowser = fixtureMode === 'release-browser' ? createReleaseBrowserFixture() : undefined;
let retried = false;
globalThis.fetch = async (input, init) => {
  const dispatchMs = performance.now();
  const address = new URL(input instanceof globalThis.Request ? input.url : input);
  if (address.hostname === '127.0.0.1' && address.protocol === 'http:') return fetchLocal(input, init);
  const provider = address.origin === 'https://pro-api.coingecko.com' ? 'cg'
    : address.origin === 'https://api.mainnet-beta.solana.com' ? 'rpc' : undefined;
  if (!provider) throw new Error('Offline fixture blocked outbound fetch');
  const rpc = provider === 'rpc' ? JSON.parse(init?.body) : undefined;
  const method = rpc?.method;
  const step = method === 'getTransaction' ? 'transaction' : method ?? address.pathname.split('/').at(-1);
  append({ event: 'attempt', provider, step, dispatchMs });
  try {
    const delay = fixtureMode === 'deadline' ? 6150
      : (fixtureMode === 'hold' && step === 'pools') || (fixtureMode === 'expiry' && step !== 'info') ? 30000
        : step === 'info' ? 85 : provider === 'rpc' ? 240 : 190;
    await setTimeout(delay, undefined, { signal: init?.signal });
  } catch (error) {
    append({ event: 'cancel', provider, step });
    throw error;
  }
  if (fixtureMode === 'retry' && step === 'info' && !retried) {
    retried = true;
    return new globalThis.Response('{}', { status: 429, headers: { 'Retry-After': '0' } });
  }
  if (step === 'info') return globalThis.Response.json(single({ address: mint, symbol: 'SYNTH',
    developer_address: creator, mint_authority: 'yes', freeze_authority: 'no',
    holders: { count: 50, distribution_percentage: { top_10: '24.125' } } }));
  if (method === 'getAccountInfo') {
    const supply = 18_446_744_073_709_551_615n;
    const data = mintBytes({ supply });
    return globalThis.Response.json(fixtureMode === 'token2022' || releaseBrowser ? accountInfo(700, token2022, extended(data, [permanentDelegate()]))
      : accountInfo(700, legacyProgram, data));
  }
  if (method === 'getTokenSupply') return globalThis.Response.json(tokenSupply(701, '18446744073709551614', 6));
  const releasedFixture = releaseBrowser?.(address, rpc);
  if (releasedFixture) return releasedFixture;
  if (fixtureMode === 'incident' && step === 'liquidity_events') {
    if (address.searchParams.get('kind') !== 'remove' || address.searchParams.get('per_page') !== '50') return new globalThis.Response('{}', { status: 400 });
    return globalThis.Response.json(page([{ id: 'synthetic-production-removal', type: 'liquidity_event', attributes: {
      tx_hash: signatures[0], kind: 'remove', tx_from_address: creator, block_timestamp: observedAt,
      base_token_address: mint, quote_token_address: quote, volume_in_usd: '1.000000000000000001',
    } }]));
  }
  if (address.pathname.endsWith('/ohlcv/day')) return new globalThis.Response(
    `{"data":{"id":"x","type":"ohlcv","attributes":{"ohlcv_list":[[${Date.parse(creation) / 1000},0.000000012345678901234567,0.1,0.00000001,0.01,1]]}},"meta":{"base":{"address":"${mint}"},"quote":{"address":"${quote}"}}}`);
  return fixtures.fetch(input, init);
};
