import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, FileText } from 'lucide-react';

export type LegalTab = 'security' | 'privacy' | 'terms';

interface SecurityLegalViewProps {
  initialTab?: LegalTab;
  onTabChange?: (tab: LegalTab) => void;
}

export function SecurityLegalView({
  initialTab = 'security',
  onTabChange,
}: SecurityLegalViewProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  function handleSelect(next: LegalTab) {
    setTab(next);
    onTabChange?.(next);
  }

  const tabs: { id: LegalTab; label: string; icon: typeof ShieldCheck }[] = [
    { id: 'security', label: 'Security', icon: ShieldCheck },
    { id: 'privacy', label: 'Privacy Policy', icon: Lock },
    { id: 'terms', label: 'Terms of Service', icon: FileText },
  ];

  return (
    <div className="max-w-4xl w-full min-w-0 mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10 overflow-x-clip">
      <div className="space-y-3 min-w-0 break-words">
        <p className="text-xs font-medium text-[#60A5FA]">Trust &amp; Governance</p>
        <h1 className="font-display fluid-page-title font-bold text-white">
          Security, Privacy &amp; Terms
        </h1>
        <p className="text-sm sm:text-base text-[#94A3B8] max-w-2xl leading-relaxed">
          Plain-language documentation covering how ExoNox isolates each user workspace, protects outbound requests, and handles public status pages.
        </p>
      </div>

      <div className="w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth pb-1">
        <div
          role="tablist"
          aria-label="Legal and security sections"
          className="inline-flex flex-nowrap items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg w-max"
        >
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelect(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'security' && (
        <article className="ops-panel rounded-2xl p-5 sm:p-8 space-y-6 text-sm text-[#CBD5E1] leading-relaxed min-w-0 break-words">
          <div className="space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Workspace isolation</h2>
            <p className="text-[#94A3B8]">
              Every monitor, check log, incident, maintenance window, webhook destination, and alert delivery is strictly scoped to its owner&apos;s verified account ID in database security rules. Users cannot read, list, modify, or delete another user&apos;s workspace data.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Email verification gate</h2>
            <p className="text-[#94A3B8]">
              Write operations require a verified email address. Google Sign-In verifies identity automatically; Email &amp; Password accounts must confirm the verification email link before creating monitors or publishing status pages.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Safe outbound probes &amp; webhooks</h2>
            <p className="text-[#94A3B8]">
              Server-side health checks and webhook dispatches restrict protocols to HTTP/HTTPS and block private, loopback, and cloud metadata IP ranges to prevent internal network abuse. All API routes require a valid Firebase ID token.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Zero-PII public status pages</h2>
            <p className="text-[#94A3B8]">
              Public status broadsheets read from a separate sanitized summary collection containing only service names, component groups, uptime history, latency percentiles, and status updates. Endpoint URLs, custom request headers, account emails, and webhook secrets are never published.
            </p>
          </div>
        </article>
      )}

      {tab === 'privacy' && (
        <article className="ops-panel rounded-2xl p-5 sm:p-8 space-y-6 text-sm text-[#CBD5E1] leading-relaxed min-w-0 break-words">
          <div className="space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Data we store</h2>
            <p className="text-[#94A3B8]">
              ExoNox stores your account email, display name, chosen status page title and slug, optional Expo push token, configured monitor definitions, rolling uptime/latency summaries, incident records, maintenance schedules, and alert channel destinations.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Showcase visibility is opt-in</h2>
            <p className="text-[#94A3B8]">
              Your status page stays unlisted by default and cannot be enumerated in the public Showcase directory unless you explicitly turn on &quot;Show in public showcase&quot; during onboarding or in Settings. You can turn it off anytime.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">No selling or advertising</h2>
            <p className="text-[#94A3B8]">
              ExoNox does not sell account data, display third-party ads, or share private monitor configurations with other users. Deleting a monitor removes its record and corresponding public status page summary.
            </p>
          </div>
          <p className="text-xs text-[#64748B] border-t border-white/[0.08] pt-4">
            Last updated: December 2026
          </p>
        </article>
      )}

      {tab === 'terms' && (
        <article className="ops-panel rounded-2xl p-5 sm:p-8 space-y-6 text-sm text-[#CBD5E1] leading-relaxed min-w-0 break-words">
          <div className="space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Acceptable use</h2>
            <p className="text-[#94A3B8]">
              Only monitor endpoints and send webhooks to destinations you own or have explicit permission to check. Do not use ExoNox for denial-of-service traffic, port scanning, credential stuffing, or unauthorized probing.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Account responsibility</h2>
            <p className="text-[#94A3B8]">
              Keep your sign-in credentials and any webhook URLs or custom monitor headers secure. Do not store sensitive plaintext secrets inside public status page titles, incident messages, or postmortems.
            </p>
          </div>
          <div className="border-t border-white/[0.08] pt-5 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">Service availability</h2>
            <p className="text-[#94A3B8]">
              ExoNox is provided as-is for developer uptime monitoring and status communication. Always keep independent backup alerting for safety-critical or regulated production infrastructure.
            </p>
          </div>
          <p className="text-xs text-[#64748B] border-t border-white/[0.08] pt-4">
            Last updated: December 2026
          </p>
        </article>
      )}
    </div>
  );
}
