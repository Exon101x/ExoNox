import { useMemo, useState } from 'react';
import { Download, ScrollText, Activity } from 'lucide-react';
import { formatTimestampInTz, serializeCsv, triggerTextDownload } from '../lib/metrics.ts';
import { toTimestampMs } from '../lib/firestore-helpers.ts';
import type { AuditLogEntry, Monitor } from '../types/pulsewatch.ts';

interface AuditLogsViewProps {
  auditLogs: AuditLogEntry[];
  monitors: Monitor[];
  timeZone: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => Promise<void>;
}

type LogTab = 'WORKSPACE' | 'CHECKS';

export function AuditLogsView({
  auditLogs,
  monitors,
  timeZone,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: AuditLogsViewProps) {
  const [tab, setTab] = useState<LogTab>('WORKSPACE');
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<'ALL' | 'PASS' | 'FAIL'>('ALL');
  const [visibleCount, setVisibleCount] = useState(25);

  const filteredAudit = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (!q) return true;
      return `${entry.actor} ${entry.action} ${entry.target} ${entry.details}`.toLowerCase().includes(q);
    });
  }, [auditLogs, search]);

  const checkRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const flattened = monitors.flatMap((m) =>
      (m.recentLatencies ?? []).map((pt, i) => ({
        id: `${m.id}_${pt.ts}_${i}`,
        monitorName: m.name,
        checkType: m.checkType ?? 'HTTP',
        ts: pt.ts,
        ms: pt.ms,
        isUp: pt.isUp,
        code: pt.code,
        err: pt.err,
      })),
    );
    return flattened
      .sort((a, b) => b.ts - a.ts)
      .filter((row) => {
        if (resultFilter === 'PASS' && !row.isUp) return false;
        if (resultFilter === 'FAIL' && row.isUp) return false;
        if (!q) return true;
        return `${row.monitorName} ${row.code} ${row.err}`.toLowerCase().includes(q);
      });
  }, [monitors, search, resultFilter]);

  function handleExport() {
    if (tab === 'WORKSPACE') {
      const csv = serializeCsv(
        ['Time', 'Actor', 'Action', 'Target', 'Details'],
        filteredAudit.map((entry) => [
          formatTimestampInTz(toTimestampMs(entry.createdAt), timeZone),
          entry.actor,
          entry.action,
          entry.target,
          entry.details,
        ]),
      );
      triggerTextDownload('pulsewatch-audit-log.csv', csv, 'text/csv;charset=utf-8');
    } else {
      const csv = serializeCsv(
        ['Time', 'Monitor', 'Type', 'Result', 'Code', 'Latency (ms)', 'Error'],
        checkRows.map((r) => [
          formatTimestampInTz(r.ts, timeZone),
          r.monitorName,
          r.checkType,
          r.isUp ? 'PASS' : 'FAIL',
          r.code || '',
          r.ms,
          r.err || 'OK',
        ]),
      );
      triggerTextDownload('pulsewatch-check-history.csv', csv, 'text/csv;charset=utf-8');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display fluid-page-title font-bold text-white">Audit &amp; Check Logs</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Review workspace activity and cross-monitor probe results in {timeZone}.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg">
          <button
            type="button"
            onClick={() => {
              setTab('WORKSPACE');
              setVisibleCount(25);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'WORKSPACE' ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            Workspace audit ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('CHECKS');
              setVisibleCount(25);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'CHECKS' ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Probe history ({checkRows.length})
          </button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:max-w-md justify-end min-w-0">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'WORKSPACE' ? 'Search action, target, actor...' : 'Search monitor, error, code...'}
            className="w-full ops-input rounded-lg px-3 py-2 text-xs"
          />
          {tab === 'CHECKS' && (
            <select
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value as 'ALL' | 'PASS' | 'FAIL')}
              aria-label="Filter probe result"
              className="ops-input rounded-lg px-2.5 py-2 text-xs font-mono"
            >
              <option value="ALL">ALL</option>
              <option value="PASS">PASS</option>
              <option value="FAIL">FAIL</option>
            </select>
          )}
        </div>
      </div>

      <div className="ops-panel rounded-xl overflow-hidden">
        {tab === 'WORKSPACE' ? (
          filteredAudit.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#64748B]">
              No audit events recorded yet. Actions like creating monitors, revoking API keys, or updating channels appear here.
            </p>
          ) : (
            <>
              {/* Mobile audit event cards */}
              <div className="md:hidden divide-y divide-white/[0.06]">
                {filteredAudit.slice(0, visibleCount).map((entry) => (
                  <div key={entry.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-mono text-[#60A5FA] font-medium break-anywhere">{entry.action}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[#64748B] shrink-0">
                        {formatTimestampInTz(toTimestampMs(entry.createdAt), timeZone)}
                      </span>
                    </div>
                    <p className="text-sm text-white font-medium break-anywhere">{entry.target}</p>
                    <p className="text-[11px] font-mono text-[#94A3B8] break-anywhere">{entry.actor}</p>
                    {entry.details && (
                      <p className="text-[11px] font-mono text-[#64748B] break-anywhere pt-1 border-t border-white/[0.06]">
                        {entry.details}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop audit table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                      <th className="px-5 py-3">Time</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {filteredAudit.slice(0, visibleCount).map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#141923]/60">
                        <td className="px-5 py-2.5 font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                          {formatTimestampInTz(toTimestampMs(entry.createdAt), timeZone)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#60A5FA] whitespace-nowrap">{entry.action}</td>
                        <td className="px-4 py-2.5 text-white">{entry.target}</td>
                        <td className="px-4 py-2.5 font-mono text-[#94A3B8] truncate max-w-[180px]">{entry.actor}</td>
                        <td className="px-4 py-2.5 font-mono text-[#64748B] truncate max-w-xs">{entry.details || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : checkRows.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748B]">No matching probe results.</p>
        ) : (
          <>
            {/* Mobile probe history cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {checkRows.slice(0, visibleCount).map((row) => (
                <div key={row.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white break-words">{row.monitorName}</p>
                      <p className="text-[11px] font-mono tabular-nums text-[#64748B] mt-0.5">
                        {formatTimestampInTz(row.ts, timeZone)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-semibold ${
                        row.isUp ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {row.isUp ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-[#CBD5E1]">
                    <span>Code: {row.code || '—'}</span>
                    <span>Latency: {row.ms ? `${row.ms} ms` : '—'}</span>
                  </div>
                  <p className="text-[11px] font-mono text-[#64748B] break-anywhere">
                    {row.err || 'OK'}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop probe history table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                    <th className="px-5 py-3">Time</th>
                    <th className="px-4 py-3">Monitor</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-4 py-3 text-right">Code</th>
                    <th className="px-4 py-3 text-right">Latency</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {checkRows.slice(0, visibleCount).map((row) => (
                    <tr key={row.id} className="hover:bg-[#141923]/60">
                      <td className="px-5 py-2.5 font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                        {formatTimestampInTz(row.ts, timeZone)}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-white whitespace-nowrap">{row.monitorName}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={row.isUp ? 'text-[#4ADE80] font-medium' : 'text-[#F87171] font-semibold'}>
                          {row.isUp ? 'Pass' : 'Fail'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">{row.code || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                        {row.ms ? `${row.ms} ms` : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#64748B] truncate max-w-xs">{row.err || 'OK'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {((tab === 'WORKSPACE' ? filteredAudit.length : checkRows.length) > visibleCount ||
          (tab === 'WORKSPACE' && hasMore && onLoadMore)) && (
          <div className="p-3 border-t border-white/[0.06] text-center">
            {(tab === 'WORKSPACE' ? filteredAudit.length : checkRows.length) > visibleCount ? (
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 25)}
                className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
              >
                Show more
              </button>
            ) : (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => {
                  if (!onLoadMore) return;
                  void onLoadMore().then(() => {
                    setVisibleCount((prev) => prev + 50);
                  });
                }}
                className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
              >
                {loadingMore ? 'Loading...' : 'Load older audit logs'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
