import { useEffect, useId, useRef, useState } from 'react';
import type { OverallStatus } from '../types/pulsewatch.ts';

export type PulseBotMood =
  | 'calm'
  | 'happy'
  | 'operational'
  | 'maintenance'
  | 'degraded'
  | 'outage'
  | 'checking'
  | 'sleeping'
  | 'waving';

export type PulseBotSize = 'sm' | 'md' | 'lg' | 'xl';

interface PulseBotProps {
  mood?: PulseBotMood;
  size?: PulseBotSize;
  interactive?: boolean;
  trackCursor?: boolean;
  label?: string;
  className?: string;
}

const SIZE_PX: Record<PulseBotSize, number> = {
  sm: 36,
  md: 56,
  lg: 76,
  xl: 96,
};

const MOOD_COLORS: Record<PulseBotMood, { accent: string; soft: string; glow: string }> = {
  calm: {
    accent: '#60A5FA',
    soft: 'rgba(59, 130, 246, 0.24)',
    glow: 'rgba(59, 130, 246, 0.16)',
  },
  happy: {
    accent: '#4ADE80',
    soft: 'rgba(34, 197, 94, 0.26)',
    glow: 'rgba(34, 197, 94, 0.18)',
  },
  operational: {
    accent: '#4ADE80',
    soft: 'rgba(34, 197, 94, 0.24)',
    glow: 'rgba(34, 197, 94, 0.16)',
  },
  maintenance: {
    accent: '#60A5FA',
    soft: 'rgba(96, 165, 250, 0.22)',
    glow: 'rgba(96, 165, 250, 0.14)',
  },
  degraded: {
    accent: '#FBBF24',
    soft: 'rgba(245, 158, 11, 0.26)',
    glow: 'rgba(245, 158, 11, 0.18)',
  },
  outage: {
    accent: '#F87171',
    soft: 'rgba(239, 68, 68, 0.28)',
    glow: 'rgba(239, 68, 68, 0.2)',
  },
  checking: {
    accent: '#38BDF8',
    soft: 'rgba(56, 189, 248, 0.28)',
    glow: 'rgba(56, 189, 248, 0.2)',
  },
  sleeping: {
    accent: '#94A3B8',
    soft: 'rgba(148, 163, 184, 0.18)',
    glow: 'rgba(148, 163, 184, 0.1)',
  },
  waving: {
    accent: '#60A5FA',
    soft: 'rgba(59, 130, 246, 0.28)',
    glow: 'rgba(59, 130, 246, 0.2)',
  },
};

export function overallStatusToMood(status: OverallStatus): PulseBotMood {
  switch (status) {
    case 'OUTAGE':
      return 'outage';
    case 'DEGRADED':
      return 'degraded';
    case 'MAINTENANCE':
      return 'maintenance';
    default:
      return 'operational';
  }
}

export function PulseBot({
  mood = 'calm',
  size = 'md',
  interactive = true,
  trackCursor = false,
  label,
  className = '',
}: PulseBotProps) {
  const uid = useId().replace(/:/g, '');
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const gazeRef = useRef<SVGGElement | null>(null);
  const headTiltRef = useRef<SVGGElement | null>(null);
  const waveTimerRef = useRef<number | null>(null);
  const [burstMood, setBurstMood] = useState<'waving' | null>(null);

  const activeMood: PulseBotMood = burstMood ?? mood;
  const px = SIZE_PX[size];
  const palette = MOOD_COLORS[activeMood];
  const decorative = !label;

  useEffect(() => {
    return () => {
      if (waveTimerRef.current !== null) {
        window.clearTimeout(waveTimerRef.current);
      }
    };
  }, []);

  // Smooth rAF-throttled cursor tracking via direct transform mutations (zero React re-renders)
  useEffect(() => {
    if (!trackCursor) return;
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (reduced || coarse) return;

    let rafId = 0;
    let targetX = 0;
    let targetY = 0;

    const applyGaze = () => {
      rafId = 0;
      const gazeEl = gazeRef.current;
      const tiltEl = headTiltRef.current;
      if (gazeEl) {
        gazeEl.style.transform = `translate3d(${targetX.toFixed(2)}px, ${targetY.toFixed(2)}px, 0)`;
      }
      if (tiltEl) {
        const rot = (targetX * 0.65).toFixed(2);
        tiltEl.style.transform = `translate3d(${(targetX * 0.3).toFixed(2)}px, ${(targetY * 0.2).toFixed(2)}px, 0) rotate(${rot}deg)`;
      }
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(applyGaze);
    };

    const onPointerMove = (e: PointerEvent) => {
      const el = rootRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const maxRange = 280;
      const normX = Math.max(-1, Math.min(1, dx / maxRange));
      const normY = Math.max(-1, Math.min(1, dy / maxRange));
      targetX = normX * 3.1;
      targetY = normY * 2.2;
      schedule();
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
      schedule();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (gazeRef.current) gazeRef.current.style.transform = '';
      if (headTiltRef.current) headTiltRef.current.style.transform = '';
    };
  }, [trackCursor]);

  const handleClick = () => {
    if (!interactive) return;
    if (waveTimerRef.current !== null) {
      window.clearTimeout(waveTimerRef.current);
    }
    setBurstMood('waving');
    waveTimerRef.current = window.setTimeout(() => {
      setBurstMood(null);
      waveTimerRef.current = null;
    }, 950);
  };

  return (
    <span
      ref={rootRef}
      onClick={handleClick}
      className={`pulsebot pulsebot--${activeMood} ${interactive ? 'pulsebot--interactive cursor-pointer select-none' : ''} ${className}`}
      style={{ width: px, height: px }}
      title={label}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="pulsebot-svg overflow-visible"
      >
        <defs>
          <clipPath id={`pw-visor-${uid}`}>
            <rect x="18" y="22" width="28" height="19" rx="6" />
          </clipPath>
          <linearGradient id={`pw-scan-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={palette.accent} stopOpacity="0" />
            <stop offset="50%" stopColor={palette.accent} stopOpacity="0.5" />
            <stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Grounded soft elliptical shadow */}
        <ellipse
          cx="32"
          cy="58"
          rx="14"
          ry="3"
          fill="rgba(0, 0, 0, 0.45)"
          className="pulsebot-shadow"
        />

        {/* Floating body assembly */}
        <g className="pulsebot-body">
          <g ref={headTiltRef} className="pulsebot-tilt">
            {/* Antenna mast + indicator node */}
            <line
              x1="32"
              y1="15"
              x2="32"
              y2="9.5"
              stroke="rgba(148, 163, 184, 0.55)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle
              cx="32"
              cy="7.5"
              r="5.2"
              fill={palette.soft}
              className="pulsebot-antenna-halo"
            />
            <circle
              cx="32"
              cy="7.5"
              r="2.6"
              fill={palette.accent}
              className="pulsebot-antenna-dot"
            />

            {/* Left sensor lug */}
            <rect
              x="9.5"
              y="28"
              width="4.5"
              height="12"
              rx="2"
              fill="#141923"
              stroke="rgba(148, 163, 184, 0.25)"
              strokeWidth="1.25"
              className="pulsebot-lug-left"
            />
            {/* Right sensor lug (waves cheerfully on waving mood / click burst) */}
            <rect
              x="50"
              y="28"
              width="4.5"
              height="12"
              rx="2"
              fill="#141923"
              stroke="rgba(148, 163, 184, 0.25)"
              strokeWidth="1.25"
              className="pulsebot-lug-right"
            />

            {/* Geometric chamfered obsidian chassis */}
            <rect
              x="13"
              y="16"
              width="38"
              height="34"
              rx="11"
              fill="#0E1219"
              stroke="rgba(148, 163, 184, 0.32)"
              strokeWidth="1.5"
              className="pulsebot-chassis"
            />
            {/* Top specular rim highlight */}
            <path
              d="M23 18.2H41"
              stroke="rgba(255, 255, 255, 0.22)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />

            {/* Recessed dark glass visor */}
            <rect
              x="18"
              y="22"
              width="28"
              height="19"
              rx="6"
              fill="#07090D"
              stroke={palette.soft}
              strokeWidth="1.2"
            />
            {/* Subtle inner visor glow wash */}
            <rect
              x="18.6"
              y="22.6"
              width="26.8"
              height="17.8"
              rx="5.4"
              fill={palette.glow}
              className="pulsebot-visor-glow"
            />

            {/* Scanning beam sweep for checking state */}
            {activeMood === 'checking' && (
              <g clipPath={`url(#pw-visor-${uid})`}>
                <rect
                  x="16"
                  y="22"
                  width="12"
                  height="19"
                  fill={`url(#pw-scan-${uid})`}
                  className="pulsebot-scan-beam"
                />
              </g>
            )}

            {/* Cursor-tracked eye assembly */}
            <g ref={gazeRef} className="pulsebot-gaze">
              <g className="pulsebot-eyes">
                {activeMood === 'happy' ? (
                  <>
                    <path
                      d="M23.5 31.8C24.6 29.1 27.6 29.1 28.7 31.8"
                      stroke={palette.accent}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                    <path
                      d="M35.3 31.8C36.4 29.1 39.4 29.1 40.5 31.8"
                      stroke={palette.accent}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                  </>
                ) : activeMood === 'waving' ? (
                  <>
                    <path
                      d="M23.4 31.4C24.5 28.8 27.6 28.8 28.7 31.4"
                      stroke={palette.accent}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                    <rect x="35.6" y="27.4" width="4.6" height="7" rx="2.3" fill={palette.accent} />
                  </>
                ) : activeMood === 'sleeping' ? (
                  <>
                    <path
                      d="M23.5 30.8C24.6 32.8 27.6 32.8 28.7 30.8"
                      stroke={palette.accent}
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                    <path
                      d="M35.3 30.8C36.4 32.8 39.4 32.8 40.5 30.8"
                      stroke={palette.accent}
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                  </>
                ) : activeMood === 'maintenance' ? (
                  <>
                    <line
                      x1="23.5"
                      y1="30.8"
                      x2="28.7"
                      y2="30.8"
                      stroke={palette.accent}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                    <line
                      x1="35.3"
                      y1="30.8"
                      x2="40.5"
                      y2="30.8"
                      stroke={palette.accent}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                  </>
                ) : activeMood === 'checking' ? (
                  <>
                    <rect x="23.6" y="28.8" width="5.2" height="4.4" rx="2.2" fill={palette.accent} />
                    <rect x="35.2" y="28.8" width="5.2" height="4.4" rx="2.2" fill={palette.accent} />
                  </>
                ) : activeMood === 'degraded' ? (
                  <>
                    <path
                      d="M23.4 29.2L28.8 31"
                      stroke={palette.accent}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M40.6 29.2L35.2 31"
                      stroke={palette.accent}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <circle cx="26.4" cy="33.2" r="1.4" fill={palette.accent} />
                    <circle cx="37.6" cy="33.2" r="1.4" fill={palette.accent} />
                  </>
                ) : activeMood === 'outage' ? (
                  <>
                    <path
                      d="M23.6 28.5L28.4 33.3M28.4 28.5L23.6 33.3"
                      stroke={palette.accent}
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                    <path
                      d="M35.6 28.5L40.4 33.3M40.4 28.5L35.6 33.3"
                      stroke={palette.accent}
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                  </>
                ) : (
                  <>
                    <rect x="24" y="27.6" width="4.4" height="6.8" rx="2.2" fill={palette.accent} />
                    <rect x="35.6" y="27.6" width="4.4" height="6.8" rx="2.2" fill={palette.accent} />
                  </>
                )}
              </g>
            </g>

            {/* Drifting sleepy glyphs when paused / sleeping */}
            {activeMood === 'sleeping' && (
              <g className="pulsebot-zzz" fill="#94A3B8" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                <text x="48" y="18" fontSize="7" opacity="0.85">z</text>
                <text x="53" y="12" fontSize="9" opacity="0.6">Z</text>
              </g>
            )}

            {/* Heartbeat pulse strip along lower chin */}
            <g className="pulsebot-wave">
              <path
                d={
                  activeMood === 'outage'
                    ? 'M22 45.2H27L29 42.6L31.4 47.6L33.6 43.2L35.2 45.2H42'
                    : activeMood === 'degraded'
                      ? 'M22 45.2H28L30 43.4L32.2 46.8L34.2 45.2H42'
                      : activeMood === 'maintenance' || activeMood === 'sleeping'
                        ? 'M22 45.2H42'
                        : 'M22 45.2H27.8L29.8 43L32 47.2L34.2 43.8L36 45.2H42'
                }
                stroke={palette.accent}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.92"
              />
            </g>

            {/* Subtle corner feet */}
            <rect x="21" y="50" width="6" height="2.6" rx="1.3" fill="#1B2332" />
            <rect x="37" y="50" width="6" height="2.6" rx="1.3" fill="#1B2332" />
          </g>
        </g>
      </svg>
    </span>
  );
}
