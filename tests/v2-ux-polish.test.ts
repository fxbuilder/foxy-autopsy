import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateReport } from '../src/engine/evidence.ts';
import { buildExecutiveSummary } from '../src/lib/executive-summary.ts';
import { stopReasonLabel, solscanTxUrl } from '../src/lib/format.ts';
import { buildHolderDistributionVisual } from '../src/lib/holder-distribution.ts';
import { resolveIncidentTarget } from '../src/lib/incident-navigation.ts';
import { DEFAULT_LIFECYCLE_QUERY } from '../src/lib/lifecycle-client.ts';
import { SYNTHETIC_CASES, SYNTHETIC_V2_DEEP_CASE } from '../src/lib/synthetic-cases.ts';
import { buildSyntheticLifecycle } from '../src/lib/synthetic-lifecycle.ts';
import { dataAttribution, onchainAttributionLabel } from '../src/shared/contract.ts';
import { isExampleIdentifier } from '../src/shared/example-identifiers.ts';

test('CoinGecko attribution wording and link match agreed contract everywhere', () => {
  assert.equal(dataAttribution.label, 'Data provided by CoinGecko');
  assert.equal(dataAttribution.href, 'https://www.coingecko.com/en/api');
  assert.equal(onchainAttributionLabel, 'Data provided by CoinGecko');
});

test('profile-aware stopReasonLabel reflects Quick, Standard, and Deep ceilings', () => {
  assert.match(stopReasonLabel('step_budget', 'quick'), /5 steps max/);
  assert.match(stopReasonLabel('step_budget', 'standard'), /8 steps max/);
  assert.match(stopReasonLabel('step_budget', 'deep'), /10 steps max/);
  assert.match(stopReasonLabel('deadline', 'quick'), /30s/);
  assert.match(stopReasonLabel('deadline', 'deep'), /45s/);
});

test('executive summary separates assets, handles missing/partial data honestly, and never fabricates drawdown without authorized lifecycle', () => {
  const deepReport = SYNTHETIC_V2_DEEP_CASE.report;

  // Without loaded lifecycle: drawdown MUST stay unavailable (never auto-fetched or fabricated)
  const withoutLifecycle = buildExecutiveSummary(deepReport, true, null);
  assert.equal(withoutLifecycle.capital.status, 'verified');
  assert.equal(withoutLifecycle.capital.assets.length, 2);
  assert.equal(withoutLifecycle.capital.assets[0].totalInflowFormatted, '23.5 SOL');
  assert.equal(withoutLifecycle.capital.assets[1].totalInflowFormatted, '2500 tokens');
  assert.equal(withoutLifecycle.holders.top10Percent, '38.6');
  assert.equal(withoutLifecycle.liquidity.status, 'observed');
  assert.equal(withoutLifecycle.liquidity.removalCount, 2);
  assert.equal(withoutLifecycle.liquidity.volumeUsd, null);
  assert.equal(withoutLifecycle.lifecycleDrawdown.available, false);
  assert.equal(withoutLifecycle.lifecycleDrawdown.drawdown, null);
  assert.ok(withoutLifecycle.topFindings.length > 0);
  for (const card of withoutLifecycle.topFindings) {
    assert.ok(card.observed.length > 0);
    assert.ok(card.whyItMatters.length > 0);
    assert.ok(card.verificationNote.length > 0);
    assert.ok(card.finding.evidenceIds.length > 0);
  }

  // With authorized lifecycle already loaded: drawdown is exposed cleanly
  const loaded = buildSyntheticLifecycle(deepReport, DEFAULT_LIFECYCLE_QUERY);
  const withLifecycle = buildExecutiveSummary(deepReport, true, loaded);
  assert.equal(withLifecycle.lifecycleDrawdown.available, true);
  assert.ok(withLifecycle.lifecycleDrawdown.drawdown !== null);

  // Expired / mismatched lifecycle must NOT populate executive summary drawdown
  const expired = { ...loaded, state: 'restart_required' as const, candles: [] };
  assert.equal(buildExecutiveSummary(deepReport, true, expired).lifecycleDrawdown.available, false);
  const wrongReport = { ...loaded, reportId: 'other-report-id' };
  assert.equal(buildExecutiveSummary(deepReport, true, wrongReport).lifecycleDrawdown.available, false);

  // Partial & Unavailable cases never fabricate zero for missing metrics
  const partialSummary = buildExecutiveSummary(SYNTHETIC_CASES[2].report, true, null);
  assert.equal(partialSummary.liquidity.status, 'unsupported');
  assert.equal(partialSummary.liquidity.removalCount, null);
  assert.equal(partialSummary.holders.top10Percent, null);

  const unavailableSummary = buildExecutiveSummary(SYNTHETIC_CASES[3].report, true, null);
  assert.equal(unavailableSummary.capital.status, 'unavailable');
  assert.equal(unavailableSummary.holders.top10Percent, null);
  assert.equal(unavailableSummary.liquidity.status, 'unknown');
  assert.equal(unavailableSummary.topFindings.length, 0);
});

test('V2 Deep synthetic demonstration includes validated typed liquidity event records and incident navigation', () => {
  const report = validateReport(SYNTHETIC_V2_DEEP_CASE.report);
  assert.ok(report.liquidity, 'V2 Deep synthetic case should expose typed Report.liquidity');
  assert.equal(report.liquidity.events.length, 2);
  assert.equal(report.liquidity.observedRemovalVolumeUsd, null);
  assert.equal(report.liquidity.events[0].volumeUsd, '2398.75');
  assert.equal(report.liquidity.events[1].volumeUsd, null);
  for (const event of report.liquidity.events) {
    assert.equal(event.verification, 'provider_reported');
    assert.equal(event.dexOperationVerification, 'unverified');
    assert.equal(isExampleIdentifier(event.signature), true);
    assert.equal(solscanTxUrl(event.signature), null);
  }
  const removalMarker = report.timeline.find(item => item.kind === 'observed_liquidity_removal');
  assert.ok(removalMarker?.reference);
  assert.deepEqual(resolveIncidentTarget(report, removalMarker.reference), {
    tab: 'liquidity',
    id: 'synth-v2-remove-1',
    anchor: 'liquidity-event-synth-v2-remove-1',
  });
});

test('holder distribution visual keeps explicit total-supply denominator and never normalizes incomplete or nullable buckets to 100%', () => {
  const complete = buildHolderDistributionVisual({
    count: 1420,
    updatedAt: '2026-05-15T00:00:00.000Z',
    distribution: { top_10: '38.6', '11_20': '14.2', '21_40': '11.4', rest: '35.8' },
    reportedTotal: '100',
    evidenceIds: ['ev:1'],
  });
  assert.equal(complete.hasMissingBuckets, false);
  assert.equal(complete.isIncomplete, false);
  assert.equal(complete.unreportedPercent, null);
  assert.equal(complete.buckets[0].barWidthPercent, 38.6);

  // Nullable / incomplete distribution MUST NOT normalize top_10 (35.5%) up to 100%
  const partial = buildHolderDistributionVisual({
    count: 250,
    updatedAt: null,
    distribution: { top_10: '35.5', '11_20': '12.5', '21_40': null, rest: null },
    reportedTotal: '48',
    evidenceIds: ['ev:2'],
  });
  assert.equal(partial.hasMissingBuckets, true);
  assert.equal(partial.isIncomplete, true);
  assert.equal(partial.knownSum, '48');
  assert.equal(partial.unreportedPercent, '52');
  assert.equal(partial.unreportedBarWidthPercent, 52);
  assert.equal(partial.buckets[0].barWidthPercent, 35.5);
  assert.equal(partial.buckets[2].rawValue, null);
  assert.equal(partial.buckets[2].barWidthPercent, 0);

  // All-null distribution remains 100% unreported
  const allNull = buildHolderDistributionVisual({
    count: null,
    updatedAt: null,
    distribution: { top_10: null, '11_20': null, '21_40': null, rest: null },
    reportedTotal: null,
    evidenceIds: ['ev:3'],
  });
  assert.equal(allNull.hasMissingBuckets, true);
  assert.equal(allNull.knownSum, null);
  assert.equal(allNull.unreportedPercent, '100');
  assert.equal(allNull.unreportedBarWidthPercent, 100);
});
