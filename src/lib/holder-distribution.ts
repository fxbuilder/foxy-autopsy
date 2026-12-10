import Decimal from 'decimal.js';
import type { HolderIntelligence } from '../shared/contract.ts';

export type HolderBucketKey = 'top_10' | '11_20' | '21_40' | 'rest';

export type HolderBucketVisual = {
  key: HolderBucketKey;
  label: string;
  shortLabel: string;
  color: string;
  rawValue: string | null;
  numericPercent: number | null;
  barWidthPercent: number;
};

export type HolderDistributionVisual = {
  buckets: HolderBucketVisual[];
  knownSum: string | null;
  unreportedPercent: string | null;
  unreportedBarWidthPercent: number;
  hasMissingBuckets: boolean;
  isIncomplete: boolean;
  exceedsHundred: boolean;
  reportedTotal: string | null;
};

const BUCKET_META: readonly { key: HolderBucketKey; label: string; shortLabel: string; color: string }[] = [
  { key: 'top_10', label: 'Top 10 supply share', shortLabel: 'Top 10', color: '#8b5cf6' },
  { key: '11_20', label: 'Ranks 11–20 supply share', shortLabel: '11–20', color: '#22d3ee' },
  { key: '21_40', label: 'Ranks 21–40 supply share', shortLabel: '21–40', color: '#34d399' },
  { key: 'rest', label: 'Remaining supply share', shortLabel: 'Rest', color: '#64748b' },
];

function parseNonNegativeDecimal(value: string | null): Decimal | null {
  if (value === null) return null;
  try {
    const dec = new Decimal(value.trim());
    if (!dec.isFinite() || dec.lt(0)) return null;
    return dec;
  } catch {
    return null;
  }
}

/**
 * Builds an accessible holder distribution visualization model from provider data.
 * Never normalizes incomplete or partially-null buckets to a fabricated 100%.
 */
export function buildHolderDistributionVisual(
  snapshot: NonNullable<HolderIntelligence['snapshot']>,
): HolderDistributionVisual {
  let knownSumDec = new Decimal(0);
  let knownCount = 0;

  const parsed = BUCKET_META.map(meta => {
    const rawValue = snapshot.distribution[meta.key];
    const dec = parseNonNegativeDecimal(rawValue);
    if (dec !== null) {
      knownSumDec = knownSumDec.plus(dec);
      knownCount++;
    }
    return { ...meta, rawValue, dec };
  });

  const hasMissingBuckets = knownCount < BUCKET_META.length;
  const exceedsHundred = knownSumDec.gt(100);
  // Keep 100% of total supply as the denominator whenever known buckets sum <= 100%,
  // so missing/incomplete buckets are NEVER stretched to fill 100%.
  const visualDenominator = exceedsHundred ? knownSumDec : new Decimal(100);

  const buckets: HolderBucketVisual[] = parsed.map(item => ({
    key: item.key,
    label: item.label,
    shortLabel: item.shortLabel,
    color: item.color,
    rawValue: item.rawValue,
    numericPercent: item.dec !== null ? item.dec.toNumber() : null,
    barWidthPercent:
      item.dec !== null && visualDenominator.gt(0)
        ? Number(item.dec.div(visualDenominator).mul(100).toDecimalPlaces(4).toString())
        : 0,
  }));

  const unreportedDec = exceedsHundred ? new Decimal(0) : Decimal.max(0, new Decimal(100).minus(knownSumDec));
  const isIncomplete = hasMissingBuckets || unreportedDec.gt(0);

  return {
    buckets,
    knownSum: knownCount > 0 ? knownSumDec.toDecimalPlaces(4).toString() : null,
    unreportedPercent: unreportedDec.gt(0) ? unreportedDec.toDecimalPlaces(4).toString() : null,
    unreportedBarWidthPercent: unreportedDec.gt(0) ? unreportedDec.toDecimalPlaces(4).toNumber() : 0,
    hasMissingBuckets,
    isIncomplete,
    exceedsHundred,
    reportedTotal: snapshot.reportedTotal,
  };
}
