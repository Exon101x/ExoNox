import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ExternalLink, Copy, Check, Trash2, Rss, FileJson, Mail, Download, RotateCcw } from 'lucide-react';
import {
  buildRssFeedXml,
  calculateUptimePercentage,
  computeOverallStatus,
  formatTimestampInTz,
  serializeCsv,
  triggerTextDownload,
} from '../lib/metrics.ts';
import {
  buildBadgeSnippets,
  buildBadgeUrl,
  normalizeHexColor,
  renderStatusBadgeSvg,
  sanitizeBadgeLabel,
  type BadgeMetric,
  type BadgeSnippetFormat,
  type BadgeStyle,
  type BadgeTheme,
} from '../lib/badge.ts';
import { copyToClipboard } from '../lib/clipboard.ts';
import { formatUserError } from '../lib/firebase.ts';
import { toTimestampMs } from '../lib/firestore-helpers.ts';
import type { Incident, MaintenanceWindow, Monitor, StatusSubscriber, UserProfile } from '../types/pulsewatch.ts';

interface StatusPageStudioViewProps {
  profile: UserProfile;
  monitors: Monitor[];
  incidents: Incident[];
  maintenanceWindows: MaintenanceWindow[];
  subscribers: StatusSubscriber[];
  timeZone: string;
  onSaveBranding: (updates: {
    displayName: string;
    statusSlug: string;
    statusTitle: string;
    expoPushToken: string;
    showInShowcase: boolean;
    brandColor: string;
    announcementText: string;
    footerText: string;
    logoUrl: string;
    customDomain: string;
  }) => Promise<void>;
  onDeleteSubscriber: (id: string) => Promise<void>;
  onOpenPublicPage: (slug: string) => void;
  hasMoreSubscribers?: boolean;
  loadingMoreSubscribers?: boolean;
  onLoadMoreSubscribers?: () => Promise<void>;
}

export function StatusPageStudioView({
  profile,
  monitors,
  incidents,
  maintenanceWindows,
  subscribers,
  timeZone,
  onSaveBranding,
  onDeleteSubscriber,
  onOpenPublicPage,
  hasMoreSubscribers = false,
  loadingMoreSubscribers = false,
  onLoadMoreSubscribers,
}: StatusPageStudioViewProps) {
  const [statusTitle, setStatusTitle] = useState(profile.statusTitle);
  const [statusSlug, setStatusSlug] = useState(profile.statusSlug);
  const [showInShowcase, setShowInShowcase] = useState(profile.showInShowcase ?? false);
  const [brandColor, setBrandColor] = useState(profile.brandColor || '#2563EB');
  const [announcementText, setAnnouncementText] = useState(profile.announcementText || '');
  const [footerText, setFooterText] = useState(profile.footerText || '');
  const [logoUrl, setLogoUrl] = useState(profile.logoUrl || '');
  const [customDomain, setCustomDomain] = useState(profile.customDomain || '');
  const [badgeMonitorId, setBadgeMonitorId] = useState<string>('ALL');
  const [badgeLabel, setBadgeLabel] = useState('API Status');
  const [badgeLabelEdited, setBadgeLabelEdited] = useState(false);
  const [badgeMetric, setBadgeMetric] = useState<BadgeMetric>('both');
  const [badgeStyle, setBadgeStyle] = useState<BadgeStyle>('flat');
  const [badgeTheme, setBadgeTheme] = useState<BadgeTheme>('dark');
  const [badgeCustomColor, setBadgeCustomColor] = useState('');
  const [badgeShowDot, setBadgeShowDot] = useState(true);
  const [badgeLinkEnabled, setBadgeLinkEnabled] = useState(true);
  const [badgeNewTab, setBadgeNewTab] = useState(true);
  const [badgeBackdrop, setBadgeBackdrop] = useState<'dark' | 'light' | 'subtle'>('dark');
  const [snippetFormat, setSnippetFormat] = useState<BadgeSnippetFormat>('markdown');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setStatusTitle(profile.statusTitle);
    setStatusSlug(profile.statusSlug);
    setShowInShowcase(profile.showInShowcase ?? false);
    setBrandColor(profile.brandColor || '#2563EB');
    setAnnouncementText(profile.announcementText || '');
    setFooterText(profile.footerText || '');
    setLogoUrl(profile.logoUrl || '');
    setCustomDomain(profile.customDomain || '');
  }, [
    profile.statusTitle,
    profile.statusSlug,
    profile.showInShowcase,
    profile.brandColor,
    profile.announcementText,
    profile.footerText,
    profile.logoUrl,
    profile.customDomain,
  ]);

  const publicMonitors = useMemo(() => monitors.filter((m) => m.isPublic), [monitors]);
  const selectedBadgeMonitor = useMemo(
    () => (badgeMonitorId === 'ALL' ? null : publicMonitors.find((m) => m.id === badgeMonitorId) ?? null),
    [badgeMonitorId, publicMonitors],
  );

  // Reset selected monitor if it becomes private or is deleted
  useEffect(() => {
    if (badgeMonitorId !== 'ALL' && !selectedBadgeMonitor) {
      setBadgeMonitorId('ALL');
      if (!badgeLabelEdited) setBadgeLabel('API Status');
    }
  }, [badgeMonitorId, selectedBadgeMonitor, badgeLabelEdited]);

  const overall = useMemo(
    () => computeOverallStatus(publicMonitors, maintenanceWindows),
    [publicMonitors, maintenanceWindows],
  );
  const overallBadgeStatus =
    overall === 'OPERATIONAL' ? 'up' : overall === 'MAINTENANCE' ? 'maintenance' : overall === 'DEGRADED' ? 'degraded' : 'down';

  const activeBadgeStatus = selectedBadgeMonitor
    ? selectedBadgeMonitor.currentStatus.toLowerCase()
    : overallBadgeStatus;

  const activeUptimePercent = useMemo<number | null>(() => {
    const windowKey = badgeMetric === 'uptime24h' ? '24h' : badgeMetric === 'uptime7d' ? '7d' : '30d';
    if (selectedBadgeMonitor) {
      return calculateUptimePercentage(
        selectedBadgeMonitor.dailyHistory,
        windowKey,
        selectedBadgeMonitor.recentLatencies,
      );
    }
    if (publicMonitors.length === 0) return null;
    const sum = publicMonitors.reduce(
      (acc, m) => acc + calculateUptimePercentage(m.dailyHistory, windowKey, m.recentLatencies),
      0,
    );
    return sum / publicMonitors.length;
  }, [badgeMetric, selectedBadgeMonitor, publicMonitors]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://exonox.app';
  const normalizedCustomColor = useMemo(() => normalizeHexColor(badgeCustomColor), [badgeCustomColor]);
  const effectiveBadgeLabel = useMemo(
    () => sanitizeBadgeLabel(badgeLabel || (selectedBadgeMonitor ? selectedBadgeMonitor.name : 'API Status')),
    [badgeLabel, selectedBadgeMonitor],
  );

  const badgeSvg = useMemo(
    () =>
      renderStatusBadgeSvg({
        label: effectiveBadgeLabel,
        status: activeBadgeStatus,
        uptimePercent: activeUptimePercent,
        metric: badgeMetric,
        style: badgeStyle,
        theme: badgeTheme,
        customColor: normalizedCustomColor,
        showDot: badgeShowDot,
      }),
    [
      effectiveBadgeLabel,
      activeBadgeStatus,
      activeUptimePercent,
      badgeMetric,
      badgeStyle,
      badgeTheme,
      normalizedCustomColor,
      badgeShowDot,
    ],
  );

  const badgePreviewSrc = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(badgeSvg)}`,
    [badgeSvg],
  );

  const badgeUrl = useMemo(
    () =>
      buildBadgeUrl({
        origin,
        slug: profile.statusSlug,
        monitorId: selectedBadgeMonitor?.id,
        label: effectiveBadgeLabel,
        status: activeBadgeStatus,
        metric: badgeMetric,
        style: badgeStyle,
        theme: badgeTheme,
        customColor: normalizedCustomColor,
        showDot: badgeShowDot,
        includeFallbackStatus: true,
      }),
    [
      origin,
      profile.statusSlug,
      selectedBadgeMonitor?.id,
      effectiveBadgeLabel,
      activeBadgeStatus,
      badgeMetric,
      badgeStyle,
      badgeTheme,
      normalizedCustomColor,
      badgeShowDot,
    ],
  );

  const snippets = useMemo(
    () =>
      buildBadgeSnippets({
        badgeUrl,
        linkUrl: `${origin}/status/${profile.statusSlug}`,
        label: effectiveBadgeLabel,
        linkEnabled: badgeLinkEnabled,
        openInNewTab: badgeNewTab,
      }),
    [badgeUrl, origin, profile.statusSlug, effectiveBadgeLabel, badgeLinkEnabled, badgeNewTab],
  );

  const activeSnippet = snippets[snippetFormat];

  function handleResetBadgeOptions() {
    setBadgeMonitorId('ALL');
    setBadgeLabel('API Status');
    setBadgeLabelEdited(false);
    setBadgeMetric('both');
    setBadgeStyle('flat');
    setBadgeTheme('dark');
    setBadgeCustomColor('');
    setBadgeShowDot(true);
    setBadgeLinkEnabled(true);
    setBadgeNewTab(true);
  }

  function handleDownloadBadgeSvg() {
    const fileSlug = (selectedBadgeMonitor ? selectedBadgeMonitor.name : profile.statusSlug)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'status';
    triggerTextDownload(`${fileSlug}-badge.svg`, badgeSvg, 'image/svg+xml;charset=utf-8');
  }

  async function handleCopy(key: string, text: string) {
    setError('');
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } else {
      setCopiedKey(null);
      setError('Unable to copy automatically. Please select and copy the text manually.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    const cleanBrand = brandColor.trim();
    if (cleanBrand && !/^#[0-9a-fA-F]{6}$/.test(cleanBrand)) {
      setError('Brand color must be a 6-digit hex code (e.g., #2563EB).');
      return;
    }
    const cleanDomain = customDomain.trim().toLowerCase();
    if (
      cleanDomain &&
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(cleanDomain)
    ) {
      setError('Custom domain must be a valid hostname (e.g., status.example.com).');
      return;
    }
    if (logoUrl.trim()) {
      try {
        const parsed = new URL(logoUrl.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('bad');
      } catch {
        setError('Logo URL must start with https:// or http://.');
        return;
      }
    }
    setSaving(true);
    try {
      await onSaveBranding({
        displayName: profile.displayName,
        statusSlug,
        statusTitle,
        expoPushToken: profile.expoPushToken,
        showInShowcase,
        brandColor,
        announcementText,
        footerText,
        logoUrl: logoUrl.trim(),
        customDomain: customDomain.trim().toLowerCase(),
      });
      setSavedMsg('Public status page branding saved.');
    } catch (err) {
      setError(formatUserError(err, 'Unable to save status page settings.'));
    } finally {
      setSaving(false);
    }
  }

  function downloadJsonFeed() {
    const payload = {
      title: profile.statusTitle,
      slug: profile.statusSlug,
      overallStatus: overall,
      updatedAt: new Date().toISOString(),
      monitors: publicMonitors.map((m) => ({
        name: m.name,
        group: m.componentGroup ?? '',
        status: m.currentStatus,
      })),
      incidents: incidents.slice(0, 20).map((i) => ({
        id: i.id,
        monitorName: i.monitorName,
        status: i.status,
        summary: i.rootCauseMessage,
        startedAt: i.startedAt,
      })),
    };
    triggerTextDownload(`${profile.statusSlug}-status.json`, JSON.stringify(payload, null, 2), 'application/json');
  }

  function downloadRssFeed() {
    const xml = buildRssFeedXml({
      title: profile.statusTitle,
      link: `${origin}/status/${profile.statusSlug}`,
      description: `Live incident feed for ${profile.statusTitle}`,
      incidents: incidents.map((i) => ({
        id: i.id,
        monitorName: i.monitorName,
        status: i.status,
        summary: i.rootCauseMessage,
        startedAt: i.startedAt,
      })),
    });
    triggerTextDownload(`${profile.statusSlug}-status.xml`, xml, 'application/rss+xml');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display fluid-page-title font-bold text-white">Status Page Studio</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Customize branding, announcement banner, embeddable badges, feeds, and email subscribers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenPublicPage(profile.statusSlug)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
        >
          Open live page
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      <form onSubmit={handleSave} className="ops-panel rounded-xl p-6 space-y-5">
        <h2 className="text-sm font-semibold text-white">Branding & Domain</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="st-title" className="block text-xs font-medium text-[#CBD5E1]">Page title</label>
            <input
              id="st-title"
              type="text"
              value={statusTitle}
              onChange={(e) => setStatusTitle(e.target.value)}
              maxLength={100}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="st-slug" className="block text-xs font-medium text-[#CBD5E1]">URL slug</label>
            <input
              id="st-slug"
              type="text"
              value={statusSlug}
              onChange={(e) => setStatusSlug(e.target.value)}
              maxLength={48}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="st-logo" className="block text-xs font-medium text-[#CBD5E1]">Logo URL (optional)</label>
            <input
              id="st-logo"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="st-color" className="block text-xs font-medium text-[#CBD5E1]">Accent color (hex)</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '#2563EB'}
                onChange={(e) => setBrandColor(e.target.value)}
                aria-label="Pick accent color"
                className="w-10 h-9 rounded border border-white/[0.12] bg-[#07090D] p-0.5 cursor-pointer"
              />
              <input
                id="st-color"
                type="text"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                maxLength={7}
                className="flex-1 ops-input rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="st-announcement" className="block text-xs font-medium text-[#CBD5E1]">Announcement banner (optional)</label>
            <input
              id="st-announcement"
              type="text"
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
              maxLength={280}
              placeholder="Scheduled EU cluster upgrade begins Sunday 02:00 UTC."
              className="w-full ops-input rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="st-footer" className="block text-xs font-medium text-[#CBD5E1]">Custom footer note</label>
            <input
              id="st-footer"
              type="text"
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
              maxLength={160}
              placeholder="Questions? Email status@example.com"
              className="w-full ops-input rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="st-domain" className="block text-xs font-medium text-[#CBD5E1]">Custom domain (reference)</label>
            <input
              id="st-domain"
              type="text"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              maxLength={120}
              placeholder="status.yourdomain.com"
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>
        </div>
        {customDomain.trim() && (
          <div className="bg-[#07090D] border border-white/[0.08] rounded-lg p-3 text-[11px] font-mono text-[#94A3B8]">
            DNS record to configure at your registrar: <span className="text-white">CNAME {customDomain.trim()} → {window.location.host}</span>
          </div>
        )}
        <label className="inline-flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
          <input
            type="checkbox"
            checked={showInShowcase}
            onChange={(e) => setShowInShowcase(e.target.checked)}
            className="rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
          />
          List this status page in the public Showcase directory
        </label>
        {error && <p className="text-xs text-[#F87171]" role="alert">{error}</p>}
        {savedMsg && <p className="text-xs text-[#4ADE80]">{savedMsg}</p>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg"
          >
            {saving ? 'Saving...' : 'Save branding'}
          </button>
        </div>
      </form>

      {/* Customizable Embeddable Status Badge Snippet Generator */}
      <div className="ops-panel rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Embeddable Status Badge Generator</h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Generate live SVG uptime badges for GitHub READMEs, docs, and websites. Badges update automatically from your public status page.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetBadgeOptions}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-white border border-white/[0.1] hover:bg-[#141923] rounded-lg transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleDownloadBadgeSvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download SVG
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start min-w-0">
          {/* Controls */}
          <div className="lg:col-span-6 grid sm:grid-cols-2 gap-4 min-w-0">
            <div className="space-y-1.5">
              <label htmlFor="badge-scope" className="block text-xs font-medium text-[#CBD5E1]">
                Target
              </label>
              <select
                id="badge-scope"
                value={badgeMonitorId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setBadgeMonitorId(nextId);
                  if (!badgeLabelEdited) {
                    if (nextId === 'ALL') {
                      setBadgeLabel('API Status');
                    } else {
                      const found = publicMonitors.find((m) => m.id === nextId);
                      setBadgeLabel(found ? found.name.slice(0, 40) : 'API Status');
                    }
                  }
                }}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs"
              >
                <option value="ALL">Overall status page ({publicMonitors.length} public)</option>
                {publicMonitors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="badge-lbl" className="block text-xs font-medium text-[#CBD5E1]">
                Badge label
              </label>
              <input
                id="badge-lbl"
                type="text"
                value={badgeLabel}
                onChange={(e) => {
                  setBadgeLabel(e.target.value);
                  setBadgeLabelEdited(true);
                }}
                maxLength={40}
                placeholder="API Status"
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <span className="block text-xs font-medium text-[#CBD5E1]">Display metric</span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 bg-[#07090D] border border-white/[0.08] rounded-lg" role="group" aria-label="Badge display metric">
                {(
                  [
                    { id: 'status', label: 'Status' },
                    { id: 'uptime24h', label: '24h' },
                    { id: 'uptime7d', label: '7d' },
                    { id: 'uptime30d', label: '30d' },
                    { id: 'both', label: 'Both' },
                  ] as Array<{ id: BadgeMetric; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={badgeMetric === opt.id}
                    onClick={() => setBadgeMetric(opt.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      badgeMetric === opt.id ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#CBD5E1]">Style</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#07090D] border border-white/[0.08] rounded-lg" role="group" aria-label="Badge style">
                {(
                  [
                    { id: 'flat', label: 'Flat' },
                    { id: 'flat-square', label: 'Square' },
                    { id: 'pill', label: 'Pill' },
                    { id: 'for-the-badge', label: 'Bold' },
                  ] as Array<{ id: BadgeStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={badgeStyle === opt.id}
                    onClick={() => setBadgeStyle(opt.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                      badgeStyle === opt.id ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#CBD5E1]">Label theme</span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#07090D] border border-white/[0.08] rounded-lg" role="group" aria-label="Badge theme">
                {(
                  [
                    { id: 'dark', label: 'Dark' },
                    { id: 'slate', label: 'Slate' },
                    { id: 'light', label: 'Light' },
                  ] as Array<{ id: BadgeTheme; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={badgeTheme === opt.id}
                    onClick={() => setBadgeTheme(opt.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                      badgeTheme === opt.id ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="badge-color" className="block text-xs font-medium text-[#CBD5E1]">
                  Custom status color (optional)
                </label>
                {badgeCustomColor && (
                  <button
                    type="button"
                    onClick={() => setBadgeCustomColor('')}
                    className="text-[11px] text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    Use auto health color
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={normalizedCustomColor || '#16A34A'}
                  onChange={(e) => setBadgeCustomColor(e.target.value)}
                  aria-label="Pick custom badge status color"
                  className="w-10 h-9 rounded border border-white/[0.12] bg-[#07090D] p-0.5 cursor-pointer"
                />
                <input
                  id="badge-color"
                  type="text"
                  value={badgeCustomColor}
                  onChange={(e) => setBadgeCustomColor(e.target.value)}
                  maxLength={7}
                  placeholder="Auto (green / amber / red)"
                  className="flex-1 ops-input rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              {badgeCustomColor.trim() && !normalizedCustomColor && (
                <p className="text-[11px] text-[#FBBF24]">Enter a valid 6-digit hex color like #10B981.</p>
              )}
            </div>

            <div className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={badgeShowDot}
                  onChange={(e) => setBadgeShowDot(e.target.checked)}
                  className="rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
                />
                Show status dot
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={badgeLinkEnabled}
                  onChange={(e) => setBadgeLinkEnabled(e.target.checked)}
                  className="rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
                />
                Link to status page
              </label>
              {badgeLinkEnabled && (
                <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={badgeNewTab}
                    onChange={(e) => setBadgeNewTab(e.target.checked)}
                    className="rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
                  />
                  Open in new tab
                </label>
              )}
            </div>
          </div>

          {/* Live Preview & Snippet Output */}
          <div className="lg:col-span-6 space-y-4 min-w-0">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#CBD5E1]">Live preview</span>
                <div className="flex items-center gap-1 p-0.5 bg-[#07090D] border border-white/[0.08] rounded-md">
                  {(
                    [
                      { id: 'dark', label: 'Dark' },
                      { id: 'subtle', label: 'Slate' },
                      { id: 'light', label: 'Light' },
                    ] as const
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => setBadgeBackdrop(bg.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                        badgeBackdrop === bg.id ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                </div>
              </div>
              <div
                className={`rounded-lg border p-8 flex flex-col items-center justify-center gap-3 transition-colors ${
                  badgeBackdrop === 'light'
                    ? 'bg-[#F8FAFC] border-[#CBD5E1]'
                    : badgeBackdrop === 'subtle'
                      ? 'bg-[#1E293B] border-white/[0.12]'
                      : 'bg-[#07090D] border-white/[0.08]'
                }`}
              >
                <img
                  src={badgePreviewSrc}
                  alt={`${effectiveBadgeLabel} badge preview`}
                  className={badgeStyle === 'for-the-badge' ? 'h-7' : 'h-5'}
                />
                <span
                  className={`text-[11px] font-mono ${
                    badgeBackdrop === 'light' ? 'text-[#475569]' : 'text-[#64748B]'
                  }`}
                >
                  {selectedBadgeMonitor ? selectedBadgeMonitor.name : `/status/${profile.statusSlug}`}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#07090D] border border-white/[0.08] rounded-lg" role="tablist" aria-label="Snippet format">
                  {(
                    [
                      { id: 'markdown', label: 'Markdown' },
                      { id: 'html', label: 'HTML' },
                      { id: 'jsx', label: 'JSX' },
                      { id: 'rst', label: 'reST' },
                      { id: 'url', label: 'URL' },
                    ] as Array<{ id: BadgeSnippetFormat; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={snippetFormat === tab.id}
                      onClick={() => setSnippetFormat(tab.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        snippetFormat === tab.id ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(`snippet-${snippetFormat}`, activeSnippet)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"
                >
                  {copiedKey === `snippet-${snippetFormat}` ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy snippet
                    </>
                  )}
                </button>
              </div>
              <pre className="bg-[#07090D] border border-white/[0.08] rounded-lg p-3 text-[11px] font-mono text-[#CBD5E1] overflow-x-auto whitespace-pre-wrap break-all">
                {activeSnippet}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                <span>Cached 30s at edge · Falls back gracefully when offline.</span>
                <a
                  href={badgeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#60A5FA] hover:text-[#93C5FD]"
                >
                  Open live SVG
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="ops-panel rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-white">Public Feeds (JSON & RSS)</h2>
            <p className="text-xs text-[#94A3B8]">
              Download machine-readable snapshots of your public monitors and recent incidents for external status aggregators or RSS readers.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadJsonFeed}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
            >
              <FileJson className="w-3.5 h-3.5" />
              Download JSON feed
            </button>
            <button
              type="button"
              onClick={downloadRssFeed}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
            >
              <Rss className="w-3.5 h-3.5" />
              Download RSS XML
            </button>
          </div>
        </div>

        <div className="ops-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Status Subscribers ({subscribers.length})</h2>
            <div className="flex items-center gap-2">
              {subscribers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const csv = serializeCsv(
                      ['Email', 'Subscribed At'],
                      subscribers.map((sub) => [
                        sub.email,
                        formatTimestampInTz(toTimestampMs(sub.createdAt), timeZone),
                      ]),
                    );
                    triggerTextDownload(`exonox-subscribers-${profile.statusSlug}.csv`, csv, 'text/csv;charset=utf-8');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg transition-colors"
                >
                  <Download className="w-3 h-3" />
                  Export CSV
                </button>
              )}
              <Mail className="w-4 h-4 text-[#64748B]" />
            </div>
          </div>
          <div className="px-5 py-2.5 border-b border-white/[0.06] bg-[#FBBF24]/[0.04] text-[11px] text-[#FDE68A]">
            Automated email notifications are not configured yet. Export your subscriber list as CSV to notify visitors using your email provider.
          </div>
          {subscribers.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#64748B]">
              No subscribers yet. Visitors can subscribe directly on your public status page.
            </p>
          ) : (
            <>
              <div className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
                {subscribers.map((sub) => (
                  <div key={sub.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono text-[#E2E8F0] truncate">{sub.email}</p>
                      <p className="text-[11px] text-[#64748B]">{formatTimestampInTz(toTimestampMs(sub.createdAt), timeZone)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteSubscriber(sub.id)}
                      aria-label={`Remove ${sub.email}`}
                      className="p-1.5 text-[#64748B] hover:text-[#F87171]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              {hasMoreSubscribers && onLoadMoreSubscribers && (
                <div className="px-5 py-3 border-t border-white/[0.06] text-center">
                  <button
                    type="button"
                    disabled={loadingMoreSubscribers}
                    onClick={() => void onLoadMoreSubscribers()}
                    className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                  >
                    {loadingMoreSubscribers ? 'Loading...' : 'Load more subscribers'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
