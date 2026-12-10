'use client';

import type { FormEvent } from 'react';
import { AlertCircle, RotateCcw, Search, Square } from 'lucide-react';
import { isSolanaAddress } from '../shared/solana.ts';
import { profileIds, type ProfileId } from '../shared/profiles.ts';

export interface MintInputBarProps {
  mint: string;
  onMintChange: (value: string) => void;
  profile: ProfileId;
  onProfileChange: (profile: ProfileId) => void;
  onSubmit: (mint: string) => void;
  onCancel?: () => void;
  onReset?: () => void;
  isRunning: boolean;
  hasActiveSession: boolean;
  validationError: string | null;
  compact?: boolean;
}

export function MintInputBar({
  mint,
  onMintChange,
  profile,
  onProfileChange,
  onSubmit,
  onCancel,
  onReset,
  isRunning,
  hasActiveSession,
  validationError,
  compact = false,
}: MintInputBarProps) {
  const trimmed = mint.trim();
  const isValidFormat = trimmed.length === 0 ? false : isSolanaAddress(trimmed);
  const inputId = compact ? 'mint-address-compact' : 'mint-address-main';
  const errorId = `${inputId}-error`;
  const helpId = `${inputId}-help`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(trimmed);
  }

  return (
    <form className="mint-form" onSubmit={handleSubmit} noValidate>
      {!compact && (
        <label htmlFor={inputId} className="mint-label">
          Solana Token Contract Address
        </label>
      )}
      <div className="mint-input-shell">
        <input
          id={inputId}
          name="mint"
          type="text"
          className="mint-input"
          value={mint}
          onChange={e => onMintChange(e.target.value)}
          placeholder="Paste Solana token address (e.g. So11111111111111111111111111111111111111112)"
          autoComplete="off"
          spellCheck={false}
          aria-label={compact ? 'Solana Token Contract Address' : undefined}
          aria-invalid={Boolean(validationError) || (trimmed.length > 0 && !isValidFormat)}
          aria-describedby={validationError ? errorId : helpId}
        />

        <select aria-label="Investigation profile" className="mint-profile" value={profile} disabled={isRunning}
          onChange={event => onProfileChange(event.target.value as ProfileId)}>
          {profileIds.map(id => <option key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</option>)}
        </select>
        <button type="submit" className="btn btn-primary" disabled={isRunning || !trimmed}>
          <Search size={15} strokeWidth={1.9} aria-hidden="true" />
          {isRunning ? 'Tracing…' : 'Run Trace'}
        </button>

        {isRunning && onCancel && (
          <button type="button" className="btn btn-danger" onClick={onCancel}>
            <Square size={14} strokeWidth={1.9} aria-hidden="true" />
            Cancel
          </button>
        )}

        {hasActiveSession && !isRunning && onReset && (
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
            Home
          </button>
        )}
      </div>

      {validationError ? (
        <div
          id={errorId}
          role="alert"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            fontSize: '0.8rem',
            color: 'var(--sem-error-bright)',
          }}
        >
          <AlertCircle size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      ) : (
        <div
          id={helpId}
          style={{
            fontSize: '0.76rem',
            color: trimmed.length > 0 && !isValidFormat ? 'var(--sem-warning-bright)' : 'var(--text-muted)',
          }}
        >
          {trimmed.length > 0 && !isValidFormat
            ? 'Input does not match a valid 32-to-44 character Solana base58 address.'
            : 'Read-only on-chain trace using finalized Solana RPC and CoinGecko data.'}
        </div>
      )}
    </form>
  );
}
