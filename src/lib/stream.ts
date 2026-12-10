import type { ApiError, InvestigationEvent, Report } from '../shared/contract.ts';
import type { ProfileId } from '../shared/profiles.ts';
import { validFindings, validFindingsUpdate, validHypothesis } from '../shared/findings-validation.ts';

export type StreamFailure = {
  kind: 'api_error' | 'stream_interrupted' | 'timeout' | 'cancelled' | 'network_error' | 'invalid_stream';
  code?: string;
  message: string;
  retryAfterSeconds?: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const returnedReport = (value: unknown): value is Report => isRecord(value) && value.contractVersion === '1' &&
  typeof value.id === 'string' && typeof value.mint === 'string' && ['completed', 'partial', 'unavailable'].includes(String(value.state)) &&
  Array.isArray(value.evidence) && Array.isArray(value.hypotheses) && value.hypotheses.every(validHypothesis) &&
  (value.findings === undefined || validFindings(value.findings, value.evidence)) &&
  Array.isArray(value.timeline) && Array.isArray(value.trace) &&
  Array.isArray(value.limitations) && isRecord(value.graph) && Array.isArray(value.graph.nodes) && Array.isArray(value.graph.edges) &&
  isRecord(value.verdict) && Array.isArray(value.verdict.evidenceIds) && typeof value.verdict.summary === 'string' &&
  isRecord(value.meta) && isRecord(value.attribution) && value.attribution.href === 'https://www.coingecko.com/en/api';
const unreadable: StreamFailure = { kind: 'invalid_stream', message: 'The server returned an unreadable investigation response.' };

export function createNdjsonLineSplitter() {
  let buffer = '';
  return {
    push(chunk: string): { lines: string[]; invalidLines: number } {
      buffer += chunk;
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      return {
        lines: parts.map(line => line.trim()).filter(Boolean),
        invalidLines: 0,
      };
    },
    flush(): string[] {
      const tail = buffer.trim();
      buffer = '';
      return tail ? [tail] : [];
    },
  };
}

export function parseInvestigationEventLine(line: string): InvestigationEvent | null {
  try {
    const parsed = JSON.parse(line) as Partial<InvestigationEvent> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return null;
    if (
      parsed.type === 'started' &&
      typeof parsed.id === 'string' &&
      typeof parsed.mint === 'string' &&
      parsed.state === 'running'
    ) {
      return parsed as InvestigationEvent;
    }
    if (
      parsed.type === 'tool_started' &&
      typeof parsed.id === 'string' &&
      typeof parsed.step === 'number' &&
      typeof parsed.tool === 'string' &&
      typeof parsed.gap === 'string' &&
      typeof parsed.reason === 'string'
    ) {
      return parsed as InvestigationEvent;
    }
    if (
      parsed.type === 'step' &&
      typeof parsed.id === 'string' &&
      parsed.trace &&
      Array.isArray(parsed.trace.revisions) && parsed.trace.revisions.every(validHypothesis)
    ) {
      return parsed as InvestigationEvent;
    }
    if (parsed.type === 'findings' && typeof parsed.id === 'string' && parsed.phase === 'provisional' && validFindingsUpdate(parsed.update)) return parsed as InvestigationEvent;
    if (
      parsed.type === 'report' &&
      typeof parsed.id === 'string' &&
      returnedReport(parsed.report) &&
      parsed.report.id === parsed.id
    ) {
      return parsed as InvestigationEvent;
    }
    if (
      parsed.type === 'error' &&
      parsed.error &&
      typeof parsed.error === 'object' &&
      typeof parsed.error.message === 'string'
    ) {
      return parsed as InvestigationEvent;
    }
    return null;
  } catch {
    return null;
  }
}

export async function consumeInvestigationStream(options: {
  mint: string;
  profile?: ProfileId;
  signal: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  onEvent: (event: InvestigationEvent) => void;
}): Promise<{ report: Report | null; failure: StreamFailure | null }> {
  const { mint, profile = 'standard', signal, timeoutMs = 52_000, fetchImpl = fetch, onEvent } = options;
  const matchesReport = (report: Report) => report.mint === mint && (report.meta.profile ?? 'standard') === profile;
  const timeoutController = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  const combinedSignal = AbortSignal.any([signal, timeoutController.signal]);

  try {
    const response = await fetchImpl('/api/investigations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/x-ndjson',
      },
      body: JSON.stringify(profile === 'standard' ? { mint } : { mint, profile }),
      signal: combinedSignal,
      cache: 'no-store',
    });

    if (!response.ok) {
      let apiError: ApiError | undefined;
      try {
        const body = (await response.json()) as { error?: ApiError };
        apiError = body?.error;
      } catch {
        // Leave fallback message when body is not JSON.
      }
      const retryHeader = response.headers.get('Retry-After');
      const retryAfterSeconds = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : undefined;
      return {
        report: null,
        failure: {
          kind: 'api_error',
          code: apiError?.code,
          message: apiError?.message ?? `Investigation request rejected with HTTP ${response.status}.`,
          retryAfterSeconds,
        },
      };
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('application/json')) {
      const report: unknown = await response.json().catch(() => null);
      if (!returnedReport(report) || !matchesReport(report)) return { report: null, failure: unreadable };
      onEvent({ type: 'report', id: report.id, report });
      return { report, failure: null };
    }

    if (!contentType.includes('application/x-ndjson')) return { report: null, failure: unreadable };

    if (!response.body) {
      return {
        report: null,
        failure: { kind: 'stream_interrupted', message: 'Server opened an empty response body.' },
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const splitter = createNdjsonLineSplitter();
    let terminalReport: Report | null = null;
    let terminalFailure: StreamFailure | null = null;
    let malformedCount = 0;
    let receivedBytes = 0;
    let runId: string | undefined;

    const handleLine = (line: string) => {
      const event = parseInvestigationEventLine(line);
      if (!event || (event.type === 'started' && (event.mint !== mint || (event.profile ?? 'standard') !== profile || runId !== undefined)) ||
        (event.type === 'findings' && (!runId || event.update.evidence.some(item => item.entity.mint !== mint))) ||
        (event.type !== 'error' && runId !== undefined && event.id !== runId) ||
        (event.type === 'report' && !matchesReport(event.report))) {
        malformedCount++;
        return;
      }
      if (event.type === 'started') runId = event.id;
      onEvent(event);
      if (event.type === 'report') terminalReport = event.report;
      if (event.type === 'error') {
        terminalFailure = {
          kind: 'api_error',
          code: event.error.code,
          message: event.error.message,
        };
      }
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedBytes += value.byteLength;
        if (receivedBytes > 4 * 1024 * 1024) {
          void reader.cancel().catch(() => {});
          return { report: null, failure: unreadable };
        }
        const text = decoder.decode(value, { stream: true });
        for (const line of splitter.push(text).lines) {
          handleLine(line);
          if (terminalReport || terminalFailure) break;
        }
        if (terminalReport || terminalFailure) {
          void reader.cancel().catch(() => {});
          return { report: terminalReport, failure: terminalFailure };
        }
      }
      const tail = decoder.decode();
      if (tail) {
        for (const line of splitter.push(tail).lines) handleLine(line);
      }
      for (const line of splitter.flush()) handleLine(line);
    } finally {
      reader.releaseLock();
    }

    if (terminalFailure) return { report: terminalReport, failure: terminalFailure };
    if (terminalReport) return { report: terminalReport, failure: null };
    if (malformedCount > 0) {
      return {
        report: null,
        failure: { kind: 'invalid_stream', message: 'The event stream ended with unreadable records.' },
      };
    }
    return {
      report: null,
      failure: {
        kind: 'stream_interrupted',
        message: 'The investigation stream closed before returning a final report. Any acknowledged steps are preserved below.',
      },
    };
  } catch (caught) {
    if (signal.aborted) {
      return {
        report: null,
        failure: {
          kind: 'cancelled',
          message: 'Investigation stream cancelled in this browser session. Acknowledged progress is preserved below.',
        },
      };
    }
    if (timedOut || (caught instanceof DOMException && caught.name === 'AbortError')) {
      return {
        report: null,
        failure: {
          kind: 'timeout',
          message: 'Client stream ceiling elapsed before a terminal report arrived. You can retry the request.',
        },
      };
    }
    return {
      report: null,
      failure: {
        kind: 'network_error',
        message: 'Network connection interrupted while reading the investigation stream.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
