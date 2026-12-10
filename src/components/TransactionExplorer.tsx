'use client';

import { useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { systemProgram } from '../shared/solana.ts';
import type { VerifiedTransaction } from '../shared/contract.ts';
import { depositAmount, depositTotals } from '../lib/deposit-amounts.ts';
import { formatUtcTimestamp, truncateAddress } from '../lib/format.ts';
import { CopyableIdentifier, SyntheticEvidence } from './ForensicBadges.tsx';

const assetName = (asset: string) => asset === systemProgram ? 'Native SOL' : `SPL · ${truncateAddress(asset)}`;

export function TransactionExplorer({ transactions, initialSignature, cite, openWallet }: {
  transactions: VerifiedTransaction[]; initialSignature: string | null; cite: (id: string) => ReactNode; openWallet: (address: string) => void;
}) {
  const synthetic = useContext(SyntheticEvidence);
  const [signature, setSignature] = useState(initialSignature);
  const [instruction, setInstruction] = useState<string | null>(null);
  const [asset, setAsset] = useState('');
  const [rankedOnly, setRankedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const assets = [...new Set(transactions.flatMap(transaction => transaction.deposits.map(row => row.asset)))];
  const query = search.trim();
  const visible = transactions.flatMap(transaction => {
    const deposits = transaction.deposits.filter(row => (!asset || row.asset === asset) && (!rankedOnly || row.rankedTrader === true) &&
      (!query || transaction.signature.includes(query) || row.sender.includes(query) || row.recipient.includes(query)));
    return deposits.length ? [{ ...transaction, deposits }] : [];
  });
  const selected = visible.find(transaction => transaction.signature === signature) ?? visible[0];
  const activeInstruction = selected?.deposits.find(row => row.instruction === instruction) ?? selected?.deposits[0];
  return <section className="panel" aria-labelledby="transactions-heading">
    <div className="panel-header"><div><h2 className="panel-title" id="transactions-heading" tabIndex={-1}>Transaction &amp; money flow</h2>
      <div className="panel-subtitle">{synthetic ? 'Synthetic transaction example' : 'Verified deposit instructions grouped by finalized Solana signature'}</div></div></div>
    <div className="panel-body product-stack">
      {!transactions.length ? <p className="product-note">This report has no independently matched deposit instructions to display. Coverage and source limitations are recorded in the Evidence Explorer.</p> : <>
        <div className="product-actions" aria-label="Transaction filters">
          <label className="product-filter">Asset<select value={asset} onChange={event => setAsset(event.target.value)}>
            <option value="">All assets</option>{assets.map(value => <option key={value} value={value}>{assetName(value)}</option>)}
          </select></label>
          <label className="product-filter">Wallet or signature<input className="mint-input" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label className="product-check"><input type="checkbox" checked={rankedOnly} onChange={event => setRankedOnly(event.target.checked)} />Matched ranked trader</label>
        </div>
        <p className="product-note" aria-live="polite">{visible.length} of {transactions.length} verified deposit transactions in this report.</p>
        {selected && <>
          <label className="product-filter">Transaction<select value={selected.signature} onChange={event => { setSignature(event.target.value); setInstruction(null); }}>
            {visible.map(transaction => <option key={transaction.signature} value={transaction.signature}>
              Slot {transaction.slot} · {truncateAddress(transaction.signature)} · {transaction.deposits.length} matching instructions</option>)}
          </select></label>
          <div className="product-stack product-inset">
            <CopyableIdentifier value={selected.signature} kind="tx" label="Signature" />
            <div className="product-actions"><span>{formatUtcTimestamp(selected.at)}</span><span className="mono">Slot {selected.slot}</span>
              {selected.evidenceIds.map(cite)}</div>
            <CopyableIdentifier value={selected.feePayer} kind="address" label="Fee payer" />
            <details className="tech-details"><summary>{selected.signers.length} verified signers</summary>
              <ul className="product-list">{selected.signers.map(signer => <li key={signer}><CopyableIdentifier value={signer} kind="address" /></li>)}</ul>
            </details>
            <div className="product-actions" aria-label="Filtered transfer totals by asset">
              {depositTotals(selected.deposits).map(total => <span className="badge badge-neutral" key={total.asset}>
                {assetName(total.asset)} · {depositAmount(total.rawAmount, total.decimals, total.asset)}</span>)}
            </div>
          </div>
          <p className="product-note">Select a transfer to highlight its path. Totals cover the matching instructions in this signature, with each asset counted separately.</p>
          <ul className="product-list product-stack">{selected.deposits.map(row => <li key={row.instruction} className="product-flow" data-selected={row === activeInstruction}>
            <button type="button" className="btn btn-sm" aria-pressed={row === activeInstruction} onClick={() => setInstruction(row.instruction)}>
              Instruction {row.instruction}</button>
            <div className="product-flow-path" aria-label="Sender to recipient">
              <button type="button" className="evidence-chip mono" title={row.sender} onClick={() => openWallet(row.sender)}>{truncateAddress(row.sender)}</button>
              <span aria-hidden="true">→</span>
              <button type="button" className="evidence-chip mono" title={row.recipient} onClick={() => openWallet(row.recipient)}>{truncateAddress(row.recipient)}</button>
            </div>
            <div className="product-actions"><strong className="mono">{depositAmount(row.rawAmount, row.decimals, row.asset)}</strong>
              {row.asset === systemProgram ? <span>Native SOL</span> : <CopyableIdentifier value={row.asset} kind="address" label="SPL mint" />}
              {row.rankedTrader && <span className="badge badge-neutral">Returned ranked trader</span>}
              {row.evidenceIds.map(cite)}</div>
          </li>)}</ul>
        </>}
      </>}
    </div>
  </section>;
}
