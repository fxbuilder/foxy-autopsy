'use client';

import type { IncidentReference } from '../shared/forensics.ts';

export function IncidentButton({ reference, onOpen }: { reference: IncidentReference; onOpen: (reference: IncidentReference) => void }) {
  return <button type="button" className="btn btn-sm" data-incident-kind={reference.kind} onClick={() => onOpen(reference)}>
    {reference.kind === 'liquidity_event' ? 'Open liquidity event' : 'Open capital transaction'}
  </button>;
}
