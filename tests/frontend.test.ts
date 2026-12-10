import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReport } from '../src/engine/evidence.ts';
import {
  formatExactDecimal,
  formatExactUsd,
  formatUtcTimestamp,
  solscanAccountUrl,
  solscanTxUrl,
} from '../src/lib/format.ts';
import {
  consumeInvestigationStream,
  createNdjsonLineSplitter,
  parseInvestigationEventLine,
} from '../src/lib/stream.ts';
import { ALL_SYNTHETIC_CASES, isDemonstrationMint, SYNTHETIC_CASES, SYNTHETIC_STRESS_CASE } from '../src/lib/synthetic-cases.ts';
import { isSolanaAddress, isSolanaSignature } from '../src/shared/solana.ts';
import { mint, signatures } from './fixtures/synthetic.ts';

test('all synthetic frontend demonstration reports pass backend validateReport and governance rules', () => {
  assert.equal(SYNTHETIC_CASES.length, 4);
  for (const demo of SYNTHETIC_CASES) {
    const validated = validateReport(demo.report);
    assert.equal(validated.id, demo.report.id);
    assert.equal(validated.attribution.label, 'Data provided by CoinGecko');
    const serialized = JSON.stringify(validated);
    assert(
      !/confirmed insider|jito bundle|bundle membership|common owner|fraud|collusion|early warning|will collapse|risk score/i.test(serialized),
      `Forbidden claim language found in ${demo.id}`,
    );
    assert.equal(demo.events[0]?.type, 'started');
    assert.equal(demo.events.at(-1)?.type, 'report');
  }
});

test('synthetic demonstration mints are reserved by the live form', () => {
  for (const demo of ALL_SYNTHETIC_CASES) assert.equal(isDemonstrationMint(demo.report.mint), true);
  assert.equal(isDemonstrationMint('So11111111111111111111111111111111111111112'), false);
});

test('precision-safe formatters keep exact sub-cent decimals and distinguish null from zero', () => {
  assert.equal(formatExactDecimal('0.00000000000000001'), '0.00000000000000001');
  assert.equal(formatExactDecimal('0.00861334444461384'), '0.00861334…');
  assert.equal(formatExactUsd('0.00000000000000001').display, '$0.00000000000000001');
  assert.equal(formatExactUsd('-10.25').display, '-$10.25');
  assert.equal(formatExactUsd(null).display, 'Unknown');
  assert.equal(formatExactUsd(undefined).exact, null);
  assert.deepEqual(formatExactUsd('1.2345e-15'), { display: '$0.00000000000000123…', exact: '1.2345e-15' });
  assert.deepEqual(formatExactUsd('-2.001e+12'), { display: '-$2,001,000,000,000', exact: '-2.001e+12' });
  assert.equal(formatUtcTimestamp('2026-05-12T00:02:00.000Z'), '2026-05-12 00:02:00 UTC');
});

test('JSON and streamed terminal reports must match the requested mint and wire contract', async () => {
  const report = SYNTHETIC_CASES[0].report;
  const run = (response: Response, requestedMint = report.mint) => consumeInvestigationStream({ mint: requestedMint,
    signal: new AbortController().signal, fetchImpl: async () => response, onEvent: () => {} });
  assert.equal((await run(Response.json(report))).report?.id, report.id);
  assert.equal((await run(Response.json({ ...report, graph: null }))).failure?.kind, 'invalid_stream');
  assert.equal((await run(Response.json(report), '1'.repeat(31) + 'Z')).failure?.kind, 'invalid_stream');
  const event = { type: 'report', id: 'wrong-id', report };
  assert.equal(parseInvestigationEventLine(JSON.stringify(event)), null);
  assert.equal((await run(new Response('upstream outage', { headers: { 'content-type': 'text/plain' } }))).failure?.kind, 'invalid_stream');
});

test('explorer URL builders accept valid base58 Solana identifiers and reject unsafe inputs', () => {
  assert.equal(solscanAccountUrl(mint), `https://solscan.io/account/${mint}`);
  assert.equal(solscanTxUrl(signatures[0]), `https://solscan.io/tx/${signatures[0]}`);
  assert.equal(solscanAccountUrl('javascript:alert(1)'), null);
  assert.equal(solscanTxUrl('not-a-signature'), null);
});

test('NDJSON splitter handles split chunk boundaries and event parsing rejects malformed records', () => {
  const splitter = createNdjsonLineSplitter();
  const sample = SYNTHETIC_CASES[0].events.slice(0, 2).map(e => JSON.stringify(e)).join('\n') + '\n';
  const midpoint = Math.floor(sample.length / 2);
  const first = splitter.push(sample.slice(0, midpoint)).lines;
  const second = splitter.push(sample.slice(midpoint)).lines;
  const tail = splitter.flush();
  const allLines = [...first, ...second, ...tail];
  assert.equal(allLines.length, 2);
  assert.equal(parseInvestigationEventLine(allLines[0])?.type, 'started');
  assert.equal(parseInvestigationEventLine(allLines[1])?.type, 'tool_started');
  assert.equal(parseInvestigationEventLine('{"type":"unknown"}'), null);
  assert.equal(parseInvestigationEventLine('{broken json'), null);
});

test('consumeInvestigationStream handles live NDJSON, HTTP 429 Retry-After, and interrupted streams', async () => {
  const demo = SYNTHETIC_CASES[0];
  const ndjson = demo.events.map(e => JSON.stringify(e)).join('\n') + '\n';
  const encoder = new TextEncoder();

  const seen: string[] = [];
  const okResult = await consumeInvestigationStream({
    mint: demo.report.mint,
    signal: new AbortController().signal,
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ndjson.slice(0, 45)));
            controller.enqueue(encoder.encode(ndjson.slice(45)));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } },
      ),
    onEvent: ev => seen.push(ev.type),
  });
  assert.equal(okResult.failure, null);
  assert.equal(okResult.report?.id, demo.report.id);
  assert.equal(seen[0], 'started');
  assert.equal(seen.at(-1), 'report');

  const rateLimited = await consumeInvestigationStream({
    mint: demo.report.mint,
    signal: new AbortController().signal,
    fetchImpl: async () =>
      Response.json(
        { error: { code: 'rate_limited', message: 'Too many local investigation requests.' } },
        { status: 429, headers: { 'Retry-After': '42' } },
      ),
    onEvent: () => {},
  });
  assert.equal(rateLimited.report, null);
  assert.equal(rateLimited.failure?.code, 'rate_limited');
  assert.equal(rateLimited.failure?.retryAfterSeconds, 42);

  const partialChunks = demo.events.slice(0, 3).map(e => JSON.stringify(e)).join('\n') + '\n';
  const acknowledged: string[] = [];
  const interrupted = await consumeInvestigationStream({
    mint: demo.report.mint,
    signal: new AbortController().signal,
    fetchImpl: async () =>
      new Response(partialChunks, {
        status: 200,
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
      }),
    onEvent: ev => acknowledged.push(ev.type),
  });
  assert.equal(acknowledged.length, 3);
  assert.equal(interrupted.report, null);
  assert.equal(interrupted.failure?.kind, 'stream_interrupted');
});

test('a stalled browser fetch honours the client timeout and a user abort separately', async () => {
  const stalled: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) reject(signal.reason);
    else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const controller = new AbortController();
  const deferred = (timeoutMs: number) => consumeInvestigationStream({ mint, signal: controller.signal, timeoutMs,
    fetchImpl: stalled, onEvent: () => {} });
  assert.equal((await deferred(15)).failure?.kind, 'timeout');
  const waiting = deferred(5000);
  controller.abort();
  assert.equal((await waiting).failure?.kind, 'cancelled');
});

test('dense synthetic stress-test fixture has 61 nodes, 198 evidence-backed edges, and passes validateReport', () => {
  const validated = validateReport(SYNTHETIC_STRESS_CASE.report);
  assert.equal(validated.graph.nodes.length, 61);
  assert.equal(validated.graph.edges.length, 198);
  assert.equal(isSolanaAddress(validated.mint), true);
  for (const node of validated.graph.nodes) {
    assert.equal(isSolanaAddress(node.address), true, `Invalid node address ${node.address}`);
    assert.ok(node.evidenceIds.length > 0);
  }
  for (const edge of validated.graph.edges) {
    assert.ok(edge.evidenceIds.length > 0);
    assert.ok(edge.transactionSignatures.length > 0);
    for (const sig of edge.transactionSignatures) {
      assert.equal(isSolanaSignature(sig), true, `Invalid signature ${sig}`);
    }
  }
  const serialized = JSON.stringify(validated);
  assert(
    !/confirmed insider|jito bundle|bundle membership|common owner|fraud|collusion|early warning|will collapse|risk score/i.test(serialized),
    'Forbidden claim language found in dense stress fixture',
  );
  assert.equal(SYNTHETIC_STRESS_CASE.events[0]?.type, 'started');
  assert.equal(SYNTHETIC_STRESS_CASE.events.at(-1)?.type, 'report');
});
