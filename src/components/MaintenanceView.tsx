import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, Plus, Trash2, Pencil, StopCircle } from 'lucide-react';
import type { MaintenanceRecurrence, MaintenanceWindow, Monitor } from '../types/pulsewatch.ts';
import { isWindowActiveAt } from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import { PulseBot } from './PulseBot.tsx';

interface MaintenanceViewProps {
  windows: MaintenanceWindow[];
  monitors: Monitor[];
  onCreate: (input: {
    title: string;
    description: string;
    monitorIds: string[];
    startsAt: number;
    endsAt: number;
    recurrence: MaintenanceRecurrence;
    showOnStatusPage: boolean;
  }) => Promise<void>;
  onUpdate?: (
    windowItem: MaintenanceWindow,
    input: {
      title: string;
      description: string;
      monitorIds: string[];
      startsAt: number;
      endsAt: number;
      recurrence: MaintenanceRecurrence;
      showOnStatusPage: boolean;
    },
  ) => Promise<void>;
  onEndEarly?: (windowItem: MaintenanceWindow) => Promise<void>;
  onDelete: (windowId: string) => Promise<void>;
}

function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MaintenanceView({
  windows,
  monitors,
  onCreate,
  onUpdate,
  onEndEarly,
  onDelete,
}: MaintenanceViewProps) {
  const defaultStart = Math.ceil(Date.now() / 60_000) * 60_000;
  const [editingWindow, setEditingWindow] = useState<MaintenanceWindow | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startInput, setStartInput] = useState(() => toDateTimeLocal(defaultStart));
  const [endInput, setEndInput] = useState(() => toDateTimeLocal(defaultStart + 60 * 60_000));
  const [recurrence, setRecurrence] = useState<MaintenanceRecurrence>('NONE');
  const [allMonitors, setAllMonitors] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showOnStatusPage, setShowOnStatusPage] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const activeWindows = windows.filter((w) => isWindowActiveAt(w, now));
  const activeSet = new Set(activeWindows.map((w) => w.id));
  const upcomingWindows = windows.filter(
    (w) => !activeSet.has(w.id) && (now < w.startsAt || (w.recurrence && w.recurrence !== 'NONE')),
  );
  const pastWindows = windows.filter(
    (w) => !activeSet.has(w.id) && now > w.endsAt && (!w.recurrence || w.recurrence === 'NONE'),
  );

  function resetForm() {
    setEditingWindow(null);
    setTitle('');
    setDescription('');
    setRecurrence('NONE');
    setSelectedIds([]);
    setAllMonitors(true);
    setShowOnStatusPage(true);
    const nextStart = Math.ceil(Date.now() / 60_000) * 60_000;
    setStartInput(toDateTimeLocal(nextStart));
    setEndInput(toDateTimeLocal(nextStart + 60 * 60_000));
  }

  function startEdit(w: MaintenanceWindow) {
    setEditingWindow(w);
    setTitle(w.title);
    setDescription(w.description);
    setStartInput(toDateTimeLocal(w.startsAt));
    setEndInput(toDateTimeLocal(w.endsAt));
    setRecurrence(w.recurrence ?? 'NONE');
    setAllMonitors(w.monitorIds.length === 0);
    setSelectedIds(w.monitorIds);
    setShowOnStatusPage(w.showOnStatusPage);
    setError('');
  }

  function toggleMonitor(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Enter a maintenance window title.');
      return;
    }
    const startsAt = Date.parse(startInput);
    const endsAt = Date.parse(endInput);
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
      setError('End time must be after the start time.');
      return;
    }
    if (!allMonitors && selectedIds.length === 0) {
      setError('Select at least one monitor, or apply to all monitors.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: cleanTitle,
        description: description.trim(),
        monitorIds: allMonitors ? [] : selectedIds,
        startsAt,
        endsAt,
        recurrence,
        showOnStatusPage,
      };
      if (editingWindow && onUpdate) {
        await onUpdate(editingWindow, payload);
      } else {
        await onCreate(payload);
      }
      resetForm();
    } catch (err) {
      setError(formatUserError(err, 'Unable to save maintenance window.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    setError('');
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
      if (editingWindow?.id === id) resetForm();
    } catch (err) {
      setError(formatUserError(err, 'Unable to remove maintenance window.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleEndEarly(w: MaintenanceWindow) {
    if (!onEndEarly) return;
    setBusyId(w.id);
    setError('');
    try {
      await onEndEarly(w);
    } catch (err) {
      setError(formatUserError(err, 'Unable to end maintenance window early.'));
    } finally {
      setBusyId(null);
    }
  }

  function renderScope(w: MaintenanceWindow): string {
    if (w.monitorIds.length === 0) return 'All monitors';
    return w.monitorIds
      .map((id) => monitors.find((m) => m.id === id)?.name ?? 'Removed monitor')
      .join(', ');
  }

  function renderGroup(label: string, items: MaintenanceWindow[], accent: string, isActive = false) {
    if (items.length === 0) return null;
    return (
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-[#94A3B8]">{label}</h2>
        <div className="ops-panel rounded-xl divide-y divide-white/[0.06]">
          {items.map((w) => (
            <div key={w.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <CalendarClock className={`w-4 h-4 shrink-0 ${accent}`} />
                  <h3 className="text-sm font-semibold text-white">{w.title}</h3>
                  {w.recurrence && w.recurrence !== 'NONE' && (
                    <span className="text-[11px] font-mono text-[#FBBF24]">· {w.recurrence}</span>
                  )}
                  {w.showOnStatusPage && (
                    <span className="text-[11px] font-mono text-[#60A5FA]">· Public</span>
                  )}
                </div>
                {w.description && (
                  <p className="text-xs text-[#94A3B8] max-w-2xl">{w.description}</p>
                )}
                <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                  {new Date(w.startsAt).toLocaleString()} — {new Date(w.endsAt).toLocaleString()} · {renderScope(w)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isActive && onEndEarly && (
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => void handleEndEarly(w)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#FBBF24]/30 text-[#FBBF24] hover:bg-[#FBBF24]/10 rounded-lg disabled:opacity-40 whitespace-nowrap"
                  >
                    <StopCircle className="w-3.5 h-3.5" />
                    End early
                  </button>
                )}
                {onUpdate && (
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => startEdit(w)}
                    aria-label={`Edit ${w.title}`}
                    className="p-2 text-[#94A3B8] hover:text-white border border-white/[0.1] hover:bg-[#141923] rounded-lg transition-colors disabled:opacity-40"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                {confirmDeleteId === w.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === w.id}
                      onClick={() => void handleDelete(w.id)}
                      className="px-2.5 py-1.5 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white rounded-lg whitespace-nowrap"
                    >
                      {busyId === w.id ? 'Removing...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === w.id}
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1.5 text-xs text-[#94A3B8] hover:text-white disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => setConfirmDeleteId(w.id)}
                    aria-label={`Delete ${w.title}`}
                    className="p-2 text-[#64748B] hover:text-[#F87171] border border-white/[0.1] hover:border-[#DC2626]/40 hover:bg-[#DC2626]/10 rounded-lg transition-colors disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display fluid-page-title font-bold text-white">Maintenance Windows</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Suppress incident alerts during planned deployments with optional weekly or monthly recurrence.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="ops-panel rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">
            {editingWindow ? `Edit: ${editingWindow.title}` : 'Schedule maintenance'}
          </h2>
          {editingWindow && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-[#94A3B8] hover:text-white"
            >
              Cancel edit
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="mnt-title" className="block text-xs font-medium text-[#CBD5E1]">
              Title
            </label>
            <input
              id="mnt-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder="Primary database upgrade"
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mnt-recurrence" className="block text-xs font-medium text-[#CBD5E1]">
              Recurrence
            </label>
            <select
              id="mnt-recurrence"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as MaintenanceRecurrence)}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
            >
              <option value="NONE">One-time</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-3">
            <label htmlFor="mnt-desc" className="block text-xs font-medium text-[#CBD5E1]">
              Customer notice / details (optional)
            </label>
            <textarea
              id="mnt-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              placeholder="Brief intermittent API restarts expected while migrating storage."
              className="w-full ops-input rounded-lg px-3 py-2 text-xs resize-none"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-1">
            <label htmlFor="mnt-start" className="block text-xs font-medium text-[#CBD5E1]">
              Start time
            </label>
            <input
              id="mnt-start"
              type="datetime-local"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-1">
            <label htmlFor="mnt-end" className="block text-xs font-medium text-[#CBD5E1]">
              End time
            </label>
            <input
              id="mnt-end"
              type="datetime-local"
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <span className="block text-xs font-medium text-[#CBD5E1]">Affected monitors</span>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#94A3B8]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="mnt-scope"
                checked={allMonitors}
                onChange={() => setAllMonitors(true)}
                className="border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
              />
              All monitors
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="mnt-scope"
                checked={!allMonitors}
                onChange={() => setAllMonitors(false)}
                className="border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
              />
              Selected monitors
            </label>
          </div>
          {!allMonitors && (
            <div className="grid sm:grid-cols-2 gap-2 bg-[#07090D] border border-white/[0.1] rounded-lg p-3">
              {monitors.length === 0 ? (
                <p className="text-xs text-[#64748B]">No monitors created yet.</p>
              ) : (
                monitors.map((mon) => (
                  <label key={mon.id} className="inline-flex items-center gap-2 text-xs text-[#E2E8F0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(mon.id)}
                      onChange={() => toggleMonitor(mon.id)}
                      className="rounded border-[#334155] bg-[#0E1219] text-[#2563EB] focus:ring-[#3B82F6]"
                    />
                    <span className="truncate">{mon.name}</span>
                  </label>
                ))
              )}
            </div>
          )}
        </div>

        <label className="inline-flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
          <input
            type="checkbox"
            checked={showOnStatusPage}
            onChange={(e) => setShowOnStatusPage(e.target.checked)}
            className="rounded border-[#334155] bg-[#0B0F17] text-[#2563EB] focus:ring-[#3B82F6]"
          />
          Publish notice on public status page
        </label>

        {error && (
          <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2" role="alert">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : editingWindow ? 'Save changes' : 'Schedule window'}
          </button>
        </div>
      </form>

      {windows.length === 0 ? (
        <div className="ops-panel ops-panel-enter rounded-xl p-10 text-center space-y-2.5 flex flex-col items-center">
          <PulseBot mood="sleeping" size="md" label="PulseBot — No scheduled maintenance" />
          <p className="text-sm font-medium text-white">Quiet schedule</p>
          <p className="text-xs text-[#64748B]">No maintenance windows scheduled yet.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {renderGroup('Active now', activeWindows, 'text-[#60A5FA]', true)}
          {renderGroup('Upcoming & recurring', upcomingWindows, 'text-[#FBBF24]')}
          {renderGroup('Past', pastWindows, 'text-[#64748B]')}
        </div>
      )}
    </div>
  );
}
