'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, CircleDashed, CirclePause, CircleX, Clock3, Layers, Pause, Play, TriangleAlert } from 'lucide-react';
import { replayBudget, replayFrames, watchLimits } from '../../src/shared/activity.ts';
import styles from './activity.module.css';

const symbols = { completed: Check, degraded: TriangleAlert, skipped: CirclePause, failed: CircleX, missed: CircleDashed };
const statuses = ['completed', 'degraded', 'skipped', 'failed', 'missed'] as const;
const proof = replayFrames.findIndex(frame => frame.reason === 'deep-complete');
const number = (i: number) => String(i + 1).padStart(2, '0');

export function ActivityReplay() {
  const [cursor, select] = useState(proof);
  const [playing, play] = useState(false);
  const current = replayFrames[cursor];
  const last = replayFrames.length - 1;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (cursor === last) play(false);
      else select(cursor + 1);
    }, cursor === proof ? 5500 : 3400);
    return () => clearTimeout(timer);
  }, [cursor, last, playing]);

  const stale = ['no-claim', 'foreground', 'observation-failed', 'coverage-gap', 'cooldown'].includes(current.reason);
  return (
    <section className={styles.replay} aria-labelledby="replay-label">
      <div className={styles.top}>
        <div>
          <h2 id="replay-label"><Layers aria-hidden size={17} /> Synthetic replay</h2>
          <p>One simulated pool · {replayFrames.length} expected hourly slots · No live traffic</p>
        </div>
        <button className="btn btn-sm" onClick={() => {
          if (!playing && (cursor === last || cursor === proof)) select(0);
          play(!playing);
        }}>
          {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'Pause' : 'Play replay'}
        </button>
      </div>

      <div className={styles.track} role="group" aria-label="Inspect a simulated hour">
        {replayFrames.map((frame, i) => {
          const Icon = symbols[frame.status];
          return (
            <button key={frame.reason} type="button" aria-pressed={i === cursor}
              aria-label={`Slot ${i + 1}, ${frame.status}. ${frame.title}`}
              onClick={() => { play(false); select(i); }} className={styles[frame.status]}>
              <Icon size={17} aria-hidden />
              <span>{number(i)}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.legend}>
        {statuses.map(status => <span key={status} className={styles[status]}>
          <i />{status} <b>{replayFrames.filter(frame => frame.status === status).length}</b>
        </span>)}
      </div>

      <div className={styles.panels}>
        <article aria-live="polite" className={styles.detail}>
          <div className={styles.eyebrow}>Slot {number(cursor)} &nbsp; / &nbsp; {current.status}
            {stale && <span className={styles.stale}> · Observation stale</span>}
          </div>
          <h3>{current.title}</h3>
          <p>{current.text}</p>
          {cursor === proof && (
            <>
              <div className={styles.vaults}>
                {['Base token', 'Wrapped SOL'].map(asset => <div key={asset}>
                  <span>{asset} vault <strong>25%</strong></span>
                  <div className={styles.meter} aria-hidden><i /><b /></div>
                </div>)}
              </div>
              <p className={styles.small}>Each transfer reached the 10% threshold of its own pre-transaction vault. This uncalibrated trigger only controls workload.</p>
              <Link className={styles.link} href="/?demo=synth-pumpswap&mode=instant">
                Inspect synthetic withdrawal proof <ArrowUpRight size={16} aria-hidden />
              </Link>
            </>
          )}
          {cursor !== proof && <button className={styles.link} onClick={() => { play(false); select(proof); }}>
            Inspect the trigger in slot 08 <ArrowUpRight size={16} aria-hidden />
          </button>}
        </article>
        <aside className={styles.summary}>
          <h3><Clock3 size={16} aria-hidden /> Full replay</h3>
          <dl>
            <div><dt>Last admitted run</dt><dd>08 · Completed</dd></div>
            <div><dt>Deep investigations</dt><dd>1 / 1</dd></div>
            <div><dt>Final observation</dt><dd>Stale · Cooldown</dd></div>
          </dl>
          <div className={styles.eyebrow}>Simulated attempts</div>
          {(['coingecko', 'solana_rpc'] as const).map(provider => (
            <div key={provider} className={styles.budget}>
              <span>{provider === 'coingecko' ? 'CoinGecko' : 'Solana RPC'}</span>
              <meter value={replayBudget[provider]} max={watchLimits[provider]} aria-label={provider} />
              <span>{replayBudget[provider]} / {watchLimits[provider]}</span>
            </div>
          ))}
        </aside>
      </div>
      <p className={styles.note}>Coverage is limited to one filtered page per hour and the pool’s first day. Missing evidence stays unknown. A trigger says nothing about intent or risk.</p>
    </section>
  );
}
