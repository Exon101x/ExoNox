import { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { calculatePercentile } from '../lib/metrics.ts';
import type { LatencyPoint } from '../types/pulsewatch.ts';

interface LatencyChartProps {
  points: LatencyPoint[];
  height?: number;
}

interface ChartRow {
  label: string;
  ts: number;
  p50: number;
  p95: number;
  p99: number;
  latency: number;
}

export function LatencyChart({ points, height = 250 }: LatencyChartProps) {
  const data = useMemo<ChartRow[]>(() => {
    const valid = points.filter((p) => p.ms > 0);
    if (valid.length === 0) return [];
    const sorted = [...valid].sort((a, b) => a.ts - b.ts);
    const windowSize = Math.max(3, Math.min(8, Math.ceil(sorted.length / 6)));
    return sorted.map((pt, idx) => {
      const start = Math.max(0, idx - windowSize + 1);
      const slice = sorted.slice(start, idx + 1).map((x) => x.ms);
      const d = new Date(pt.ts);
      const label = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      return {
        label,
        ts: pt.ts,
        latency: Math.round(pt.ms),
        p50: calculatePercentile(slice, 50),
        p95: calculatePercentile(slice, 95),
        p99: calculatePercentile(slice, 99),
      };
    });
  }, [points]);

  if (data.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex flex-col items-center justify-center text-center border border-dashed border-white/[0.1] bg-[#07090D]/60 rounded-lg px-4"
      >
        <p className="text-sm font-medium text-[#E2E8F0]">No latency samples yet</p>
        <p className="text-xs text-[#64748B] mt-1">
          Run a health check to start tracking p50, p95, and p99 response percentiles.
        </p>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="pwP50" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="pwP95" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
            axisLine={{ stroke: 'rgba(148,163,184,0.12)' }}
            tickLine={false}
            minTickGap={32}
          />
          <YAxis
            tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${v}ms`}
          />
          <Tooltip
            cursor={{ stroke: 'rgba(148,163,184,0.22)', strokeWidth: 1 }}
            contentStyle={{
              backgroundColor: '#141923',
              borderColor: 'rgba(148,163,184,0.18)',
              borderRadius: '10px',
              fontFamily: 'JetBrains Mono',
              fontSize: '12px',
              color: '#F8FAFC',
              boxShadow: '0 12px 28px -8px rgba(0,0,0,0.6)',
              padding: '10px 12px',
            }}
            itemStyle={{ padding: '2px 0' }}
            labelStyle={{ color: '#94A3B8', fontSize: '11px', marginBottom: '4px' }}
            labelFormatter={(_label: unknown, payload: readonly { payload?: ChartRow }[]) => {
              const row = payload?.[0]?.payload;
              if (!row) return String(_label ?? '');
              return new Date(row.ts).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
            }}
            formatter={(value: unknown, name: unknown) => [
              `${String(value)} ms`,
              name === 'p50' ? 'p50 Median' : name === 'p95' ? 'p95 Tail' : 'p99 Peak',
            ]}
          />
          <Area
            type="monotone"
            dataKey="p99"
            stroke="#EF4444"
            strokeOpacity={0.85}
            strokeWidth={1.35}
            strokeDasharray="4 3"
            fill="none"
            activeDot={{ r: 3.5, fill: '#F87171', stroke: '#0E1219', strokeWidth: 1.5 }}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="p95"
            stroke="#F59E0B"
            strokeWidth={1.6}
            fill="url(#pwP95)"
            activeDot={{ r: 3.5, fill: '#FBBF24', stroke: '#0E1219', strokeWidth: 1.5 }}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="p50"
            stroke="#3B82F6"
            strokeWidth={2}
            fill="url(#pwP50)"
            activeDot={{ r: 4, fill: '#60A5FA', stroke: '#0E1219', strokeWidth: 1.5 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
