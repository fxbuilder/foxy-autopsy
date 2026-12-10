import type { ReactNode } from 'react';
import './globals.css';
import { TerminalShell } from '../src/components/TerminalShell.tsx';

export const metadata = {
  title: 'FOXY AUTOPSY — Violet Intelligence',
  description:
    'Deterministic, evidence-driven Solana on-chain forensics workstation. Follow the money. Verify finalized proof.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TerminalShell>{children}</TerminalShell>
      </body>
    </html>
  );
}
