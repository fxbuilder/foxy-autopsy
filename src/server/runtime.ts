import { createAdmission } from './admission.ts';
import { createInvestigationService } from './service.ts';

// One service and one admission controller per process so the investigation and lifecycle routes share
// run coalescing, concurrency leases and rate limits even when the framework bundles routes separately.
const key = Symbol.for('foxy.runtime');
type Runtime = { service: ReturnType<typeof createInvestigationService>; admit: ReturnType<typeof createAdmission> };
export function runtime(): Runtime {
  const store = globalThis as unknown as Record<symbol, Runtime | undefined>;
  return store[key] ??= { service: createInvestigationService(), admit: createAdmission({ now: Date.now }) };
}
