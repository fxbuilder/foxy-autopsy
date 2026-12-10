'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CaseReportView } from './CaseReportView.tsx';
import { InvestigationHome } from './InvestigationHome.tsx';
import { LiveWorkspace, type ActiveToolState } from './LiveWorkspace.tsx';
import { LiveAgreementDialog } from './LiveAgreementDialog.tsx';
import { MintInputBar } from './MintInputBar.tsx';
import { consumeInvestigationStream, type StreamFailure } from '../lib/stream.ts';
import { ALL_SYNTHETIC_CASES, type SyntheticCase } from '../lib/synthetic-cases.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { isSolanaAddress } from '../shared/solana.ts';
import type { FindingsUpdate, InvestigationEvent, Report, TraceStep } from '../shared/contract.ts';
import type { ProfileId } from '../shared/profiles.ts';

type WorkspaceMode = 'home' | 'streaming' | 'report';

export function TerminalApp() {
  const [mode, setMode] = useState<WorkspaceMode>('home');
  const [mintInput, setMintInput] = useState('');
  const [profile, setProfile] = useState<ProfileId>('standard');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [agreementConfirmed, setAgreementConfirmed] = useState(false);
  const [pendingAgreement, setPendingAgreement] = useState<{ mint: string; profile: ProfileId } | null>(null);

  const [activeMint, setActiveMint] = useState<string>('');
  const [activeProfile, setActiveProfile] = useState<ProfileId>('standard');
  const [runId, setRunId] = useState<string | null>(null);
  const [isSynthetic, setIsSynthetic] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [activeTools, setActiveTools] = useState<ActiveToolState[]>([]);
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [failure, setFailure] = useState<StreamFailure | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [provisional, setProvisional] = useState<FindingsUpdate | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const replayTimersRef = useRef<number[]>([]);

  function clearAsyncWork() {
    abortRef.current?.abort();
    abortRef.current = null;
    for (const timer of replayTimersRef.current) {
      window.clearTimeout(timer);
    }
    replayTimersRef.current = [];
  }

  function clearStaleUrlFragment() {
    if (typeof window === 'undefined' || !window.location.hash) return;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    );
  }

  useEffect(() => {
    return () => clearAsyncWork();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const demoId = params.get('demo');
    if (!demoId) return;
    const match = ALL_SYNTHETIC_CASES.find(c => c.id === demoId);
    if (!match) return;
    const play = params.get('mode') === 'stream' ? 'stream' : 'instant';
    handleSelectSynthetic(match, play);
    // Clean URL query and any stale fragment after opening so refresh stays predictable
    window.history.replaceState({}, '', '/');
  }, []);

  useEffect(() => {
    if (mode !== 'home') clearStaleUrlFragment();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [mode]);

  useEffect(() => {
    if (!isRunning) return;
    const started = Date.now();
    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 150);
    return () => window.clearInterval(interval);
  }, [isRunning]);

  function applyEvent(event: InvestigationEvent) {
    switch (event.type) {
      case 'started':
        setRunId(event.id);
        if (event.profile) setActiveProfile(event.profile);
        break;
      case 'tool_started':
        setActiveTools(current => [
          ...current,
          {
            step: event.step,
            tool: event.tool,
            gap: event.gap,
            reason: event.reason,
            basisEvidenceIds: event.basisEvidenceIds,
          },
        ]);
        break;
      case 'step':
        setActiveTools(current => current.filter(tool => tool.step !== event.trace.step));
        setSteps(prev => (prev.some(s => s.step === event.trace.step) ? prev : [...prev, event.trace]));
        break;
      case 'findings':
        setProvisional(event.update);
        break;
      case 'report':
        setActiveTools([]);
        setProvisional(null);
        setReport(event.report);
        setIsRunning(false);
        setMode('report');
        break;
      case 'error':
        setActiveTools([]);
        setProvisional(null);
        setIsRunning(false);
        setFailure({ kind: 'api_error', code: event.error.code, message: event.error.message });
        break;
    }
  }

  function startLiveInvestigation(rawMint: string) {
    const clean = rawMint.trim();
    if (!isSolanaAddress(clean)) {
      setValidationError('Enter a valid 32-byte base58-encoded Solana mint address before running.');
      return;
    }
    if (isExampleIdentifier(clean)) {
      setValidationError('This is an example mint. Enter a real Solana token address to run a live trace.');
      return;
    }
    if (!agreementConfirmed) {
      setPendingAgreement({ mint: clean, profile });
      return;
    }
    void runLiveInvestigation(clean, profile);
  }

  async function runLiveInvestigation(clean: string, selectedProfile: ProfileId) {
    clearAsyncWork();
    clearStaleUrlFragment();
    const controller = new AbortController();
    abortRef.current = controller;

    setValidationError(null);
    setMintInput(clean);
    setActiveMint(clean);
    setActiveProfile(selectedProfile);
    setRunId(null);
    setIsSynthetic(false);
    setActiveTools([]);
    setSteps([]);
    setFailure(null);
    setProvisional(null);
    setReport(null);
    setElapsedMs(0);
    setIsRunning(true);
    setMode('streaming');

    const result = await consumeInvestigationStream({
      mint: clean,
      profile: selectedProfile,
      signal: controller.signal,
      onEvent: event => { if (abortRef.current === controller && !controller.signal.aborted) applyEvent(event); },
    });

    if (controller !== abortRef.current) return;
    setIsRunning(false);
    if (result.failure) {
      if (result.failure.code === 'agreement_required') setAgreementConfirmed(false);
      setProvisional(null);
      setFailure(result.failure);
    }
  }

  function handleSelectSynthetic(demo: SyntheticCase, playMode: 'stream' | 'instant') {
    clearAsyncWork();
    clearStaleUrlFragment();
    setValidationError(null);
    setMintInput('');
    setActiveMint(demo.report.mint);
    setActiveProfile(demo.report.meta.profile ?? 'standard');
    setIsSynthetic(true);
    setFailure(null);
    setProvisional(null);

    if (playMode === 'instant') {
      setRunId(demo.report.id);
      setSteps(demo.report.trace);
      setActiveTools([]);
      setReport(demo.report);
      setIsRunning(false);
      setMode('report');
      return;
    }

    setRunId(demo.report.id);
    setSteps([]);
    setActiveTools([]);
    setReport(null);
    setElapsedMs(0);
    setIsRunning(true);
    setMode('streaming');

    demo.events.forEach((event, index) => {
      const timerId = window.setTimeout(() => {
        applyEvent(event);
      }, index * 240);
      replayTimersRef.current.push(timerId);
    });
  }

  function handleCancel() {
    clearAsyncWork();
    setIsRunning(false);
    setActiveTools([]);
    setProvisional(null);
    setFailure({
      kind: 'cancelled',
      message: 'Investigation stream cancelled. Acknowledged steps remain visible below.',
    });
  }

  function handleResetHome() {
    clearAsyncWork();
    clearStaleUrlFragment();
    setMode('home');
    setIsRunning(false);
    setActiveTools([]);
    setFailure(null);
    setProvisional(null);
    setReport(null);
    setSteps([]);
    setIsSynthetic(false);
    setValidationError(null);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem', paddingTop: mode === 'home' ? 0 : '1.5rem' }}>
      {pendingAgreement && (
        <LiveAgreementDialog
          onClose={() => setPendingAgreement(null)}
          onAccept={() => {
            setAgreementConfirmed(true);
            setPendingAgreement(null);
            void runLiveInvestigation(pendingAgreement.mint, pendingAgreement.profile);
          }}
        />
      )}
      {mode !== 'home' && (
        <section aria-label="Investigation command bar" className="workspace-command-strip">
          <MintInputBar
            mint={mintInput}
            profile={profile}
            onProfileChange={setProfile}
            onMintChange={val => {
              setMintInput(val);
              if (validationError) setValidationError(null);
            }}
            onSubmit={startLiveInvestigation}
            onCancel={handleCancel}
            onReset={handleResetHome}
            isRunning={isRunning}
            hasActiveSession
            validationError={validationError}
            compact
          />
        </section>
      )}

      <AnimatePresence mode="wait">
        {mode === 'home' && (
          <motion.div
            key="workspace-home"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <InvestigationHome
              mint={mintInput}
              profile={profile}
              onProfileChange={setProfile}
              onMintChange={val => {
                setMintInput(val);
                if (validationError) setValidationError(null);
              }}
              onSubmitLive={startLiveInvestigation}
              onSelectSynthetic={handleSelectSynthetic}
              validationError={validationError}
              transitioning={isRunning}
            />
          </motion.div>
        )}

        {mode === 'streaming' && (
          <motion.div
            key="workspace-streaming"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <LiveWorkspace
              mint={activeMint}
              runId={runId}
              isSynthetic={isSynthetic}
              isRunning={isRunning}
              elapsedMs={elapsedMs}
              activeTools={activeTools}
              profile={activeProfile}
              steps={steps}
              provisional={provisional}
              failure={failure}
              onCancel={handleCancel}
              onRetryLive={() => startLiveInvestigation(activeMint)}
              onResetHome={handleResetHome}
            />
          </motion.div>
        )}

        {mode === 'report' && report && (
          <motion.div
            key={`workspace-report-${report.id}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <CaseReportView
              report={report}
              isSynthetic={isSynthetic}
              onResetHome={handleResetHome}
              onRestartInvestigation={!isSynthetic ? () => startLiveInvestigation(report.mint) : undefined}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
