import { useState, type ReactNode } from 'react';
import { PulseBot, type PulseBotMood } from './PulseBot.tsx';
import emptyClearArtwork from '../assets/images/pulsebot_empty_clear_1798276054907.jpg';
import emptySetupArtwork from '../assets/images/pulsebot_empty_setup_1798276052821.jpg';

export type EmptyScenePreset = 'all-clear' | 'setup';

interface EmptyStateSceneProps {
  preset: EmptyScenePreset;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

const SCENE_CONFIG: Record<
  EmptyScenePreset,
  { src: string; alt: string; fallbackMood: PulseBotMood; accentGlow: string }
> = {
  'all-clear': {
    src: emptyClearArtwork,
    alt: 'PulseBot resting peacefully above a calm emerald horizon line indicating zero active incidents',
    fallbackMood: 'happy',
    accentGlow: 'from-emerald-500/10 via-transparent to-transparent',
  },
  setup: {
    src: emptySetupArtwork,
    alt: 'PulseBot curiously inspecting an unlit floating grid ready for monitors',
    fallbackMood: 'calm',
    accentGlow: 'from-blue-500/10 via-transparent to-transparent',
  },
};

export function EmptyStateScene({
  preset,
  title,
  description,
  action,
  className = '',
}: EmptyStateSceneProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const config = SCENE_CONFIG[preset];

  return (
    <div
      className={`ops-panel ops-panel-enter rounded-2xl overflow-hidden flex flex-col items-center text-center ${className}`}
    >
      <div
        className={`relative w-full max-w-md aspect-[16/9] mt-6 mx-auto px-6 flex items-center justify-center`}
      >
        {!imgFailed ? (
          <div className="relative w-full h-full rounded-xl overflow-hidden border border-white/[0.08] bg-[#07090D]">
            <img
              src={config.src}
              alt={config.alt}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
            <div
              className={`pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090D]/60 via-transparent to-transparent`}
            />
          </div>
        ) : (
          <div
            className={`w-full h-full rounded-xl border border-white/[0.08] bg-gradient-to-b ${config.accentGlow} flex items-center justify-center`}
          >
            <PulseBot mood={config.fallbackMood} size="xl" trackCursor />
          </div>
        )}
      </div>

      <div className="px-6 pb-8 pt-5 max-w-md space-y-2.5">
        <h3 className="font-display text-base font-semibold text-white">{title}</h3>
        <p className="text-xs text-[#94A3B8] leading-relaxed">{description}</p>
        {action && <div className="pt-2 flex justify-center">{action}</div>}
      </div>
    </div>
  );
}
