import type { OverallStatus } from '../types/pulsewatch.ts';

export type PulseBotMood =
  | 'calm'
  | 'happy'
  | 'operational'
  | 'maintenance'
  | 'degraded'
  | 'outage';

export type PulseBotSize = 'sm' | 'md' | 'lg';

interface PulseBotProps {
  mood?: PulseBotMood;
  size?: PulseBotSize;
  interactive?: boolean;
  label?: string;
  className?: string;
}

const SIZE_PX: Record<PulseBotSize, number> = {
  sm: 36,
  md: 56,
  lg: 74,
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
  label,
  className = '',
}: PulseBotProps) {
  const px = SIZE_PX[size];
  const palette = MOOD_COLORS[mood];
  const decorative = !label;

  return (
    <span
      className={`pulsebot pulsebot--${mood} ${interactive ? 'pulsebot--interactive' : ''} ${className}`}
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
            r="5"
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

          {/* Minimal side sensor lugs */}
          <rect
            x="9.5"
            y="28"
            width="4.5"
            height="12"
            rx="2"
            fill="#141923"
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="1.25"
          />
          <rect
            x="50"
            y="28"
            width="4.5"
            height="12"
            rx="2"
            fill="#141923"
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="1.25"
          />

          {/* Geometric chamfered obsidian chassis */}
          <rect
            x="13"
            y="16"
            width="38"
            height="34"
            rx="11"
            fill="#0E1219"
            stroke="rgba(148, 163, 184, 0.3)"
            strokeWidth="1.5"
          />
          {/* Top specular rim highlight */}
          <path
            d="M23 18.2H41"
            stroke="rgba(255, 255, 255, 0.2)"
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

          {/* Expressions inside visor */}
          <g className="pulsebot-eyes">
            {mood === 'happy' ? (
              <>
                <path
                  d="M23.5 31.5C24.6 29.1 27.6 29.1 28.7 31.5"
                  stroke={palette.accent}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
                <path
                  d="M35.3 31.5C36.4 29.1 39.4 29.1 40.5 31.5"
                  stroke={palette.accent}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
              </>
            ) : mood === 'maintenance' ? (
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
            ) : mood === 'degraded' ? (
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
            ) : mood === 'outage' ? (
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

          {/* Heartbeat pulse strip along lower chin */}
          <g className="pulsebot-wave">
            <path
              d={
                mood === 'outage'
                  ? 'M22 45.2H27L29 42.6L31.4 47.6L33.6 43.2L35.2 45.2H42'
                  : mood === 'degraded'
                    ? 'M22 45.2H28L30 43.4L32.2 46.8L34.2 45.2H42'
                    : mood === 'maintenance'
                      ? 'M22 45.2H42'
                      : 'M22 45.2H27.8L29.8 43L32 47.2L34.2 43.8L36 45.2H42'
              }
              stroke={palette.accent}
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.9"
            />
          </g>

          {/* Subtle corner feet */}
          <rect x="21" y="50" width="6" height="2.6" rx="1.3" fill="#1B2332" />
          <rect x="37" y="50" width="6" height="2.6" rx="1.3" fill="#1B2332" />
        </g>
      </svg>
    </span>
  );
}
