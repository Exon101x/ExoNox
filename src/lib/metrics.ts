import type {
  AlertPolicy,
  DailyUptimeBucket,
  LatencyPoint,
  Monitor,
  MonitorStatus,
  OverallStatus,
  TimeRange,
} from '../types/pulsewatch.ts';

export interface PercentileStats {
  p50: number;
  p95: number;
  p99: number;
  avg: number;
  min: number;
  max: number;
}

export interface AntiFlapInput {
  previousStatus: MonitorStatus;
  previousConsecutiveFailures: number;
  isUp: boolean;
  isPaused: boolean;
  failureThreshold?: number;
}

export interface AntiFlapTransition {
  nextStatus: MonitorStatus;
  nextConsecutiveFailures: number;
  shouldOpenIncident: boolean;
  shouldResolveIncident: boolean;
}

/**
 * Computes linear-interpolated percentile (0-100) from a list of positive durations.
 */
export function calculatePercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return Math.round(sorted[0]);
  const rank = (percentile / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  const weight = rank - low;
  const interpolated = sorted[low] + (sorted[high] - sorted[low]) * weight;
  return Math.round(interpolated);
}

export function calculateLatencyPercentiles(points: LatencyPoint[]): PercentileStats {
  const valid = points.filter((p) => p.ms > 0).map((p) => p.ms);
  if (valid.length === 0) {
    return { p50: 0, p95: 0, p99: 0, avg: 0, min: 0, max: 0 };
  }
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return {
    p50: calculatePercentile(valid, 50),
    p95: calculatePercentile(valid, 95),
    p99: calculatePercentile(valid, 99),
    avg: Math.round(sum / valid.length),
    min: Math.round(Math.min(...valid)),
    max: Math.round(Math.max(...valid)),
  };
}

/**
 * 2-Strike Anti-Flapping State Machine (FR-3.3):
 * - A monitor must fail 2 consecutive checks before transitioning UP/PENDING -> DOWN and opening an incident.
 * - A single successful check transitions DOWN -> UP and auto-resolves the incident.
 */
export function evaluateAntiFlapping(input: AntiFlapInput): AntiFlapTransition {
  if (input.isPaused) {
    return {
      nextStatus: 'PAUSED',
      nextConsecutiveFailures: input.previousConsecutiveFailures,
      shouldOpenIncident: false,
      shouldResolveIncident: false,
    };
  }

  if (input.isUp) {
    const wasDown = input.previousStatus === 'DOWN';
    return {
      nextStatus: 'UP',
      nextConsecutiveFailures: 0,
      shouldOpenIncident: false,
      shouldResolveIncident: wasDown,
    };
  }

  const threshold = Math.max(1, Math.min(10, Math.round(input.failureThreshold ?? 2)));
  const nextFailures = Math.min(10000, input.previousConsecutiveFailures + 1);
  if (input.previousStatus === 'DOWN') {
    return {
      nextStatus: 'DOWN',
      nextConsecutiveFailures: nextFailures,
      shouldOpenIncident: false,
      shouldResolveIncident: false,
    };
  }

  if (nextFailures >= threshold) {
    return {
      nextStatus: 'DOWN',
      nextConsecutiveFailures: nextFailures,
      shouldOpenIncident: true,
      shouldResolveIncident: false,
    };
  }

  // Below configured strike threshold: keep UP (or PENDING if never up) and suppress incident
  return {
    nextStatus: input.previousStatus === 'PENDING' ? 'PENDING' : 'UP',
    nextConsecutiveFailures: nextFailures,
    shouldOpenIncident: false,
    shouldResolveIncident: false,
  };
}

export function todayDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Updates bounded 30-day daily uptime buckets with a new check outcome.
 */
export function appendDailyBucket(
  existing: DailyUptimeBucket[],
  isUp: boolean,
  responseMs: number,
  nowMs: number = Date.now(),
): DailyUptimeBucket[] {
  const dateKey = todayDateKey(nowMs);
  const next = existing.map((b) => ({ ...b }));
  const idx = next.findIndex((b) => b.date === dateKey);
  if (idx >= 0) {
    const cur = next[idx];
    const totalCount = cur.totalCount + 1;
    const upCount = cur.upCount + (isUp ? 1 : 0);
    const avgMs = Math.round((cur.avgMs * cur.totalCount + responseMs) / totalCount);
    next[idx] = { date: dateKey, upCount, totalCount, avgMs };
  } else {
    next.push({
      date: dateKey,
      upCount: isUp ? 1 : 0,
      totalCount: 1,
      avgMs: Math.round(responseMs),
    });
  }
  return next.sort((a, b) => a.date.localeCompare(b.date)).slice(-30);
}

export function appendLatencyPoint(
  existing: LatencyPoint[],
  point: LatencyPoint,
): LatencyPoint[] {
  const bounded = [...existing, point];
  return bounded.slice(-60);
}

export function calculateUptimePercentage(
  dailyHistory: DailyUptimeBucket[],
  range: TimeRange,
  fallbackLatencies: LatencyPoint[] = [],
  nowMs: number = Date.now(),
): number {
  const days = range === '24h' ? 1 : range === '7d' ? 7 : 30;
  const cutoffKey = new Date(nowMs - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const slice = dailyHistory.filter((b) => b.date >= cutoffKey);
  const total = slice.reduce((acc, b) => acc + b.totalCount, 0);
  const up = slice.reduce((acc, b) => acc + b.upCount, 0);
  if (total === 0) {
    if (fallbackLatencies.length === 0) return 100;
    const latUp = fallbackLatencies.filter((l) => l.isUp).length;
    return Number(((latUp / fallbackLatencies.length) * 100).toFixed(2));
  }
  return Number(((up / total) * 100).toFixed(2));
}

export function isWindowActiveAt(
  window: { startsAt: number; endsAt: number; recurrence?: 'NONE' | 'WEEKLY' | 'MONTHLY' },
  nowMs: number = Date.now(),
): boolean {
  const duration = window.endsAt - window.startsAt;
  if (duration <= 0 || nowMs < window.startsAt) return false;
  if (nowMs <= window.endsAt) return true;
  if (window.recurrence === 'WEEKLY') {
    const period = 7 * 86_400_000;
    const elapsed = (nowMs - window.startsAt) % period;
    return elapsed <= duration;
  }
  if (window.recurrence === 'MONTHLY') {
    const startDate = new Date(window.startsAt);
    const nowDate = new Date(nowMs);
    const checkMonth = (year: number, month: number) => {
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const clampedDay = Math.min(startDate.getUTCDate(), daysInMonth);
      const candidate = Date.UTC(
        year,
        month,
        clampedDay,
        startDate.getUTCHours(),
        startDate.getUTCMinutes(),
        startDate.getUTCSeconds(),
      );
      return nowMs >= candidate && nowMs <= candidate + duration;
    };
    const year = nowDate.getUTCFullYear();
    const month = nowDate.getUTCMonth();
    const prevYear = month === 0 ? year - 1 : year;
    const prevMonth = month === 0 ? 11 : month - 1;
    return checkMonth(year, month) || checkMonth(prevYear, prevMonth);
  }
  return false;
}

export function isMonitorInMaintenance(
  monitorId: string,
  windows: { monitorIds: string[]; startsAt: number; endsAt: number; recurrence?: 'NONE' | 'WEEKLY' | 'MONTHLY' }[],
  nowMs: number = Date.now(),
): boolean {
  return windows.some(
    (w) =>
      isWindowActiveAt(w, nowMs) &&
      (w.monitorIds.length === 0 || w.monitorIds.includes(monitorId)),
  );
}

/**
 * Resolves the enabled alert channels assigned to a monitor.
 * An empty alertChannelIds list routes to all enabled channels (default behavior).
 */
export function selectAlertChannelsForMonitor<T extends { id: string; isEnabled: boolean }>(
  monitor: { alertChannelIds?: string[] },
  channels: T[],
): T[] {
  const enabled = channels.filter((c) => c.isEnabled);
  const assigned = monitor.alertChannelIds ?? [];
  if (assigned.length === 0) return enabled;
  const set = new Set(assigned);
  return enabled.filter((c) => set.has(c.id));
}

export function normalizeTags(raw: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = item
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

export function computeOverallStatus(
  monitors: Monitor[],
  activeMaintenanceWindows: {
    monitorIds: string[];
    startsAt: number;
    endsAt: number;
    recurrence?: 'NONE' | 'WEEKLY' | 'MONTHLY';
  }[] = [],
  nowMs: number = Date.now(),
): OverallStatus {
  const active = monitors.filter((m) => !m.isPaused);
  if (active.length === 0) return 'OPERATIONAL';
  const nonMaint = active.filter(
    (m) => !isMonitorInMaintenance(m.id, activeMaintenanceWindows, nowMs),
  );
  const hasAnyMaint = nonMaint.length < active.length;
  const downCount = nonMaint.filter((m) => m.currentStatus === 'DOWN').length;
  const strikeCount = nonMaint.filter(
    (m) => m.currentStatus !== 'DOWN' && m.consecutiveFailures > 0,
  ).length;
  if (downCount >= 2 || (downCount >= 1 && nonMaint.length === 1)) {
    return 'OUTAGE';
  }
  if (downCount === 1 || strikeCount > 0) {
    return 'DEGRADED';
  }
  if (hasAnyMaint) {
    return 'MAINTENANCE';
  }
  return 'OPERATIONAL';
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const remSec = safe % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (hours < 24) return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

export function formatRelativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  if (!timestampMs) return 'Never';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatIntervalLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.round(seconds / 60)}m`;
}

export function buildThirtyDayGrid(dailyHistory: DailyUptimeBucket[], nowMs: number = Date.now()): DailyUptimeBucket[] {
  const map = new Map<string, DailyUptimeBucket>();
  for (const item of dailyHistory) {
    map.set(item.date, item);
  }
  const result: DailyUptimeBucket[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10);
    result.push(map.get(d) ?? { date: d, upCount: 0, totalCount: 0, avgMs: 0 });
  }
  return result;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/**
 * Generates realistic 30-day history strictly for the explicit user-triggered "Load Sample Monitors" demo button.
 */
export function buildSampleDailyHistory(
  uptimeBias: number,
  baseLatencyMs: number,
  seedOffset: number,
  nowMs: number = Date.now(),
): DailyUptimeBucket[] {
  const buckets: DailyUptimeBucket[] = [];
  for (let i = 29; i >= 0; i--) {
    const date = new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10);
    const wave = Math.sin((i + seedOffset) * 1.7) * 0.5 + 0.5;
    const totalCount = 96;
    let upCount = totalCount;
    if (wave > uptimeBias) {
      upCount = Math.max(82, Math.floor(totalCount - (wave - uptimeBias) * 45));
    }
    const avgMs = Math.max(18, Math.round(baseLatencyMs + Math.cos((i + seedOffset) * 0.9) * (baseLatencyMs * 0.18)));
    buckets.push({ date, upCount, totalCount, avgMs });
  }
  return buckets;
}

export function buildSampleLatencies(
  baseLatencyMs: number,
  isCurrentlyDown: boolean,
  seedOffset: number,
  nowMs: number = Date.now(),
): LatencyPoint[] {
  const points: LatencyPoint[] = [];
  for (let i = 29; i >= 0; i--) {
    const ts = nowMs - i * 60_000;
    const spike = Math.sin((i + seedOffset) * 1.3) > 0.85 ? 2.4 : 1;
    const jitter = ((i * 17 + seedOffset * 11) % 35) - 12;
    const ms = Math.max(15, Math.round(baseLatencyMs * spike + jitter));
    const failTail = isCurrentlyDown && i < 2;
    points.push({
      ts,
      ms: failTail ? 0 : ms,
      isUp: !failTail,
      code: failTail ? 502 : 200,
      err: failTail ? '502 Bad Gateway' : '',
    });
  }
  return points;
}

export interface SlaBudgetSummary {
  targetPercent: number;
  actualPercent: number;
  periodSeconds: number;
  allowedDowntimeSeconds: number;
  estimatedDowntimeSeconds: number;
  remainingSeconds: number;
  compliant: boolean;
}

export function calculateSlaBudget(
  actualUptimePercent: number,
  targetPercent: number,
  range: TimeRange,
): SlaBudgetSummary {
  const safeTarget = Math.max(90, Math.min(99.99, targetPercent));
  const safeActual = Math.max(0, Math.min(100, actualUptimePercent));
  const periodSeconds = range === '24h' ? 86_400 : range === '7d' ? 7 * 86_400 : 30 * 86_400;
  const allowedDowntimeSeconds = Math.round(periodSeconds * ((100 - safeTarget) / 100));
  const estimatedDowntimeSeconds = Math.round(periodSeconds * ((100 - safeActual) / 100));
  const remainingSeconds = allowedDowntimeSeconds - estimatedDowntimeSeconds;
  return {
    targetPercent: safeTarget,
    actualPercent: Number(safeActual.toFixed(2)),
    periodSeconds,
    allowedDowntimeSeconds,
    estimatedDowntimeSeconds,
    remainingSeconds,
    compliant: safeActual >= safeTarget,
  };
}

export function formatTimestampInTz(ts: number, timeZone = 'UTC'): string {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timeZone || 'UTC',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

export function serializeCsv(headers: string[], rows: unknown[][]): string {
  const headLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headLine, ...bodyLines].join('\n');
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ImportedMonitorDraft {
  name: string;
  url: string;
  checkType: 'HTTP' | 'TCP' | 'DNS' | 'HEARTBEAT';
  method: 'GET' | 'POST' | 'HEAD';
  intervalSeconds: 30 | 60 | 300 | 900;
  expectedStatus: number;
  timeoutMs: number;
  isPublic: boolean;
  tags: string[];
  componentGroup: string;
}

export function parseImportedMonitors(rawText: string): {
  monitors: ImportedMonitorDraft[];
  errors: string[];
} {
  const trimmed = rawText.trim();
  const errors: string[] = [];
  const monitors: ImportedMonitorDraft[] = [];
  if (!trimmed) {
    return { monitors, errors: ['Paste JSON or CSV monitor definitions to import.'] };
  }

  let rawItems: Record<string, unknown>[] = [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        rawItems = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { monitors?: unknown }).monitors)) {
        rawItems = (parsed as { monitors: unknown[] }).monitors.filter(
          (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'),
        );
      } else if (parsed && typeof parsed === 'object') {
        rawItems = [parsed as Record<string, unknown>];
      }
    } catch {
      return { monitors, errors: ['Invalid JSON syntax. Check commas and quotes.'] };
    }
  } else {
    const parseCsvLine = (line: string): string[] => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      result.push(current.trim());
      return result;
    };
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      return { monitors, errors: ['CSV must include a header row and at least one monitor row.'] };
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rawItems.push(obj);
    }
  }

  const validIntervals = new Set([30, 60, 300, 900]);
  rawItems.slice(0, 50).forEach((item, idx) => {
    const name = String(item.name ?? '').trim().slice(0, 80);
    const url = String(item.url ?? '').trim().slice(0, 500);
    if (!name || !url) {
      errors.push(`Row ${idx + 1}: missing required name or url.`);
      return;
    }
    const rawCheck = String(item.checkType ?? item.checktype ?? 'HTTP').toUpperCase();
    const checkType: ImportedMonitorDraft['checkType'] =
      rawCheck === 'TCP' || rawCheck === 'DNS' || rawCheck === 'HEARTBEAT' ? rawCheck : 'HTTP';
    if (checkType === 'HTTP') {
      try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('proto');
      } catch {
        errors.push(`Row ${idx + 1}: "${name}" has an invalid http/https URL.`);
        return;
      }
    }
    const rawMethod = String(item.method ?? 'GET').toUpperCase();
    const method: ImportedMonitorDraft['method'] =
      rawMethod === 'POST' || rawMethod === 'HEAD' ? rawMethod : 'GET';
    const intervalNum = Number(item.intervalSeconds ?? item.intervalseconds ?? 60);
    const intervalSeconds = (validIntervals.has(intervalNum) ? intervalNum : 60) as 30 | 60 | 300 | 900;
    const statusNum = Number(item.expectedStatus ?? item.expectedstatus ?? 200);
    const expectedStatus = Number.isInteger(statusNum) && statusNum >= 100 && statusNum <= 599 ? statusNum : 200;
    const timeoutNum = Number(item.timeoutMs ?? item.timeoutms ?? 5000);
    const timeoutMs = Number.isInteger(timeoutNum) && timeoutNum >= 500 && timeoutNum <= 30000 ? timeoutNum : 5000;
    const isPublic =
      item.isPublic === undefined && item.ispublic === undefined
        ? true
        : String(item.isPublic ?? item.ispublic).toLowerCase() !== 'false';
    const tagsRaw = item.tags;
    const tags = Array.isArray(tagsRaw)
      ? normalizeTags(tagsRaw.map(String))
      : typeof tagsRaw === 'string'
        ? normalizeTags(tagsRaw.split(/[;|]/))
        : [];
    const componentGroup = String(item.componentGroup ?? item.componentgroup ?? '').trim().slice(0, 60);
    monitors.push({
      name,
      url,
      checkType,
      method,
      intervalSeconds,
      expectedStatus,
      timeoutMs,
      isPublic,
      tags,
      componentGroup,
    });
  });

  return { monitors, errors };
}

export function buildRssFeedXml(input: {
  title: string;
  link: string;
  description: string;
  incidents: { id: string; monitorName: string; status: string; summary: string; startedAt: number }[];
}): string {
  const esc = (s: string) =>
    s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
  const items = input.incidents
    .slice(0, 20)
    .map(
      (i) => `    <item>
      <guid isPermaLink="false">${esc(i.id)}</guid>
      <title>${esc(`[${i.status}] ${i.monitorName}`)}</title>
      <link>${esc(`${input.link.replace(/\/$/, '')}/incidents/${encodeURIComponent(i.id)}`)}</link>
      <description>${esc(i.summary)}</description>
      <pubDate>${new Date(i.startedAt || Date.now()).toUTCString()}</pubDate>
    </item>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${esc(input.title)}</title>
    <link>${esc(input.link)}</link>
    <description>${esc(input.description)}</description>
${items}
  </channel>
</rss>`;
}

function parseClockMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Checks whether a timestamp falls inside the configured quiet hours window.
 * Supports overnight ranges (e.g. 22:00 -> 07:00) and IANA timezones.
 */
export function isWithinQuietHours(
  policy: Partial<AlertPolicy> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!policy || !policy.quietHoursEnabled) return false;
  const startMin = parseClockMinutes(policy.quietHoursStart ?? '22:00');
  const endMin = parseClockMinutes(policy.quietHoursEnd ?? '07:00');
  if (startMin === null || endMin === null || startMin === endMin) return false;

  const tz = policy.quietHoursTimezone?.trim() || 'UTC';
  let hour = 0;
  let minute = 0;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(nowMs));
    hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  } catch {
    const d = new Date(nowMs);
    hour = d.getUTCHours();
    minute = d.getUTCMinutes();
  }
  const currentMin = hour * 60 + minute;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight wrap (e.g., 22:00 -> 07:00)
  return currentMin >= startMin || currentMin < endMin;
}

