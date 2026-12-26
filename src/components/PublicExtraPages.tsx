import { useState, type FormEvent } from 'react';
import { Check, Copy, ArrowRight, Mail, BookOpen, Compass } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard.ts';
import type { PublicRoute } from '../types/pulsewatch.ts';

interface PublicPageNavProps {
  onNavigate: (route: PublicRoute) => void;
  onStartAuth: (mode: 'login' | 'signup') => void;
}

export function PricingView({ onNavigate, onStartAuth }: PublicPageNavProps) {
  const tiers = [
    {
      name: 'Indie',
      price: '$0',
      cadence: 'forever',
      desc: 'For side projects, open-source APIs, and personal services.',
      features: [
        'Up to 10 HTTP, TCP, DNS & Heartbeat monitors',
        '1-minute check intervals & SSL expiry tracking',
        'Slack, Discord, Telegram & JSON webhooks',
        '1 branded public status page with SVG badges',
      ],
      cta: 'Start free',
      featured: false,
    },
    {
      name: 'Pro',
      price: '$19',
      cadence: '/month',
      desc: 'For growing SaaS teams running production customer APIs.',
      features: [
        'Up to 100 monitors with 30-second checks',
        'Custom SLA reports & CSV/JSON exports',
        'Recurring maintenance windows & audit logs',
        'Unlimited status page subscribers & feeds',
      ],
      cta: 'Get started',
      featured: true,
    },
    {
      name: 'Team',
      price: '$49',
      cadence: '/month',
      desc: 'For engineering orgs requiring deep governance and routing.',
      features: [
        '500 monitors with custom failure thresholds',
        'Dedicated webhook retry & escalation routing',
        'API access keys & multi-member role planning',
        'Priority email support from engineers',
      ],
      cta: 'Contact sales',
      featured: false,
    },
  ];

  return (
    <div className="max-w-6xl w-full min-w-0 mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-12 overflow-x-clip">
      <div className="max-w-2xl space-y-3 min-w-0">
        <h1 className="font-display fluid-page-title font-bold text-white">Simple, predictable pricing</h1>
        <p className="text-base text-[#94A3B8]">
          Start monitoring immediately with no credit card required. Upgrade only as your endpoint fleet scales.
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {tiers.map((tier) => (
          <div
            key={tier.name}
            className={`rounded-2xl p-7 flex flex-col justify-between gap-6 ${
              tier.featured
                ? 'ops-panel-elevated border border-[#2563EB]/50'
                : 'ops-panel'
            }`}
          >
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">{tier.name}</h2>
                <p className="text-xs text-[#94A3B8] mt-1">{tier.desc}</p>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="font-display text-4xl font-bold text-white tabular-nums">{tier.price}</span>
                <span className="text-xs text-[#64748B] font-mono">{tier.cadence}</span>
              </div>
              <ul className="space-y-2.5 text-xs text-[#CBD5E1] pt-2 border-t border-white/[0.08]">
                {tier.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-[#4ADE80] shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => (tier.name === 'Team' ? onNavigate('contact') : onStartAuth('signup'))}
              className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                tier.featured
                  ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                  : 'border border-white/[0.14] hover:bg-[#141923] text-white'
              }`}
            >
              {tier.cta}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChangelogView() {
  const releases = [
    {
      date: 'December 2026',
      version: 'v2.4',
      title: 'Multi-protocol probes, SLA budgets & Status Page Studio',
      items: [
        'Added TCP port, DNS resolution, and Heartbeat/Cron monitor types alongside HTTP(S) GET/POST/HEAD.',
        'Added SLA & Uptime Reports with target error budgets, CSV/JSON exports, and print-ready summaries.',
        'Added Status Page Studio with custom accent colors, announcements, SVG badges, JSON/RSS feeds, and email subscribers.',
        'Added hashed API keys, audit logs, recurring maintenance windows, manual incident resolve, and audible outage alerts.',
      ],
    },
    {
      date: 'November 2026',
      version: 'v2.2',
      title: 'SSL expiry inspection, keyword assertions & alert routing',
      items: [
        'Automated TLS certificate expiry inspection on HTTPS endpoints.',
        'Response body keyword assertions for JSON/health endpoints.',
        'Per-monitor alert channel routing across Slack, Discord, Telegram bot, and generic JSON webhooks.',
      ],
    },
    {
      date: 'October 2026',
      version: 'v2.0',
      title: 'Background worker scheduler & public showcase directory',
      items: [
        'Added SSRF-hardened server-side probe worker with exponential backoff webhooks.',
        'Launched public status showcase directory and interactive live demo status page.',
      ],
    },
  ];

  return (
    <div className="max-w-4xl w-full min-w-0 mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10 overflow-x-clip">
      <div className="space-y-2 min-w-0">
        <h1 className="font-display fluid-page-title font-bold text-white">Changelog</h1>
        <p className="text-base text-[#94A3B8]">
          Product releases and platform improvements across ExoNox.
        </p>
      </div>

      <div className="space-y-6 min-w-0">
        {releases.map((rel) => (
          <article key={rel.version} className="ops-panel rounded-2xl p-5 sm:p-6 space-y-4 min-w-0 break-words">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 min-w-0">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <span className="font-mono text-xs font-semibold text-[#60A5FA] shrink-0">{rel.version}</span>
                <h2 className="font-display text-lg font-semibold text-white min-w-0 break-words">{rel.title}</h2>
              </div>
              <span className="text-xs font-mono text-[#64748B] shrink-0">{rel.date}</span>
            </div>
            <ul className="space-y-2 text-sm text-[#CBD5E1] list-disc pl-5">
              {rel.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}

export function ContactView() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [error, setError] = useState('');

  const supportEmail = 'support@exonox.app';

  async function handleCopyEmail() {
    setError('');
    const ok = await copyToClipboard(supportEmail);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      setCopied(false);
      setError(`Unable to copy automatically. Please copy ${supportEmail} manually.`);
    }
  }

  function handlePrepare(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || message.trim().length < 10) {
      setError('Enter your name, a valid email address, and a message (at least 10 characters).');
      return;
    }
    setPrepared(true);
  }

  const mailtoHref = `mailto:${supportEmail}?subject=${encodeURIComponent(`ExoNox inquiry from ${name.trim()}`)}&body=${encodeURIComponent(`${message.trim()}\n\nReply to: ${email.trim()}`)}`;

  return (
    <div className="max-w-4xl w-full min-w-0 mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10 overflow-x-clip">
      <div className="space-y-2 min-w-0">
        <h1 className="font-display fluid-page-title font-bold text-white">Contact Support</h1>
        <p className="text-base text-[#94A3B8]">
          Reach out directly for team onboarding, SLA questions, or security disclosures.
        </p>
      </div>

      <div className="grid md:grid-cols-12 gap-6 items-start min-w-0">
        <div className="md:col-span-5 ops-panel rounded-2xl p-5 sm:p-6 space-y-4 min-w-0 break-words">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Mail className="w-4 h-4 text-[#60A5FA]" />
            Direct email
          </div>
          <p className="font-mono text-sm text-[#E2E8F0] break-all">{supportEmail}</p>
          <button
            type="button"
            onClick={() => void handleCopyEmail()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Email copied' : 'Copy address'}
          </button>
          <p className="text-xs text-[#64748B] leading-relaxed">
            This web app does not run a mail relay server. Preparing your message opens a pre-filled draft in your email client.
          </p>
        </div>

        <form onSubmit={handlePrepare} noValidate className="md:col-span-7 ops-panel rounded-2xl p-5 sm:p-6 space-y-4 min-w-0">
          <h2 className="text-sm font-semibold text-white">Draft an inquiry</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="cnt-name" className="block text-xs font-medium text-[#CBD5E1]">Name</label>
              <input
                id="cnt-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setPrepared(false);
                }}
                className="w-full ops-input rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="cnt-email" className="block text-xs font-medium text-[#CBD5E1]">Email</label>
              <input
                id="cnt-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setPrepared(false);
                }}
                className="w-full ops-input rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="cnt-msg" className="block text-xs font-medium text-[#CBD5E1]">Message</label>
            <textarea
              id="cnt-msg"
              rows={4}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setPrepared(false);
              }}
              placeholder="Tell us about your endpoints, alerting needs, or issue..."
              className="w-full ops-input rounded-lg px-3 py-2 text-sm resize-y"
            />
          </div>
          {error && <p className="text-xs text-[#F87171]" role="alert">{error}</p>}
          {prepared ? (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={mailtoHref}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
              >
                Open in email client
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <span className="text-xs text-[#4ADE80]">Draft ready</span>
            </div>
          ) : (
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
            >
              Validate & prepare email
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export function NotFoundView({ onNavigate }: { onNavigate: (route: PublicRoute) => void }) {
  return (
    <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-6">
      <p className="font-mono text-sm font-semibold text-[#60A5FA]">HTTP 404</p>
      <h1 className="font-display fluid-page-title font-bold text-white">Page not found</h1>
      <p className="text-sm text-[#94A3B8]">
        The route you requested doesn&apos;t exist or may have moved.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
        >
          Go home
        </button>
        <button
          type="button"
          onClick={() => onNavigate('showcase')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
        >
          <Compass className="w-3.5 h-3.5" />
          Showcase
        </button>
        <button
          type="button"
          onClick={() => onNavigate('docs')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
        >
          <BookOpen className="w-3.5 h-3.5" />
          Docs
        </button>
      </div>
    </div>
  );
}
