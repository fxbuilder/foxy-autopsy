import type { Tool } from '../shared/contract.ts';
import { exact } from './evidence.ts';
import type { Observations } from './investigation-tools.ts';
import { profiles } from './scheduler.ts';
import { withdrawalCandidate } from './withdrawal.ts';

export type Action = { tool: Tool; gap: string; reason: string; basisEvidenceIds?: string[] };
const action = (tool: Tool, gap: string, reason: string): Action => ({ tool, gap, reason });
const standardTools: ReadonlySet<Tool> = new Set(profiles.standard.tools);

export function nextAction(s: Observations, enabled: ReadonlySet<Tool> = standardTools): Action | undefined {
  const on = (tool: Tool) => enabled.has(tool) && !s[tool];
  if (on('token_metadata')) return action('token_metadata', 'mint identity', 'Resolve the provider creator attribution and current authority flags.');
  if (on('mint_verification')) {
    return action('mint_verification', 'independent token controls', 'Verify the mint account, authorities and supported extensions against finalized Solana state.');
  }
  if (on('indexed_pools')) return action('indexed_pools', 'observation window', 'Find a dated, indexed pool whose base mint matches the submitted mint.');
  const creatorKnown = Boolean(s.token_metadata?.token?.developer_address);
  if (creatorKnown && on('creator_pnl')) return action('creator_pnl', 'mint-specific creator profit', 'Check whether the provider reports realized PnL for the creator in this mint.');
  const indexedWindow = s.indexed_pools?.window;
  const depositWindow = s.indexed_pools?.depositWindow;
  const realized = s.creator_pnl?.realized;
  const directProfit = realized !== undefined && exact(realized).gt('0.02');
  if (indexedWindow && directProfit && on('launch_tape')) {
    return action('launch_tape', 'observed creator trading', 'Reported creator profit warrants inspecting indexed buys and sells first.');
  }
  if (depositWindow && creatorKnown && on('creator_deposits')) {
    return action('creator_deposits', 'inbound transfer candidates', realized === undefined
      ? 'Creator profit is unestablished. Check whether other wallets paid the creator on the UTC day of the selected pool.'
      : directProfit ? 'Check for independent transfer candidates alongside the reported mint-specific profit.'
        : 'Mint-specific realized PnL is small or nonpositive. Prioritize independent transfer candidates.');
  }
  const candidateSenders = new Set(s.creator_deposits?.candidates.map(row => row.from_address));
  if (on('ranked_traders') && (directProfit || candidateSenders.size >= 3)) {
    return action('ranked_traders', 'profit concentration in provider slice', 'Fetch the returned trader slice before selecting candidate transactions to verify.');
  }
  if (s.creator_deposits?.candidates.length && on('transaction_verification')) {
    return action('transaction_verification', 'instruction and signer proof', 'CoinGecko candidates lack signer and instruction proof. Check their finalized Solana transactions.');
  }
  if (indexedWindow && on('launch_tape')) return action('launch_tape', 'indexed trading timeline', 'Extract observed trading events in the declared pool window.');
  if (indexedWindow && on('liquidity_events')) return action('liquidity_events', 'liquidity removals', 'Check the indexed liquidity feed for removal events in the window.');
  const event = on('withdrawal_verification') && withdrawalCandidate(s);
  if (event) return { tool: 'withdrawal_verification', gap: 'independent withdrawal proof',
    reason: 'Check the earliest eligible PumpSwap removal against its finalized LP burn and both vault transfers.',
    basisEvidenceIds: event.evidenceIds };
  return undefined;
}
