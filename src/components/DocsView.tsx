import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard.ts';
import type { PublicRoute } from '../types/pulsewatch.ts';

interface DocsViewProps {
  onNavigate: (route: PublicRoute) => void;
  onOpenDemo: () => void;
  isSignedIn?: boolean;
}

const SLACK_SNIPPET = `{
  "text": "DOWN: Checkout API (https://api.example.com/health)",
  "attachments": [
    {
      "color": "#DC2626",
      "title": "2nd consecutive failure confirmed",
      "text": "HTTP 502 Bad Gateway · Upstream timeout"
    }
  ]
}`;

const DISCORD_SNIPPET = `{
  "username": "ExoNox",
  "embeds": [
    {
      "title": "DOWN: Checkout API",
      "description": "HTTP 502 Bad Gateway · Upstream timeout",
      "color": 14427686
    }
  ]
}`;

const TELEGRAM_SNIPPET = `POST https://api.telegram.org/bot<TOKEN>/sendMessage
{
  "chat_id": "<CHAT_ID>",
  "text": "DOWN: Checkout API\\nHTTP 502 Bad Gateway · Upstream timeout"
}`;

const GENERIC_SNIPPET = `{
  "event": "OPENED",
  "monitor": {
    "name": "Checkout API",
    "url": "https://api.example.com/health"
  },
  "rootCause": {
    "code": "HTTP 502",
    "message": "Upstream timeout"
  },
  "durationSeconds": 0,
  "timestamp": "2026-12-20T05:00:00.000Z"
}`;

const DOC_SECTIONS = [
  { id: 'quickstart', label: 'Quickstart' },
  { id: 'anti-flapping', label: 'Two-strike rule' },
  { id: 'webhooks', label: 'Webhook guides' },
  { id: 'assertions', label: 'TLS & keywords' },
  { id: 'status-pages', label: 'Public status pages' },
  { id: 'mobile-push', label: 'Mobile push alerts' },
] as const;

function CodeBlock({ id, title, code }: { id: string; title: string; code: string }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopy() {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } else {
      setCopiedId(null);
    }
  }

  return (
    <div className="ops-panel rounded-xl overflow-hidden w-full min-w-0 max-w-full">
      <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#090C12] min-w-0">
        <span className="text-xs font-medium text-[#CBD5E1] min-w-0 truncate">{title}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {copiedId === id ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="p-4 text-xs font-mono text-[#E2E8F0] w-full max-w-full overflow-x-auto leading-relaxed">
        <code className="block">{code}</code>
      </pre>
    </div>
  );
}

export function DocsView({ onNavigate, onOpenDemo, isSignedIn = false }: DocsViewProps) {
  return (
    <div className="max-w-6xl w-full min-w-0 mx-auto px-4 sm:px-6 py-12 sm:py-16 overflow-x-clip">
      <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start min-w-0">
        {/* Sticky Section Index */}
        <aside className="lg:col-span-3 lg:sticky lg:top-24 space-y-5 min-w-0 w-full">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#60A5FA]">Documentation</p>
            <h1 className="font-display fluid-page-title font-bold text-white">Guides &amp; Setup</h1>
          </div>
          <nav className="flex flex-row lg:flex-col flex-wrap gap-1.5 text-sm">
            {DOC_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="px-3 py-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.04] transition-colors whitespace-nowrap"
              >
                {s.label}
              </a>
            ))}
          </nav>
          <div className="hidden lg:block border-t border-white/[0.08] pt-5 space-y-2">
            <p className="text-xs text-[#64748B] leading-relaxed">
              Want to see how a published status page looks first?
            </p>
            <button
              type="button"
              onClick={onOpenDemo}
              className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
            >
              Open live demo page →
            </button>
          </div>
        </aside>

        {/* Reading Column */}
        <div className="lg:col-span-9 space-y-14 w-full max-w-3xl min-w-0">
          <section id="quickstart" className="space-y-4 scroll-mt-24 min-w-0 break-words">
            <h2 className="font-display text-2xl font-bold text-white">01. Quickstart</h2>
            <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
              Every verified ExoNox account receives a private, isolated workspace. Create your account with Google or email and password, complete the guided first-monitor wizard, and your server-side background checks begin immediately.
            </p>
            <div className="ops-panel rounded-xl divide-y divide-white/[0.06] text-sm">
              <div className="p-4 flex items-start gap-4">
                <span className="font-mono text-xs text-[#60A5FA] pt-0.5 tabular-nums">1</span>
                <div className="space-y-0.5">
                  <p className="font-medium text-white">Add an HTTP or HTTPS endpoint</p>
                  <p className="text-xs text-[#94A3B8]">
                    Pick GET, POST, or HEAD, choose a 30s to 15m interval, and set your expected status code.
                  </p>
                </div>
              </div>
              <div className="p-4 flex items-start gap-4">
                <span className="font-mono text-xs text-[#60A5FA] pt-0.5 tabular-nums">2</span>
                <div className="space-y-0.5">
                  <p className="font-medium text-white">Connect an alert destination</p>
                  <p className="text-xs text-[#94A3B8]">
                    Add Slack, Discord, Telegram, or a custom JSON webhook—or use the built-in Mobile Companion inbox.
                  </p>
                </div>
              </div>
              <div className="p-4 flex items-start gap-4">
                <span className="font-mono text-xs text-[#60A5FA] pt-0.5 tabular-nums">3</span>
                <div className="space-y-0.5">
                  <p className="font-medium text-white">Share your status page</p>
                  <p className="text-xs text-[#94A3B8]">
                    Toggle monitors public to publish sanitized uptime bars and incident updates at /status/your-slug.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section id="anti-flapping" className="space-y-4 border-t border-white/[0.08] pt-12 scroll-mt-24">
            <h2 className="font-display text-2xl font-bold text-white">02. Two-strike anti-flapping</h2>
            <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
              Brief network hiccups should never wake an engineer. ExoNox tracks consecutive failed checks per monitor:
            </p>
            <ul className="space-y-2.5 text-sm text-[#94A3B8] leading-relaxed list-disc pl-5">
              <li>
                <span className="text-[#E2E8F0] font-medium">Strike 1/2:</span> A single timeout, wrong status code, or failed keyword match is logged quietly without opening an incident or sending alerts.
              </li>
              <li>
                <span className="text-[#E2E8F0] font-medium">Strike 2/2:</span> A second consecutive failure confirms the outage, opens an incident, updates the public status page, and dispatches all routed alert channels.
              </li>
              <li>
                <span className="text-[#E2E8F0] font-medium">Recovery:</span> The next passing health check resets the counter, closes the incident automatically, records final downtime duration, and sends a recovery notice.
              </li>
            </ul>
            <p className="text-xs text-[#94A3B8]">
              During scheduled maintenance windows, probes still log response latency, while alert dispatch and incident opening are suppressed cleanly.
            </p>
          </section>

          <section id="webhooks" className="space-y-6 border-t border-white/[0.08] pt-12 scroll-mt-24">
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold text-white">03. Webhook setup guides</h2>
              <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
                Outbound webhooks run from the server with exponential backoff retries (up to 3 attempts) and block private/loopback network targets automatically. Route specific monitors to specific channels inside the monitor editor.
              </p>
            </div>

            <div className="space-y-2 min-w-0">
              <h3 className="text-base font-semibold text-white">Slack</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed break-words">
                Create an Incoming Webhook in your Slack workspace settings and paste the <span className="font-mono text-[#CBD5E1] break-all">https://hooks.slack.com/services/...</span> URL into Alert Channels with type Slack.
              </p>
              <CodeBlock id="slack" title="Slack payload format" code={SLACK_SNIPPET} />
            </div>

            <div className="space-y-2 min-w-0">
              <h3 className="text-base font-semibold text-white">Discord</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed break-words">
                Open your Discord channel settings → Integrations → Webhooks → Copy Webhook URL, then add it under Alert Channels with type Discord.
              </p>
              <CodeBlock id="discord" title="Discord embed payload" code={DISCORD_SNIPPET} />
            </div>

            <div className="space-y-2 min-w-0">
              <h3 className="text-base font-semibold text-white">Telegram</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed break-words">
                Create a bot via <span className="font-mono text-[#CBD5E1]">@BotFather</span>, add it to your group or direct chat, then select <span className="text-[#E2E8F0] font-medium">Telegram Bot</span> under Alert Channels and paste your <span className="text-[#E2E8F0] font-medium">Bot Token</span> and <span className="text-[#E2E8F0] font-medium">Chat ID</span>. Tokens are masked after saving.
              </p>
              <CodeBlock id="telegram" title="Telegram sendMessage payload sent by ExoNox" code={TELEGRAM_SNIPPET} />
            </div>

            <div className="space-y-2 min-w-0">
              <h3 className="text-base font-semibold text-white">Generic JSON webhook</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed break-words">
                Send structured lifecycle events (<span className="font-mono text-[#CBD5E1]">OPENED</span>, <span className="font-mono text-[#CBD5E1]">RESOLVED</span>, <span className="font-mono text-[#CBD5E1]">ACKNOWLEDGED</span>, or <span className="font-mono text-[#CBD5E1]">TEST</span>) to any HTTPS receiver.
              </p>
              <CodeBlock id="generic" title="Generic JSON payload" code={GENERIC_SNIPPET} />
            </div>
          </section>

          <section id="assertions" className="space-y-3 border-t border-white/[0.08] pt-12 scroll-mt-24 min-w-0 break-words">
            <h2 className="font-display text-2xl font-bold text-white">04. TLS expiry &amp; body keyword checks</h2>
            <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
              For HTTPS targets, ExoNox inspects the peer TLS certificate alongside each probe and surfaces warnings when fewer than 14 days remain or a certificate error occurs.
            </p>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Add an optional <span className="text-[#E2E8F0] font-medium">expected keyword</span> to verify that the response body contains critical text (such as <span className="font-mono text-[#CBD5E1] break-all">&quot;status&quot;:&quot;ok&quot;</span>), catching soft failures that still return HTTP 200.
            </p>
          </section>

          <section id="status-pages" className="space-y-3 border-t border-white/[0.08] pt-12 scroll-mt-24 min-w-0 break-words">
            <h2 className="font-display text-2xl font-bold text-white">05. Public status pages &amp; showcase</h2>
            <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
              Each workspace has a sanitized light-mode broadsheet served at <span className="font-mono text-[#E2E8F0] break-all">/status/your-slug</span>. Only monitors marked public appear there, and private target URLs, custom request headers, account emails, and webhook destinations are never copied to the public document.
            </p>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Status pages stay <span className="text-[#E2E8F0] font-medium">unlisted by default</span>. Enable &quot;Show in public showcase&quot; in onboarding or Settings whenever you want visitors to discover your page from the Showcase directory.
            </p>
          </section>

          <section id="mobile-push" className="space-y-3 border-t border-white/[0.08] pt-12 scroll-mt-24 min-w-0 break-words">
            <h2 className="font-display text-2xl font-bold text-white">06. Mobile push notifications</h2>
            <p className="text-[15px] text-[#CBD5E1] leading-relaxed">
              Every incident alert records an instant preview inside the built-in Mobile Companion view with deep-link navigation to one-tap acknowledgment. To also deliver notifications to a physical device, paste a valid <span className="font-mono text-[#CBD5E1] break-all">ExponentPushToken[...]</span> in Settings.
            </p>
          </section>

          <div className="border-t border-white/[0.08] pt-8 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-[#94A3B8]">
              {isSignedIn
                ? 'Ready to apply these guides to your workspace?'
                : 'Ready to monitor your first endpoint?'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate(isSignedIn ? 'home' : 'signup')}
              className="px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap"
            >
              {isSignedIn ? 'Back to Console' : 'Create free account'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
