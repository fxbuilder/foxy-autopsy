'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import foxyAvatar from '../../app/brand/9dff1b0b-ddaa-424b-aa37-9580c1f8f0f4.png';
import { dataAttribution } from '../shared/contract.ts';

export function TerminalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <MotionConfig reducedMotion="user">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="terminal-header">
        <div className="terminal-header-inner">
          <div className="brand-group">
            <Link href="/" className="brand-link">
              <span className="brand-avatar-frame">
                <img
                  src={foxyAvatar.src}
                  alt="FOXY AUTOPSY emblem"
                  width={34}
                  height={34}
                  className="brand-avatar-img"
                />
              </span>
              <span>
                FOXY<span className="brand-word-secondary"> AUTOPSY</span>
              </span>
            </Link>
          </div>

          <nav className="header-nav" aria-label="Primary navigation">
            <Link href="/" className="nav-link" aria-current={pathname === '/' ? 'page' : undefined}>
              Terminal
            </Link>
            <Link
              href="/methodology"
              className="nav-link"
              aria-current={pathname === '/methodology' ? 'page' : undefined}
            >
              Methodology
            </Link>
            <Link
              href="/judges"
              className="nav-link"
              aria-current={pathname === '/judges' ? 'page' : undefined}
            >
              Judges
            </Link>
            <a
              href={dataAttribution.href}
              target="_blank"
              rel="noopener noreferrer"
              className="attribution-link header-coingecko-desktop"
            >
              <span>{dataAttribution.label}</span>
              <ArrowUpRight size={13} strokeWidth={1.7} aria-hidden="true" />
            </a>
          </nav>
        </div>
      </header>

      <main id="main-content" className={pathname === '/' ? 'main-container' : 'main-container main-container--workspace'}>
        {children}
      </main>

      <footer className="terminal-footer">
        <div className="terminal-footer-inner">
          <div>
            <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>FOXY AUTOPSY</strong> · Deterministic
            Solana forensics · Ephemeral request-bound execution
          </div>
          <div style={{ display: 'flex', gap: '1.15rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <Link href="/terms" aria-current={pathname === '/terms' ? 'page' : undefined}>Terms of Use</Link>
            <Link href="/privacy" aria-current={pathname === '/privacy' ? 'page' : undefined}>Privacy Policy</Link>
            <a href={dataAttribution.href} target="_blank" rel="noopener noreferrer">
              {dataAttribution.label}
            </a>
            <a href="https://solana.com/developers/docs/rpc/http/gettransaction" target="_blank" rel="noopener noreferrer">
              Finalized Solana RPC Verification
            </a>
          </div>
        </div>
      </footer>
    </MotionConfig>
  );
}
