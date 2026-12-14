import Link from 'next/link';
import { ArrowLeft, ArrowRight, ChevronDown, GitMerge, ShieldAlert, ShieldCheck } from 'lucide-react';
import { profiles, toolRegistry } from '../../src/engine/scheduler.ts';
import { dataAttribution } from '../../src/shared/contract.ts';
import type { ProfileId } from '../../src/shared/profiles.ts';

export const metadata = {
  title: 'Methodology — FOXY AUTOPSY',
  description:
    'Evidence standards, deterministic investigation workflow, profile budgets, hypothesis scoping, and data governance for FOXY AUTOPSY.',
};

const PROFILE_ORDER: readonly ProfileId[] = ['quick', 'standard', 'deep'];
const TOTAL_REGISTRY_TOOLS = Object.keys(toolRegistry).length;
const INVESTIGATION_PLANNER_TOOLS = TOTAL_REGISTRY_TOOLS - 1; // excludes on-demand pool_ohlcv

export default function MethodologyPage() {
  return (
    <div className="methodology-shell">
      {/* Editorial Hero */}
      <section className="methodology-hero" aria-labelledby="methodology-heading">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <span className="badge badge-violet mono">V2.1 Runtime · Quick / Standard / Deep</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Forensic Evidence Standard &amp; Deterministic Runtime Governance
          </span>
        </div>

        <h1 id="methodology-heading" className="methodology-title">
          How FOXY AUTOPSY Verifies Evidence
        </h1>

        <p style={{ margin: 0, fontSize: '1rem', lineHeight: 1.65, color: 'var(--text-secondary)', maxWidth: '66ch' }}>
          FOXY AUTOPSY is a deterministic, evidence-driven Solana investigation engine. No language model invents
          claims, addresses, signatures, or risk scores. Every numeric value and graph link is backed by a
          run-qualified evidence item with an explicit scope and coverage rating.
        </p>

        <div>
          <Link href="/" className="btn btn-primary btn-sm">
            <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
            Return to Investigation Terminal
          </Link>
        </div>
      </section>

      {/* Visual Deterministic Pipeline Diagram */}
      <section aria-labelledby="workflow-heading" style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h2 id="workflow-heading" className="band-title" style={{ fontSize: '1.35rem' }}>
              Deterministic Investigation Workflow &amp; Profile Limits
            </h2>
            <p className="band-subtitle" style={{ marginTop: '0.3rem' }}>
              Closed {TOTAL_REGISTRY_TOOLS}-tool registry ({INVESTIGATION_PLANNER_TOOLS} investigation planner tools plus
              1 on-demand <code className="mono">pool_ohlcv</code> lifecycle tool). Executed steps, provider request
              caps, wall-clock timeouts, and provider-lane concurrency are governed per selected profile.
            </p>
          </div>
          <span className="badge badge-neutral">
            {TOTAL_REGISTRY_TOOLS} Registered Tools ({INVESTIGATION_PLANNER_TOOLS} Planner + 1 Lifecycle)
          </span>
        </div>

        <div className="pipeline-diagram" role="region" aria-label="Four-stage deterministic investigation pipeline">
          <div className="pipeline-stage">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="badge badge-violet mono">Stage 1</span>
              <ArrowRight size={14} color="var(--violet-highlight)" aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>Mint, Controls &amp; Pool Anchor</strong>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Resolves <code className="mono">token_metadata</code> and <code className="mono">indexed_pools</code>.
              Quick and Deep profiles also run <code className="mono">mint_verification</code> on finalized Solana RPC
              in parallel with CoinGecko lookups.
            </p>
          </div>

          <div className="pipeline-stage">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="badge badge-violet mono">Stage 2</span>
              <ArrowRight size={14} color="var(--violet-highlight)" aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>PnL-Guided Branching</strong>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              In Standard and Deep profiles, if resolved creator mint PnL exceeds USD 0.02, inspects{' '}
              <code className="mono">launch_tape</code> first; otherwise prioritizes{' '}
              <code className="mono">creator_deposits</code>. Quick skips creator PnL and deposits.
            </p>
          </div>

          <div className="pipeline-stage">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="badge badge-observed mono">Stage 3</span>
              <ArrowRight size={14} color="var(--sem-observed-bright)" aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>Independent RPC Proof</strong>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <code className="mono">transaction_verification</code> fetches finalized Solana transactions to
              independently prove signers, transfer direction, and exact base-unit amounts before any capital flow or
              deposit edge is emitted. In Deep, <code className="mono">withdrawal_verification</code> can check one eligible
              direct PumpSwap removal against its LP burn and both executed vault transfers.
            </p>
          </div>

          <div className="pipeline-stage">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="badge badge-found mono">Stage 4</span>
              <ShieldCheck size={15} color="var(--sem-verified-bright)" aria-hidden="true" />
            </div>
            <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>Intersection, Liquidity &amp; Verdict</strong>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Cross-checks <code className="mono">ranked_traders</code> and <code className="mono">liquidity_events</code>{' '}
              in deterministic registry rank order before emitting scoped verdicts and explicit unresolved objectives.
            </p>
          </div>
        </div>

        {/* Authoritative Profile Comparison Table (derived directly from runtime profiles) */}
        <div className="panel" aria-labelledby="profiles-heading">
          <div className="panel-header">
            <div>
              <h3 id="profiles-heading" className="panel-title">
                Integrated Investigation Profiles (Runtime Budgets &amp; Tool Scope)
              </h3>
              <div className="panel-subtitle">
                Executed steps never exceed the active profile’s step limit; registry size ({TOTAL_REGISTRY_TOOLS}) is
                distinct from per-run executed steps.
              </div>
            </div>
          </div>
          <div className="panel-body">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Profile</th>
                    <th>Enabled Tools</th>
                    <th>Max Executed Steps</th>
                    <th>CoinGecko Cap</th>
                    <th>Solana RPC Cap</th>
                    <th>Deadline</th>
                    <th>Max Lanes</th>
                    <th>Scope Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {PROFILE_ORDER.map(id => {
                    const spec = profiles[id];
                    return (
                      <tr key={id}>
                        <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                          {id[0].toUpperCase() + id.slice(1)}
                          {id === 'standard' && (
                            <span className="badge badge-neutral" style={{ marginLeft: '0.45rem' }}>
                              Default
                            </span>
                          )}
                        </td>
                        <td className="mono tabular">{spec.tools.length} tools</td>
                        <td className="mono tabular">{spec.stepLimit} steps</td>
                        <td className="mono tabular">{spec.caps.coingecko} attempts</td>
                        <td className="mono tabular">{spec.caps.solana_rpc} attempts</td>
                        <td className="mono tabular">{Math.round(spec.caps.durationMs / 1000)}s</td>
                        <td className="mono tabular">
                          {spec.maxConcurrency} {spec.maxConcurrency === 1 ? 'sequential' : 'concurrent'}
                        </td>
                        <td>{spec.summary}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Split: Fact Statuses vs Coverage Spectrum */}
      <section className="editorial-split" aria-label="Evidence statuses and coverage taxonomy">
        <div>
          <h2 className="band-title" style={{ fontSize: '1.3rem', marginBottom: '0.35rem' }}>
            Fact Statuses
          </h2>
          <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            Missing evidence is never conflated with a clean negative finding.
          </p>

          <div className="editorial-list-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
              <span className="badge badge-found">FOUND</span>
              <strong style={{ color: 'var(--text-primary)', fontSize: '0.9rem' }}>Positive Observation</strong>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              Evidence supports the stated fact within its declared scope. A positive observation can still carry{' '}
              <code className="mono">Partial</code> coverage when pagination is sampled.
            </p>
          </div>

          <div className="editorial-list-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
              <span className="badge badge-neutral">ABSENT</span>
              <strong style={{ color: 'var(--text-primary)', fontSize: '0.9rem' }}>Scoped Negative</strong>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              A complete, non-conflicting query (<code className="mono">Sufficient</code> coverage and{' '}
              <code className="mono">scopeComplete: true</code>) returned zero matches. Failed or truncated calls never
              produce <code className="mono">ABSENT</code>.
            </p>
          </div>

          <div className="editorial-list-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
              <span className="badge badge-unknown">UNKNOWN</span>
              <strong style={{ color: 'var(--text-primary)', fontSize: '0.9rem' }}>Insufficient Proof</strong>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              Provider data was missing, unsupported, rate-limited, or failed independent RPC verification. Missing
              numerals stay <code className="mono">Unknown</code> and are never coerced to zero.
            </p>
          </div>
        </div>

        <div>
          <h2 className="band-title" style={{ fontSize: '1.3rem', marginBottom: '0.35rem' }}>
            Coverage Levels
          </h2>
          <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            Every evidence item reports how completely its declared slice was inspected.
          </p>

          <div className="editorial-list-row">
            <div style={{ marginBottom: '0.3rem' }}>
              <span className="badge badge-sufficient">Sufficient</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              Declared scope was completely retrieved with zero conflicting duplicate row identities.
            </p>
          </div>

          <div className="editorial-list-row">
            <div style={{ marginBottom: '0.3rem' }}>
              <span className="badge badge-partial">Partial</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              Coverage was sampled, stopped at a pagination or RPC budget ceiling, or lacked nullable fields.
            </p>
          </div>

          <div className="editorial-list-row">
            <div style={{ marginBottom: '0.3rem' }}>
              <span className="badge badge-unsupported">Unsupported</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              The upstream provider or entitlement does not track or permit the requested dataset (HTTP 403/404 or
              unsupported pool feed).
            </p>
          </div>

          <div className="editorial-list-row">
            <div style={{ marginBottom: '0.3rem' }}>
              <span className="badge badge-failed">Failed</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.58 }}>
              Request timed out, errored at transport, or failed strict Zod schema validation.
            </p>
          </div>
        </div>
      </section>

      {/* Visual Non-Ownership & Separation Callout */}
      <section
        aria-labelledby="boundaries-heading"
        style={{
          padding: '1.5rem',
          borderRadius: 'var(--radius-sm)',
          background: 'linear-gradient(135deg, rgba(42, 17, 75, 0.55), rgba(16, 11, 29, 0.92))',
          border: '1px solid var(--hairline-violet)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <ShieldAlert size={18} color="var(--violet-bright)" aria-hidden="true" />
          <h2 id="boundaries-heading" className="panel-title" style={{ fontSize: '1.05rem' }}>
            Why FOXY AUTOPSY Never Claims Wallet Ownership or Fraudulent Intent
          </h2>
        </div>
        <div className="three-col-grid" style={{ background: 'rgba(9, 6, 17, 0.55)' }}>
          <div className="hypothesis-column">
            <strong style={{ color: 'var(--text-primary)', fontSize: '0.86rem' }}>
              Co-Signing Is Transaction-Level
            </strong>
            <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <code className="mono">cosigned_with_creator</code> proves two public keys both signed a finalized
              transaction containing a verified payment. It never establishes off-chain custody or common identity.
            </p>
          </div>
          <div className="hypothesis-column">
            <strong style={{ color: 'var(--text-primary)', fontSize: '0.86rem' }}>
              Same-Slot Timing Is Non-Ownership
            </strong>
            <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <code className="mono">same_slot_as</code> records only that two distinct deposit transactions landed in the
              same Solana slot. Timing or rank alone never implies shared control.
            </p>
          </div>
          <div className="hypothesis-column">
            <strong style={{ color: 'var(--text-primary)', fontSize: '0.86rem' }}>
              PnL &amp; Cash Flow Stay Separate
            </strong>
            <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Provider mint PnL carries an unspecified time range and stays strictly separate from pool-scoped net
              trading cash flow (observed sells minus buys, excluding fees and cost basis).
            </p>
          </div>
        </div>
      </section>

      {/* Collapsible Technical Specifications */}
      <section aria-labelledby="specs-heading" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h2 id="specs-heading" className="band-title" style={{ fontSize: '1.25rem', marginBottom: '0.25rem' }}>
          Technical Reference &amp; Hypothesis Conditions
        </h2>

        <details className="tech-details" open>
          <summary>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <GitMerge size={15} color="var(--violet-highlight)" aria-hidden="true" />
              Hypothesis Definitions (H1, H2, H3, H4)
            </span>
            <ChevronDown size={16} color="var(--text-muted)" aria-hidden="true" />
          </summary>
          <div className="tech-details-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>H1 · Active Freeze Authority Flag:</strong> Inspects
              CoinGecko’s current <code className="mono">freeze_authority</code> attribute. Current mint and freeze authority
              flags appear as provider-reported findings. Past issuance, account freezes, and changes to authority need separate evidence.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>H2 · Indexed Liquidity Removal:</strong> Checks the
              indexed pool liquidity removal feed in the declared observation window. Removals alone leave creator attribution unresolved.
              An explicit network or DEX coverage denial applies to the queried pool and leaves removal activity unknown.
              Deep selects the earliest eligible unambiguous PumpSwap removal. It matches the pool, signer, time, slot,
              mints and exact raw amounts, even if the feed lists the mints in reverse order. Each fraction describes
              one vault immediately before the withdrawal. A missing recipient balance requires a proven account lifecycle.
              Closing wrapped SOL does not establish net SOL proceeds. Unsupported transactions and nonzero quote
              transfer fees leave the operation unverified.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>H3 · Verified Deposit &amp; PnL Co-Occurrence:</strong>{' '}
              Returns <code className="mono">pattern_observed</code> only when at least 3 distinct verified senders, at
              least 1 multi-signer creator deposit transaction, and positive exact-decimal realized PnL among matched
              ranked wallets all co-occur.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>H4 · No Defined Pattern Observed:</strong> Requires verified token identity,
              a dated pool, adequate creator-deposit evidence, and scoped <code className="mono">not_observed</code> on every included check.
              An explicitly unsupported or inapplicable check is disclosed separately. Failed or unconfirmed coverage remains unresolved.
              A scoped conclusion can appear in a partial report.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>Progressive findings:</strong> Supported observations carry source citations as soon as
              their evidence arrives. The provisional view updates as checks complete. The final report replaces that view and separates individual findings from the overall conclusion.
            </div>
          </div>
        </details>

        <details className="tech-details">
          <summary>
            <span>Runtime Budgets, Security Controls &amp; Synthetic Data Policy</span>
            <ChevronDown size={16} color="var(--text-muted)" aria-hidden="true" />
          </summary>
          <div className="tech-details-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <p style={{ margin: 0 }}>
              Every investigation halts cleanly at the selected profile’s step ceiling (Quick: {profiles.quick.stepLimit}{' '}
              steps / {Math.round(profiles.quick.caps.durationMs / 1000)}s; Standard: {profiles.standard.stepLimit} steps
              / {Math.round(profiles.standard.caps.durationMs / 1000)}s; Deep: {profiles.deep.stepLimit} steps /{' '}
              {Math.round(profiles.deep.caps.durationMs / 1000)}s), provider attempt caps, or when remaining objectives
              are blocked by prerequisites or provider unavailability.
            </p>
            <p style={{ margin: 0 }}>
              API credentials remain strictly server-side with fixed HTTPS origins and validated base58 inputs. No raw
              provider exports, persistent historical replays, or third-party inference transmissions are enabled.
            </p>
            <p style={{ margin: 0 }}>
              Interactive demonstration cases on the landing page use invented synthetic data clearly labeled{' '}
              <code className="mono">Synthetic Data</code> and never perform network calls.
            </p>
          </div>
        </details>
      </section>

      {/* Data Attribution */}
      <section
        aria-labelledby="attribution-heading"
        style={{
          borderTop: '1px solid var(--hairline)',
          paddingTop: '1.5rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
          fontSize: '0.88rem',
          color: 'var(--text-secondary)',
        }}
      >
        <h2 id="attribution-heading" className="band-title" style={{ fontSize: '1.2rem' }}>
          Data Attribution
        </h2>
        <p style={{ margin: 0 }}>
          Market, indexed pool, wallet transfer candidate, and ranked trader data:{' '}
          <a href={dataAttribution.href} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>
            {dataAttribution.label}
          </a>
          .
        </p>
        <p style={{ margin: 0 }}>
          Finalized transaction and parsed instruction verification:{' '}
          <a
            href="https://solana.com/developers/docs/rpc/http/gettransaction"
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontWeight: 600 }}
          >
            Solana JSON-RPC (getTransaction)
          </a>
          .
        </p>
      </section>
    </div>
  );
}
