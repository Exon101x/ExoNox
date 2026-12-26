import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  Pencil,
  Trash2,
  AlertOctagon,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  CalendarClock,
  Copy,
  Check,
  Radio,
} from 'lucide-react';
import {
  calculateLatencyPercentiles,
  calculateUptimePercentage,
  formatIntervalLabel,
  formatRelativeTime,
} from '../lib/metrics.ts';
import { copyToClipboard } from '../lib/clipboard.ts';
import { fetchMonitorChecks } from '../lib/pulsewatch-api.ts';
import { mergeById, type FirestoreCursor } from '../lib/firestore-helpers.ts';
import { formatUserError } from '../lib/firebase.ts';
import type { AlertChannel, HealthCheckLog, Monitor, TimeRange } from '../types/pulsewatch.ts';
import { MonitorStatusText } from './StatusIndicator.tsx';
import { LatencyChart } from './LatencyChart.tsx';
import { UptimeBar } from './UptimeBar.tsx';

interface MonitorDetailViewProps {
  monitor: Monitor;
  ownerUid: string;
  checking: boolean;
  channels?: AlertChannel[];
  inMaintenance?: boolean;
  readOnly?: boolean;
  onBack: () => void;
  onRunCheck: () => Promise<void>;
  onSimulateFailure: () => Promise<void>;
  onTogglePause: () => Promise<void>;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}

function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'object' && ts !== null) {
    if ('toDate' in ts && typeof (ts as { toDate?: unknown }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
    if (ts instanceof Date) {
      return ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    if ('seconds' in ts && typeof (ts as { seconds?: unknown }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
  }
  if (typeof ts === 'number') {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  return '—';
}

export function MonitorDetailView({
  monitor,
  ownerUid,
  checking,
  channels = [],
  inMaintenance = false,
  readOnly = false,
  onBack,
  onRunCheck,
  onSimulateFailure,
  onTogglePause,
  onEdit,
  onDelete,
}: MonitorDetailViewProps) {
  const [range, setRange] = useState<TimeRange>('24h');
  const [checks, setChecks] = useState<HealthCheckLog[]>([]);
  const [loadingChecks, setLoadingChecks] = useState(true);
  const [loadingMoreChecks, setLoadingMoreChecks] = useState(false);
  const [hasMoreChecks, setHasMoreChecks] = useState(false);
  const checksCursorRef = useRef<FirestoreCursor>(null);
  const olderChecksRef = useRef<HealthCheckLog[]>([]);
  const lastMonitorIdRef = useRef<string>(monitor.id);
  const [checksError, setChecksError] = useState('');
  const [actionError, setActionError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [hbCopied, setHbCopied] = useState<'url' | 'curl' | null>(null);
  const [hbPinging, setHbPinging] = useState(false);
  const [hbFeedback, setHbFeedback] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const percentiles = calculateLatencyPercentiles(monitor.recentLatencies);
  const uptime = calculateUptimePercentage(monitor.dailyHistory, range, monitor.recentLatencies);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!confirmDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) setConfirmDelete(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDelete, deleting]);

  useEffect(() => {
    let active = true;
    const switchedMonitor = lastMonitorIdRef.current !== monitor.id;
    if (switchedMonitor) {
      lastMonitorIdRef.current = monitor.id;
      olderChecksRef.current = [];
      checksCursorRef.current = null;
      setHasMoreChecks(false);
      setLoadingChecks(true);
    } else if (olderChecksRef.current.length === 0) {
      setLoadingChecks(true);
    }
    setChecksError('');
    fetchMonitorChecks(monitor.id, ownerUid)
      .then((res) => {
        if (!active) return;
        if (olderChecksRef.current.length === 0) {
          checksCursorRef.current = res.cursor;
          setHasMoreChecks(res.hasMore);
        }
        setChecks(mergeById(res.items, olderChecksRef.current));
      })
      .catch((err) => {
        if (active) {
          if (switchedMonitor) setChecks([]);
          setChecksError(formatUserError(err, 'Unable to load recent health checks.'));
        }
      })
      .finally(() => {
        if (active) setLoadingChecks(false);
      });
    return () => {
      active = false;
    };
  }, [monitor.id, monitor.lastCheckedAt, ownerUid]);

  async function handleLoadMoreChecks() {
    if (loadingMoreChecks || !checksCursorRef.current) return;
    setLoadingMoreChecks(true);
    setChecksError('');
    try {
      const res = await fetchMonitorChecks(monitor.id, ownerUid, checksCursorRef.current);
      checksCursorRef.current = res.cursor;
      setHasMoreChecks(res.hasMore);
      olderChecksRef.current = mergeById(olderChecksRef.current, res.items);
      setChecks((prev) => mergeById(prev, res.items));
    } catch (err) {
      setChecksError(formatUserError(err, 'Unable to load older health checks.'));
    } finally {
      setLoadingMoreChecks(false);
    }
  }

  const threshold = monitor.failureThreshold ?? 2;
  const strikeDisplay = Math.min(threshold, monitor.consecutiveFailures);
  const sslWarnDays = monitor.sslAlertDays ?? 14;
  const checkType = monitor.checkType ?? 'HTTP';
  const slowWarnMs = monitor.latencyThresholdMs ?? 0;
  const isSlowNow = slowWarnMs > 0 && monitor.lastResponseMs > slowWarnMs;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to monitors
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display fluid-page-title font-bold text-white break-words min-w-0">{monitor.name}</h1>
            <MonitorStatusText status={monitor.currentStatus} consecutiveFailures={monitor.consecutiveFailures} />
            {inMaintenance && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA]">
                <CalendarClock className="w-3.5 h-3.5" />
                Maintenance
              </span>
            )}
          </div>
          <p className="text-xs font-mono text-[#64748B] truncate">
            {checkType}{checkType === 'HTTP' ? ` ${monitor.method}` : ''} · {monitor.url} · Every {formatIntervalLabel(monitor.intervalSeconds)}
            {checkType === 'HTTP'
              ? ` · Expects ${monitor.expectedStatus}${monitor.expectedStatusMax && monitor.expectedStatusMax > monitor.expectedStatus ? `-${monitor.expectedStatusMax}` : ''}`
              : ''}
            {' '}· Timeout {monitor.timeoutMs}ms
          </p>
          {isSlowNow && (
            <p className="text-xs font-mono text-[#FBBF24]">
              Latency warning: last probe {monitor.lastResponseMs} ms exceeded {slowWarnMs} ms threshold.
            </p>
          )}
          {(monitor.componentGroup || (monitor.tags && monitor.tags.length > 0)) && (
            <p className="text-xs text-[#94A3B8] pt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              {monitor.componentGroup && (
                <span>Group: <span className="text-[#CBD5E1]">{monitor.componentGroup}</span></span>
              )}
              {monitor.componentGroup && (monitor.tags?.length ?? 0) > 0 && (
                <span aria-hidden="true" className="text-[#475569]">·</span>
              )}
              {(monitor.tags ?? []).length > 0 && (
                <span className="font-mono text-[#94A3B8]">
                  {(monitor.tags ?? []).map((tag) => `#${tag}`).join('  ')}
                </span>
              )}
            </p>
          )}
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRunCheck}
              disabled={checking || monitor.isPaused}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking...' : 'Run check now'}
            </button>
            <button
              type="button"
              onClick={onSimulateFailure}
              disabled={checking || monitor.isPaused}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] disabled:opacity-50 text-[#FCA5A5] rounded-lg transition-colors whitespace-nowrap"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              Simulate failure
            </button>
            <button
              type="button"
              onClick={async () => {
                setActionError('');
                try {
                  await onTogglePause();
                } catch (err) {
                  setActionError(formatUserError(err, 'Unable to update monitor status.'));
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap"
            >
              {monitor.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {monitor.isPaused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={onEdit}
              aria-label="Edit monitor"
              className="p-2 border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete monitor"
              className="p-2 border border-white/[0.12] hover:border-[#DC2626]/50 hover:bg-[#DC2626]/10 text-[#94A3B8] hover:text-[#F87171] rounded-lg transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-2.5 text-xs text-[#FCA5A5]" role="alert">
          {actionError}
        </div>
      )}

      {/* KPI Strip with Uptime Range Toggle */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#94A3B8]">Health summary</span>
          <div className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg" role="group" aria-label="Uptime range">
            {(['24h', '7d', '30d'] as TimeRange[]).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={range === t}
                onClick={() => setRange(t)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors ${
                  range === t ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-white/[0.08] border border-white/[0.1] rounded-xl overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">Uptime ({range})</span>
          <p className="text-xl font-mono font-semibold tabular-nums text-white">{uptime.toFixed(2)}%</p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">p50 Median</span>
          <p className="text-xl font-mono font-semibold tabular-nums text-[#60A5FA]">
            {percentiles.p50 ? `${percentiles.p50} ms` : '—'}
          </p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">p95 Tail</span>
          <p className="text-xl font-mono font-semibold tabular-nums text-[#FBBF24]">
            {percentiles.p95 ? `${percentiles.p95} ms` : '—'}
          </p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">p99 Peak</span>
          <p className="text-xl font-mono font-semibold tabular-nums text-[#F87171]">
            {percentiles.p99 ? `${percentiles.p99} ms` : '—'}
          </p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1 col-span-2 lg:col-span-1">
          <span className="text-xs text-[#64748B]">Anti-flap strikes</span>
          <p className={`text-xl font-mono font-semibold tabular-nums ${strikeDisplay >= threshold ? 'text-[#F87171]' : strikeDisplay > 0 ? 'text-[#FBBF24]' : 'text-[#4ADE80]'}`}>
            {strikeDisplay}/{threshold}
          </p>
        </div>
        </div>
      </div>

      {/* SSL / TLS Health & Routing Strip */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="ops-panel rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            {monitor.sslError || (monitor.sslDaysRemaining !== undefined && monitor.sslDaysRemaining >= 0 && monitor.sslDaysRemaining <= sslWarnDays) ? (
              <ShieldAlert className={`w-4 h-4 ${monitor.sslError || (monitor.sslDaysRemaining ?? 0) < 7 ? 'text-[#F87171]' : 'text-[#FBBF24]'}`} />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#4ADE80]" />
            )}
            <span>SSL / TLS Certificate</span>
          </div>
          {checkType !== 'HTTP' || !monitor.url.startsWith('https://') ? (
            <p className="text-xs font-mono text-[#64748B]">Not applicable ({checkType})</p>
          ) : monitor.sslError ? (
            <p className="text-xs font-mono text-[#F87171] break-words">{monitor.sslError}</p>
          ) : monitor.sslDaysRemaining !== undefined && monitor.sslDaysRemaining >= 0 ? (
            <>
              <p
                className={`text-sm font-mono font-semibold tabular-nums ${
                  monitor.sslDaysRemaining < 7
                    ? 'text-[#F87171]'
                    : monitor.sslDaysRemaining <= sslWarnDays
                      ? 'text-[#FBBF24]'
                      : 'text-[#4ADE80]'
                }`}
              >
                {monitor.sslDaysRemaining} days remaining
              </p>
              <p className="text-[11px] font-mono text-[#64748B] truncate">
                {monitor.sslIssuer || 'Verified CA'}
                {monitor.sslValidTo ? ` · exp ${monitor.sslValidTo.slice(0, 10)}` : ''}
              </p>
            </>
          ) : (
            <p className="text-xs font-mono text-[#64748B]">Pending next check</p>
          )}
        </div>

        <div className="ops-panel rounded-xl p-4 space-y-1.5">
          <span className="text-xs text-[#64748B]">Assertions & Thresholds</span>
          {monitor.expectedKeyword || monitor.expectedJsonPath || (monitor.failOnSlowLatency && slowWarnMs > 0) ? (
            <div className="space-y-1 text-xs font-mono text-[#E2E8F0]">
              {monitor.expectedKeyword && (
                <p className="break-all">Contains &ldquo;{monitor.expectedKeyword}&rdquo;</p>
              )}
              {monitor.expectedJsonPath && (
                <p className="break-all">
                  JSON <span className="text-[#60A5FA]">{monitor.expectedJsonPath}</span>
                  {monitor.expectedJsonValue ? ` == "${monitor.expectedJsonValue}"` : ' is truthy'}
                </p>
              )}
              {monitor.failOnSlowLatency && slowWarnMs > 0 && (
                <p className="text-[#FBBF24]">Fail if latency &gt; {slowWarnMs} ms</p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#64748B]">
              {checkType === 'HEARTBEAT' ? 'Expects inbound cron check-in' : 'Status code check only'}
            </p>
          )}
        </div>

        <div className="ops-panel rounded-xl p-4 space-y-1.5">
          <span className="text-xs text-[#64748B]">Alert Routing</span>
          {!monitor.alertChannelIds || monitor.alertChannelIds.length === 0 ? (
            <p className="text-xs text-[#E2E8F0]">All enabled channels</p>
          ) : (
            <p className="text-xs text-[#E2E8F0] truncate">
              {monitor.alertChannelIds
                .map((id) => channels.find((c) => c.id === id)?.name ?? 'Removed channel')
                .join(', ')}
            </p>
          )}
        </div>
      </div>

      {checkType === 'HEARTBEAT' && monitor.heartbeatToken && (() => {
        const hbUrl = `${window.location.origin}/api/heartbeat/${monitor.heartbeatToken}`;
        const curlCmd = `curl -fsS -m 10 --retry 3 "${hbUrl}"`;
        const graceSec = monitor.heartbeatGraceSeconds ?? Math.max(60, monitor.intervalSeconds * 2);
        return (
          <div className="ops-panel rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#4ADE80]" />
                  <h2 className="text-sm font-semibold text-white">Heartbeat Check-in Endpoint</h2>
                </div>
                <p className="text-xs text-[#94A3B8]">
                  Grace window: {graceSec}s · Last check-in:{' '}
                  <span className="font-mono text-[#E2E8F0]">
                    {monitor.lastHeartbeatAt ? formatRelativeTime(monitor.lastHeartbeatAt, nowMs) : 'Never received'}
                  </span>
                </p>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  disabled={hbPinging}
                  onClick={async () => {
                    setHbPinging(true);
                    setHbFeedback('');
                    setActionError('');
                    try {
                      const resp = await fetch(`/api/heartbeat/${encodeURIComponent(monitor.heartbeatToken!)}`, {
                        method: 'POST',
                      });
                      const body = (await resp.json().catch(() => ({}))) as { error?: string; ok?: boolean };
                      if (resp.ok) {
                        setHbFeedback('Heartbeat ping received and accepted by server.');
                      } else {
                        setActionError(body.error || `Heartbeat ping failed (HTTP ${resp.status}).`);
                      }
                    } catch (err) {
                      setActionError(formatUserError(err, 'Unable to send test heartbeat ping.'));
                    } finally {
                      setHbPinging(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${hbPinging ? 'animate-spin' : ''}`} />
                  {hbPinging ? 'Pinging...' : 'Send test ping'}
                </button>
              )}
            </div>
            {hbFeedback && <p className="text-xs text-[#4ADE80]">{hbFeedback}</p>}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 bg-[#07090D] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#E2E8F0] overflow-x-auto">
                  {hbUrl}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(hbUrl);
                    if (ok) {
                      setHbCopied('url');
                      setTimeout(() => setHbCopied(null), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg shrink-0"
                >
                  {hbCopied === 'url' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                  {hbCopied === 'url' ? 'Copied' : 'Copy URL'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 bg-[#07090D] border border-white/[0.1] rounded-lg px-3 py-2 text-[11px] font-mono text-[#94A3B8] overflow-x-auto">
                  {`0 * * * * /usr/local/bin/my-job && ${curlCmd}`}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(curlCmd);
                    if (ok) {
                      setHbCopied('curl');
                      setTimeout(() => setHbCopied(null), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg shrink-0"
                >
                  {hbCopied === 'curl' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                  {hbCopied === 'curl' ? 'Copied' : 'Copy curl'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Latency Percentile Chart */}
      <div className="ops-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Latency Percentiles</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Measured server-side via monotonic clock · Last check {formatRelativeTime(monitor.lastCheckedAt, nowMs)}
            </p>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-mono text-[#94A3B8]">
            <span className="text-[#60A5FA]">— p50</span>
            <span className="text-[#FBBF24]">— p95</span>
            <span className="text-[#F87171]">-- p99</span>
          </div>
        </div>
        <LatencyChart points={monitor.recentLatencies} height={260} />
      </div>

      {/* 30-Day Uptime Bar */}
      <div className="ops-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">30-Day Daily Uptime</h2>
          <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
            {calculateUptimePercentage(monitor.dailyHistory, '30d', monitor.recentLatencies).toFixed(2)}% overall
          </span>
        </div>
        <UptimeBar dailyHistory={monitor.dailyHistory} height={32} />
      </div>

      {/* Recent Probe Log Table */}
      <div className="ops-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Recent Health Checks</h2>
          <span className="text-xs text-[#64748B]">{checks.length} loaded</span>
        </div>
        {loadingChecks ? (
          <div className="p-5 space-y-2.5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-9 bg-white/[0.04] rounded animate-pulse" />
            ))}
          </div>
        ) : checksError ? (
          <div className="p-6 text-xs text-[#FCA5A5]" role="alert">
            {checksError}
          </div>
        ) : checks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[#CBD5E1]">No check logs recorded yet</p>
            <p className="text-xs text-[#64748B] mt-1">Click &ldquo;Run check now&rdquo; to capture the first probe result.</p>
          </div>
        ) : (
          <>
            {/* Mobile health check event cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {checks.map((chk) => (
                <div key={chk.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-mono text-[11px] tabular-nums text-[#94A3B8]">
                      {formatTimestamp(chk.checkedAt)}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-semibold ${
                        chk.isUp ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {chk.isUp ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                    <span>HTTP: {chk.statusCode || '—'}</span>
                    <span>Latency: {chk.responseTimeMs ? `${chk.responseTimeMs} ms` : '—'}</span>
                  </div>
                  <p className="font-mono text-[11px] text-[#64748B] break-anywhere">
                    {chk.errorMessage || 'OK'}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop probe log table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                    <th className="px-5 py-3">Time</th>
                    <th className="px-5 py-3">Result</th>
                    <th className="px-5 py-3 text-right">HTTP Code</th>
                    <th className="px-5 py-3 text-right">Latency</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {checks.map((chk) => (
                    <tr key={chk.id} className="hover:bg-[#141923]/70 transition-colors">
                      <td className="px-5 py-2.5 font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                        {formatTimestamp(chk.checkedAt)}
                      </td>
                      <td className="px-5 py-2.5 whitespace-nowrap">
                        <span className={chk.isUp ? 'text-[#4ADE80] font-medium' : 'text-[#F87171] font-semibold'}>
                          {chk.isUp ? 'Pass' : 'Fail'}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-right text-[#CBD5E1]">
                        {chk.statusCode || '—'}
                      </td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-right text-[#CBD5E1]">
                        {chk.responseTimeMs ? `${chk.responseTimeMs} ms` : '—'}
                      </td>
                      <td className="px-5 py-2.5 font-mono text-[#64748B] truncate max-w-xs">
                        {chk.errorMessage || 'OK'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {hasMoreChecks && (
              <div className="p-3 border-t border-white/[0.06] text-center">
                <button
                  type="button"
                  disabled={loadingMoreChecks}
                  onClick={() => void handleLoadMoreChecks()}
                  className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                >
                  {loadingMoreChecks ? 'Loading...' : 'Load older checks'}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setConfirmDelete(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-monitor-title"
            className="ops-panel-elevated rounded-xl max-w-sm w-full p-6 space-y-4"
          >
            <h3 id="delete-monitor-title" className="text-base font-semibold text-white">Delete {monitor.name}?</h3>
            <p className="text-sm text-[#94A3B8]">
              This removes the monitor from your console and your public status page.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setActionError('');
                  try {
                    await onDelete();
                    setConfirmDelete(false);
                  } catch (err) {
                    setActionError(formatUserError(err, 'Unable to delete monitor.'));
                    setConfirmDelete(false);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white rounded-lg"
              >
                {deleting ? 'Deleting...' : 'Delete monitor'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
