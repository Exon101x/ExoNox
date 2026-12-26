import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Smartphone,
  ChevronRight,
  ChevronLeft,
  Check,
  RefreshCw,
} from 'lucide-react';
import {
  calculateLatencyPercentiles,
  calculateUptimePercentage,
  formatDuration,
  formatRelativeTime,
  isMonitorInMaintenance,
} from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import { isValidExpoPushToken } from '../lib/url-safety.ts';
import type {
  AlertDelivery,
  Incident,
  MaintenanceWindow,
  Monitor,
  UserProfile,
} from '../types/pulsewatch.ts';
import { IncidentStatusText, MonitorStatusText } from './StatusIndicator.tsx';
import { LatencySparkline } from './LatencySparkline.tsx';

type MobileTab = 'monitors' | 'incidents' | 'alerts' | 'device';

interface MobileCompanionViewProps {
  profile: UserProfile;
  monitors: Monitor[];
  incidents: Incident[];
  deliveries: AlertDelivery[];
  maintenanceWindows?: MaintenanceWindow[];
  initialIncidentId: string | null;
  deepLinkNonce?: number;
  onAcknowledge: (incident: Incident) => Promise<void>;
  onMarkDeliveryRead: (deliveryId: string) => Promise<void>;
  onRunMonitorCheck: (monitor: Monitor) => Promise<void>;
  onUpdatePushToken: (token: string) => Promise<void>;
}

export function MobileCompanionView({
  profile,
  monitors,
  incidents,
  deliveries,
  maintenanceWindows = [],
  initialIncidentId,
  deepLinkNonce = 0,
  onAcknowledge,
  onMarkDeliveryRead,
  onRunMonitorCheck,
  onUpdatePushToken,
}: MobileCompanionViewProps) {
  const [tab, setTab] = useState<MobileTab>(initialIncidentId ? 'incidents' : 'monitors');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(initialIncidentId);
  const [acking, setAcking] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState(profile.expoPushToken);
  const [savingToken, setSavingToken] = useState(false);
  const [tokenSavedMsg, setTokenSavedMsg] = useState('');
  const [tokenError, setTokenError] = useState('');
  const [actionError, setActionError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Re-sync deep link target even when Mobile Companion is already mounted
  useEffect(() => {
    if (initialIncidentId && deepLinkNonce > 0) {
      setSelectedIncidentId(initialIncidentId);
      setTab('incidents');
    }
  }, [initialIncidentId, deepLinkNonce]);

  // Keep device token input synced when profile updates from Settings
  useEffect(() => {
    setTokenInput(profile.expoPushToken);
  }, [profile.expoPushToken]);

  // Keep live durations and relative timestamps ticking while viewing
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const pushAlerts = deliveries.filter((d) => d.channelType === 'PUSH');
  const unreadCount = pushAlerts.filter((d) => !d.isRead).length;
  const activeIncidents = incidents.filter((i) => i.status !== 'RESOLVED');
  const selectedIncident = selectedIncidentId
    ? incidents.find((i) => i.id === selectedIncidentId) ?? null
    : null;

  const upCount = monitors.filter((m) => m.currentStatus === 'UP').length;
  const downCount = monitors.filter((m) => m.currentStatus === 'DOWN').length;

  async function handleOpenPushAlert(dlv: AlertDelivery) {
    setActionError('');
    if (!dlv.isRead) {
      await onMarkDeliveryRead(dlv.id).catch(() => {});
    }
    if (dlv.incidentId) {
      setSelectedIncidentId(dlv.incidentId);
      setTab('incidents');
    }
  }

  async function handleAck(inc: Incident) {
    setAcking(true);
    setActionError('');
    try {
      await onAcknowledge(inc);
    } catch (err) {
      setActionError(formatUserError(err, 'Unable to acknowledge incident.'));
    } finally {
      setAcking(false);
    }
  }

  async function handleSaveToken() {
    setTokenSavedMsg('');
    setTokenError('');
    const trimmed = tokenInput.trim();
    if (!isValidExpoPushToken(trimmed)) {
      setTokenError('Token must match ExponentPushToken[...] or be left blank.');
      return;
    }
    setSavingToken(true);
    try {
      await onUpdatePushToken(trimmed);
      setTokenSavedMsg(trimmed ? 'Device push token registered.' : 'Cleared token — using live preview mode.');
    } catch (err) {
      setTokenError(formatUserError(err, 'Unable to save device push token.'));
    } finally {
      setSavingToken(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display fluid-page-title font-bold text-white">Mobile Companion</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Thumb-first on-call view mirroring push deep-links and one-tap incident acknowledgment.
          </p>
        </div>
        <span className="text-xs font-mono text-[#64748B]">
          {activeIncidents.length} active · {unreadCount} unread push alerts
        </span>
      </div>

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Realistic Obsidian Hardware Bezel Frame */}
        <div className="w-full max-w-[396px] mx-auto lg:mx-0 p-2.5 rounded-[40px] bg-gradient-to-b from-[#1E2532] via-[#10141C] to-[#0A0D12] border border-white/[0.14] shadow-[0_30px_70px_-20px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.12)]">
          <div className="bg-[#07090D] rounded-[31px] overflow-hidden flex flex-col h-[700px] border border-white/[0.06]">
            {/* Subtle Hardware Island Bar */}
            <div className="h-7 bg-[#090C12] flex items-center justify-center shrink-0">
              <span className="w-20 h-4 rounded-full bg-[#020305] border border-white/[0.06]" aria-hidden="true" />
            </div>
            {/* Compact Top App Bar */}
            <div className="h-12 px-4 bg-[#090C12] border-b border-white/[0.08] flex items-center justify-between shrink-0">
              {selectedIncident && tab === 'incidents' ? (
                <button
                  type="button"
                  onClick={() => setSelectedIncidentId(null)}
                  className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-[#94A3B8] hover:text-white"
                  aria-label="Back to incidents"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              ) : (
                <div className="w-9 flex items-center">
                  <Activity className="w-5 h-5 text-[#3B82F6]" />
                </div>
              )}
              <span className="text-sm font-semibold text-white truncate">
                {tab === 'monitors'
                  ? 'PulseWatch'
                  : tab === 'incidents'
                    ? selectedIncident
                      ? 'Incident Detail'
                      : 'Incidents'
                    : tab === 'alerts'
                      ? 'Push Alerts'
                      : 'Device'}
              </span>
              <span className="w-9 text-right text-[11px] font-mono tabular-nums text-[#64748B]">
                {monitors.length}
              </span>
            </div>

          {/* Scrollable Content Zone */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {actionError && (
              <div className="bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-xl px-3 py-2 text-xs text-[#FCA5A5]" role="alert">
                {actionError}
              </div>
            )}
            {/* Live Deep-Link Banner when an OPEN incident exists and not already viewing it */}
            {activeIncidents.length > 0 && !(tab === 'incidents' && selectedIncident?.id === activeIncidents[0].id) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedIncidentId(activeIncidents[0].id);
                  setTab('incidents');
                }}
                className="w-full text-left bg-[#DC2626]/15 border border-[#DC2626]/40 rounded-2xl p-3.5 flex items-center justify-between gap-3 active:scale-[0.98] transition-transform"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#FCA5A5]">Active Incident · Tap to open</p>
                  <p className="text-sm font-semibold text-white truncate mt-0.5">{activeIncidents[0].monitorName}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#FCA5A5] shrink-0" />
              </button>
            )}

            {tab === 'monitors' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="ops-panel rounded-2xl p-3.5">
                    <p className="text-xs text-[#64748B]">Operational</p>
                    <p className="text-2xl font-mono font-bold tabular-nums text-[#4ADE80] mt-1">{upCount}</p>
                  </div>
                  <div className="ops-panel rounded-2xl p-3.5">
                    <p className="text-xs text-[#64748B]">Down</p>
                    <p className={`text-2xl font-mono font-bold tabular-nums mt-1 ${downCount > 0 ? 'text-[#F87171]' : 'text-white'}`}>
                      {downCount}
                    </p>
                  </div>
                </div>

                {monitors.length === 0 ? (
                  <p className="text-xs text-center text-[#64748B] py-10">
                    No monitors added yet. Create one in the desktop console.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06] ops-panel rounded-2xl overflow-hidden">
                    {monitors.map((mon) => {
                      const pct = calculateUptimePercentage(mon.dailyHistory, '24h', mon.recentLatencies);
                      const p = calculateLatencyPercentiles(mon.recentLatencies);
                      const inMaint = isMonitorInMaintenance(mon.id, maintenanceWindows, nowMs);
                      return (
                        <div key={mon.id} className="px-4 py-3.5 min-h-[68px] flex items-center justify-between gap-2.5">
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-sm font-semibold text-white truncate">{mon.name}</p>
                              {inMaint && (
                                <span className="text-[11px] font-mono text-[#60A5FA] shrink-0">
                                  · Maint
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#64748B]">
                              <span>{pct.toFixed(1)}%</span>
                              <span aria-hidden="true">·</span>
                              <span>p50 {p.p50 || '—'}ms</span>
                              <LatencySparkline points={mon.recentLatencies} width={44} height={14} className="ml-0.5 opacity-90" />
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <MonitorStatusText status={mon.currentStatus} consecutiveFailures={mon.consecutiveFailures} />
                            <button
                              type="button"
                              onClick={async () => {
                                setCheckingId(mon.id);
                                setActionError('');
                                try {
                                  await onRunMonitorCheck(mon);
                                } catch (err) {
                                  setActionError(formatUserError(err, 'Health check failed.'));
                                } finally {
                                  setCheckingId(null);
                                }
                              }}
                              disabled={checkingId === mon.id || mon.isPaused}
                              aria-label={`Check ${mon.name}`}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#141923] hover:bg-[#1E2634] border border-white/[0.08] text-[#CBD5E1] active:scale-95 transition-transform disabled:opacity-40"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${checkingId === mon.id ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {tab === 'incidents' && !selectedIncident && (
              <div className="space-y-2.5">
                {incidents.length === 0 ? (
                  <p className="text-xs text-center text-[#64748B] py-12">All clear — no incidents recorded.</p>
                ) : (
                  incidents.map((inc) => (
                    <button
                      key={inc.id}
                      type="button"
                      onClick={() => setSelectedIncidentId(inc.id)}
                      className="w-full text-left ops-panel rounded-2xl p-4 space-y-1.5 active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white truncate">{inc.monitorName}</span>
                        <IncidentStatusText status={inc.status} />
                      </div>
                      <p className="text-xs font-mono text-[#94A3B8] truncate">{inc.rootCauseCode}</p>
                      <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                        {formatRelativeTime(inc.startedAt, nowMs)}
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}

            {tab === 'incidents' && selectedIncident && (
              <div className="space-y-4">
                <div className="ops-panel rounded-2xl p-4 space-y-3">
                  <IncidentStatusText status={selectedIncident.status} />
                  <h2 className="font-display text-xl font-bold text-white">{selectedIncident.monitorName}</h2>
                  <p className="text-xs font-mono text-[#64748B] break-all">{selectedIncident.monitorUrl}</p>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.08] text-xs">
                    <div>
                      <span className="text-[#64748B]">Root cause</span>
                      <p className="font-mono text-[#FCA5A5] mt-0.5">{selectedIncident.rootCauseCode || 'Outage'}</p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Duration</span>
                      <p className="font-mono tabular-nums text-white mt-0.5">
                        {formatDuration(
                          selectedIncident.status === 'RESOLVED'
                            ? selectedIncident.durationSeconds
                            : Math.max(0, Math.floor((nowMs - selectedIncident.startedAt) / 1000)),
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="ops-panel rounded-2xl p-4 space-y-1.5">
                  <p className="text-xs font-semibold text-[#CBD5E1]">Error details</p>
                  <p className="text-xs font-mono text-[#94A3B8] break-words">{selectedIncident.rootCauseMessage}</p>
                </div>

                {selectedIncident.acknowledgedAt > 0 && (
                  <div className="ops-panel rounded-2xl p-4 text-xs space-y-1">
                    <p className="text-[#FBBF24] font-semibold">Acknowledged</p>
                    <p className="text-[#CBD5E1]">{selectedIncident.acknowledgedBy}</p>
                    <p className="font-mono tabular-nums text-[#64748B]">
                      {new Date(selectedIncident.acknowledgedAt).toLocaleString()}
                    </p>
                  </div>
                )}
              </div>
            )}

            {tab === 'alerts' && (
              <div className="space-y-2.5">
                {pushAlerts.length === 0 ? (
                  <p className="text-xs text-center text-[#64748B] py-12">
                    No push notifications yet. Trigger a 2-strike outage to test deep-linking here.
                  </p>
                ) : (
                  pushAlerts.map((dlv) => (
                    <button
                      key={dlv.id}
                      type="button"
                      onClick={() => void handleOpenPushAlert(dlv)}
                      className={`w-full text-left border rounded-2xl p-4 space-y-1 active:scale-[0.98] transition-transform ${
                        dlv.isRead
                          ? 'ops-panel'
                          : 'ops-panel-elevated border-[#3B82F6]/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{dlv.title}</span>
                        <span className={`text-[11px] font-mono shrink-0 ${dlv.isRead ? 'text-[#64748B]' : 'text-[#60A5FA]'}`}>
                          {dlv.isRead ? 'Read' : 'New'}
                        </span>
                      </div>
                      <p className="text-xs text-[#94A3B8] line-clamp-2">{dlv.body}</p>
                      <p className="text-[11px] font-mono text-[#64748B] pt-1">
                        Tap to open incident detail
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}

            {tab === 'device' && (
              <div className="ops-panel rounded-2xl p-4 space-y-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">Expo Push Registration</p>
                  <p className="text-xs text-[#94A3B8]">
                    Bind an ExponentPushToken to route real iOS/Android notifications to this device.
                  </p>
                </div>
                <input
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="ExponentPushToken[...]"
                  className="w-full ops-input rounded-xl px-3 py-2.5 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveToken()}
                  disabled={savingToken}
                  className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {savingToken ? 'Saving...' : 'Save device token'}
                </button>
                {tokenError && <p className="text-xs text-[#F87171]" role="alert">{tokenError}</p>}
                {tokenSavedMsg && <p className="text-xs text-[#4ADE80]">{tokenSavedMsg}</p>}
              </div>
            )}
          </div>

          {/* Sticky Bottom CTA on Active Incident Detail */}
          {tab === 'incidents' && selectedIncident && selectedIncident.status === 'OPEN' && (
            <div className="px-4 py-3 bg-[#090C12] border-t border-white/[0.08] shrink-0">
              <button
                type="button"
                onClick={() => void handleAck(selectedIncident)}
                disabled={acking}
                className="w-full h-12 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
              >
                <Check className="w-4 h-4" />
                {acking ? 'Acknowledging...' : 'Acknowledge Incident'}
              </button>
            </div>
          )}

          {/* Fixed 4-Tab Thumb Bottom Navigation */}
          <nav className="grid grid-cols-4 h-16 bg-[#090C12] border-t border-white/[0.08] shrink-0">
            {[
              { id: 'monitors' as MobileTab, label: 'Monitors', icon: Activity },
              { id: 'incidents' as MobileTab, label: 'Incidents', icon: AlertTriangle },
              { id: 'alerts' as MobileTab, label: `Alerts${unreadCount ? ` (${unreadCount})` : ''}`, icon: Bell },
              { id: 'device' as MobileTab, label: 'Device', icon: Smartphone },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col items-center justify-center min-h-[44px] transition-colors ${
                    active ? 'text-[#60A5FA]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-medium tracking-tight mt-1 whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
          </div>
        </div>

        {/* Companion Workflow Guide */}
        <div className="flex-1 ops-panel rounded-xl p-6 space-y-4 max-w-md">
          <h2 className="text-base font-semibold text-white">How push deep-linking works</h2>
          <ol className="space-y-3 text-sm text-[#94A3B8] leading-relaxed list-decimal list-inside">
            <li>Open any monitor and click <span className="text-white font-medium">Simulate failure</span> twice (or let two real probes fail).</li>
            <li>On the second consecutive failure, PulseWatch opens an incident and dispatches a push alert.</li>
            <li>Tap the alert in <span className="text-white font-medium">Alerts</span> or the top incident banner to jump straight to Incident Detail.</li>
            <li>Press the bottom-anchored <span className="text-white font-medium">Acknowledge Incident</span> button to record your acknowledgment in Firestore.</li>
          </ol>
          <p className="text-xs text-[#64748B] pt-3 border-t border-white/[0.08]">
            Add a real <span className="font-mono">ExponentPushToken[...]</span> under Device to forward notifications through Expo&apos;s Push API in addition to this live preview.
          </p>
        </div>
      </div>
    </div>
  );
}
