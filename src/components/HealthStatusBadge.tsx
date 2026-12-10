'use client';

import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';

type HealthState = 'checking' | 'ok' | 'unavailable' | 'unreachable';

export function HealthStatusBadge() {
  const [status, setStatus] = useState<HealthState>('checking');

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/health', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        const body = (await res.json().catch(() => null)) as { status?: unknown } | null;
        if (controller.signal.aborted) return;
        if (res.ok && body?.status === 'ok') setStatus('ok');
        else setStatus('unavailable');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unreachable');
      });
    return () => controller.abort();
  }, []);

  const cls =
    status === 'ok'
      ? 'badge badge-sufficient'
      : status === 'unavailable'
        ? 'badge badge-failed'
        : status === 'unreachable'
          ? 'badge badge-partial'
          : 'badge badge-neutral';

  const label =
    status === 'ok'
      ? 'App infrastructure check passed'
      : status === 'unavailable'
        ? 'App infrastructure check failed'
        : status === 'unreachable'
          ? 'App health endpoint unreachable'
          : 'Checking app infrastructure…';

  const detail =
    status === 'ok'
      ? 'The app health endpoint responded and its configured runtime checks passed. Live provider authorization, available quota, and connectivity are unverified.'
      : 'The app did not report a passing infrastructure check.';

  return (
    <span className={cls} role="status" aria-live="polite" data-health-status={status} title={detail}>
      <Activity size={12} strokeWidth={1.9} aria-hidden="true" />
      <span className="mono">{label}</span>
    </span>
  );
}
