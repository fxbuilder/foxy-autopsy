'use client';

import type { EvidenceItem, SchedulerObjective, TraceStep } from '../shared/contract.ts';
import type { ProfileId } from '../shared/profiles.ts';
import { evidenceCitationLabel, objectiveReasonLabel, patternLabel, toolLabel } from '../lib/format.ts';
import { HypothesisBadge } from './ForensicBadges.tsx';

export function DecisionTracePanel({
  trace,
  objectives,
  profile,
  evidenceById,
  onSelectEvidence,
}: {
  trace: TraceStep[];
  objectives?: SchedulerObjective[];
  profile?: ProfileId;
  evidenceById?: Map<string, EvidenceItem>;
  onSelectEvidence: (id: string) => void;
}) {
  const unresolvedCount = objectives?.filter(obj => obj.status === 'unresolved').length ?? 0;

  return (
    <section className="panel" aria-labelledby="trace-heading">
      <div className="panel-header">
        <div>
          <h2 id="trace-heading" className="panel-title" tabIndex={-1}>
            Deterministic Agent Decision Trace
          </h2>
          <div className="panel-subtitle">
            Step-by-step tool selection, basis evidence, targeted information gaps, hypothesis revisions, and objective
            resolution.
          </div>
        </div>
        <div className="product-actions">
          {profile && <span className="badge badge-neutral">Profile: {profile[0].toUpperCase() + profile.slice(1)}</span>}
          <span className="badge badge-violet">{trace.length} steps executed</span>
          {unresolvedCount > 0 && <span className="badge badge-partial">{unresolvedCount} unresolved objectives</span>}
        </div>
      </div>

      <div className="panel-body product-stack">
        {/* Scheduler Objectives Table (Resolved vs Skipped / Unresolved) */}
        {objectives && objectives.length > 0 && (
          <div className="product-inset product-stack">
            <div className="product-actions" style={{ justifyContent: 'space-between' }}>
              <span className="metric-label" style={{ marginBottom: 0 }}>
                Investigation Objectives &amp; Skipped Scopes ({objectives.length})
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                A skipped tool never establishes scoped absence
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tool Scope</th>
                    <th>Status</th>
                    <th>Resolution Reason</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {objectives.map(obj => (
                    <tr key={obj.tool}>
                      <td style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{toolLabel(obj.tool)}</td>
                      <td>
                        <span className={obj.status === 'resolved' ? 'badge badge-sufficient' : 'badge badge-partial'}>
                          {obj.status === 'resolved' ? 'Resolved' : 'Unresolved'}
                        </span>
                      </td>
                      <td>{objectiveReasonLabel(obj.reason)}</td>
                      <td>
                        <div className="product-actions">
                          {obj.evidenceIds.length > 0 ? (
                            obj.evidenceIds.map(id => (
                              <button
                                key={id}
                                type="button"
                                className="evidence-chip"
                                title={`Evidence ID: ${id}`}
                                onClick={() => onSelectEvidence(id)}
                              >
                                {evidenceCitationLabel(evidenceById?.get(id), id)}
                              </button>
                            ))
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>None recorded</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {trace.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No planner steps were recorded.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {trace.map((step, index) => (
              <details
                key={step.step}
                className="tech-details"
                open={index === 0 || step.revisions.length > 0 || step.outcome === 'error'}
              >
                <summary>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span className="badge badge-violet mono">Step {step.step}</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{toolLabel(step.tool)}</span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>· {step.gap}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    {step.revisions.length > 0 && (
                      <span className="badge badge-observed">{step.revisions.length} revision</span>
                    )}
                    <span
                      className={
                        step.outcome === 'new_evidence'
                          ? 'badge badge-found'
                          : step.outcome === 'error'
                            ? 'badge badge-error'
                            : 'badge badge-neutral'
                      }
                    >
                      {step.outcome === 'new_evidence'
                        ? 'New Evidence'
                        : step.outcome === 'error'
                          ? 'Source Error'
                          : 'No Change'}
                    </span>
                  </div>
                </summary>

                <div className="tech-details-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div>
                    <div className="metric-label">Selection Rationale</div>
                    <div style={{ color: 'var(--text-primary)' }}>{step.reason}</div>
                  </div>

                  {step.basisEvidenceIds && step.basisEvidenceIds.length > 0 && (
                    <div>
                      <div className="metric-label">Decision Basis Evidence</div>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                        {step.basisEvidenceIds.map(id => (
                          <button
                            key={id}
                            type="button"
                            className="evidence-chip"
                            title={`Basis Evidence ID: ${id}`}
                            onClick={() => onSelectEvidence(id)}
                          >
                            {evidenceCitationLabel(evidenceById?.get(id), id)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {step.revisions.length > 0 && (
                    <div>
                      <div className="metric-label">Hypothesis Revisions</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.25rem' }}>
                        {step.revisions.map(rev => (
                          <div
                            key={rev.pattern}
                            style={{
                              padding: '0.6rem 0.75rem',
                              borderRadius: 'var(--radius-xs)',
                              background: 'var(--bg-recessed)',
                              border: '1px solid var(--hairline)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '0.5rem',
                              flexWrap: 'wrap',
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.8rem' }}>
                                {patternLabel(rev.pattern)}
                              </div>
                              <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>{rev.reason}</div>
                            </div>
                            <HypothesisBadge hypothesis={rev} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {step.evidenceIds.length > 0 && (
                    <div>
                      <div className="metric-label">Produced Evidence</div>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                        {step.evidenceIds.map(id => (
                          <button
                            key={id}
                            type="button"
                            className="evidence-chip"
                            title={`Evidence ID: ${id}`}
                            onClick={() => onSelectEvidence(id)}
                          >
                            {evidenceCitationLabel(evidenceById?.get(id), id)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
