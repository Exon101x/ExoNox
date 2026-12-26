import { useState, type FormEvent } from 'react';
import { Activity, ArrowRight, CheckCircle2, Globe, Server, Webhook } from 'lucide-react';
import { formatUserError } from '../lib/firebase.ts';
import { slugify } from '../lib/metrics.ts';
import { buildTelegramWebhookUrl, validateWebhookUrlForType } from '../lib/url-safety.ts';
import type { MonitorInput } from '../lib/pulsewatch-api.ts';
import { PulseBot } from './PulseBot.tsx';
import type {
  ChannelType,
  CheckInterval,
  HttpMethod,
  Monitor,
  UserProfile,
} from '../types/pulsewatch.ts';

interface OnboardingWizardProps {
  profile: UserProfile;
  onCreateMonitor: (input: MonitorInput) => Promise<Monitor>;
  onCreateChannel: (input: {
    name: string;
    channelType: ChannelType;
    webhookUrl: string;
    isEnabled: boolean;
  }) => Promise<void>;
  onSaveStatusPage: (updates: {
    displayName: string;
    statusSlug: string;
    statusTitle: string;
    expoPushToken: string;
    showInShowcase: boolean;
    onboardingCompleted: boolean;
  }) => Promise<void>;
  onSkip: () => Promise<void>;
  onOpenStatusPage: (slug: string) => void;
}

const STARTER_PRESETS = [
  {
    name: 'GitHub REST API',
    url: 'https://api.github.com',
    expectedStatus: 200,
    keyword: '',
  },
  {
    name: 'JSONPlaceholder Core',
    url: 'https://jsonplaceholder.typicode.com/todos/1',
    expectedStatus: 200,
    keyword: '',
  },
  {
    name: 'HTTPBin Health',
    url: 'https://httpbin.org/status/200',
    expectedStatus: 200,
    keyword: '',
  },
];

export function OnboardingWizard({
  profile,
  onCreateMonitor,
  onCreateChannel,
  onSaveStatusPage,
  onSkip,
  onOpenStatusPage,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Step 1: Monitor state
  const [monName, setMonName] = useState('GitHub REST API');
  const [monUrl, setMonUrl] = useState('https://api.github.com');
  const [monMethod, setMonMethod] = useState<HttpMethod>('GET');
  const [monInterval, setMonInterval] = useState<CheckInterval>(60);
  const [monStatus, setMonStatus] = useState(200);
  const [monKeyword, setMonKeyword] = useState('');
  const [monPublic, setMonPublic] = useState(true);
  const [createdMonitorName, setCreatedMonitorName] = useState('');

  // Step 2: Optional Alert Channel state
  const [chName, setChName] = useState('');
  const [chType, setChType] = useState<ChannelType>('SLACK');
  const [chUrl, setChUrl] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [channelAdded, setChannelAdded] = useState(false);

  // Step 3: Public Status Page state
  const [statusTitle, setStatusTitle] = useState(profile.statusTitle);
  const [statusSlug, setStatusSlug] = useState(profile.statusSlug);
  const [showInShowcase, setShowInShowcase] = useState(Boolean(profile.showInShowcase));
  const [completedSlug, setCompletedSlug] = useState<string | null>(null);

  async function handleStep1(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleanUrl = monUrl.trim();
    if (!monName.trim()) {
      setError('Enter a name for your monitor.');
      return;
    }
    if (!/^https?:\/\/.+/i.test(cleanUrl)) {
      setError('Enter a valid http:// or https:// URL.');
      return;
    }
    setBusy(true);
    try {
      const created = await onCreateMonitor({
        name: monName.trim(),
        url: cleanUrl,
        method: monMethod,
        intervalSeconds: monInterval,
        expectedStatus: Math.max(100, Math.min(599, Number(monStatus) || 200)),
        timeoutMs: 5000,
        customHeaders: {},
        expectedKeyword: monMethod === 'HEAD' ? '' : monKeyword.trim(),
        tags: [],
        componentGroup: 'Core API',
        alertChannelIds: [],
        isPublic: monPublic,
      });
      setCreatedMonitorName(created.name);
      setStep(2);
    } catch (err) {
      setError(formatUserError(err, 'Unable to create monitor.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleStep2(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!chName.trim()) {
      setError('Enter a channel name, or click Skip this step.');
      return;
    }
    let finalWebhookUrl = '';
    if (chType === 'TELEGRAM') {
      try {
        finalWebhookUrl = buildTelegramWebhookUrl(tgToken, tgChatId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Enter a valid Telegram bot token and chat ID.');
        return;
      }
    } else {
      const validationError = validateWebhookUrlForType(chType, chUrl);
      if (validationError) {
        setError(validationError);
        return;
      }
      finalWebhookUrl = chUrl.trim();
    }
    setBusy(true);
    try {
      await onCreateChannel({
        name: chName.trim(),
        channelType: chType,
        webhookUrl: finalWebhookUrl,
        isEnabled: true,
      });
      setChannelAdded(true);
      setStep(3);
    } catch (err) {
      setError(formatUserError(err, 'Unable to add alert channel.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleStep3(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleanSlug = slugify(statusSlug);
    if (cleanSlug.length < 3) {
      setError('Status page slug must be at least 3 characters.');
      return;
    }
    if (!statusTitle.trim()) {
      setError('Enter a status page title.');
      return;
    }
    setBusy(true);
    try {
      await onSaveStatusPage({
        displayName: profile.displayName,
        statusSlug: cleanSlug,
        statusTitle: statusTitle.trim(),
        expoPushToken: profile.expoPushToken,
        showInShowcase,
        // Keep wizard mounted long enough to display the confirmation screen
        onboardingCompleted: false,
      });
      setCompletedSlug(cleanSlug);
    } catch (err) {
      setError(formatUserError(err, 'Unable to save status page settings.'));
    } finally {
      setBusy(false);
    }
  }

  const stepsMeta = [
    { num: 1, label: 'First monitor', icon: Server },
    { num: 2, label: 'Alerts', icon: Webhook },
    { num: 3, label: 'Status page', icon: Globe },
  ];

  return (
    <div className="min-h-screen bg-[#07090D] ops-ambient-glow text-[#F8FAFC] flex flex-col">
      <header className="border-b border-white/[0.08] bg-[#07090D]/85 backdrop-blur-md">
        <div className="max-w-3xl w-full mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#141923] border border-white/[0.1] flex items-center justify-center">
              <Activity className="w-4 h-4 text-[#3B82F6]" />
            </span>
            <span className="font-display font-bold text-base tracking-tight text-white">
              PulseWatch
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSkip()}
            className="text-xs font-medium text-[#94A3B8] hover:text-white transition-colors whitespace-nowrap"
          >
            Skip to dashboard
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-12 sm:py-16 space-y-8">
        <div className="space-y-2.5 text-center flex flex-col items-center">
          <PulseBot
            mood={completedSlug ? 'happy' : step === 3 ? 'operational' : 'calm'}
            size="md"
          />
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Set up your workspace
          </h1>
          <p className="text-sm text-[#94A3B8] max-w-lg">
            Welcome, {profile.displayName}. Get your first live health check and status page running in under a minute.
          </p>
        </div>

        {/* Stepper */}
        <div className="flex items-center justify-center gap-4 sm:gap-8 text-xs">
          {stepsMeta.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const done = step > s.num || Boolean(completedSlug);
            return (
              <div
                key={s.num}
                className={`flex items-center gap-2 ${
                  active ? 'text-white font-semibold' : done ? 'text-[#4ADE80]' : 'text-[#64748B]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{s.num}. {s.label}</span>
              </div>
            );
          })}
        </div>

        {completedSlug ? (
          <div className="ops-panel rounded-2xl p-8 text-center space-y-5">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#141923] border border-[#4ADE80]/30 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 text-[#4ADE80]" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl font-bold text-white">You&apos;re ready to go</h2>
              <p className="text-sm text-[#94A3B8] max-w-md mx-auto leading-relaxed">
                {createdMonitorName ? `${createdMonitorName} is now running live checks.` : 'Your workspace is configured.'}{' '}
                {channelAdded ? 'Your webhook alert channel is active.' : 'Alerts are recorded in your Mobile Companion inbox.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => void onSkip()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"
              >
                Open dashboard
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenStatusPage(completedSlug)}
                className="px-4 py-2.5 text-sm font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.12] text-white rounded-lg transition-colors"
              >
                View status page
              </button>
            </div>
          </div>
        ) : step === 1 ? (
          <form onSubmit={handleStep1} noValidate className="ops-panel rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-white">
                Add your first API monitor
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Choose a starter public endpoint or enter your own HTTPS URL. We run the first check right away.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {STARTER_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => {
                    setMonName(preset.name);
                    setMonUrl(preset.url);
                    setMonStatus(preset.expectedStatus);
                    setMonKeyword(preset.keyword);
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#CBD5E1] hover:text-white rounded-lg transition-colors"
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="wiz-name" className="block text-xs font-medium text-[#CBD5E1]">
                  Monitor name
                </label>
                <input
                  id="wiz-name"
                  type="text"
                  value={monName}
                  onChange={(e) => setMonName(e.target.value)}
                  maxLength={80}
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="wiz-method" className="block text-xs font-medium text-[#CBD5E1]">
                  Method &amp; Interval
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    id="wiz-method"
                    value={monMethod}
                    onChange={(e) => setMonMethod(e.target.value as HttpMethod)}
                    className="ops-input rounded-lg px-2.5 py-2 text-sm"
                  >
                    <option value="GET">GET</option>
                    <option value="HEAD">HEAD</option>
                    <option value="POST">POST</option>
                  </select>
                  <select
                    aria-label="Check interval"
                    value={monInterval}
                    onChange={(e) => setMonInterval(Number(e.target.value) as CheckInterval)}
                    className="ops-input rounded-lg px-2.5 py-2 text-sm"
                  >
                    <option value={30}>Every 30s</option>
                    <option value={60}>Every 1m</option>
                    <option value={300}>Every 5m</option>
                    <option value={900}>Every 15m</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wiz-url" className="block text-xs font-medium text-[#CBD5E1]">
                Endpoint URL
              </label>
              <input
                id="wiz-url"
                type="url"
                value={monUrl}
                onChange={(e) => setMonUrl(e.target.value)}
                maxLength={500}
                placeholder="https://api.example.com/health"
                className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="wiz-status" className="block text-xs font-medium text-[#CBD5E1]">
                  Expected HTTP status
                </label>
                <input
                  id="wiz-status"
                  type="number"
                  min={100}
                  max={599}
                  value={monStatus}
                  onChange={(e) => setMonStatus(Number(e.target.value))}
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="wiz-keyword" className="block text-xs font-medium text-[#CBD5E1]">
                  Body keyword (optional)
                </label>
                <input
                  id="wiz-keyword"
                  type="text"
                  value={monKeyword}
                  onChange={(e) => setMonKeyword(e.target.value)}
                  maxLength={200}
                  disabled={monMethod === 'HEAD'}
                  placeholder={monMethod === 'HEAD' ? 'Unavailable for HEAD requests' : 'ok'}
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono disabled:opacity-50"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={monPublic}
                onChange={(e) => setMonPublic(e.target.checked)}
                className="rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
              />
              Publish sanitized uptime status on my public status page (URL stays private)
            </label>

            {error && (
              <p className="text-xs text-[#FCA5A5]" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end pt-3 border-t border-white/[0.08]">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
              >
                {busy ? 'Creating & checking...' : 'Create monitor & continue'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        ) : step === 2 ? (
          <form onSubmit={handleStep2} noValidate className="ops-panel rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-white">
                Connect an alert channel (optional)
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {createdMonitorName ? `${createdMonitorName} is created! ` : ''}
                Add a webhook for instant team alerts, or keep in-app Mobile Companion previews for now.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="wiz-ch-name" className="block text-xs font-medium text-[#CBD5E1]">
                  Channel label
                </label>
                <input
                  id="wiz-ch-name"
                  type="text"
                  value={chName}
                  onChange={(e) => setChName(e.target.value)}
                  maxLength={80}
                  placeholder={chType === 'TELEGRAM' ? 'On-Call Telegram Bot' : '#on-call-alerts'}
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="wiz-ch-type" className="block text-xs font-medium text-[#CBD5E1]">
                  Destination type
                </label>
                <select
                  id="wiz-ch-type"
                  value={chType}
                  onChange={(e) => {
                    setChType(e.target.value as ChannelType);
                    setChUrl('');
                    setTgToken('');
                    setTgChatId('');
                    setError('');
                  }}
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm"
                >
                  <option value="SLACK">Slack Webhook</option>
                  <option value="DISCORD">Discord Webhook</option>
                  <option value="TELEGRAM">Telegram Bot</option>
                  <option value="GENERIC">Generic JSON Webhook</option>
                </select>
              </div>
            </div>

            {chType === 'TELEGRAM' ? (
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="wiz-tg-token" className="block text-xs font-medium text-[#CBD5E1]">
                    Bot Token
                  </label>
                  <input
                    id="wiz-tg-token"
                    type="password"
                    value={tgToken}
                    onChange={(e) => setTgToken(e.target.value)}
                    maxLength={120}
                    autoComplete="off"
                    placeholder="123456789:AAH..."
                    className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="wiz-tg-chat" className="block text-xs font-medium text-[#CBD5E1]">
                    Chat ID
                  </label>
                  <input
                    id="wiz-tg-chat"
                    type="text"
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    maxLength={64}
                    placeholder="-1001234567890 or @channel"
                    className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="wiz-ch-url" className="block text-xs font-medium text-[#CBD5E1]">
                  Webhook URL
                </label>
                <input
                  id="wiz-ch-url"
                  type="url"
                  value={chUrl}
                  onChange={(e) => setChUrl(e.target.value)}
                  maxLength={500}
                  placeholder={
                    chType === 'DISCORD'
                      ? 'https://discord.com/api/webhooks/...'
                      : chType === 'GENERIC'
                        ? 'https://api.example.com/webhooks/pulsewatch'
                        : 'https://hooks.slack.com/services/...'
                  }
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                />
              </div>
            )}

            {error && (
              <p className="text-xs text-[#FCA5A5]" role="alert">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep(3);
                }}
                className="text-xs font-medium text-[#94A3B8] hover:text-white transition-colors"
              >
                Skip this step
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
              >
                {busy ? 'Saving channel...' : 'Save channel & continue'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleStep3} noValidate className="ops-panel rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-white">
                Claim your public status page
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Customize your public title and shareable slug. Your page stays unlisted unless you opt in below.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wiz-title" className="block text-xs font-medium text-[#CBD5E1]">
                Status page title
              </label>
              <input
                id="wiz-title"
                type="text"
                value={statusTitle}
                onChange={(e) => setStatusTitle(e.target.value)}
                maxLength={100}
                className="w-full ops-input rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wiz-slug" className="block text-xs font-medium text-[#CBD5E1]">
                Shareable URL slug
              </label>
              <div className="flex items-center ops-input rounded-lg px-3">
                <span className="text-xs font-mono text-[#64748B] shrink-0">/status/</span>
                <input
                  id="wiz-slug"
                  type="text"
                  value={statusSlug}
                  onChange={(e) => setStatusSlug(e.target.value.toLowerCase())}
                  maxLength={48}
                  className="w-full bg-transparent py-2 pl-1 text-sm font-mono text-white focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#CBD5E1] cursor-pointer leading-relaxed">
              <input
                type="checkbox"
                checked={showInShowcase}
                onChange={(e) => setShowInShowcase(e.target.checked)}
                className="mt-0.5 rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
              />
              <span>
                Show this status page in PulseWatch&apos;s public Showcase directory.
                <span className="block text-[#64748B] mt-0.5">
                  Optional. Only sanitized titles, overall status, and slugs appear—never target URLs or emails.
                </span>
              </span>
            </label>

            {error && (
              <p className="text-xs text-[#FCA5A5]" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end pt-3 border-t border-white/[0.08]">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
              >
                {busy ? 'Publishing...' : 'Finish setup'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
