import { X } from 'lucide-react';

interface AllClearCelebrationProps {
  resolvedCount: number;
  onDismiss: () => void;
}

const SPARK_CLASSES = [
  'all-clear-spark all-clear-spark-1',
  'all-clear-spark all-clear-spark-2',
  'all-clear-spark all-clear-spark-3',
  'all-clear-spark all-clear-spark-4',
  'all-clear-spark all-clear-spark-5',
  'all-clear-spark all-clear-spark-6',
  'all-clear-spark all-clear-spark-7',
  'all-clear-spark all-clear-spark-8',
  'all-clear-spark all-clear-spark-9',
  'all-clear-spark all-clear-spark-10',
  'all-clear-spark all-clear-spark-11',
  'all-clear-spark all-clear-spark-12',
];

export function AllClearCelebration({
  resolvedCount,
  onDismiss,
}: AllClearCelebrationProps) {
  const subtitle =
    resolvedCount > 1
      ? `${resolvedCount} active incidents resolved — all systems clear.`
      : 'All active incidents resolved — systems are clear.';

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden"
      aria-live="polite"
      aria-atomic="true"
    >
      {/* Ambient emerald aurora wash */}
      <div className="all-clear-wash" aria-hidden="true" />

      {/* Top-center anchored banner + restrained floating spark burst */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 flex flex-col items-center w-[calc(100%-2rem)] max-w-sm">
        <div className="all-clear-sparks" aria-hidden="true">
          {SPARK_CLASSES.map((cls) => (
            <span key={cls} className={cls} />
          ))}
        </div>

        <div
          role="status"
          className="all-clear-banner pointer-events-auto relative w-full rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 border border-[#4ADE80]/30 bg-[#0E1219]/95 backdrop-blur-md shadow-[0_18px_48px_rgba(0,0,0,0.45),0_0_28px_rgba(34,197,94,0.14)]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-9 h-9 rounded-full bg-[#16A34A]/15 border border-[#4ADE80]/35 flex items-center justify-center shrink-0">
              <span className="all-clear-ring" aria-hidden="true" />
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="w-4.5 h-4.5 text-[#4ADE80] relative z-10"
                aria-hidden="true"
              >
                <path
                  d="M5 12.5l4.5 4.5L19 7.5"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="all-clear-check-path"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-white leading-tight">
                All clear
              </p>
              <p className="text-xs text-[#94A3B8] mt-0.5 leading-snug">
                {subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="text-[#64748B] hover:text-white p-1 rounded-lg transition-colors shrink-0"
            aria-label="Dismiss all clear notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
