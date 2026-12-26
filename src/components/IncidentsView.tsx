import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Clock, Webhook, Smartphone, MessageSquarePlus, FileText, Trash2, CheckCircle2 } from 'lucide-react';
import { formatDuration, formatRelativeTime } from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import type { AlertDelivery, Incident, IncidentUpdateStatus } from '../types/pulsewatch.ts';
import { IncidentStatusText } from './StatusIndicator.tsx';

interface IncidentsViewProps {
  incidents: Incident[];
  deliveries: AlertDelivery[];
  selectedIncidentId: string | null;
  onSelectIncident: (id: string | null) => void;
  onAcknowledge: (incident: Incident) => Promise<void>;
  onResolve?: (incident: Incident, note: string) => Promise<void>;
  onDelete?: (incident: Incident) => Promise<void>;
  onPostUpdate?: (incident: Incident, status: IncidentUpdateStatus, message: string) => Promise<void>;
  onSavePostmortem?: (incident: Incident, postmortem: string) => Promise<void>;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => Promise<void>;
}

type IncidentFilter = 'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export function IncidentsView({
  incidents,
  deliveries,
  selectedIncidentId,
  onSelectIncident,
  onAcknowledge,
  onResolve,
  onDelete,
  onPostUpdate,
  onSavePostmortem,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: IncidentsViewProps) {
  const [filter, setFilter] = useState<IncidentFilter>('ALL');
  const [visibleCount, setVisibleCount] = useState(20);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [showResolveBox, setShowResolveBox] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [ackError, setAckError] = useState('');
  const [updateStatus, setUpdateStatus] = useState<IncidentUpdateStatus>('INVESTIGATING');
  const [updateMessage, setUpdateMessage] = useState('');
  const [postingUpdate, setPostingUpdate] = useState(false);
  const [postmortemDraft, setPostmortemDraft] = useState('');
  const [postmortemDirty, setPostmortemDirty] = useState(false);
  const [lastIncidentId, setLastIncidentId] = useState<string | null>(null);
  const [savingPostmortem, setSavingPostmortem] = useState(false);
  const [savedPostmortemId, setSavedPostmortemId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return incidents;
    return incidents.filter((inc) => inc.status === filter);
  }, [incidents, filter]);

  const activeIncident = useMemo(() => {
    if (selectedIncidentId) {
      return (
        filtered.find((i) => i.id === selectedIncidentId) ??
        incidents.find((i) => i.id === selectedIncidentId) ??
        filtered[0] ??
        null
      );
    }
    return filtered[0] ?? null;
  }, [selectedIncidentId, filtered, incidents]);

  useEffect(() => {
    const nextId = activeIncident?.id ?? null;
    if (nextId !== lastIncidentId) {
      setLastIncidentId(nextId);
      setPostmortemDraft(activeIncident?.postmortem ?? '');
      setPostmortemDirty(false);
      setSavedPostmortemId(null);
      setUpdateMessage('');
      setUpdateStatus(activeIncident?.status === 'RESOLVED' ? 'RESOLVED' : 'INVESTIGATING');
      setShowResolveBox(false);
      setResolveNote('');
      setConfirmDeleteId(null);
    } else if (!postmortemDirty) {
      setPostmortemDraft(activeIncident?.postmortem ?? '');
    }
  }, [activeIncident?.id, activeIncident?.postmortem, activeIncident?.status, lastIncidentId, postmortemDirty]);

  const relatedDeliveries = useMemo(() => {
    if (!activeIncident) return [];
    return deliveries.filter((d) => d.incidentId === activeIncident.id);
  }, [activeIncident, deliveries]);

  async function handleAck(inc: Incident) {
    setAckingId(inc.id);
    setAckError('');
    try {
      await onAcknowledge(inc);
    } catch (err) {
      setAckError(formatUserError(err, 'Unable to acknowledge incident.'));
    } finally {
      setAckingId(null);
    }
  }

  async function handlePostUpdate(e: FormEvent) {
    e.preventDefault();
    if (!activeIncident || !onPostUpdate) return;
    if (!updateMessage.trim()) return;
    setPostingUpdate(true);
    setAckError('');
    try {
      await onPostUpdate(activeIncident, updateStatus, updateMessage.trim());
      setUpdateMessage('');
    } catch (err) {
      setAckError(formatUserError(err, 'Unable to post status update.'));
    } finally {
      setPostingUpdate(false);
    }
  }

  async function handleSavePostmortem() {
    if (!activeIncident || !onSavePostmortem) return;
    setSavingPostmortem(true);
    setAckError('');
    try {
      await onSavePostmortem(activeIncident, postmortemDraft);
      setPostmortemDirty(false);
      setSavedPostmortemId(activeIncident.id);
    } catch (err) {
      setAckError(formatUserError(err, 'Unable to save postmortem.'));
    } finally {
      setSavingPostmortem(false);
    }
  }

  async function handleManualResolve(inc: Incident) {
    if (!onResolve) return;
    setResolvingId(inc.id);
    setAckError('');
    try {
      await onResolve(inc, resolveNote);
      setResolveNote('');
      setShowResolveBox(false);
    } catch (err) {
      setAckError(formatUserError(err, 'Unable to resolve incident.'));
    } finally {
      setResolvingId(null);
    }
  }

  async function handleDeleteIncident(inc: Incident) {
    if (!onDelete) return;
    setDeletingId(inc.id);
    setAckError('');
    try {
      await onDelete(inc);
      setConfirmDeleteId(null);
      onSelectIncident(null);
    } catch (err) {
      setAckError(formatUserError(err, 'Unable to delete incident.'));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Incidents</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Opened after consecutive failure threshold · Auto-resolved on recovery
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg">
          {(['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as IncidentFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === f
                  ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {ackError && (
        <div className="bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-2.5 text-xs text-[#FCA5A5]" role="alert">
          {ackError}
        </div>
      )}

      {filtered.length === 0 ? (
        <div key={`empty-${filter}`} className="ops-panel ops-panel-enter rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-white">No incidents in this view</p>
          <p className="text-xs text-[#64748B] mt-1">
            Monitored endpoints are healthy. You can also test the alerting workflow with &ldquo;Simulate failure&rdquo; inside any monitor.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div
            key={filter}
            className="lg:col-span-5 ops-panel rounded-xl divide-y divide-white/[0.06] overflow-hidden"
          >
            {filtered.slice(0, visibleCount).map((inc, idx) => {
              const selected = activeIncident?.id === inc.id;
              const liveDuration =
                inc.status === 'RESOLVED'
                  ? inc.durationSeconds
                  : Math.max(0, Math.floor((nowMs - inc.startedAt) / 1000));
              const staggerClass = `row-stagger-${Math.min(idx, 8)}`;
              return (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => {
                    onSelectIncident(inc.id);
                    setShowResolveBox(false);
                    setConfirmDeleteId(null);
                  }}
                  className={`table-row-enter ${staggerClass} w-full text-left p-4 transition-colors space-y-1.5 ${
                    selected ? 'bg-[#141923]' : 'hover:bg-[#141923]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{inc.monitorName}</span>
                    <IncidentStatusText status={inc.status} />
                  </div>
                  <p className="text-xs font-mono text-[#94A3B8] truncate">
                    {inc.rootCauseCode || 'Outage'} · {inc.rootCauseMessage}
                  </p>
                  <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#64748B]">
                    <span>{formatRelativeTime(inc.startedAt, nowMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Duration {formatDuration(liveDuration)}</span>
                    {(inc.updates?.length ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{inc.updates!.length} {inc.updates!.length === 1 ? 'update' : 'updates'}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
            {(filtered.length > visibleCount || (hasMore && onLoadMore)) && (
              <div className="p-3 text-center">
                {filtered.length > visibleCount ? (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 20)}
                    className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    Show more ({filtered.length - visibleCount} remaining)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => {
                      if (!onLoadMore) return;
                      void onLoadMore().then(() => {
                        setVisibleCount((prev) => prev + 50);
                      });
                    }}
                    className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                  >
                    {loadingMore ? 'Loading...' : 'Load older incidents'}
                  </button>
                )}
              </div>
            )}
          </div>

          {activeIncident && (
            <div key={activeIncident.id} className="lg:col-span-7 ops-panel ops-panel-enter rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
                <div className="space-y-1.5 min-w-0">
                  <IncidentStatusText status={activeIncident.status} />
                  <h2 className="font-display text-xl font-bold text-white">{activeIncident.monitorName}</h2>
                  <p className="text-xs font-mono text-[#64748B] truncate">{activeIncident.monitorUrl}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeIncident.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={() => handleAck(activeIncident)}
                      disabled={ackingId === activeIncident.id}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {ackingId === activeIncident.id ? 'Acknowledging...' : 'Acknowledge'}
                    </button>
                  )}
                  {activeIncident.status !== 'RESOLVED' && onResolve && (
                    <button
                      type="button"
                      onClick={() => setShowResolveBox((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#22C55E]/35 text-[#4ADE80] hover:bg-[#22C55E]/10 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark resolved
                    </button>
                  )}
                  {onDelete && (
                    confirmDeleteId === activeIncident.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === activeIncident.id}
                          onClick={() => void handleDeleteIncident(activeIncident)}
                          className="px-2.5 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white rounded-lg"
                        >
                          {deletingId === activeIncident.id ? 'Deleting...' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-2 text-xs text-[#94A3B8] hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeIncident.id)}
                        aria-label="Delete incident"
                        className="p-2 text-[#64748B] hover:text-[#F87171] border border-white/[0.1] hover:border-[#DC2626]/40 hover:bg-[#DC2626]/10 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>

              {showResolveBox && activeIncident.status !== 'RESOLVED' && onResolve && (
                <div className="bg-[#07090D] border border-[#22C55E]/25 rounded-lg p-3.5 space-y-2.5">
                  <label htmlFor="resolve-note" className="block text-xs font-medium text-[#CBD5E1]">
                    Optional resolution note (shown on public status page)
                  </label>
                  <input
                    id="resolve-note"
                    type="text"
                    value={resolveNote}
                    onChange={(e) => setResolveNote(e.target.value)}
                    maxLength={500}
                    placeholder="Service restored after upstream rollback."
                    className="w-full ops-input rounded-lg px-3 py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowResolveBox(false)}
                      className="px-3 py-1.5 text-xs text-[#94A3B8] hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={resolvingId === activeIncident.id}
                      onClick={() => void handleManualResolve(activeIncident)}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white rounded-lg"
                    >
                      {resolvingId === activeIncident.id ? 'Resolving...' : 'Confirm resolve'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-[#64748B]">Root cause</span>
                  <p className="font-mono text-[#FCA5A5] font-medium mt-1">
                    {activeIncident.rootCauseCode || 'HTTP Failure'}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Started</span>
                  <p className="font-mono tabular-nums text-[#CBD5E1] mt-1">
                    {new Date(activeIncident.startedAt).toLocaleString()}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Duration</span>
                  <p className="font-mono tabular-nums text-[#CBD5E1] mt-1">
                    {formatDuration(
                      activeIncident.status === 'RESOLVED'
                        ? activeIncident.durationSeconds
                        : Math.max(0, Math.floor((nowMs - activeIncident.startedAt) / 1000)),
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-2 border-t border-white/[0.08] pt-5">
                <h3 className="text-xs font-semibold text-[#CBD5E1]">Error details</h3>
                <p className="text-xs font-mono text-[#94A3B8] bg-[#07090D] border border-white/[0.08] rounded-lg p-3 break-words">
                  {activeIncident.rootCauseMessage}
                </p>
              </div>

              {/* Manual Status Updates */}
              <div className="space-y-3 border-t border-white/[0.08] pt-5">
                <h3 className="text-xs font-semibold text-[#CBD5E1] flex items-center gap-1.5">
                  <MessageSquarePlus className="w-3.5 h-3.5 text-[#60A5FA]" />
                  Status Updates (synced to public page)
                </h3>
                {(activeIncident.updates ?? []).length > 0 && (
                  <div className="divide-y divide-white/[0.06] bg-[#07090D] border border-white/[0.08] rounded-lg">
                    {(activeIncident.updates ?? []).map((u) => (
                      <div key={u.id} className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono font-semibold text-[#60A5FA]">{u.status}</span>
                          <span className="font-mono tabular-nums text-[#64748B]">
                            {new Date(u.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-[#E2E8F0] whitespace-pre-wrap">{u.message}</p>
                      </div>
                    ))}
                  </div>
                )}
                {onPostUpdate && (
                  <form onSubmit={handlePostUpdate} className="space-y-2">
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <select
                        value={updateStatus}
                        onChange={(e) => setUpdateStatus(e.target.value as IncidentUpdateStatus)}
                        aria-label="Update phase"
                        className="ops-input rounded-lg px-2.5 py-2 text-xs font-mono"
                      >
                        <option value="INVESTIGATING">INVESTIGATING</option>
                        <option value="IDENTIFIED">IDENTIFIED</option>
                        <option value="MONITORING">MONITORING</option>
                        <option value="RESOLVED">RESOLVED</option>
                      </select>
                      <input
                        type="text"
                        value={updateMessage}
                        onChange={(e) => setUpdateMessage(e.target.value)}
                        maxLength={500}
                        placeholder="Share an update with customers..."
                        className="flex-1 min-w-0 ops-input rounded-lg px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={postingUpdate || !updateMessage.trim()}
                        className="px-3.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg whitespace-nowrap"
                      >
                        {postingUpdate ? 'Posting...' : 'Post update'}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      Adds a timeline note for customers without changing the incident&apos;s open or auto-resolved state.
                    </p>
                  </form>
                )}
              </div>

              {/* Postmortem Editor */}
              {onSavePostmortem && (
                <div className="space-y-2.5 border-t border-white/[0.08] pt-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#CBD5E1] flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#94A3B8]" />
                      Postmortem Summary
                    </h3>
                    {savedPostmortemId === activeIncident.id && (
                      <span className="text-[11px] font-mono text-[#4ADE80]">Saved</span>
                    )}
                    {postmortemDirty && savedPostmortemId !== activeIncident.id && (
                      <span className="text-[11px] font-mono text-[#FBBF24]">Unsaved edits</span>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={postmortemDraft}
                    onChange={(e) => {
                      setPostmortemDraft(e.target.value);
                      setPostmortemDirty(true);
                      setSavedPostmortemId(null);
                    }}
                    maxLength={2000}
                    placeholder="Document root cause, customer impact, timeline, and follow-up remediation..."
                    className="w-full ops-input rounded-lg px-3 py-2.5 text-xs resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingPostmortem || !postmortemDirty}
                      onClick={() => void handleSavePostmortem()}
                      className="px-3.5 py-2 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.12] disabled:opacity-45 text-white rounded-lg transition-colors"
                    >
                      {savingPostmortem ? 'Saving...' : 'Save postmortem'}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-3 border-t border-white/[0.08] pt-5">
                <h3 className="text-xs font-semibold text-[#CBD5E1]">Timeline</h3>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-3.5 h-3.5 text-[#F87171] mt-0.5 shrink-0" />
                    <div>
                      <span className="text-white font-medium">Incident opened</span>
                      <span className="text-[#64748B] ml-2 font-mono tabular-nums">
                        {new Date(activeIncident.startedAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                  {activeIncident.acknowledgedAt > 0 && (
                    <div className="flex items-start gap-2.5">
                      <Check className="w-3.5 h-3.5 text-[#FBBF24] mt-0.5 shrink-0" />
                      <div>
                        <span className="text-white font-medium">Acknowledged by {activeIncident.acknowledgedBy}</span>
                        <span className="text-[#64748B] ml-2 font-mono tabular-nums">
                          {new Date(activeIncident.acknowledgedAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  )}
                  {activeIncident.resolvedAt > 0 && (
                    <div className="flex items-start gap-2.5">
                      <Check className="w-3.5 h-3.5 text-[#4ADE80] mt-0.5 shrink-0" />
                      <div>
                        <span className="text-white font-medium">Incident resolved</span>
                        <span className="text-[#64748B] ml-2 font-mono tabular-nums">
                          {new Date(activeIncident.resolvedAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3 border-t border-white/[0.08] pt-5">
                <h3 className="text-xs font-semibold text-[#CBD5E1]">Alert deliveries</h3>
                {relatedDeliveries.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No delivery records logged for this incident.</p>
                ) : (
                  <div className="divide-y divide-white/[0.06] bg-[#07090D] border border-white/[0.08] rounded-lg">
                    {relatedDeliveries.map((dlv) => (
                      <div
                        key={dlv.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            {dlv.channelType === 'PUSH' ? (
                              <Smartphone className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                            ) : (
                              <Webhook className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                            )}
                            <span className="text-[#E2E8F0] truncate">
                              {dlv.eventType} · {dlv.destination}
                            </span>
                          </div>
                          {dlv.deliveryStatus === 'FAILED' && dlv.errorMessage && (
                            <p className="text-[#F87171] font-mono text-[11px] mt-1 pl-5 break-words">
                              {dlv.errorMessage}
                            </p>
                          )}
                        </div>
                        <span
                          className={`font-mono text-[11px] whitespace-nowrap shrink-0 ${
                            dlv.deliveryStatus === 'SENT'
                              ? 'text-[#4ADE80]'
                              : dlv.deliveryStatus === 'PREVIEW'
                                ? 'text-[#60A5FA]'
                                : 'text-[#F87171]'
                          }`}
                        >
                          {dlv.deliveryStatus}
                          {dlv.httpStatus ? ` (${dlv.httpStatus})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
