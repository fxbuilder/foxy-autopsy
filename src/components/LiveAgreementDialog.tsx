'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { liveAgreementVersion } from '../shared/legal.ts';

export function LiveAgreementDialog({ onAccept, onClose }: { onAccept: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      request.current?.abort();
      element?.close();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accepted || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const response = await fetch('/api/legal/acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted: true, version: liveAgreementVersion }),
        cache: 'no-store',
        signal: controller.signal,
      });
      const version = response.ok ? (await response.json()).version : undefined;
      if (controller.signal.aborted) return;
      if (version === liveAgreementVersion) onAccept();
      else setError(response.status === 503
        ? 'Live access is unavailable. The synthetic demonstrations are still available.'
        : 'Acceptance could not be verified. No investigation was started.');
    } catch {
      if (!controller.signal.aborted) setError('Acceptance could not be verified. No investigation was started.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="panel live-agreement-dialog"
      aria-labelledby="live-agreement-heading"
      onCancel={event => { event.preventDefault(); request.current?.abort(); onClose(); }}
    >
      <form onSubmit={submit}>
        <h2 id="live-agreement-heading" className="panel-title">Before running a live investigation</h2>
        <p>Reports are informational. Cryptocurrency markets are volatile, and evidence coverage can be incomplete.</p>
        <p>Read the <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Use</a> and <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>. Both links open in a new tab.</p>
        <label className="live-agreement-choice">
          <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
          <span>I agree to the Terms of Use and acknowledge the Privacy Policy ({liveAgreementVersion}).</span>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="product-actions">
          <button type="button" className="btn" onClick={() => { request.current?.abort(); onClose(); }}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!accepted || pending}>Agree and run trace</button>
        </div>
      </form>
    </dialog>
  );
}
