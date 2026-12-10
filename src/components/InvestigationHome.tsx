'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowDownRight, ArrowRight, Clock, FileText, GitCompareArrows, Play, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { MintInputBar } from './MintInputBar.tsx';
import { ALL_SYNTHETIC_CASES, type SyntheticCase } from '../lib/synthetic-cases.ts';
import { WatchlistPanel } from './WatchlistPanel.tsx';
import type { ProfileId } from '../shared/profiles.ts';

const VioletIntelligenceField = dynamic(
  () => import('./VioletIntelligenceField.tsx').then(mod => mod.VioletIntelligenceField),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        style={{
          width: '100%',
          height: '100%',
          background:
            'radial-gradient(circle at 68% 48%, rgba(139, 92, 246, 0.24), rgba(42, 17, 75, 0.38) 42%, #090611 75%)',
        }}
      />
    ),
  },
);

export interface InvestigationHomeProps {
  mint: string;
  onMintChange: (value: string) => void;
  profile: ProfileId;
  onProfileChange: (profile: ProfileId) => void;
  onSubmitLive: (mint: string) => void;
  onSelectSynthetic: (demoCase: SyntheticCase, mode: 'stream' | 'instant') => void;
  validationError: string | null;
  transitioning?: boolean;
}

function scenarioToneClasses(badge: string): { dot: string; badgeCls: string; label: string } {
  if (badge === 'pattern_observed') {
    return { dot: 'signal-dot signal-observed', badgeCls: 'badge badge-observed', label: 'Pattern Observed' };
  }
  if (badge === 'not_observed') {
    return { dot: 'signal-dot signal-verified', badgeCls: 'badge badge-absent-verdict', label: 'Not Observed' };
  }
  if (badge === 'partial') {
    return { dot: 'signal-dot signal-warning', badgeCls: 'badge badge-partial', label: 'Partial Coverage' };
  }
  return { dot: 'signal-dot signal-error', badgeCls: 'badge badge-failed', label: 'Provider Unavailable' };
}

export function InvestigationHome({
  mint,
  onMintChange,
  profile,
  onProfileChange,
  onSubmitLive,
  onSelectSynthetic,
  validationError,
  transitioning = false,
}: InvestigationHomeProps) {
  return (
    <div className="violet-home">
      {/* Full-Viewport Signature Foxy Stage */}
      <section className="hero-cinema" aria-labelledby="hero-heading">
        <div className="hero-webgl-stage" aria-hidden="true">
          <VioletIntelligenceField activeTransition={transitioning} />
        </div>
        <div className="hero-vignette" aria-hidden="true" />

        <div className="hero-foreground">
          <motion.div
            className="hero-editorial"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          >
            <h1 id="hero-heading" className="hero-display">
              Every transaction leaves a trace.
            </h1>

            <p className="hero-lead">
              Follow the money. Uncover wallet relationships. Verify the evidence.
            </p>

            <div className="hero-command-dock">
              <MintInputBar
                mint={mint}
                onMintChange={onMintChange}
                profile={profile}
                onProfileChange={onProfileChange}
                onSubmit={onSubmitLive}
                isRunning={false}
                hasActiveSession={false}
                validationError={validationError}
              />
            </div>

            <div className="hero-actions-meta">
              <a href="#case-demonstrations" className="hero-text-link">
                <span>Explore Synthetic Cases</span>
                <ArrowDownRight size={15} strokeWidth={1.85} aria-hidden="true" />
              </a>
              <Link href="/methodology" className="hero-text-link">
                <span>How Evidence Is Verified</span>
                <ArrowRight size={15} strokeWidth={1.85} aria-hidden="true" />
              </Link>
              <a href="#watchlist" className="hero-text-link">Personal watchlist</a>
            </div>
          </motion.div>

          <div className="hero-stage-spacer" aria-hidden="true" />
        </div>
      </section>

      <WatchlistPanel onInvestigate={onSubmitLive} />

      {/* Open Hairline Forensic Discipline Band */}
      <section className="forensic-pillars" aria-label="Forensic methodology pillars">
        <article className="pillar-column">
          <div className="pillar-icon-wrap" aria-hidden="true">
            <ShieldCheck size={17} strokeWidth={1.8} />
          </div>
          <h2>Proof Over Speculation</h2>
          <p>
            Every finding links back to verified transactions or market records. Missing data stays explicitly unknown
            instead of guessed.
          </p>
        </article>
        <article className="pillar-column">
          <div className="pillar-icon-wrap" aria-hidden="true">
            <GitCompareArrows size={17} strokeWidth={1.8} />
          </div>
          <h2>Profits &amp; Flows Separated</h2>
          <p>
            Reported trader profit is always kept distinct from pool cash flow and verified wallet-to-creator deposits.
          </p>
        </article>
        <article className="pillar-column">
          <div className="pillar-icon-wrap" aria-hidden="true">
            <Clock size={17} strokeWidth={1.8} />
          </div>
          <h2>Timing Is Not Ownership</h2>
          <p>
            Same-slot activity shows temporal co-occurrence only and never substitutes for signed authority or common
            control.
          </p>
        </article>
      </section>

      {/* Interactive Case Demonstrations (Synthetic) */}
      <section id="case-demonstrations" className="scenarios-band" aria-labelledby="demo-heading">
        <div className="band-header">
          <div>
            <h2 id="demo-heading" className="band-title">
              Interactive Case Demonstrations
            </h2>
            <p className="band-subtitle">
              Inspect live event streaming, dense 61-wallet network graphs, and clickable transaction proof using
              clearly labelled synthetic fixtures.
            </p>
          </div>
          <span className="badge badge-synthetic">Synthetic Data · {ALL_SYNTHETIC_CASES.length} Cases</span>
        </div>

        <div className="scenario-ledger">
          {ALL_SYNTHETIC_CASES.map(demo => {
            const { dot: dotCls, badgeCls, label } = scenarioToneClasses(demo.badge);
            const nodeCount = demo.report.graph.nodes.length;
            const edgeCount = demo.report.graph.edges.length;

            return (
              <article key={demo.id} className="scenario-row">
                <div className="scenario-identity">
                  <div className="scenario-title-line">
                    <span className={dotCls} aria-hidden="true" />
                    <h3>{demo.title}</h3>
                    <span className={badgeCls}>{label}</span>
                    {nodeCount > 0 && (
                      <span className="badge badge-neutral mono tabular">
                        {nodeCount} wallets · {edgeCount} edges
                      </span>
                    )}
                  </div>
                  <div className="scenario-subtitle">{demo.subtitle}</div>
                  <p className="scenario-desc">{demo.demonstrates}</p>
                  <div className="scenario-mint-line mono break-anywhere">
                    Example Mint (Synthetic): {demo.report.mint}
                  </div>
                </div>

                <div className="scenario-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onSelectSynthetic(demo, 'stream')}
                  >
                    <Play size={13} strokeWidth={2} aria-hidden="true" />
                    Replay Stream
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onSelectSynthetic(demo, 'instant')}
                  >
                    <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                    Open Report
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
