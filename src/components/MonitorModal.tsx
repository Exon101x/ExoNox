import { useEffect, useState, type FormEvent } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import type { AlertChannel, CheckInterval, CheckType, HttpMethod, Monitor } from '../types/pulsewatch.ts';
import type { MonitorInput } from '../lib/pulsewatch-api.ts';
import { normalizeTags } from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import { BLOCKED_HEADERS, isValidHeaderName } from '../lib/url-safety.ts';
import { parseJsonPath } from '../lib/json-assert.ts';

interface MonitorModalProps {
  initial?: Monitor | null;
  availableChannels?: AlertChannel[];
  existingGroups?: string[];
  onClose: () => void;
  onSave: (input: MonitorInput) => Promise<void>;
}

const INTERVAL_OPTIONS: { value: CheckInterval; label: string }[] = [
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
];

export function MonitorModal({
  initial,
  availableChannels = [],
  existingGroups = [],
  onClose,
  onSave,
}: MonitorModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [checkType, setCheckType] = useState<CheckType>(initial?.checkType ?? 'HTTP');
  const [url, setUrl] = useState(initial?.url ?? 'https://');
  const [method, setMethod] = useState<HttpMethod>(initial?.method ?? 'GET');
  const [intervalSeconds, setIntervalSeconds] = useState<CheckInterval>(initial?.intervalSeconds ?? 60);
  const [expectedStatus, setExpectedStatus] = useState(String(initial?.expectedStatus ?? 200));
  const [expectedStatusMax, setExpectedStatusMax] = useState(String(initial?.expectedStatusMax ?? initial?.expectedStatus ?? 200));
  const [timeoutMs, setTimeoutMs] = useState(String(initial?.timeoutMs ?? 5000));
  const [requestBody, setRequestBody] = useState(initial?.requestBody ?? '');
  const [expectedKeyword, setExpectedKeyword] = useState(initial?.expectedKeyword ?? '');
  const [expectedJsonPath, setExpectedJsonPath] = useState(initial?.expectedJsonPath ?? '');
  const [expectedJsonValue, setExpectedJsonValue] = useState(initial?.expectedJsonValue ?? '');
  const [failureThreshold, setFailureThreshold] = useState(String(initial?.failureThreshold ?? 2));
  const [latencyThresholdMs, setLatencyThresholdMs] = useState(String(initial?.latencyThresholdMs ?? 0));
  const [failOnSlowLatency, setFailOnSlowLatency] = useState(Boolean(initial?.failOnSlowLatency));
  const [heartbeatGraceSeconds, setHeartbeatGraceSeconds] = useState(
    String(initial?.heartbeatGraceSeconds ?? Math.max(60, (initial?.intervalSeconds ?? 60) * 2)),
  );
  const [sslAlertDays, setSslAlertDays] = useState(String(initial?.sslAlertDays ?? 14));
  const [componentGroup, setComponentGroup] = useState(initial?.componentGroup ?? '');
  const [tagsText, setTagsText] = useState((initial?.tags ?? []).join(', '));
  const [routeSpecific, setRouteSpecific] = useState((initial?.alertChannelIds?.length ?? 0) > 0);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(
    initial?.alertChannelIds ?? [],
  );
  const [isPublic, setIsPublic] = useState(initial?.isPublic ?? true);
  const [headers, setHeaders] = useState<{ key: string; value: string }[]>(() => {
    if (!initial?.customHeaders) return [];
    return Object.entries(initial.customHeaders).map(([key, value]) => ({ key, value }));
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  function addHeaderRow() {
    if (headers.length >= 10) return;
    setHeaders((prev) => [...prev, { key: '', value: '' }]);
  }

  function updateHeader(index: number, field: 'key' | 'value', val: string) {
    setHeaders((prev) => prev.map((row, idx) => (idx === index ? { ...row, [field]: val } : row)));
  }

  function removeHeader(index: number) {
    setHeaders((prev) => prev.filter((_, idx) => idx !== index));
  }

  function toggleChannel(channelId: string) {
    setSelectedChannelIds((prev) =>
      prev.includes(channelId) ? prev.filter((id) => id !== channelId) : [...prev, channelId],
    );
  }

  const parsedTags = normalizeTags(tagsText.split(','));

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    const cleanName = name.trim();
    const cleanUrl = url.trim();
    if (!cleanName) {
      setError('Monitor name is required.');
      return;
    }
    if (checkType === 'HTTP') {
      try {
        const parsed = new URL(cleanUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('protocol');
        }
      } catch {
        setError('Enter a valid http:// or https:// URL.');
        return;
      }
    } else if (checkType === 'TCP') {
      const tcpMatch = cleanUrl.match(/^(?:\[([a-fA-F0-9:]+)\]|([a-zA-Z0-9.-]+)):(\d{1,5})$/);
      const portNum = tcpMatch ? Number(tcpMatch[3]) : NaN;
      if (!tcpMatch || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        setError('Enter a valid host:port target with port 1–65535 (e.g., db.example.com:5432 or [2001:db8::1]:443).');
        return;
      }
    } else if (checkType === 'DNS') {
      const normalizedDomain = cleanUrl.replace(/\.$/, '');
      if (!/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+(?:[a-zA-Z]{2,}|xn--[a-zA-Z0-9-]{2,})$/.test(normalizedDomain)) {
        setError('Enter a valid domain name (e.g., api.example.com).');
        return;
      }
    } else if (checkType === 'HEARTBEAT') {
      if (cleanUrl.length < 3) {
        setError('Enter a heartbeat identifier (at least 3 characters).');
        return;
      }
    }
    const statusNum = Number(expectedStatus);
    if (!Number.isInteger(statusNum) || statusNum < 100 || statusNum > 599) {
      setError('Expected HTTP status code must be between 100 and 599.');
      return;
    }
    const statusMaxNum = Number(expectedStatusMax || expectedStatus);
    if (!Number.isInteger(statusMaxNum) || statusMaxNum < statusNum || statusMaxNum > 599) {
      setError('Max status code must be between the expected status code and 599.');
      return;
    }
    const timeoutNum = Number(timeoutMs);
    if (!Number.isInteger(timeoutNum) || timeoutNum < 500 || timeoutNum > 30000) {
      setError('Timeout threshold must be between 500 and 30000 ms.');
      return;
    }
    const thresholdNum = Math.max(1, Math.min(10, Math.round(Number(failureThreshold) || 2)));
    const latThreshNum = Math.max(0, Math.min(60000, Math.round(Number(latencyThresholdMs) || 0)));
    const rawSslDays = sslAlertDays.trim() === '' ? 14 : Number(sslAlertDays);
    const sslDaysNum = Number.isFinite(rawSslDays)
      ? Math.max(0, Math.min(180, Math.round(rawSslDays)))
      : 14;
    const cleanJsonPath = checkType === 'HTTP' && method !== 'HEAD' ? expectedJsonPath.trim() : '';
    if (cleanJsonPath) {
      const parsedPath = parseJsonPath(cleanJsonPath);
      if (parsedPath.error) {
        setError(parsedPath.error || 'Enter a valid JSON path (e.g., $.status or data.healthy).');
        return;
      }
    }
    const cleanJsonValue = cleanJsonPath ? expectedJsonValue.trim().slice(0, 200) : '';
    const rawGrace = heartbeatGraceSeconds.trim() === '' ? intervalSeconds * 2 : Number(heartbeatGraceSeconds);
    const graceNum = Number.isFinite(rawGrace)
      ? Math.max(30, Math.min(86400, Math.round(rawGrace)))
      : 120;
    if (routeSpecific && selectedChannelIds.length === 0 && availableChannels.length > 0) {
      setError('Select at least one alert channel, or switch to all enabled channels.');
      return;
    }

    const customHeaders: Record<string, string> = {};
    const seenLower = new Set<string>();
    for (const row of headers) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (!k) continue;
      if (!isValidHeaderName(k)) {
        setError(`Invalid HTTP header name: "${k}".`);
        return;
      }
      const lower = k.toLowerCase();
      if (BLOCKED_HEADERS.has(lower)) {
        setError(`Header "${k}" is reserved and cannot be overridden.`);
        return;
      }
      if (seenLower.has(lower)) {
        setError(`Duplicate header name: "${k}".`);
        return;
      }
      if (/[\r\n]/.test(v)) {
        setError(`Header "${k}" contains invalid line breaks.`);
        return;
      }
      seenLower.add(lower);
      customHeaders[k] = v;
    }

    setSaving(true);
    try {
      await onSave({
        name: cleanName,
        url: cleanUrl,
        checkType,
        method,
        intervalSeconds,
        expectedStatus: statusNum,
        expectedStatusMax: statusMaxNum,
        timeoutMs: timeoutNum,
        customHeaders: checkType === 'HTTP' ? customHeaders : {},
        requestBody: checkType === 'HTTP' && method === 'POST' ? requestBody.slice(0, 4096) : '',
        expectedKeyword: checkType === 'HTTP' && method !== 'HEAD' ? expectedKeyword.trim().slice(0, 200) : '',
        expectedJsonPath: cleanJsonPath,
        expectedJsonValue: cleanJsonValue,
        failureThreshold: thresholdNum,
        latencyThresholdMs: latThreshNum,
        failOnSlowLatency: checkType === 'HTTP' && latThreshNum > 0 ? failOnSlowLatency : false,
        heartbeatGraceSeconds: checkType === 'HEARTBEAT' ? graceNum : undefined,
        sslAlertDays: sslDaysNum,
        tags: parsedTags,
        componentGroup: componentGroup.trim().slice(0, 60),
        alertChannelIds:
          routeSpecific && availableChannels.length > 0
            ? selectedChannelIds
                .filter((id) => availableChannels.some((c) => c.id === id))
                .slice(0, 20)
            : [],
        isPublic,
      });
      onClose();
    } catch (err) {
      setError(formatUserError(err, 'Could not save monitor.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="monitor-modal-title"
        className="ops-panel-elevated rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col shadow-2xl shadow-black/60"
      >
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-white/[0.08] shrink-0">
          <h2 id="monitor-modal-title" className="font-display text-base font-semibold text-white">
            {initial ? 'Edit Monitor' : 'Add Monitor'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="mon-name" className="block text-xs font-medium text-[#CBD5E1]">
              Monitor name
            </label>
            <input
              id="mon-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Payments API"
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="mon-type" className="block text-xs font-medium text-[#CBD5E1]">
                Check type
              </label>
              <select
                id="mon-type"
                value={checkType}
                onChange={(e) => {
                  const next = e.target.value as CheckType;
                  setCheckType(next);
                  setError('');
                  if (!initial) {
                    if (next === 'HTTP' && !url.startsWith('http')) setUrl('https://');
                    if (next === 'TCP' && url.startsWith('http')) setUrl('example.com:443');
                    if (next === 'DNS' && url.startsWith('http')) setUrl('example.com');
                    if (next === 'HEARTBEAT' && url.startsWith('http')) setUrl('nightly-backup-job');
                  }
                }}
                className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
              >
                <option value="HTTP">HTTP(S) Endpoint</option>
                <option value="TCP">TCP Port</option>
                <option value="DNS">DNS Record</option>
                <option value="HEARTBEAT">Cron / Heartbeat</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mon-interval" className="block text-xs font-medium text-[#CBD5E1]">
                Check interval
              </label>
              <select
                id="mon-interval"
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(Number(e.target.value) as CheckInterval)}
                className="w-full ops-input rounded-lg px-3 py-2 text-sm"
              >
                {INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mon-url" className="block text-xs font-medium text-[#CBD5E1]">
              {checkType === 'HTTP'
                ? 'Target URL'
                : checkType === 'TCP'
                  ? 'Host and Port (host:port)'
                  : checkType === 'DNS'
                    ? 'Domain Name'
                    : 'Heartbeat Identifier'}
            </label>
            <input
              id="mon-url"
              type={checkType === 'HTTP' ? 'url' : 'text'}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={500}
              placeholder={
                checkType === 'HTTP'
                  ? 'https://api.example.com/health'
                  : checkType === 'TCP'
                    ? 'db.example.com:5432'
                    : checkType === 'DNS'
                      ? 'api.example.com'
                      : 'nightly-backup-job'
              }
              className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
            />
          </div>

          {checkType === 'HTTP' && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="mon-method" className="block text-xs font-medium text-[#CBD5E1]">
                    HTTP method
                  </label>
                  <select
                    id="mon-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value as HttpMethod)}
                    className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="HEAD">HEAD</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="mon-status" className="block text-xs font-medium text-[#CBD5E1]">
                    Status min
                  </label>
                  <input
                    id="mon-status"
                    type="number"
                    min={100}
                    max={599}
                    value={expectedStatus}
                    onChange={(e) => setExpectedStatus(e.target.value)}
                    className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="mon-status-max" className="block text-xs font-medium text-[#CBD5E1]">
                    Status max
                  </label>
                  <input
                    id="mon-status-max"
                    type="number"
                    min={100}
                    max={599}
                    value={expectedStatusMax}
                    onChange={(e) => setExpectedStatusMax(e.target.value)}
                    className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              {method === 'POST' && (
                <div className="space-y-1.5">
                  <label htmlFor="mon-body" className="block text-xs font-medium text-[#CBD5E1]">
                    POST request body (optional JSON or text)
                  </label>
                  <textarea
                    id="mon-body"
                    rows={3}
                    maxLength={4096}
                    value={requestBody}
                    onChange={(e) => setRequestBody(e.target.value)}
                    placeholder='{"ping":true}'
                    className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono resize-y"
                  />
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="mon-timeout" className="block text-xs font-medium text-[#CBD5E1]">
                Timeout (ms)
              </label>
              <input
                id="mon-timeout"
                type="number"
                min={500}
                max={30000}
                step={100}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(e.target.value)}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mon-strikes" className="block text-xs font-medium text-[#CBD5E1]">
                Failure strikes
              </label>
              <select
                id="mon-strikes"
                value={failureThreshold}
                onChange={(e) => setFailureThreshold(e.target.value)}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
              >
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="5">5</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mon-lat-thresh" className="block text-xs font-medium text-[#CBD5E1]">
                Slow ms warn
              </label>
              <input
                id="mon-lat-thresh"
                type="number"
                min={0}
                max={60000}
                step={50}
                value={latencyThresholdMs}
                onChange={(e) => setLatencyThresholdMs(e.target.value)}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mon-ssl-days" className="block text-xs font-medium text-[#CBD5E1]">
                SSL warn days
              </label>
              <input
                id="mon-ssl-days"
                type="number"
                min={0}
                max={180}
                value={sslAlertDays}
                onChange={(e) => setSslAlertDays(e.target.value)}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          {checkType === 'HEARTBEAT' && (
            <div className="space-y-1.5 bg-[#07090D] border border-white/[0.08] rounded-lg p-3">
              <label htmlFor="mon-hb-grace" className="block text-xs font-medium text-[#CBD5E1]">
                Missed heartbeat grace period (seconds)
              </label>
              <input
                id="mon-hb-grace"
                type="number"
                min={30}
                max={86400}
                step={15}
                value={heartbeatGraceSeconds}
                onChange={(e) => setHeartbeatGraceSeconds(e.target.value)}
                className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono tabular-nums"
              />
              <p className="text-[11px] text-[#64748B]">
                After this monitor is created, copy its unique check-in URL from the monitor detail page and ping it from your cron job or worker.
              </p>
            </div>
          )}

          {checkType === 'HTTP' && (
            <label className="flex items-start gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={failOnSlowLatency}
                disabled={Number(latencyThresholdMs) <= 0}
                onChange={(e) => setFailOnSlowLatency(e.target.checked)}
                className="mt-0.5 rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6] disabled:opacity-40"
              />
              <span className={Number(latencyThresholdMs) <= 0 ? 'opacity-60' : ''}>
                Fail check when latency exceeds slow ms threshold
                <span className="block text-[11px] text-[#64748B]">
                  Set &ldquo;Slow ms warn&rdquo; above 0 to trigger failure strikes and alerts on slow responses.
                </span>
              </span>
            </label>
          )}

          {/* Organization: Component Group & Tags */}
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div className="space-y-1.5">
              <label htmlFor="mon-group" className="block text-xs font-medium text-[#CBD5E1]">
                Component group
              </label>
              <input
                id="mon-group"
                type="text"
                list="pulsewatch-groups"
                value={componentGroup}
                onChange={(e) => setComponentGroup(e.target.value)}
                maxLength={60}
                placeholder="Core API"
                className="w-full ops-input rounded-lg px-3 py-2 text-xs"
              />
              {existingGroups.length > 0 && (
                <datalist id="pulsewatch-groups">
                  {existingGroups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              )}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mon-tags" className="block text-xs font-medium text-[#CBD5E1]">
                Tags (comma-separated)
              </label>
              <input
                id="mon-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="prod, billing, us-east"
                className="w-full ops-input rounded-lg px-3 py-2 text-xs"
              />
            </div>
          </div>
          {parsedTags.length > 0 && (
            <p className="text-[11px] font-mono text-[#94A3B8] -mt-2">
              {parsedTags.map((tag) => `#${tag}`).join(' · ')}
            </p>
          )}

          {/* Response Body / JSON Keyword Assertion */}
          <div className="space-y-1.5 pt-1">
            <label htmlFor="mon-keyword" className="block text-xs font-medium text-[#CBD5E1]">
              Response keyword assertion (optional)
            </label>
            <input
              id="mon-keyword"
              type="text"
              value={expectedKeyword}
              onChange={(e) => setExpectedKeyword(e.target.value)}
              maxLength={200}
              disabled={checkType !== 'HTTP' || method === 'HEAD'}
              placeholder={
                checkType !== 'HTTP'
                  ? 'Available for HTTP(S) checks only'
                  : method === 'HEAD'
                    ? 'Unavailable for HEAD requests'
                    : '"status":"ok" or healthy'
              }
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono disabled:opacity-50"
            />
            <p className="text-[11px] text-[#64748B]">
              Checks the first 128 KB of the response body for an exact match. Fails if missing.
            </p>
          </div>

          {checkType === 'HTTP' && method !== 'HEAD' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="mon-json-path" className="block text-xs font-medium text-[#CBD5E1]">
                  JSON path assertion (optional)
                </label>
                <input
                  id="mon-json-path"
                  type="text"
                  value={expectedJsonPath}
                  onChange={(e) => setExpectedJsonPath(e.target.value)}
                  maxLength={120}
                  placeholder="$.status or data.healthy"
                  className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="mon-json-val" className="block text-xs font-medium text-[#CBD5E1]">
                  Expected JSON value (optional)
                </label>
                <input
                  id="mon-json-val"
                  type="text"
                  value={expectedJsonValue}
                  onChange={(e) => setExpectedJsonValue(e.target.value)}
                  maxLength={200}
                  disabled={!expectedJsonPath.trim()}
                  placeholder="ok (blank = must be truthy)"
                  className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono disabled:opacity-50"
                />
              </div>
            </div>
          )}

          {/* Per-Monitor Alert Routing */}
          {availableChannels.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-white/[0.08]">
              <span className="block text-xs font-medium text-[#CBD5E1] pt-1">Alert routing</span>
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#94A3B8]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="alert-routing"
                    checked={!routeSpecific}
                    onChange={() => setRouteSpecific(false)}
                    className="border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                  />
                  All enabled channels
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="alert-routing"
                    checked={routeSpecific}
                    onChange={() => setRouteSpecific(true)}
                    className="border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                  />
                  Selected channels only
                </label>
              </div>
              {routeSpecific && (
                <div className="space-y-1.5 bg-[#07090D] border border-white/[0.1] rounded-lg p-3">
                  {availableChannels.map((ch) => (
                    <label key={ch.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedChannelIds.includes(ch.id)}
                          onChange={() => toggleChannel(ch.id)}
                          className="rounded border-[#334155] bg-[#0E1219] text-[#2563EB] focus:ring-[#3B82F6]"
                        />
                        <span className="text-[#E2E8F0] truncate">{ch.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                        {ch.channelType}{ch.isEnabled ? '' : ' · disabled'}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#CBD5E1]">Custom headers (optional)</span>
              <button
                type="button"
                onClick={addHeaderRow}
                disabled={headers.length >= 10}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Add header
              </button>
            </div>
            {headers.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={row.key}
                  onChange={(e) => updateHeader(idx, 'key', e.target.value)}
                  placeholder="Authorization"
                  className="flex-1 ops-input rounded-lg px-3 py-1.5 text-xs font-mono"
                />
                <input
                  type="text"
                  value={row.value}
                  onChange={(e) => updateHeader(idx, 'value', e.target.value)}
                  placeholder="Bearer token"
                  className="flex-1 ops-input rounded-lg px-3 py-1.5 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => removeHeader(idx)}
                  aria-label="Remove header"
                  className="p-1.5 text-[#64748B] hover:text-[#F87171] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <label className="flex items-start gap-3 pt-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="mt-0.5 rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
            />
            <span className="text-xs text-[#CBD5E1] leading-relaxed">
              Show on public status page
              <span className="block text-[#64748B]">
                Only the service name, component group, status, and uptime history are visible publicly. Custom headers and target URLs remain private.
              </span>
            </span>
          </label>

          {error && (
            <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
            >
              {saving ? 'Saving...' : initial ? 'Save changes' : 'Create monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
