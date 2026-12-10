'use client';

import type { EvidenceItem, TimelineRecord } from '../shared/contract.ts';
import type { IncidentReference } from '../shared/forensics.ts';
import { IncidentButton } from './IncidentButton.tsx';
import {
  evidenceCitationLabel,
  formatExactUsd,
  formatUtcShort,
  formatUtcTimestamp,
  timelineLabel,
} from '../lib/format.ts';

function kindTone(kind: TimelineRecord['kind']): string {
  switch (kind) {
    case 'indexed_pool_created':
      return '#a78bfa';
    case 'first_observed_buy':
      return '#34d399';
    case 'first_observed_sell':
      return '#22d3ee';
    case 'verified_creator_deposit':
      return '#8b5cf6';
    case 'observed_liquidity_removal':
      return '#f43f5e';
    case 'observed_price_drawdown':
      return '#f59e0b';
  }
}

type TimestampGroup = {
  at: string;
  ts: number;
  records: TimelineRecord[];
};

export function TimelinePanel({
  timeline,
  evidenceById,
  onSelectEvidence,
  onOpenIncident,
}: {
  timeline: TimelineRecord[];
  evidenceById: Map<string, EvidenceItem>;
  onSelectEvidence: (id: string) => void;
  onOpenIncident: (reference: IncidentReference) => void;
}) {
  // Group records sharing identical UTC timestamps so intra-second ordering is never forced
  const groupMap = new Map<string, TimestampGroup>();
  for (const record of timeline) {
    const existing = groupMap.get(record.at);
    if (existing) existing.records.push(record);
    else groupMap.set(record.at, { at: record.at, ts: Date.parse(record.at), records: [record] });
  }
  const groups = [...groupMap.values()].sort((a, b) => a.at.localeCompare(b.at));

  const validTs = groups.map(g => g.ts).filter(Number.isFinite);
  const minT = validTs.length ? Math.min(...validTs) : 0;
  const maxT = validTs.length ? Math.max(...validTs) : 0;
  const span = Math.max(1, maxT - minT);

  const drawdownEvidence = timeline
    .filter(item => item.kind === 'observed_price_drawdown')
    .flatMap(item => item.evidenceIds)
    .map(id => evidenceById.get(id))
    .find(Boolean);

  // Surface any unordered observations (e.g. provider vs RPC authority reconciliation where chain slot is unknown)
  const unorderedEvidence = [...evidenceById.values()].filter(
    item => item.fields.observationOrder === 'unknown' && item.factStatus === 'FOUND',
  );

  // Distinct observation intervals declared across evidence
  const windowMap = new Map<string, { from: string; to: string; scopes: string[]; evidenceIds: string[] }>();
  for (const item of evidenceById.values()) {
    if (!item.observationWindow) continue;
    const key = `${item.observationWindow.from}|${item.observationWindow.to}`;
    const existing = windowMap.get(key);
    if (existing) {
      existing.scopes.push(item.scope);
      existing.evidenceIds.push(item.id);
    } else {
      windowMap.set(key, {
        from: item.observationWindow.from,
        to: item.observationWindow.to,
        scopes: [item.scope],
        evidenceIds: [item.id],
      });
    }
  }
  const declaredWindows = [...windowMap.values()];

  return (
    <section className="panel" aria-labelledby="timeline-heading">
      <div className="panel-header">
        <div>
          <h2 id="timeline-heading" className="panel-title" tabIndex={-1}>
            Incident Events &amp; Observation Intervals (UTC)
          </h2>
          <div className="panel-subtitle">
            Events plotted strictly by recorded UTC timestamps. Simultaneous timestamps are grouped without forcing
            intra-second sequence; pool creation may postdate original token launch.
          </div>
        </div>
        <span className="badge badge-violet">
          {timeline.length} events · {groups.length} timestamps
        </span>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {groups.length === 0 ? (
          <div
            style={{
              padding: '0.95rem',
              background: 'var(--bg-recessed)',
              border: '1px solid var(--hairline)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.84rem',
              color: 'var(--text-muted)',
            }}
          >
            No timestamped incident events were observed within the available investigation scope.
          </div>
        ) : (
          <>
            <div
              style={{
                background: 'var(--bg-recessed)',
                border: '1px solid var(--hairline)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.85rem',
              }}
            >
              <svg
                viewBox="0 0 800 108"
                width="100%"
                height="108"
                role="img"
                aria-label="UTC timestamp strip of observed market and deposit events with simultaneous timestamps grouped"
              >
                <line x1="44" y1="54" x2="756" y2="54" stroke="rgba(167, 139, 250, 0.3)" strokeWidth="2" />
                {groups.map((group, idx) => {
                  const ratio =
                    maxT > minT && Number.isFinite(group.ts)
                      ? (group.ts - minT) / span
                      : idx / Math.max(1, groups.length - 1);
                  const x = 44 + ratio * 712;
                  const yOffset = idx % 2 === 0 ? -22 : 26;
                  const primary = group.records[0];
                  const color = kindTone(primary.kind);
                  const firstId = primary.evidenceIds[0];
                  const multi = group.records.length > 1;
                  return (
                    <g
                      key={group.at}
                      style={{ cursor: firstId ? 'pointer' : 'default' }}
                      onClick={() => firstId && onSelectEvidence(firstId)}
                    >
                      <line x1={x} y1="54" x2={x} y2={54 + yOffset * 0.65} stroke={color} strokeWidth="1.6" />
                      <circle cx={x} cy="54" r={multi ? 8.5 : 6} fill={color} stroke="#090611" strokeWidth="2" />
                      {multi && (
                        <text x={x} y="57" textAnchor="middle" fill="#090611" fontSize="9" fontWeight="700" fontFamily="var(--font-mono)">
                          {group.records.length}
                        </text>
                      )}
                      <text
                        x={x}
                        y={54 + yOffset + (yOffset < 0 ? -4 : 11)}
                        textAnchor={ratio < 0.12 ? 'start' : ratio > 0.88 ? 'end' : 'middle'}
                        fill="#ede9fe"
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                      >
                        {formatUtcShort(group.at)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {drawdownEvidence &&
              typeof drawdownEvidence.fields.earlierObservedPriceUsd === 'string' &&
              typeof drawdownEvidence.fields.observedPriceUsd === 'string' && (
                <div
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--sem-warning-soft)',
                    border: '1px solid rgba(245, 158, 11, 0.42)',
                    fontSize: '0.83rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  <strong style={{ color: 'var(--sem-warning-bright)' }}>Observed Mint-Side Price Drawdown:</strong>{' '}
                  Earlier observed fill price{' '}
                  <code className="mono">{formatExactUsd(drawdownEvidence.fields.earlierObservedPriceUsd).display}</code>{' '}
                  ({formatUtcTimestamp(String(drawdownEvidence.fields.earlierPriceAt ?? ''))}) → later observed fill
                  price <code className="mono">{formatExactUsd(drawdownEvidence.fields.observedPriceUsd).display}</code>{' '}
                  ({formatUtcTimestamp(String(drawdownEvidence.fields.priceAt ?? ''))}). Reflects observed fills in the
                  selected pool tape only.{' '}
                  <button
                    type="button"
                    className="evidence-chip"
                    style={{ marginLeft: '0.35rem' }}
                    onClick={() => onSelectEvidence(drawdownEvidence.id)}
                  >
                    {evidenceCitationLabel(drawdownEvidence, drawdownEvidence.id)}
                  </button>
                </div>
              )}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (UTC)</th>
                    <th>Observed Events at Timestamp</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map(group => (
                    <tr key={group.at}>
                      <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
                        <div>{formatUtcTimestamp(group.at)}</div>
                        {group.records.length > 1 && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--sem-warning-bright)', marginTop: '0.2rem' }}>
                            Simultaneous ({group.records.length} events · intra-second order unestablished)
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          {group.records.map((record, idx) => (
                            <span
                              key={`${record.kind}-${idx}`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                color: 'var(--text-primary)',
                                fontWeight: 500,
                              }}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '999px',
                                  background: kindTone(record.kind),
                                  display: 'inline-block',
                                  flexShrink: 0,
                                }}
                              />
                              {timelineLabel(record.kind)}
                              {record.reference && <IncidentButton reference={record.reference} onOpen={onOpenIncident} />}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          {[...new Set(group.records.flatMap(r => r.evidenceIds))].map(id => (
                            <button
                              key={id}
                              type="button"
                              className="evidence-chip"
                              title={`Evidence ID: ${id}`}
                              onClick={() => onSelectEvidence(id)}
                            >
                              {evidenceCitationLabel(evidenceById.get(id), id)}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Declared Observation Windows & Unordered Snapshots */}
        {(declaredWindows.length > 0 || unorderedEvidence.length > 0) && (
          <div className="product-inset product-stack">
            <div className="metric-label" style={{ marginBottom: 0 }}>
              Declared Observation Intervals &amp; Unordered Comparisons
            </div>
            {declaredWindows.map((win, idx) => (
              <div key={idx} className="product-actions" style={{ justifyContent: 'space-between', fontSize: '0.78rem' }}>
                <span className="mono" style={{ color: 'var(--text-primary)' }}>
                  {formatUtcTimestamp(win.from)} → {formatUtcTimestamp(win.to)}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>{win.evidenceIds.length} scoped evidence items</span>
              </div>
            ))}
            {unorderedEvidence.map(item => (
              <div key={item.id} className="product-actions" style={{ fontSize: '0.78rem' }}>
                <span className="badge badge-partial">Observation Order Unknown</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {item.scope} — provider carries no chain slot; not placed on chronological sequence.
                </span>
                <button type="button" className="evidence-chip" onClick={() => onSelectEvidence(item.id)}>
                  {evidenceCitationLabel(item, item.id)}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
