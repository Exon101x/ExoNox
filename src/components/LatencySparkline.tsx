import { useId, useMemo } from 'react';
import type { LatencyPoint } from '../types/pulsewatch.ts';

interface LatencySparklineProps {
  points: LatencyPoint[];
  width?: number;
  height?: number;
  className?: string;
}

export function LatencySparkline({
  points,
  width = 96,
  height = 24,
  className = '',
}: LatencySparklineProps) {
  const gradId = useId();

  const geometry = useMemo(() => {
    const recent = [...points]
      .sort((a, b) => a.ts - b.ts)
      .slice(-24);

    if (recent.length === 0) return null;

    const validMs = recent.filter((p) => p.ms > 0).map((p) => p.ms);
    const minMs = validMs.length > 0 ? Math.min(...validMs) : 0;
    const maxMs = validMs.length > 0 ? Math.max(...validMs) : 100;
    const span = Math.max(10, maxMs - minMs);
    const padX = 2;
    const padY = 4;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const coords = recent.map((pt, idx) => {
      const x =
        recent.length === 1
          ? width / 2
          : padX + (idx / (recent.length - 1)) * innerW;
      const ratio = pt.ms > 0 ? (pt.ms - minMs) / span : 0;
      const y = pt.isUp
        ? padY + innerH - ratio * innerH
        : height - padY;
      return { x, y, isUp: pt.isUp, ms: Math.round(pt.ms) };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');

    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`
        : '';

    const failureDots = coords.filter((c) => !c.isUp);
    const last = coords[coords.length - 1];
    const avgMs =
      validMs.length > 0
        ? Math.round(validMs.reduce((acc, v) => acc + v, 0) / validMs.length)
        : 0;
    const hasFailure = failureDots.length > 0;
    const lastDown = !last.isUp;

    return {
      coords,
      linePath,
      areaPath,
      failureDots,
      last,
      avgMs,
      maxMs: Math.round(maxMs),
      hasFailure,
      lastDown,
    };
  }, [points, width, height]);

  if (!geometry) {
    return (
      <div
        style={{ width, height }}
        className={`inline-flex items-center justify-end ${className}`}
        aria-label="No recent latency samples"
      >
        <span className="block w-12 h-px bg-white/[0.1]" />
      </div>
    );
  }

  const strokeColor = geometry.lastDown ? '#F87171' : '#3B82F6';
  const fillStop = geometry.lastDown ? '#EF4444' : '#3B82F6';
  const summaryLabel = `${geometry.coords.length} samples · avg ${geometry.avgMs} ms · peak ${geometry.maxMs} ms${geometry.hasFailure ? ` · ${geometry.failureDots.length} failed` : ''}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible shrink-0 ${className}`}
      role="img"
      aria-label={`Latency sparkline: ${summaryLabel}`}
    >
      <title>{summaryLabel}</title>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fillStop} stopOpacity="0.24" />
          <stop offset="100%" stopColor={fillStop} stopOpacity="0" />
        </linearGradient>
      </defs>
      {geometry.areaPath && (
        <path d={geometry.areaPath} fill={`url(#${gradId})`} />
      )}
      {geometry.coords.length > 1 && (
        <path
          d={geometry.linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {geometry.failureDots.map((dot, idx) => (
        <circle
          key={idx}
          cx={dot.x}
          cy={dot.y}
          r={2}
          fill="#F87171"
          stroke="#0E1219"
          strokeWidth={1}
        />
      ))}
      <circle
        cx={geometry.last.x}
        cy={geometry.last.y}
        r={2}
        fill={strokeColor}
      />
    </svg>
  );
}
