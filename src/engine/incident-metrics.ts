import type { IncidentMetrics } from '../shared/forensics.ts';
import type { Candle } from '../shared/lifecycle.ts';
import { exact } from './evidence.ts';

type Point = NonNullable<IncidentMetrics['start']>;
const ratio = (from: Point, to: Point) => exact(to.price).div(from.price).minus(1);
const asPercent = (change: ReturnType<typeof exact>) => change.times(100).toDecimalPlaces(12).toFixed();

export function incidentMetrics(candles: readonly Candle[], hasGap: boolean): IncidentMetrics {
  let start: Point | null = null;
  let end: Point | null = null;
  let high: Point | null = null;
  let low: Point | null = null;
  let drawdown: IncidentMetrics['drawdown'] = null;
  let worst: ReturnType<typeof exact> | undefined;
  let partial = hasGap || !candles.length;
  for (const candle of candles) {
    const at = candle.start;
    if (candle.open !== null && !start) start = { at, price: candle.open };
    if (candle.close !== null) end = { at, price: candle.close };
    if (candle.low !== null) {
      const trough = { at, price: candle.low };
      if (!low || exact(trough.price).lt(low.price)) low = trough;
      if (high && exact(high.price).gt(0)) {
        const change = ratio(high, trough);
        if (change.lt(0) && (!worst || change.lt(worst))) {
          worst = change;
          drawdown = { percent: asPercent(change), peak: high, trough };
        }
      }
    }
    if (candle.high !== null && (!high || exact(candle.high).gt(high.price))) high = { at, price: candle.high };
    partial ||= [candle.open, candle.high, candle.low, candle.close].some(price => price === null);
  }
  return { sample: partial ? 'partial' : 'complete', start, end, high, low, drawdown,
    returnPercent: start && end && start.at <= end.at && exact(start.price).gt(0) ? asPercent(ratio(start, end)) : null };
}
