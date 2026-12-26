import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  LayoutDashboard,
  Activity,
  AlertTriangle,
  Wrench,
  BarChart3,
  Globe,
  Bell,
  KeyRound,
  Users,
  Smartphone,
  Settings,
  ScrollText,
  Plus,
  Sun,
  Moon,
  ExternalLink,
  Keyboard,
  X,
} from 'lucide-react';
import type { ConsoleTheme, Incident, Monitor, NavSection } from '../types/pulsewatch.ts';

interface CommandItem {
  id: string;
  group: 'Actions' | 'Navigate' | 'Monitors' | 'Incidents';
  label: string;
  hint?: string;
  keywords?: string;
  icon: typeof Activity;
  badgeColor?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  monitors: Monitor[];
  incidents: Incident[];
  theme: ConsoleTheme;
  statusSlug: string;
  canCreateMonitor: boolean;
  onNavigate: (section: NavSection) => void;
  onSelectMonitor: (monitorId: string) => void;
  onAddMonitor: () => void;
  onToggleTheme: () => void;
  onOpenStatusPage: () => void;
  onOpenShortcuts: () => void;
}

export function CommandPalette({
  open,
  onClose,
  monitors,
  incidents,
  theme,
  statusSlug,
  canCreateMonitor,
  onNavigate,
  onSelectMonitor,
  onAddMonitor,
  onToggleTheme,
  onOpenStatusPage,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const [queryText, setQueryText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQueryText('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [];
    if (canCreateMonitor) {
      actions.push({
        id: 'act-add-monitor',
        group: 'Actions',
        label: 'Add new monitor',
        hint: 'N',
        keywords: 'create endpoint check http tcp dns heartbeat',
        icon: Plus,
        onSelect: () => {
          onClose();
          onAddMonitor();
        },
      });
    }
    actions.push(
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        keywords: 'appearance theme color dark light',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-status-page',
        group: 'Actions',
        label: 'Open public status page',
        hint: statusSlug ? `/status/${statusSlug}` : undefined,
        keywords: 'public external status url',
        icon: ExternalLink,
        onSelect: () => {
          onClose();
          onOpenStatusPage();
        },
      },
      {
        id: 'act-shortcuts',
        group: 'Actions',
        label: 'View keyboard shortcuts',
        hint: '?',
        keywords: 'hotkeys help keys',
        icon: Keyboard,
        onSelect: () => {
          onClose();
          onOpenShortcuts();
        },
      },
    );

    const navItems: { id: NavSection; label: string; hint?: string; icon: typeof Activity }[] = [
      { id: 'overview', label: 'Overview', hint: 'G O', icon: LayoutDashboard },
      { id: 'monitors', label: 'Monitors', hint: 'G M', icon: Activity },
      { id: 'incidents', label: 'Incidents', hint: 'G I', icon: AlertTriangle },
      { id: 'maintenance', label: 'Maintenance Windows', icon: Wrench },
      { id: 'reports', label: 'SLA Reports', icon: BarChart3 },
      { id: 'status-page', label: 'Status Studio', hint: 'G S', icon: Globe },
      { id: 'channels', label: 'Alert Channels & Escalation', hint: 'G C', icon: Bell },
      { id: 'api-keys', label: 'API Keys', hint: 'G A', icon: KeyRound },
      { id: 'team', label: 'Team & Roles', hint: 'G T', icon: Users },
      { id: 'audit', label: 'Audit Log', icon: ScrollText },
      { id: 'mobile', label: 'Mobile Companion', icon: Smartphone },
      { id: 'settings', label: 'Settings', icon: Settings },
    ];

    const navCommands: CommandItem[] = navItems.map((n) => ({
      id: `nav-${n.id}`,
      group: 'Navigate',
      label: n.label,
      hint: n.hint,
      icon: n.icon,
      onSelect: () => {
        onNavigate(n.id);
        onClose();
      },
    }));

    const monCommands: CommandItem[] = monitors.slice(0, 50).map((m) => ({
      id: `mon-${m.id}`,
      group: 'Monitors',
      label: m.name,
      hint: m.currentStatus,
      keywords: `${m.url} ${(m.tags ?? []).join(' ')} ${m.componentGroup ?? ''}`,
      icon: Activity,
      badgeColor:
        m.currentStatus === 'UP'
          ? 'text-[#4ADE80]'
          : m.currentStatus === 'DOWN'
            ? 'text-[#F87171]'
            : 'text-[#FBBF24]',
      onSelect: () => {
        onSelectMonitor(m.id);
        onClose();
      },
    }));

    const incCommands: CommandItem[] = incidents
      .filter((i) => i.status !== 'RESOLVED')
      .slice(0, 15)
      .map((i) => ({
        id: `inc-${i.id}`,
        group: 'Incidents',
        label: `${i.monitorName} — ${i.rootCauseCode || 'Outage'}`,
        hint: i.status,
        keywords: `${i.rootCauseMessage} ${i.monitorUrl}`,
        icon: AlertTriangle,
        badgeColor: i.status === 'OPEN' ? 'text-[#F87171]' : 'text-[#FBBF24]',
        onSelect: () => {
          onNavigate('incidents');
          onClose();
        },
      }));

    return [...actions, ...navCommands, ...incCommands, ...monCommands];
  }, [
    canCreateMonitor,
    incidents,
    monitors,
    onAddMonitor,
    onClose,
    onNavigate,
    onOpenShortcuts,
    onOpenStatusPage,
    onSelectMonitor,
    onToggleTheme,
    statusSlug,
    theme,
  ]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items.filter((item) =>
      `${item.label} ${item.group} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [items, queryText]);

  useEffect(() => {
    setActiveIndex(0);
  }, [queryText]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered, onClose, open]);

  if (!open) return null;

  const groups: CommandItem['group'][] = ['Actions', 'Navigate', 'Incidents', 'Monitors'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/75 backdrop-blur-sm px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="ops-panel-elevated w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl shadow-black/70"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Jump to a monitor, page, or action..."
            className="flex-1 bg-transparent text-sm text-white placeholder-[#64748B] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-[#8294AC] hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55dvh] overflow-y-auto p-2 space-y-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[#64748B]">
              No matches found for &ldquo;{queryText}&rdquo;.
            </p>
          ) : (
            groups.map((groupName) => {
              const groupItems = filtered.filter((i) => i.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName}>
                  <p className="px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#64748B]">
                    {groupName}
                  </p>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const idx = filtered.indexOf(item);
                      const Icon = item.icon;
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={item.onSelect}
                          className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                            isActive
                              ? 'bg-[#2563EB]/20 text-white'
                              : 'text-[#CBD5E1] hover:bg-white/[0.04]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#60A5FA]' : 'text-[#64748B]'}`} />
                            <span className="truncate font-medium">{item.label}</span>
                          </span>
                          {item.hint && (
                            <span
                              className={`text-[11px] font-mono shrink-0 ${
                                item.badgeColor ?? 'text-[#64748B]'
                              }`}
                            >
                              {item.hint}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px] font-mono text-[#64748B]">
          <span>↑↓ Navigate · Enter Open</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ROWS: { keys: string; desc: string }[] = [
  { keys: '⌘K / Ctrl+K', desc: 'Open command palette' },
  { keys: 'N', desc: 'Add a new monitor' },
  { keys: '?', desc: 'Toggle shortcuts help' },
  { keys: 'G then O', desc: 'Go to Overview' },
  { keys: 'G then M', desc: 'Go to Monitors' },
  { keys: 'G then I', desc: 'Go to Incidents' },
  { keys: 'G then S', desc: 'Go to Status Studio' },
  { keys: 'G then C', desc: 'Go to Alert Channels' },
  { keys: 'G then A', desc: 'Go to API Keys' },
  { keys: 'G then T', desc: 'Go to Team & Roles' },
  { keys: 'Esc', desc: 'Close modal or palette' },
];

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        className="ops-panel-elevated w-full max-w-md max-h-[85dvh] flex flex-col rounded-2xl overflow-hidden shadow-2xl shadow-black/70"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#60A5FA]" />
            <h2 id="shortcuts-modal-title" className="font-display text-sm font-semibold text-white">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-[#8294AC] hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="divide-y divide-white/[0.06] px-5 py-2 overflow-y-auto">
          {SHORTCUT_ROWS.map((row) => (
            <div key={row.keys} className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="text-[#CBD5E1]">{row.desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-[#07090D] border border-white/[0.12] font-mono text-[11px] text-[#94A3B8] whitespace-nowrap shrink-0">
                {row.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
