import { systemProgram } from '../shared/solana.ts';
import type { VerifiedTransaction } from '../shared/contract.ts';

type Deposit = VerifiedTransaction['deposits'][number];
export function depositTotals(deposits: Deposit[]) {
  const assets = new Map<string, { asset: string; rawAmount: bigint; decimals: number | null }>();
  for (const row of deposits) {
    const existing = assets.get(row.asset);
    assets.set(row.asset, { asset: row.asset, rawAmount: (existing?.rawAmount ?? 0n) + BigInt(row.rawAmount),
      decimals: existing && existing.decimals !== row.decimals ? null : row.decimals });
  }
  return [...assets.values()].map(row => ({ ...row, rawAmount: String(row.rawAmount) }));
}

export function depositAmount(raw: string, decimals: number | null, asset: string) {
  if (decimals === null) return `${raw} base units`;
  const negative = raw.startsWith('-');
  const padded = (negative ? raw.slice(1) : raw).padStart(decimals + 1, '0');
  const whole = decimals ? padded.slice(0, -decimals) : padded;
  const fraction = decimals ? padded.slice(-decimals).replace(/0+$/, '') : '';
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''} ${asset === systemProgram ? 'SOL' : 'tokens'}`;
}
