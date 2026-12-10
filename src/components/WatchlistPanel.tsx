'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { readWatchlist, watchEntry, watchlistKey, watchlistLimit, writeWatchlist } from '../lib/watchlist.ts';
import type { WatchEntry } from '../lib/watchlist.ts';

export function WatchlistPanel({ onInvestigate }: { onInvestigate: (mint: string) => void }) {
  const [entries, setEntries] = useState<WatchEntry[]>([]);
  const [mint, setMint] = useState('');
  const [label, setLabel] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    try { setEntries(readWatchlist(window.localStorage.getItem(watchlistKey))); }
    catch { setStatus('Browser storage is unavailable.'); }
  }, []);

  function apply(next: WatchEntry[], message: string) {
    try {
      writeWatchlist(window.localStorage, next);
      setEntries(next);
      setStatus(message);
    } catch { setStatus('The browser could not save changes to the watchlist.'); }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entry = watchEntry(mint, label);
    if (!entry) { setStatus('Enter a live Solana mint and an optional label of up to 60 characters.'); return; }
    const next = entries.filter(item => item.mint !== entry.mint);
    if (next.length >= watchlistLimit) { setStatus('Remove a mint before adding another.'); return; }
    apply([...next, entry], 'Mint saved.');
  }

  return <section className="panel product-watchlist" id="watchlist" aria-labelledby="watchlist-heading">
    <div className="panel-header"><div><h2 id="watchlist-heading" className="panel-title">Personal watchlist</h2>
      <div className="panel-subtitle">Saved on this browser. Opening a mint starts a fresh investigation.</div></div>
      {entries.length > 0 && <button type="button" className="btn btn-sm" onClick={() => apply([], 'Watchlist cleared.')}>Clear watchlist</button>}
    </div>
    <div className="panel-body product-stack">
      <form className="product-watchlist-form" onSubmit={add}>
        <label>Mint address<input className="mint-input" value={mint} maxLength={44} onChange={e => setMint(e.target.value)} autoComplete="off" spellCheck={false} /></label>
        <label>Label (optional)<input className="mint-input" value={label} maxLength={60} onChange={e => setLabel(e.target.value)} /></label>
        <button type="submit" className="btn btn-primary">Add token</button>
      </form>
      {status && <p className="product-note" role="status">{status}</p>}
      {!entries.length && <p className="product-note">No saved mints.</p>}
      {entries.length > 0 && <ul className="product-list">{entries.map(entry => <li key={entry.mint} className="product-watchlist-row">
        <div><strong>{entry.label || 'Saved mint'}</strong><div className="mono break-anywhere">{entry.mint}</div></div>
        <div className="product-actions">
          <button type="button" className="btn btn-sm" onClick={() => {
            const safe = watchEntry(entry.mint, entry.label);
            if (safe) onInvestigate(safe.mint);
          }}>Investigate</button>
          <button type="button" className="btn btn-sm" aria-label={`Remove ${entry.label || entry.mint}`} onClick={() =>
            apply(entries.filter(item => item.mint !== entry.mint), 'Mint removed.')}>Remove</button>
        </div>
      </li>)}</ul>}
    </div>
  </section>;
}
