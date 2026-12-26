import { useState, type FormEvent } from 'react';
import { ArrowRight, ShieldCheck, BellRing, Globe, Lock, CalendarClock, BookOpen } from 'lucide-react';
import { slugify } from '../lib/metrics.ts';
import type { PublicRoute } from '../types/pulsewatch.ts';
import { PulseBot } from './PulseBot.tsx';
import heroArtwork from '../assets/images/pulsebot_hero_scene_1798276051752.jpg';
import antiFlapArtwork from '../assets/images/card_antiflap_grid_1797771179603.jpg';
import broadsheetArtwork from '../assets/images/card_status_broadsheet_1797771180050.jpg';

interface AuthLandingProps {
  onOpenStatusSlug: (slug: string) => void;
  onNavigate: (route: PublicRoute) => void;
}

type StrikeStep = 0 | 1 | 2;

const STRIKE_STEPS: {
  step: StrikeStep;
  label: string;
  tag: string;
  detail: string;
  tone: string;
}[] = [
  {
    step: 0,
    label: 'Single network blip',
    tag: 'Strike 1/2 · Alert suppressed',
    detail: 'Temporary packet loss or timeout records a quiet warning without waking your team.',
    tone: 'text-[#FBBF24]',
  },
  {
    step: 1,
    label: 'Second consecutive failure',
    tag: 'Strike 2/2 · Incident opened',
    detail: 'Confirmed outage opens an incident, logs root cause, and dispatches Slack, Discord, Telegram, and push alerts.',
    tone: 'text-[#F87171]',
  },
  {
    step: 2,
    label: 'Next passing health check',
    tag: 'Recovered · Auto-resolved',
    detail: 'Service recovery closes the incident automatically, updates the status page, and computes final downtime.',
    tone: 'text-[#4ADE80]',
  },
];

export function AuthLanding({ onOpenStatusSlug, onNavigate }: AuthLandingProps) {
  const [error, setError] = useState('');
  const [slugInput, setSlugInput] = useState('');
  const [activeStrike, setActiveStrike] = useState<StrikeStep>(0);

  function handleSlugSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleaned = slugify(slugInput);
    if (cleaned.length >= 3) {
      onOpenStatusSlug(cleaned);
    } else {
      setError('Enter a status page slug with at least 3 letters or numbers.');
    }
  }

  const currentStep = STRIKE_STEPS[activeStrike];

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14 lg:py-20 space-y-16 sm:space-y-24">
      {/* Balanced 2-Column Hero */}
      <section className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-5 sm:space-y-6 motion-reveal min-w-0">
          <p className="text-xs font-medium text-[#60A5FA] tracking-wide">
            Open Developer Uptime Monitoring · Status Pages · Incident Alerting
          </p>
          <h1 className="font-display fluid-hero-title font-bold text-white">
            Calm, accurate API monitoring with zero false alarms.
          </h1>
          <p className="text-[15px] sm:text-base text-[#94A3B8] leading-relaxed measure-prose">
            Run continuous server-side HTTP health checks in your own isolated workspace, track p50/p95/p99 response percentiles, confirm real outages with a two-strike rule, and publish transparent status pages.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('signup')}
              className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
            >
              Get started
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenStatusSlug('demo')}
              className="px-4 py-3 text-sm font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
            >
              View live demo status page
            </button>
          </div>
          <p className="text-xs text-[#64748B]">
            Sign in with Google or email &amp; password · Individual workspaces · Unlisted status pages by default
          </p>
        </div>

        <div className="lg:col-span-6 motion-reveal motion-reveal-delay-1 min-w-0">
          <div className="relative rounded-2xl overflow-hidden border border-white/[0.12] bg-[#07090D] aspect-[16/10] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <img
              src={heroArtwork}
              alt="PulseBot hovering calmly above layered dark obsidian glass planes with a blue-to-emerald telemetry signal"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#07090D]/90 via-[#07090D]/15 to-transparent pointer-events-none" />
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 flex items-end justify-between gap-3 sm:gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-medium text-[#E2E8F0]">Continuous background probes</p>
                <p className="text-[11px] font-mono text-[#CBD5E1] truncate">
                  HTTP · TLS Expiry · Body Keyword Assertions
                </p>
                <p className="text-[11px] font-mono text-[#60A5FA] tabular-nums">
                  2-strike verification
                </p>
              </div>
              <PulseBot
                mood="calm"
                size="lg"
                trackCursor
                label="PulseBot — Click to say hi"
                className="drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)] scale-90 sm:scale-100 origin-bottom-right"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Two-Strike Verification Showcase */}
      <section id="verification" className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/[0.1] bg-[#0B0E14] min-h-[260px] min-w-0">
          <img
            src={antiFlapArtwork}
            alt="Minimal matte obsidian architectural grid with two aligned glass verification planes"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#07090D]/95 via-[#07090D]/40 to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 p-6 space-y-1.5">
            <p className="text-xs font-mono text-[#60A5FA]">Anti-flapping rule</p>
            <h2 className="font-display text-xl font-semibold text-white">
              Two consecutive failures before paging
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Step through how ExoNox separates transient blips from real outages.
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 ops-panel rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-2.5">
            {STRIKE_STEPS.map((item) => {
              const selected = activeStrike === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setActiveStrike(item.step)}
                  className={`w-full text-left px-4 py-3.5 rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-3 ${
                    selected
                      ? 'bg-[#141923] border-white/[0.16]'
                      : 'bg-transparent border-white/[0.06] hover:bg-[#141923]/60 hover:border-white/[0.1]'
                  }`}
                >
                  <span className={`text-sm font-medium ${selected ? 'text-white' : 'text-[#CBD5E1]'}`}>
                    {item.label}
                  </span>
                  <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${item.tone}`}>
                    {item.tag}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="border-t border-white/[0.08] pt-4 flex items-center justify-between gap-4">
            <p className="text-sm text-[#CBD5E1] leading-relaxed max-w-xl">{currentStep.detail}</p>
            <PulseBot
              mood={activeStrike === 0 ? 'degraded' : activeStrike === 1 ? 'outage' : 'happy'}
              size="md"
              trackCursor
              label={`PulseBot reaction: ${currentStep.tag}`}
              className="shrink-0"
            />
          </div>
        </div>
      </section>

      {/* Asymmetric Bento Capability Showcase */}
      <section id="capabilities" className="space-y-6 border-t border-white/[0.08] pt-12 sm:pt-16">
        <div className="max-w-xl space-y-2">
          <h2 className="font-display fluid-section-title font-bold text-white">
            Built for calm on-call operations and clear customer trust.
          </h2>
          <p className="text-sm text-[#94A3B8]">
            Every capability stays focused on faster triage and lower alert fatigue.
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-5">
          {/* Large Primary Feature: Public Status Broadsheet */}
          <div className="lg:col-span-7 ops-panel rounded-2xl overflow-hidden flex flex-col min-w-0">
            <div className="relative h-52 sm:h-60 bg-[#E2E8F0] overflow-hidden">
              <img
                src={broadsheetArtwork}
                alt="Frosted alabaster architectural planes representing transparent light-mode status pages"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E1219] via-[#0E1219]/20 to-transparent pointer-events-none" />
            </div>
            <div className="p-6 sm:p-7 space-y-3 flex-1 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[#60A5FA]">
                  <Globe className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-medium">Public Status Pages</span>
                </div>
                <h3 className="font-display text-lg font-semibold text-white">
                  Airy light-mode broadsheets with zero private leakage
                </h3>
                <p className="text-sm text-[#94A3B8] leading-relaxed max-w-lg">
                  Share component-grouped uptime bars, active maintenance notices, live incident updates, and postmortems at your custom slug—while keeping target URLs and custom headers private.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => onOpenStatusSlug('demo')}
                  className="text-[#60A5FA] hover:text-[#93C5FD]"
                >
                  Inspect live demo →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('showcase')}
                  className="text-[#CBD5E1] hover:text-white"
                >
                  Browse public showcase
                </button>
              </div>
            </div>
          </div>

          {/* Stacked Secondary Capabilities */}
          <div className="lg:col-span-5 flex flex-col gap-5 min-w-0">
            <div className="ops-panel rounded-2xl p-6 space-y-2 flex-1">
              <div className="flex items-center gap-2 text-[#60A5FA]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="text-xs font-medium">Low-noise Alert Routing</span>
              </div>
              <h3 className="font-display text-base font-semibold text-white">
                Per-monitor Slack, Discord, and Telegram dispatch
              </h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Route critical endpoints to dedicated channels with exponential backoff retries and full delivery audits.
              </p>
            </div>
            <div className="ops-panel rounded-2xl p-6 space-y-2 flex-1">
              <div className="flex items-center gap-2 text-[#60A5FA]">
                <BellRing className="w-4 h-4 shrink-0" />
                <span className="text-xs font-medium">Mobile Companion Triage</span>
              </div>
              <h3 className="font-display text-base font-semibold text-white">
                Push deep-links to one-tap acknowledgment
              </h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Jump directly from unread incident alerts into detail view with thumb-zone acknowledgment and Expo push support.
              </p>
            </div>
          </div>

          {/* Quiet Bottom Utility Strip */}
          <div className="lg:col-span-6 ops-panel rounded-2xl p-6 flex items-start gap-4">
            <Lock className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">SSL/TLS expiry &amp; body keyword checks</h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Catch expiring certificates early and verify real response payloads beyond bare HTTP 200 codes.
              </p>
            </div>
          </div>
          <div className="lg:col-span-6 ops-panel rounded-2xl p-6 flex items-start gap-4">
            <CalendarClock className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">Planned maintenance suppression</h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Schedule deployment windows that suppress alerts cleanly and optionally notify customers on your public page.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Docs Callout + Status Lookup Split */}
      <section id="status-lookup" className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 ops-panel rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-white">Open a public status page</h2>
            <p className="text-sm text-[#94A3B8]">
              Enter a workspace slug to inspect live uptime history without signing in, or open the interactive demo.
            </p>
          </div>
          <form onSubmit={handleSlugSubmit} className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 flex items-center ops-input rounded-lg px-3.5">
              <span className="text-xs font-mono text-[#64748B] shrink-0">/status/</span>
              <input
                type="text"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                placeholder="demo"
                className="w-full bg-transparent py-2.5 pl-1 text-sm font-mono text-white placeholder-[#475569] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.12] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Open page
            </button>
          </form>
          {error && (
            <p className="text-xs text-[#FCA5A5]" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 ops-panel rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#60A5FA]">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span className="text-xs font-medium">Documentation &amp; Guides</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-white">
              Set up webhooks and assertions in minutes
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Copy-ready payloads for Slack, Discord, Telegram, and custom JSON receivers, plus security architecture notes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="text-[#60A5FA] hover:text-[#93C5FD]"
            >
              Read docs →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="text-[#CBD5E1] hover:text-white"
            >
              Security &amp; Privacy
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
