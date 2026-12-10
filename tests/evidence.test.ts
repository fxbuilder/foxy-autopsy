import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSolanaAddress, isSolanaSignature } from '../src/shared/solana.ts';
import { evidenceFactory, evidenceText, sum } from '../src/engine/evidence.ts';
import type { EvidenceItem } from '../src/shared/contract.ts';
import { selectPool, liveness, depositCandidates, verifyDeposits } from '../src/engine/extract.ts';
import { schemas } from '../src/providers/coingecko-schemas.ts';
import { creation, mint, pool, poolResult, signatures, transfer, wallets, creator, window } from './fixtures/synthetic.ts';

test('validates base58 by decoded address and signature byte length', () => {
  assert(isSolanaAddress(mint));
  assert(isSolanaAddress('So11111111111111111111111111111111111111112'));
  assert(isSolanaSignature(signatures[0]));
  for (const value of ['bad-mint', 'A'.repeat(32), 'z'.repeat(44), '1'.repeat(33), '0'.repeat(32), '1'.repeat(100), "' OR 1=1"]) {
    assert.equal(isSolanaAddress(value), false);
  }
  assert.equal(isSolanaSignature(mint), false);
});

test('only a complete and sourced claim may be absent', () => {
  const build = evidenceFactory('fixture');
  const source = { provider: 'coingecko' as const, endpoint: '/sample', params: {}, retrievedAt: creation, cached: false };
  const item: Omit<EvidenceItem, 'id'> = { entity: { mint }, factStatus: 'ABSENT', coverage: 'Sufficient', scopeComplete: true,
    sources: [source], observationWindow: window, scope: 'scoped', method: 'fixture', limitations: [], fields: {} };
  for (const coverage of ['Failed', 'Partial', 'Unsupported'] as const) assert.throws(() => build({ ...item, coverage }));
  assert.throws(() => build({ ...item, scopeComplete: false }));
  assert.throws(() => build({ ...item, sources: [] }));
  const first = build(item);
  const second = build({ ...first });
  assert.notEqual(first.id, second.id);
});

test('numeric claims are inserted from named evidence with exact decimal arithmetic', () => {
  assert.throws(() => evidenceText('The creator received $50,000'));
  assert.throws(() => evidenceText('Observed {value} USD'));
  assert.equal(evidenceText('Observed {value} USD', { value: '0.00861334444461384' }), 'Observed 0.00861334444461384 USD');
  assert.equal(sum(['10.000000000000000001', '-10']), '0.000000000000000001');
});

test('uses relationship for base mint and measures liveness from recent flow', () => {
  const fixture = structuredClone(poolResult);
  Object.assign(fixture.data[0].attributes, { base_token: null });
  const row = selectPool(schemas.tokenPools.parse(fixture), mint)!;
  assert.equal(row.attributes.address, pool);
  assert.equal(liveness(row), 'inactive');
  assert.equal(liveness({ ...row, attributes: { ...row.attributes, volume_usd: null } }), 'unknown');
  assert.equal(liveness({ ...row, attributes: { ...row.attributes, volume_usd: { h24: '0.001' } } }), 'active');
});

test('recipient, denomination, amount and source signer constrain transfer attribution', () => {
  const [row] = schemas.transfers.parse({ data: [transfer(0)], meta: { next_cursor: null } }).rows;
  assert.equal(depositCandidates([row, { ...row, id: 'other', to_address: wallets[1] }], creator, window).candidates.length, 1);
  const rpc = { slot: 3, blockTime: Date.parse(row.block_timestamp) / 1000, success: true, signers: [wallets[0]], feePayer: wallets[0],
    transfers: [{ source: wallets[0], destination: creator, asset: row.token_address, amountRaw: '100' }] };
  assert.equal(verifyDeposits(rpc, [row], creator, window).length, 1);
  assert.equal(verifyDeposits({ ...rpc, signers: [creator] }, [row], creator, window).length, 0);
  assert.equal(verifyDeposits({ ...rpc, success: false }, [row], creator, window).length, 0);
  assert.equal(verifyDeposits({ ...rpc, blockTime: null }, [row], creator, window).length, 0);
  assert.equal(verifyDeposits(rpc, [{ ...row, amount_raw: '101' }], creator, window).length, 0);
});
