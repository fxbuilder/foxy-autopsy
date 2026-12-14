import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  Layers,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { HealthStatusBadge } from '../../src/components/HealthStatusBadge.tsx';
import { dataAttribution } from '../../src/shared/contract.ts';

export const metadata = {
  title: 'Judge Portal — FOXY AUTOPSY',
  description:
    'Compact evaluation guide mapping FOXY AUTOPSY capabilities, CoinGecko endpoints, independent Solana verification, reproducibility, and synthetic demonstrations.',
};

const COINGECKO_ENDPOINTS = [
  {
    endpoint: '/onchain/networks/solana/tokens/{address}/info',
    purpose: 'Token identity, provider creator attribution, current mint/freeze authority flags, holder snapshot, and launchpad migration status.',
    tool: 'token_metadata',
  },
  {
    endpoint: '/onchain/networks/solana/tokens/{address}/pools',
    purpose: 'Selects the verified migration destination or earliest dated base-mint pool to anchor the bounded UTC observation window.',
    tool: 'indexed_pools',
  },
  {
    endpoint: '/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}',
    purpose: 'Serves exact-decimal candlesticks and provider volume on demand via POST /api/lifecycle using the existing authorized report reference.',
    tool: 'pool_ohlcv',
  },
  {
    endpoint: '/onchain/networks/solana/pools/{pool}/trades/range',
    purpose: 'Reconstructs launch-window buy/sell fills, observed mint-side drawdown, early buyer roles, and pool-scoped net trading cash flow.',
    tool: 'launch_tape',
  },
  {
    endpoint: '/onchain/wallets/{wallet}/pnl',
    purpose: 'Retrieves mint-specific realized and unrealized provider PnL to guide adaptive branching between trading tape and deposit checks.',
    tool: 'creator_pnl',
  },
  {
    endpoint: '/onchain/networks/solana/wallets/{wallet}/transfers',
    purpose: 'Identifies inbound transfer candidates to the attributed creator on the pool UTC day before independent RPC proof.',
    tool: 'creator_deposits',
  },
  {
    endpoint: '/onchain/networks/solana/tokens/{address}/top_traders',
    purpose: 'Cross-references independently verified deposit senders against the returned ranked-trader slice without conflating PnL with cash flow.',
    tool: 'ranked_traders',
  },
  {
    endpoint: '/onchain/networks/solana/pools/{pool}/liquidity_events',
    purpose: 'Inspects the provider-indexed pool liquidity feed for removals while keeping unsupported feeds explicitly UNKNOWN.',
    tool: 'liquidity_events',
  },
] as const;

const DEMO_ENTRIES = [
  {
    id: 'synth-pumpswap',
    title: 'PumpSwap Withdrawal Proof',
    highlights: 'Follow a synthetic indexed removal into a finalized LP burn, two vault transfers and exact pre/post balances. Inspect its citations in Liquidity.',
    stream: true,
  },
  {
    id: 'synth-v2-deep-t2022',
    title: 'V2 Deep Token-2022 & Multi-Asset Flow (T22V2)',
    highlights: 'Token-2022 PermanentDelegate & TransferFeeConfig, CoinGecko vs RPC authority contradiction, positive liquidity removals, SOL + SPL Sankey flow, and concurrent two-lane streaming.',
    stream: true,
  },
  {
    id: 'synth-dense-network',
    title: 'Dense 61-Wallet Network Stress Test (STRESS61)',
    highlights: '61 wallets, 198 edges with parallel edge aggregation, role filters, holder concentration overlap, and unsupported liquidity feed warning.',
    stream: false,
  },
  {
    id: 'synth-partial-budget',
    title: 'Partial Coverage & Rate-Limit Budget Stop (PARTL)',
    highlights: 'Demonstrates honest Partial state, unsupported DEX liquidity coverage (never labelled safe), and incomplete RPC verification.',
    stream: false,
  },
  {
    id: 'synth-h4-negative',
    title: 'Scoped Negative Conclusion (CLEAR)',
    highlights: 'Exhausted scopes yielding ABSENT vs UNKNOWN distinction and H4_none_matched without overclaiming global safety.',
    stream: false,
  },
] as const;

export default function JudgesPage() {
  return (
    <div className="judges-shell">
      {/* Compact Header */}
      <section className="judges-hero" aria-labelledby="judges-heading">
        <div className="product-actions" style={{ justifyContent: 'space-between' }}>
          <div className="product-actions">
            <span className="badge badge-violet mono">FOXY AUTOPSY V2.1 · Evaluation Guide</span>
            <HealthStatusBadge />
          </div>
          <a
            href={dataAttribution.href}
            target="_blank"
            rel="noopener noreferrer"
            className="attribution-link"
          >
            <span>{dataAttribution.label}</span>
            <ArrowUpRight size={12} strokeWidth={1.8} aria-hidden="true" />
          </a>
        </div>

        <p className="product-note">
          The health probe checks the application route and, in production, ingress configuration and quota storage.
          A healthy route alone cannot confirm upstream authorization, remaining quota or provider connectivity.
        </p>

        <h1 id="judges-heading" className="judges-title">
          Judge Portal &amp; Verification Map
        </h1>

        <p className="judges-lead">
          FOXY AUTOPSY is a deterministic, evidence-driven Solana forensic intelligence terminal. Every finding links to
          source provenance, keeps verification source separate from feed coverage, avoids numerical risk scores, and
          can be evaluated immediately offline using synthetic demonstrations when live provider access is unavailable.
        </p>

        <div className="product-actions">
          <Link href="/?demo=synth-v2-deep-t2022&mode=stream" className="btn btn-primary btn-sm">
            <Play size={14} aria-hidden="true" />
            Step 1: Replay V2 Deep Stream
          </Link>
          <Link href="/?demo=synth-v2-deep-t2022&mode=instant" className="btn btn-sm">
            <FileText size={14} aria-hidden="true" />
            Open V2 Deep Report Instantly
          </Link>
          <Link href="/?demo=synth-dense-network&mode=instant" className="btn btn-sm">
            Inspect STRESS61 Graph
          </Link>
          <Link href="/activity" className="btn btn-sm">
            Replay Agent Activity
          </Link>
          <Link href="/" className="btn btn-sm btn-ghost">
            Open Live Terminal
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Recommended Demonstration Sequence (Immediately Apparent at Top) */}
      <section className="panel" aria-labelledby="judges-sequence-heading">
        <div className="panel-header">
          <div>
            <h2 id="judges-sequence-heading" className="panel-title">
              <Play size={15} color="var(--sem-observed-bright)" aria-hidden="true" />
              <span>Recommended 4-Step Evaluation Sequence (Offline Synthetic · Zero Spend)</span>
            </h2>
            <div className="panel-subtitle">
              Follow these four steps to verify concurrent agent streaming, independent RPC proof, lifecycle markers,
              and dense graph readability
            </div>
          </div>
          <span className="badge badge-synthetic">Synthetic Demo Path</span>
        </div>
        <div className="panel-body">
          <ol className="judges-sequence-grid">
            <li className="judges-sequence-card">
              <div className="judges-step-num mono">01</div>
              <strong>Replay Concurrent V2 Deep Stream</strong>
              <p>
                Watch two provider lanes (CoinGecko + Solana RPC) execute concurrently and deliver provisional findings
                before final assembly.
              </p>
              <Link href="/?demo=synth-v2-deep-t2022&mode=stream" className="btn btn-sm btn-primary">
                <Play size={12} aria-hidden="true" />
                Start Step 1
              </Link>
            </li>
            <li className="judges-sequence-card">
              <div className="judges-step-num mono">02</div>
              <strong>Review Executive Summary &amp; Token Controls</strong>
              <p>
                Inspect separated asset inflows, CoinGecko vs finalized RPC authority conflicts, Token-2022
                capabilities, and click any citation to open the Evidence Inspector.
              </p>
              <Link href="/?demo=synth-v2-deep-t2022&mode=instant" className="btn btn-sm">
                <FileText size={12} aria-hidden="true" />
                Open V2 Deep Report
              </Link>
            </li>
            <li className="judges-sequence-card">
              <div className="judges-step-num mono">03</div>
              <strong>Inspect Lifecycle, Capital &amp; Liquidity</strong>
              <p>
                Verify full-precision candles, non-interpolated missing intervals, marker-to-event navigation, single-asset
                SOL vs SPL Sankey isolation, and typed liquidity removal records.
              </p>
              <Link href="/?demo=synth-v2-deep-t2022&mode=instant" className="btn btn-sm">
                Explore Workspaces
              </Link>
            </li>
            <li className="judges-sequence-card">
              <div className="judges-step-num mono">04</div>
              <strong>Stress-Test Dense Graph &amp; Coverage Gaps</strong>
              <p>
                Open STRESS61 (61 wallets / 198 edges) to test Verified-Deposits focus, full relationship reveal,
                fullscreen search, and explicit Partial/Unsupported coverage warnings.
              </p>
              <Link href="/?demo=synth-dense-network&mode=instant" className="btn btn-sm">
                Open STRESS61
              </Link>
            </li>
          </ol>
        </div>
      </section>

      {/* The Problem & Governance Summary */}
      <section className="panel" aria-label="Problem statement">
        <div className="panel-header">
          <h2 className="panel-title">
            <ShieldCheck size={15} color="var(--violet-highlight)" aria-hidden="true" />
            <span>The Problem FOXY Solves</span>
          </h2>
        </div>
        <div className="panel-body product-stack">
          <p className="product-note">
            Retail analysts and token reviewers face opaque risk scores, unverified social rumors, and single-source
            dashboards that conflate missing indexer data with safety.
          </p>
          <p className="product-note">
            FOXY AUTOPSY combines CoinGecko on-chain market, pool, OHLCV, trader, and transfer indexing with independent
            finalized Solana JSON-RPC verification (<code className="mono">getAccountInfo</code>,{' '}
            <code className="mono">getTokenSupply</code>, <code className="mono">getTransaction</code>) inside a bounded
            deterministic agent. It proves what finalized chain state actually shows and explicitly labels every gap as{' '}
            <code className="mono">UNKNOWN</code>.
          </p>
        </div>
      </section>

      {/* Synthetic Entry Points */}
      <section className="panel" aria-labelledby="judges-demos-heading">
        <div className="panel-header">
          <div>
            <h2 id="judges-demos-heading" className="panel-title">
              Synthetic Demonstration Entry Points
            </h2>
            <div className="panel-subtitle">
              No provider keys or requests required · Reserved example identifiers never link to Solscan
            </div>
          </div>
          <span className="badge badge-synthetic">Offline Ready</span>
        </div>
        <div className="panel-body">
          <div className="product-brief-grid">
            {DEMO_ENTRIES.map(demo => (
              <article key={demo.id} className="product-brief-point" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <h3>{demo.title}</h3>
                <p style={{ margin: 0 }}>{demo.highlights}</p>
                <div className="product-actions" style={{ marginTop: 'auto' }}>
                  <Link href={`/?demo=${demo.id}&mode=instant`} className="btn btn-sm btn-primary">
                    <FileText size={13} aria-hidden="true" />
                    Open Report
                  </Link>
                  {demo.stream && (
                    <Link href={`/?demo=${demo.id}&mode=stream`} className="btn btn-sm">
                      <Play size={13} aria-hidden="true" />
                      Replay Stream
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Validation & Environment Matrix (Addendum requirement) */}
      <section className="panel" aria-labelledby="judges-validation-heading">
        <div className="panel-header">
          <div>
            <h2 id="judges-validation-heading" className="panel-title">
              <Layers size={15} color="var(--violet-highlight)" aria-hidden="true" />
              <span>Validation Environments &amp; Data Boundaries</span>
            </h2>
            <div className="panel-subtitle">
              Use the synthetic examples to inspect the proof, the limits of the evidence and the decisions behind it.
            </div>
          </div>
        </div>
        <div className="panel-body">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Environment / Stage</th>
                  <th>Status</th>
                  <th>Data Source</th>
                  <th>Scope &amp; Governance</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Synthetic Demonstrations</td>
                  <td><span className="badge badge-synthetic">Offline Ready</span></td>
                  <td>Bundled deterministic fixtures</td>
                  <td>
                    Invented identifiers, zero provider requests and disabled Solscan links.
                    Available whenever live credentials are absent.
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>PumpSwap Withdrawal Proof</td>
                  <td><span className="badge badge-synthetic">Synthetic case</span></td>
                  <td>Invented removal and finalized transaction</td>
                  <td>
                    Open Liquidity to compare the feed citation with the LP burn and each vault debit.
                    Follow the marker to the event, then check why the agent selected it in the Decision Trace.
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Agent Activity</td>
                  <td><span className="badge badge-neutral">Live watch disabled</span></td>
                  <td>Nine authored replay frames</td>
                  <td>
                    Step through a gap, a skipped check and a simulated trigger. The replay shows no operational
                    history and cannot start background work.
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Interactive Deep investigation</td>
                  <td><span className="badge badge-neutral">On request</span></td>
                  <td>CoinGecko and finalized Solana RPC</td>
                  <td>
                    Live use requires agreement acceptance, authorized providers and available capacity.
                    A verified withdrawal can appear in a partial report when other questions remain unresolved.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* CoinGecko Endpoints Table */}
      <section className="panel" aria-labelledby="judges-cg-heading">
        <div className="panel-header">
          <div>
            <h2 id="judges-cg-heading" className="panel-title">
              <Database size={15} color="var(--violet-highlight)" aria-hidden="true" />
              <span>CoinGecko On-Chain Endpoints &amp; Forensic Role</span>
            </h2>
            <div className="panel-subtitle">
              All requests execute server-side against fixed HTTPS origins with strict Zod validation and bounded per-run budgets
            </div>
          </div>
          <a
            href={dataAttribution.href}
            target="_blank"
            rel="noopener noreferrer"
            className="attribution-link"
          >
            <span>{dataAttribution.label}</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </div>
        <div className="panel-body">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Server Endpoint</th>
                  <th>Planner Tool</th>
                  <th>Why It Matters</th>
                </tr>
              </thead>
              <tbody>
                {COINGECKO_ENDPOINTS.map(row => (
                  <tr key={row.endpoint}>
                    <td className="mono break-anywhere" style={{ color: 'var(--text-primary)', fontSize: '0.75rem' }}>
                      {row.endpoint}
                    </td>
                    <td>
                      <code className="mono badge badge-neutral">{row.tool}</code>
                    </td>
                    <td>{row.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Technical Capabilities Grid */}
      <section className="three-col-grid" aria-label="Verification, adaptive agent, and evidence integrity">
        <article className="hypothesis-column">
          <div className="product-stack">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CheckCircle2 size={15} color="var(--sem-verified-bright)" aria-hidden="true" />
              <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>Independent Solana Verification</strong>
            </div>
            <p className="product-note">
              Dependency-free binary SPL Token &amp; Token-2022 decoder over finalized <code className="mono">getAccountInfo</code>{' '}
              (checking byte-166 extension TLV bounds, authorities, and 7 capability extensions) plus{' '}
              <code className="mono">getTokenSupply</code> cross-checks and finalized <code className="mono">getTransaction</code>{' '}
              parsed instruction proof for every deposit edge. Deep also checks one eligible PumpSwap removal
              against the LP burn, both vault transfers and recipient accounts when the evidence permits.
            </p>
          </div>
        </article>

        <article className="hypothesis-column">
          <div className="product-stack">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Cpu size={15} color="var(--sem-observed-bright)" aria-hidden="true" />
              <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>Adaptive Agent Behavior</strong>
            </div>
            <p className="product-note">
              Three bounded profiles (<code className="mono">Quick</code>, <code className="mono">Standard</code>,{' '}
              <code className="mono">Deep</code>) over deterministic dependency layers. Quick and Deep execute up to two
              provider lanes concurrently (CoinGecko + Solana RPC), branch based on observed PnL and attribution, reduce
              in registry order, and surface unresolved objectives explicitly.
            </p>
          </div>
        </article>

        <article className="hypothesis-column">
          <div className="product-stack">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ShieldCheck size={15} color="var(--violet-bright)" aria-hidden="true" />
              <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>Evidence Integrity</strong>
            </div>
            <p className="product-note">
              Separates verification source (<code className="mono">rpc_verified</code>, <code className="mono">cross_referenced</code>,{' '}
              <code className="mono">provider_reported</code>, <code className="mono">coverage_gap</code>) from feed
              coverage (<code className="mono">Sufficient</code>–<code className="mono">Failed</code>). Preserves exact
              decimal strings, never assigns numerical risk scores, and never claims ownership or causation.
            </p>
          </div>
        </article>
      </section>

      {/* Architecture, Reproducibility & Known Limitations */}
      <section className="two-col-grid" aria-label="Architecture, reproducibility, and known limitations">
        <article className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Terminal size={15} color="var(--violet-highlight)" aria-hidden="true" />
              <span>Architecture &amp; Reproducibility</span>
            </h2>
          </div>
          <div className="panel-body product-stack">
            <p className="product-note">
              Next.js App Router frontend backed by server-only TypeScript routes (<code className="mono">/api/health</code>,{' '}
              <code className="mono">/api/investigations</code> NDJSON/JSON, <code className="mono">/api/lifecycle</code>).
              Lifecycle projections are process-local (5-minute TTL, 128-entry cap, bounded by grant cutoff) and never
              persisted to disk.
            </p>
            <div className="product-inset mono" style={{ fontSize: '0.76rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <div>npm run check &nbsp;&nbsp;&nbsp;# eslint, strict tsc, all unit &amp; frontend tests</div>
              <div>npm run build -- --webpack # production Next.js build</div>
              <div>npm run security # secret, private-path &amp; client-bundle scan</div>
              <div>npm run test:production # local HTTPS mocked-provider acceptance</div>
            </div>
            <p className="metric-note" style={{ margin: 0 }}>
              Full API contract and methodology live in <Link href="/methodology">Methodology</Link> and{' '}
              <code className="mono">docs/API-CONTRACT.md</code>.
            </p>
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Known Limitations &amp; Backend Dependencies</h2>
          </div>
          <div className="panel-body">
            <ul className="judges-limitations-list">
              <li>
                <strong>Withdrawal proof</strong> covers at most one eligible direct PumpSwap removal in Deep.
                Mixed operations, unexplained missing balances, nonzero quote transfer fees and other DEXes remain unverified.
                A verified withdrawal cannot establish creator responsibility or net SOL proceeds.
              </li>
              <li>
                <strong>Liquidity and capital scope:</strong> The workspace shows provider-indexed removal records and finalized inbound transfers by asset. Outflow and net remain unknown.
              </li>
              <li>
                <strong>Agent Activity</strong> uses invented examples only. Live discovery and unattended monitoring are disabled.
              </li>
              <li>
                <strong>Bounded Provider Windows:</strong> Paginated feeds, ranked-trader slices, and RPC signature caps
                are bounded per run. Provider PnL windows are unspecified and kept strictly separate from pool cash flow.
              </li>
            </ul>
          </div>
        </article>
      </section>
    </div>
  );
}
