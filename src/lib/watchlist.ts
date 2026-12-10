import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { isSolanaAddress } from '../shared/solana.ts';

export const watchlistKey = 'foxy.watchlist.v1';
export const watchlistLimit = 50;
export type WatchEntry = { mint: string; label: string };

export function watchEntry(mint: string, label: string): WatchEntry | null {
  const cleanMint = mint.trim();
  const cleanLabel = label.trim();
  const control = [...cleanLabel].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
  if (!isSolanaAddress(cleanMint) || isExampleIdentifier(cleanMint) || cleanLabel.length > 60 || control) return null;
  return { mint: cleanMint, label: cleanLabel };
}

export function readWatchlist(serialized: string | null): WatchEntry[] {
  try {
    if (!serialized || serialized.length > 16_384) return [];
    const data: unknown = JSON.parse(serialized);
    if (!Array.isArray(data)) return [];
    const unique = new Map<string, WatchEntry>();
    for (const raw of data.slice(0, watchlistLimit)) {
      if (!raw || typeof raw.mint !== 'string' || typeof raw.label !== 'string') continue;
      const entry = watchEntry(raw.mint, raw.label);
      if (entry) unique.set(entry.mint, entry);
    }
    return [...unique.values()];
  } catch { return []; }
}

export function writeWatchlist(storage: Pick<Storage, 'setItem' | 'removeItem'>, entries: WatchEntry[]) {
  const safe = readWatchlist(JSON.stringify(entries));
  if (safe.length) storage.setItem(watchlistKey, JSON.stringify(safe));
  else storage.removeItem(watchlistKey);
}
