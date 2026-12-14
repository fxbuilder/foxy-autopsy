// Only these authored synthetic frames are deliverable to the browser. No job or user input.
export const watchPolicy = 'P1.1';
export const activityStatus = {
  enabled: false, lastRun: null, freshness: 'No live observations', disclosure: 'Private',
} as const;
export const replayFrames = [
  { status: 'completed', reason: 'baseline', title: 'Baseline established',
    text: 'One filtered page sets the starting point. Already visible removals cannot trigger work.' },
  { status: 'completed', reason: 'unchanged', title: 'No new candidate',
    text: 'The next observation adds no eligible signature. The agent saves its verification budget. Hourly checks can miss activity.' },
  { status: 'missed', reason: 'no-claim', title: 'An hour went unobserved',
    text: 'No worker claimed the slot. The previous observation is stale. A late run cannot reconstruct this gap.' },
  { status: 'skipped', reason: 'foreground', title: 'A visitor takes priority',
    text: 'The worker yields before polling. Visitor requests and their usage never enter these watch statistics.' },
  { status: 'failed', reason: 'observation-failed', title: 'Observation failed',
    text: 'A simulated provider failure leaves the evidence unknown. The charged attempt stays on both ledgers.' },
  { status: 'degraded', reason: 'coverage-gap', title: 'Pagination interrupted coverage',
    text: 'A cursor points to another page. The one-page policy leaves novelty uncertain, so no verification starts.' },
  { status: 'degraded', reason: 'continuity-gap', title: 'Baseline restored',
    text: 'A complete page after a gap establishes a fresh baseline. Nothing from the missing interval triggers a report.' },
  { status: 'completed', reason: 'deep-complete', title: 'Deep investigation triggered',
    text: 'A new removal cleared both checks. The agent verified the LP burn and both vault transfers, then ran Deep on the same pool.' },
  { status: 'skipped', reason: 'cooldown', title: 'Cooldown protected the budget',
    text: 'The investigation claim survives a restart. A 24-hour cooldown and one-run limit prevent a duplicate investigation.' },
] as const;
export const replayBudget = { coingecko: 12, solana_rpc: 3 } as const;
export const watchLimits = { coingecko: 60, solana_rpc: 36 } as const;
