import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  CalendarClock,
  RefreshCw,
  Rss,
  FileJson,
  Mail,
  Megaphone,
} from 'lucide-react';
import { fetchPublicStatusPage } from '../lib/pulsewatch-api.ts';
import { createPublicStatusSubscriber } from '../lib/workspace-api.ts';
import { buildDemoStatusPageData } from '../lib/demo-status.ts';
import { formatUserError } from '../lib/firebase.ts';
import { buildRssFeedXml, formatDuration, formatRelativeTime, triggerTextDownload } from '../lib/metrics.ts';
import type {
  PublicIncidentSummary,
  PublicMaintenanceSummary,
  PublicMonitorSummary,
  PublicRoute,
  PublicStatusPage,
} from '../types/pulsewatch.ts';
import { PUBLIC_CONTACT_EMAIL } from './PublicShell.tsx';
import { IncidentStatusText, MonitorStatusText, OverallStatusBannerLabel } from './StatusIndicator.tsx';
import { UptimeBar } from './UptimeBar.tsx';

interface PublicStatusPageViewProps {
  slug: string;
  initialIncidentId?: string | null;
  onExit: () => void;
  embedded?: boolean;
  refreshNonce?: number;
  isSignedIn?: boolean;
  onGetStarted?: () => void;
  onNavigatePublic?: (route: PublicRoute) => void;
}

export function PublicStatusPageView({
  slug,
  initialIncidentId = null,
  onExit,
  embedded = false,
  refreshNonce = 0,
  isSignedIn = false,
  onGetStarted,
  onNavigatePublic,
}: PublicStatusPageViewProps) {
  const isDemo = slug.toLowerCase() === 'demo';
  const [page, setPage] = useState<PublicStatusPage | null>(null);
  const [monitors, setMonitors] = useState<PublicMonitorSummary[]>([]);
  const [incidents, setIncidents] = useState<PublicIncidentSummary[]>([]);
  const [maintenances, setMaintenances] = useState<PublicMaintenanceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefreshed, setLastRefreshed] = useState(Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [subEmail, setSubEmail] = useState('');
  const [subBusy, setSubBusy] = useState(false);
  const [subMsg, setSubMsg] = useState('');
  const [subErr, setSubErr] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    try {
      const data = isDemo ? buildDemoStatusPageData() : await fetchPublicStatusPage(slug);
      if (reqId !== requestIdRef.current) return;
      setPage(data.page);
      setLogoFailed(false);
      setMonitors(data.monitors);
      setIncidents(data.incidents);
      setMaintenances(data.maintenances);
      const now = Date.now();
      setLastRefreshed(now);
      setNowMs(now);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(formatUserError(err, 'Unable to load status page.'));
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [slug, isDemo]);

  useEffect(() => {
    void load();
  }, [load, refreshNonce]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const activeIncidents = incidents.filter((i) => i.status !== 'RESOLVED');
  const recentResolved = incidents.filter((i) => i.status === 'RESOLVED').slice(0, 8);
  const relevantMaintenances = maintenances.filter((m) => m.endsAt >= nowMs);

  const groupedMonitors = useMemo(() => {
    const map = new Map<string, PublicMonitorSummary[]>();
    for (const mon of monitors) {
      const group = (mon.componentGroup ?? '').trim() || 'Services';
      const list = map.get(group) ?? [];
      list.push(mon);
      map.set(group, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === 'Services') return 1;
      if (b === 'Services') return -1;
      return a.localeCompare(b);
    });
  }, [monitors]);

  const hasActiveMaintenance = relevantMaintenances.some(
    (m) => nowMs >= m.startsAt && nowMs <= m.endsAt,
  );
  const storedStatus = page?.overallStatus ?? 'OPERATIONAL';
  const effectiveOverallStatus =
    storedStatus === 'OUTAGE' || storedStatus === 'DEGRADED'
      ? storedStatus
      : activeIncidents.length > 0
        ? 'DEGRADED'
        : hasActiveMaintenance
          ? 'MAINTENANCE'
          : 'OPERATIONAL';

  const overallMeta = OverallStatusBannerLabel(effectiveOverallStatus);

  const bannerClasses =
    effectiveOverallStatus === 'OUTAGE'
      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
      : effectiveOverallStatus === 'DEGRADED'
        ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
        : effectiveOverallStatus === 'MAINTENANCE'
          ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
          : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]';

  const BannerIcon =
    effectiveOverallStatus === 'OUTAGE'
      ? XCircle
      : effectiveOverallStatus === 'DEGRADED'
        ? AlertTriangle
        : effectiveOverallStatus === 'MAINTENANCE'
          ? CalendarClock
          : CheckCircle2;

  return (
    <div
      className={`status-page-light bg-[#F8FAFC] text-[#0F172A] ${
        embedded
          ? 'rounded-2xl border border-[#E2E8F0] overflow-hidden shadow-sm'
          : 'min-h-screen flex flex-col'
      }`}
    >
      {/* Slim Light-Mode Utility Header (Standalone Pages Only) */}
      {!embedded && (
        <header className="sticky top-0 z-20 bg-white/92 backdrop-blur-md border-b border-[#E2E8F0]">
          <div className="max-w-4xl w-full mx-auto px-6 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-2 font-display font-bold text-sm tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md"
              >
                <span className="w-6 h-6 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                  <Activity className="w-3.5 h-3.5 text-[#2563EB]" />
                </span>
                PulseWatch
              </button>
              <button
                type="button"
                onClick={onExit}
                className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3 h-3" />
                Back
              </button>
            </div>

            <div className="flex items-center gap-4 text-xs shrink-0">
              {onNavigatePublic && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigatePublic('showcase')}
                    className="hidden md:inline-flex font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    Showcase
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePublic('docs')}
                    className="hidden sm:inline-flex font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    Docs
                  </button>
                </>
              )}
              {isSignedIn && onGetStarted ? (
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="px-3.5 py-1.5 font-medium bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Back to Console
                </button>
              ) : isDemo && onGetStarted ? (
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="px-3.5 py-1.5 font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Get started
                </button>
              ) : onNavigatePublic ? (
                <button
                  type="button"
                  onClick={() => onNavigatePublic('login')}
                  className="px-3.5 py-1.5 font-medium bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Sign in
                </button>
              ) : null}
            </div>
          </div>
        </header>
      )}

      <div className={`max-w-4xl w-full mx-auto px-6 py-8 sm:py-10 space-y-8 ${embedded ? '' : 'flex-1'}`}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-6">
          <div className="flex items-center gap-3 min-w-0">
            {page?.logoUrl && /^https?:\/\//i.test(page.logoUrl) && !logoFailed && (
              <img
                src={page.logoUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-9 h-9 rounded-lg object-contain border border-slate-200 bg-white shrink-0"
              />
            )}
            <div className="space-y-1 min-w-0">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 truncate">
                {page?.title || slug}
              </h1>
              <p className="text-xs font-mono text-slate-500">
                /status/{slug}
                {initialIncidentId ? ` / incidents / ${initialIncidentId}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isDemo ? (
              <>
                <a
                  href="/api/status-feed/demo.json"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-600 rounded-lg"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  JSON
                </a>
                <a
                  href="/api/status-feed/demo.xml"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-600 rounded-lg"
                >
                  <Rss className="w-3.5 h-3.5" />
                  RSS
                </a>
              </>
            ) : page ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triggerTextDownload(
                      `${slug}-status.json`,
                      JSON.stringify(
                        {
                          title: page.title,
                          slug,
                          overallStatus: effectiveOverallStatus,
                          updatedAt: new Date(lastRefreshed).toISOString(),
                          monitors,
                          incidents,
                        },
                        null,
                        2,
                      ),
                      'application/json',
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-600 rounded-lg"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const xml = buildRssFeedXml({
                      title: page.title,
                      link: `${window.location.origin}/status/${slug}`,
                      description: `Incident feed for ${page.title}`,
                      incidents,
                    });
                    triggerTextDownload(`${slug}-status.xml`, xml, 'application/rss+xml');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-600 rounded-lg"
                >
                  <Rss className="w-3.5 h-3.5" />
                  RSS
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#E2E8F0] hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {isDemo && !embedded && (
          <div className="bg-white border border-[#BFDBFE] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-700">
              Interactive sample status page · Read-only preview with synthetic 30-day history.
            </span>
            {onGetStarted && (
              <button
                type="button"
                onClick={onGetStarted}
                className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
              >
                {isSignedIn ? 'Return to console →' : 'Create your own status page →'}
              </button>
            )}
          </div>
        )}

        {loading && !page ? (
          <div className="space-y-4">
            <div className="h-20 bg-slate-200/70 rounded-xl animate-pulse" />
            <div className="h-32 bg-slate-200/70 rounded-xl animate-pulse" />
            <div className="h-32 bg-slate-200/70 rounded-xl animate-pulse" />
          </div>
        ) : error ? (
          <div className="bg-white border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B]" role="alert">
            {error}
          </div>
        ) : !page ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-12 text-center space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">Status page not found</h2>
            <p className="text-sm text-slate-500">
              No public status page exists at <span className="font-mono">/status/{slug}</span>.
            </p>
          </div>
        ) : (
          <>
            {/* Custom Announcement Banner */}
            {page.announcementText && (
              <div className="bg-white border border-slate-300 rounded-xl px-5 py-3.5 flex items-start gap-2.5 text-sm text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <Megaphone className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                <span>{page.announcementText}</span>
              </div>
            )}

            {/* Focused Incident Deep-Link Card */}
            {initialIncidentId && (() => {
              const targetInc = incidents.find((i) => i.id === initialIncidentId);
              if (!targetInc) return null;
              return (
                <div className="bg-white border-2 border-[#2563EB]/40 rounded-2xl p-6 space-y-3 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-[#2563EB] font-semibold">INCIDENT DETAIL</p>
                      <h2 className="text-lg font-bold text-slate-900">{targetInc.monitorName}</h2>
                    </div>
                    <IncidentStatusText status={targetInc.status} light />
                  </div>
                  <p className="text-sm text-slate-700">{targetInc.summary}</p>
                  <p className="text-xs font-mono tabular-nums text-slate-500">
                    Started {new Date(targetInc.startedAt).toLocaleString()} · Duration {formatDuration(targetInc.durationSeconds)}
                  </p>
                  {(targetInc.updates?.length ?? 0) > 0 && (
                    <div className="pt-3 border-t border-slate-200 space-y-2">
                      <p className="text-[11px] font-mono font-semibold text-slate-500">TIMELINE UPDATES</p>
                      {(targetInc.updates ?? []).map((upd) => (
                        <div key={upd.id} className="text-xs text-slate-700 flex flex-wrap items-baseline gap-2">
                          <span className="font-mono font-semibold text-slate-900">{upd.status}</span>
                          <span>{upd.message}</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {new Date(upd.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {targetInc.postmortem && (
                    <div className="pt-3 border-t border-slate-200 space-y-1">
                      <p className="text-[11px] font-mono font-semibold text-slate-500">POSTMORTEM</p>
                      <p className="text-xs text-slate-700 whitespace-pre-wrap">{targetInc.postmortem}</p>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Overall Health Banner */}
            <div className={`border rounded-2xl p-6 flex items-start gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${bannerClasses}`}>
              <BannerIcon className="w-6 h-6 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold tracking-tight">{overallMeta.label}</h2>
                <p className="text-sm opacity-90">{overallMeta.description}</p>
              </div>
            </div>

            {/* Active & Scheduled Maintenance Notices */}
            {relevantMaintenances.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">Scheduled Maintenance</h2>
                {relevantMaintenances.map((mnt) => {
                  const isActive = nowMs >= mnt.startsAt && nowMs <= mnt.endsAt;
                  return (
                    <div
                      key={mnt.id}
                      className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CalendarClock className="w-4 h-4 text-[#2563EB] shrink-0" />
                          <h3 className="text-sm font-semibold text-[#1E3A8A]">{mnt.title}</h3>
                        </div>
                        <span className="text-[11px] font-mono font-medium text-[#2563EB]">
                          {isActive ? 'In progress' : 'Scheduled'}
                        </span>
                      </div>
                      {mnt.description && (
                        <p className="text-sm text-slate-700">{mnt.description}</p>
                      )}
                      <p className="text-xs font-mono tabular-nums text-slate-600">
                        {new Date(mnt.startsAt).toLocaleString()} — {new Date(mnt.endsAt).toLocaleString()}
                      </p>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Active Incident Banners */}
            {activeIncidents.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">Active Incidents</h2>
                {activeIncidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="bg-white border border-[#FECACA] rounded-xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">{inc.monitorName}</h3>
                      <IncidentStatusText status={inc.status} light />
                    </div>
                    <p className="text-sm text-slate-700">{inc.summary}</p>
                    {(inc.updates ?? []).length > 0 && (
                      <div className="border-t border-slate-100 pt-3 space-y-2">
                        {(inc.updates ?? []).map((u) => (
                          <div key={u.id} className="text-xs space-y-0.5">
                            <span className="font-mono font-semibold text-[#2563EB]">{u.status}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {new Date(u.createdAt).toLocaleString()}
                            </span>
                            <p className="text-slate-700 whitespace-pre-wrap">{u.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-xs font-mono tabular-nums text-slate-500">
                      Started {new Date(inc.startedAt).toLocaleString()} · {formatRelativeTime(inc.startedAt, nowMs)}
                    </p>
                  </div>
                ))}
              </section>
            )}

            {/* Public Services Grouped by Component Group */}
            {monitors.length === 0 ? (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center text-sm text-slate-500">
                No services have been published to this status page yet.
              </section>
            ) : (
              <div className="space-y-6">
                {groupedMonitors.map(([groupName, items]) => (
                  <section
                    key={groupName}
                    className="bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                  >
                    <div className="px-6 py-4 bg-slate-50/80 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-900">{groupName}</h2>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {items.length} {items.length === 1 ? 'service' : 'services'}
                      </span>
                    </div>
                    {items.map((mon) => (
                      <div key={mon.id} className="p-6 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <h3 className="text-base font-semibold text-slate-900">{mon.name}</h3>
                            <p className="text-xs font-mono tabular-nums text-slate-500">
                              24h {mon.uptime24h.toFixed(2)}% · 7d {mon.uptime7d.toFixed(2)}% · 30d {mon.uptime30d.toFixed(2)}%
                              {mon.p95Ms > 0 ? ` · p95 ${mon.p95Ms}ms` : ''}
                            </p>
                          </div>
                          <MonitorStatusText status={mon.status} light />
                        </div>
                        <UptimeBar dailyHistory={mon.dailyHistory} light height={26} />
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}

            {/* Recent Incident History */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent Incident History</h2>
              {recentResolved.length === 0 ? (
                <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-sm text-slate-500">
                  No resolved incidents reported in the recent window.
                </div>
              ) : (
                <div className="bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  {recentResolved.map((inc) => (
                    <div key={inc.id} className="p-6 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{inc.monitorName}</span>
                        <IncidentStatusText status={inc.status} light />
                      </div>
                      <p className="text-sm text-slate-600">{inc.summary}</p>
                      {(inc.updates ?? []).length > 0 && (
                        <div className="border-t border-slate-100 pt-3 space-y-2.5">
                          {(inc.updates ?? []).map((u) => (
                            <div key={u.id} className="text-xs space-y-0.5">
                              <span className="font-mono font-semibold text-slate-800">{u.status}</span>
                              <span className="text-slate-400 mx-1.5">·</span>
                              <span className="font-mono tabular-nums text-slate-500">
                                {new Date(u.createdAt).toLocaleString()}
                              </span>
                              <p className="text-slate-600 whitespace-pre-wrap">{u.message}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      {inc.postmortem && (
                        <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-4 space-y-1.5">
                          <span className="text-xs font-semibold text-slate-700">
                            Postmortem summary
                          </span>
                          <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">{inc.postmortem}</p>
                        </div>
                      )}
                      <p className="text-xs font-mono tabular-nums text-slate-500">
                        {new Date(inc.startedAt).toLocaleString()} · Duration {formatDuration(inc.durationSeconds)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Subscribe to Updates */}
            {!isDemo && page.ownerId && !embedded && (
              <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#2563EB]" />
                  <h2 className="text-sm font-semibold text-slate-900">Subscribe to updates</h2>
                </div>
                <p className="text-xs text-slate-500">
                  Leave your email so the workspace owner can notify you about major incidents and maintenance.
                </p>
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    setSubErr('');
                    setSubMsg('');
                    setSubBusy(true);
                    try {
                      await createPublicStatusSubscriber(slug, page.ownerId, subEmail);
                      setSubEmail('');
                      setSubMsg('Subscribed! Your email has been registered for this status page.');
                    } catch (err) {
                      setSubErr(formatUserError(err, 'Unable to subscribe right now.'));
                    } finally {
                      setSubBusy(false);
                    }
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="email"
                    required
                    value={subEmail}
                    onChange={(e) => setSubEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  <button
                    type="submit"
                    disabled={subBusy}
                    className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg"
                  >
                    {subBusy ? 'Saving...' : 'Subscribe'}
                  </button>
                </form>
                {subErr && <p className="text-xs text-[#991B1B]">{subErr}</p>}
                {subMsg && <p className="text-xs text-[#166534]">{subMsg}</p>}
              </section>
            )}

            {embedded && (
              <footer className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#E2E8F0] text-xs text-slate-500">
                <span>{page.footerText || 'Powered by PulseWatch'}</span>
                <span className="font-mono tabular-nums">
                  Updated {new Date(lastRefreshed).toLocaleTimeString()}
                </span>
              </footer>
            )}
          </>
        )}
      </div>

      {/* Minimal Two-Line Light-Mode Footer (Standalone Pages Only) */}
      {!embedded && (
        <footer className="border-t border-[#E2E8F0] bg-white">
          <div className="max-w-4xl w-full mx-auto px-6 py-6 space-y-3.5 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-2 font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap w-fit"
              >
                <Activity className="w-3.5 h-3.5 text-[#2563EB]" />
                Powered by PulseWatch
              </button>
              <nav aria-label="Status page footer" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-500">
                {onNavigatePublic && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic('security')}
                      className="hover:text-slate-900 transition-colors whitespace-nowrap"
                    >
                      Security
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic('privacy')}
                      className="hover:text-slate-900 transition-colors whitespace-nowrap"
                    >
                      Privacy
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic('terms')}
                      className="hover:text-slate-900 transition-colors whitespace-nowrap"
                    >
                      Terms
                    </button>
                  </>
                )}
                <a
                  href={`mailto:${PUBLIC_CONTACT_EMAIL}`}
                  className="hover:text-slate-900 transition-colors whitespace-nowrap"
                >
                  Contact
                </a>
              </nav>
            </div>
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-slate-500">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>{page?.footerText || '© 2026 PulseWatch'}</span>
                <span aria-hidden="true">·</span>
                <a
                  href={`mailto:${PUBLIC_CONTACT_EMAIL}`}
                  className="hover:text-slate-800 transition-colors"
                >
                  {PUBLIC_CONTACT_EMAIL}
                </a>
              </div>
              <span className="font-mono tabular-nums">
                Updated {new Date(lastRefreshed).toLocaleTimeString()}
              </span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
