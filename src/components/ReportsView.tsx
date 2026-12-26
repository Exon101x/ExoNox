import { useMemo, useState } from 'react';
import { Download, Printer, FileJson } from 'lucide-react';
import {
  calculateLatencyPercentiles,
  calculateSlaBudget,
  calculateUptimePercentage,
  formatDuration,
  serializeCsv,
  triggerTextDownload,
} from '../lib/metrics.ts';
import type { Monitor, TimeRange } from '../types/pulsewatch.ts';

interface ReportsViewProps {
  monitors: Monitor[];
}

const TARGET_OPTIONS = [99.0, 99.5, 99.9, 99.95, 99.99];

export function ReportsView({ monitors }: ReportsViewProps) {
  const [range, setRange] = useState<TimeRange>('30d');
  const [targetSla, setTargetSla] = useState<number>(99.9);

  const rows = useMemo(() => {
    return monitors.map((m) => {
      const actual = calculateUptimePercentage(m.dailyHistory, range, m.recentLatencies);
      const budget = calculateSlaBudget(actual, targetSla, range);
      const lat = calculateLatencyPercentiles(m.recentLatencies);
      return { monitor: m, actual, budget, lat };
    });
  }, [monitors, range, targetSla]);

  const summary = useMemo(() => {
    if (rows.length === 0) {
      return { avgUptime: 100, compliantCount: 0, breachedCount: 0 };
    }
    const avgUptime = Number(
      (rows.reduce((sum, r) => sum + r.actual, 0) / rows.length).toFixed(2),
    );
    const compliantCount = rows.filter((r) => r.budget.compliant).length;
    return {
      avgUptime,
      compliantCount,
      breachedCount: rows.length - compliantCount,
    };
  }, [rows]);

  function handleExportCsv() {
    const csv = serializeCsv(
      [
        'Monitor',
        'Type',
        'Group',
        'Status',
        `Uptime (${range}) %`,
        'SLA Target %',
        'Compliant',
        'Allowed Downtime (s)',
        'Estimated Downtime (s)',
        'Budget Remaining (s)',
        'p50 (ms)',
        'p95 (ms)',
        'p99 (ms)',
      ],
      rows.map(({ monitor, actual, budget, lat }) => [
        monitor.name,
        monitor.checkType ?? 'HTTP',
        monitor.componentGroup ?? '',
        monitor.currentStatus,
        actual.toFixed(2),
        targetSla.toFixed(2),
        budget.compliant ? 'YES' : 'NO',
        budget.allowedDowntimeSeconds,
        budget.estimatedDowntimeSeconds,
        budget.remainingSeconds,
        lat.p50,
        lat.p95,
        lat.p99,
      ]),
    );
    triggerTextDownload(`pulsewatch-sla-report-${range}.csv`, csv, 'text/csv;charset=utf-8');
  }

  function handleExportJson() {
    const payload = {
      generatedAt: new Date().toISOString(),
      range,
      targetSla,
      summary,
      monitors: rows.map(({ monitor, actual, budget, lat }) => ({
        id: monitor.id,
        name: monitor.name,
        checkType: monitor.checkType ?? 'HTTP',
        status: monitor.currentStatus,
        uptimePercent: actual,
        budget,
        latencyMs: lat,
      })),
    };
    triggerTextDownload(
      `pulsewatch-sla-report-${range}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display fluid-page-title font-bold text-white">SLA &amp; Uptime Reports</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Track error budgets, compliance status, and latency percentiles across your fleet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] disabled:opacity-45 text-[#CBD5E1] rounded-lg transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] disabled:opacity-45 text-[#CBD5E1] rounded-lg transition-colors"
          >
            <FileJson className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Print report
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 ops-panel rounded-xl p-4">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#94A3B8]">Window:</span>
          <div className="flex items-center gap-1 p-1 bg-[#07090D] border border-white/[0.08] rounded-lg">
            {(['24h', '7d', '30d'] as TimeRange[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setRange(t)}
                className={`px-2.5 py-1 text-xs font-mono rounded ${
                  range === t ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="sla-target" className="text-xs text-[#94A3B8]">
            SLA target:
          </label>
          <select
            id="sla-target"
            value={targetSla}
            onChange={(e) => setTargetSla(Number(e.target.value))}
            className="ops-input rounded-lg px-3 py-1.5 text-xs font-mono"
          >
            {TARGET_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}%
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-white/[0.08] border border-white/[0.1] rounded-xl overflow-hidden">
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">Average uptime ({range})</span>
          <p className="text-2xl font-mono font-semibold tabular-nums text-white">{summary.avgUptime.toFixed(2)}%</p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">Meeting {targetSla}% SLA</span>
          <p className="text-2xl font-mono font-semibold tabular-nums text-[#4ADE80]">{summary.compliantCount}</p>
        </div>
        <div className="bg-[#0E1219] p-4 space-y-1">
          <span className="text-xs text-[#64748B]">SLA breached</span>
          <p className={`text-2xl font-mono font-semibold tabular-nums ${summary.breachedCount > 0 ? 'text-[#F87171]' : 'text-[#94A3B8]'}`}>
            {summary.breachedCount}
          </p>
        </div>
      </div>

      <div className="ops-panel rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#64748B]">
            Add monitors to generate SLA uptime reports.
          </div>
        ) : (
          <>
            {/* Mobile stacked SLA cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {rows.map(({ monitor, actual, budget, lat }) => (
                <div key={monitor.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-white break-words">{monitor.name}</p>
                      <p className="text-[11px] font-mono text-[#64748B] mt-0.5 break-words">
                        {monitor.checkType ?? 'HTTP'}
                        {monitor.componentGroup ? ` · ${monitor.componentGroup}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-semibold ${
                        budget.compliant ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {budget.compliant ? 'COMPLIANT' : 'BREACHED'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-white/[0.06]">
                    <div>
                      <p className="text-[11px] text-[#64748B]">Uptime</p>
                      <p className="font-mono tabular-nums font-semibold text-white mt-0.5">{actual.toFixed(2)}%</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B]">p50 / p95</p>
                      <p className="font-mono tabular-nums text-[#CBD5E1] mt-0.5">
                        {lat.p50 ? `${lat.p50} / ${lat.p95} ms` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B]">Allowed downtime</p>
                      <p className="font-mono tabular-nums text-[#CBD5E1] mt-0.5">
                        {formatDuration(budget.allowedDowntimeSeconds)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B]">Budget remaining</p>
                      <p
                        className={`font-mono tabular-nums mt-0.5 ${
                          budget.remainingSeconds >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                        }`}
                      >
                        {budget.remainingSeconds >= 0
                          ? formatDuration(budget.remainingSeconds)
                          : `-${formatDuration(Math.abs(budget.remainingSeconds))}`}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop comparison table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                    <th className="px-5 py-3">Monitor</th>
                    <th className="px-4 py-3 text-right">Uptime</th>
                    <th className="px-4 py-3">SLA Status</th>
                    <th className="px-4 py-3 text-right">Allowed Downtime</th>
                    <th className="px-4 py-3 text-right">Budget Remaining</th>
                    <th className="px-4 py-3 text-right">p50 / p95</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {rows.map(({ monitor, actual, budget, lat }) => (
                    <tr key={monitor.id} className="hover:bg-[#141923]/60 transition-colors">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-white">{monitor.name}</p>
                        <p className="text-[11px] font-mono text-[#64748B]">
                          {monitor.checkType ?? 'HTTP'}
                          {monitor.componentGroup ? ` · ${monitor.componentGroup}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-white font-semibold">
                        {actual.toFixed(2)}%
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-mono text-[11px] font-semibold ${budget.compliant ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                          {budget.compliant ? 'COMPLIANT' : 'BREACHED'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {formatDuration(budget.allowedDowntimeSeconds)}
                      </td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums ${budget.remainingSeconds >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                        {budget.remainingSeconds >= 0
                          ? formatDuration(budget.remainingSeconds)
                          : `-${formatDuration(Math.abs(budget.remainingSeconds))}`}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {lat.p50 ? `${lat.p50} / ${lat.p95} ms` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
