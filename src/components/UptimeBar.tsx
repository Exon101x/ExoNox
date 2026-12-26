import { useState } from 'react';
import { buildThirtyDayGrid } from '../lib/metrics.ts';
import type { DailyUptimeBucket } from '../types/pulsewatch.ts';

interface UptimeBarProps {
  dailyHistory: DailyUptimeBucket[];
  light?: boolean;
  height?: number;
}

export function UptimeBar({ dailyHistory, light = false, height = 28 }: UptimeBarProps) {
  const [hovered, setHovered] = useState<DailyUptimeBucket | null>(null);
  const grid = buildThirtyDayGrid(dailyHistory);

  function barColor(bucket: DailyUptimeBucket): string {
    if (bucket.totalCount === 0) {
      return light
        ? 'bg-slate-200/90 hover:bg-slate-300'
        : 'bg-white/[0.06] hover:bg-white/[0.14]';
    }
    const pct = (bucket.upCount / bucket.totalCount) * 100;
    if (pct >= 99.5) return light ? 'bg-[#16A34A] hover:bg-[#15803D]' : 'bg-[#22C55E]/90 hover:bg-[#4ADE80]';
    if (pct >= 95) return light ? 'bg-[#D97706] hover:bg-[#B45309]' : 'bg-[#F59E0B]/90 hover:bg-[#FBBF24]';
    return light ? 'bg-[#DC2626] hover:bg-[#B91C1C]' : 'bg-[#EF4444]/90 hover:bg-[#F87171]';
  }

  const hoveredPct =
    hovered && hovered.totalCount > 0
      ? ((hovered.upCount / hovered.totalCount) * 100).toFixed(2)
      : null;

  return (
    <div className="space-y-2.5">
      <div className="flex items-end gap-[3px]" style={{ height }} role="group" aria-label="30-day daily uptime bar">
        {grid.map((bucket) => {
          const pct = bucket.totalCount > 0 ? ((bucket.upCount / bucket.totalCount) * 100).toFixed(1) : 'No data';
          return (
            <button
              key={bucket.date}
              type="button"
              onMouseEnter={() => setHovered(bucket)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(bucket)}
              onBlur={() => setHovered(null)}
              aria-label={`${bucket.date}: ${pct}${bucket.totalCount > 0 ? '%' : ''}`}
              className={`flex-1 h-full rounded-[3px] transition-all duration-150 hover:scale-y-110 origin-bottom focus:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] ${barColor(bucket)}`}
            />
          );
        })}
      </div>
      <div className={`flex items-center justify-between gap-4 text-[11px] font-mono tabular-nums ${light ? 'text-slate-500' : 'text-[#64748B]'}`}>
        <span className="shrink-0">30 days ago</span>
        <span
          className={`truncate transition-colors ${
            hovered
              ? light
                ? 'text-slate-900 font-medium'
                : 'text-[#F1F5F9] font-medium'
              : ''
          }`}
        >
          {hovered
            ? hovered.totalCount > 0
              ? `${hovered.date} · ${hoveredPct}% up · ${hovered.upCount}/${hovered.totalCount} checks · ${hovered.avgMs}ms avg`
              : `${hovered.date} · No checks recorded`
            : 'Hover a day for details'}
        </span>
        <span className="shrink-0">Today</span>
      </div>
    </div>
  );
}
