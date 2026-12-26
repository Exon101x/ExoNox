import { useState, type FormEvent } from 'react';
import { KeyRound, Plus, Trash2, Copy, Check, Terminal } from 'lucide-react';
import { formatTimestampInTz } from '../lib/metrics.ts';
import { copyToClipboard } from '../lib/clipboard.ts';
import { formatUserError } from '../lib/firebase.ts';
import { toTimestampMs } from '../lib/firestore-helpers.ts';
import type { ApiKeyRecord } from '../types/pulsewatch.ts';
import { PulseBot } from './PulseBot.tsx';

interface ApiKeysViewProps {
  apiKeys: ApiKeyRecord[];
  timeZone: string;
  onCreateKey: (label: string) => Promise<{ recordId: string; plaintextKey: string }>;
  onRevokeKey: (key: ApiKeyRecord) => Promise<void>;
}

export function ApiKeysView({ apiKeys, timeZone, onCreateKey, onRevokeKey }: ApiKeysViewProps) {
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [newPlaintext, setNewPlaintext] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; status: number; preview: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!label.trim()) {
      setError('Enter a descriptive label (e.g., CI Deploy Hook).');
      return;
    }
    setCreating(true);
    try {
      const res = await onCreateKey(label.trim());
      setNewPlaintext(res.plaintextKey);
      setLabel('');
      setCopied(false);
    } catch (err) {
      setError(formatUserError(err, 'Unable to create API key.'));
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(key: ApiKeyRecord) {
    setRevokingId(key.id);
    setError('');
    try {
      await onRevokeKey(key);
      setConfirmId(null);
    } catch (err) {
      setError(formatUserError(err, 'Unable to revoke API key.'));
    } finally {
      setRevokingId(null);
    }
  }

  async function handleCopy() {
    if (!newPlaintext) return;
    setError('');
    const ok = await copyToClipboard(newPlaintext);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      setError('Unable to copy automatically. Please select and copy the key manually.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display fluid-page-title font-bold text-white">API Keys</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Generate hashed personal access tokens for automation scripts. Only the SHA-256 hash is stored in Firestore.
        </p>
      </div>

      {newPlaintext && (
        <div className="ops-panel-elevated rounded-xl p-5 border border-[#22C55E]/35 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#4ADE80]">
              Copy your new API key now — it will not be shown again.
            </p>
            <button
              type="button"
              onClick={() => {
                setNewPlaintext(null);
                setTestResult(null);
              }}
              className="text-xs text-[#94A3B8] hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <code className="flex-1 min-w-0 w-full sm:w-auto bg-[#07090D] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-white overflow-x-auto max-w-full">
              {newPlaintext}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              disabled={testingKey}
              onClick={async () => {
                setTestingKey(true);
                setTestResult(null);
                try {
                  const res = await fetch('/api/v1/status', {
                    headers: { Authorization: `Bearer ${newPlaintext}` },
                  });
                  const text = await res.text();
                  let preview = text;
                  try {
                    preview = JSON.stringify(JSON.parse(text), null, 2);
                  } catch {
                    // keep plain text
                  }
                  setTestResult({ ok: res.ok, status: res.status, preview: preview.slice(0, 600) });
                } catch (err) {
                  setTestResult({
                    ok: false,
                    status: 0,
                    preview: formatUserError(err, 'Request failed.'),
                  });
                } finally {
                  setTestingKey(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] disabled:opacity-50 text-[#CBD5E1] rounded-lg shrink-0"
            >
              <Terminal className="w-3.5 h-3.5" />
              {testingKey ? 'Testing...' : 'Test key'}
            </button>
          </div>
          {testResult && (
            <div className="space-y-1.5">
              <p className={`text-[11px] font-mono ${testResult.ok ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                GET /api/v1/status → HTTP {testResult.status || 'ERR'}
              </p>
              <pre className="bg-[#07090D] border border-white/[0.08] rounded-lg p-3 text-[11px] font-mono text-[#CBD5E1] w-full max-w-full overflow-x-auto max-h-40">
                {testResult.preview}
              </pre>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleCreate} className="ops-panel rounded-xl p-5 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px] space-y-1.5">
          <label htmlFor="api-key-label" className="block text-xs font-medium text-[#CBD5E1]">
            New key label
          </label>
          <input
            id="api-key-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={80}
            placeholder="GitHub Actions Deploy Check"
            className="w-full ops-input rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" />
          {creating ? 'Generating...' : 'Generate key'}
        </button>
      </form>

      {error && (
        <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2" role="alert">
          {error}
        </p>
      )}

      <div className="ops-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-white">Active tokens ({apiKeys.length})</h2>
        </div>
        {apiKeys.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center gap-2">
            <PulseBot mood="calm" size="md" trackCursor label="PulseBot — Ready for your first API key" />
            <p className="text-xs text-[#64748B]">No API keys generated yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {apiKeys.map((key) => (
              <div key={key.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-white truncate">{key.label}</p>
                  <p className="text-xs font-mono text-[#64748B]">
                    {key.prefix}•••••••• · Created {formatTimestampInTz(toTimestampMs(key.createdAt), timeZone)} ·{' '}
                    {key.lastUsedAt
                      ? `Last used ${formatTimestampInTz(toTimestampMs(key.lastUsedAt), timeZone)}`
                      : 'Never used'}
                  </p>
                </div>
                {confirmId === key.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={revokingId === key.id}
                      onClick={() => void handleRevoke(key)}
                      className="px-2.5 py-1.5 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white rounded-lg"
                    >
                      {revokingId === key.id ? 'Revoking...' : 'Confirm revoke'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="px-2 py-1.5 text-xs text-[#94A3B8] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmId(key.id)}
                    aria-label={`Revoke ${key.label}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-white/[0.12] hover:border-[#DC2626]/40 hover:bg-[#DC2626]/10 text-[#94A3B8] hover:text-[#F87171] rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="ops-panel rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#60A5FA]" />
          <h2 className="text-sm font-semibold text-white">Live REST API v1 Reference</h2>
        </div>
        <p className="text-xs text-[#94A3B8]">
          Authenticate requests with <code className="font-mono text-[#E2E8F0]">Authorization: Bearer pw_live_...</code> or{' '}
          <code className="font-mono text-[#E2E8F0]">X-API-Key</code>. Rate limit: 60 requests/min per key.
        </p>
        <div className="space-y-3">
          {[
            { id: 'status', label: 'Workspace summary', path: '/api/v1/status' },
            { id: 'monitors', label: 'List monitors (redacted)', path: '/api/v1/monitors' },
            { id: 'monitor-one', label: 'Single monitor details', path: '/api/v1/monitors/<monitorId>' },
            { id: 'incidents', label: 'List incidents (optional ?status=OPEN)', path: '/api/v1/incidents?status=OPEN' },
          ].map((ep) => {
            const cmd = `curl -sS -H "Authorization: Bearer pw_live_YOUR_KEY" "${window.location.origin}${ep.path}"`;
            return (
              <div key={ep.id} className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                  <span className="text-[#CBD5E1] font-medium min-w-0 truncate">{ep.label}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(cmd);
                      if (ok) {
                        setCopiedSnippet(ep.id);
                        setTimeout(() => setCopiedSnippet(null), 1800);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[#60A5FA] hover:text-[#93C5FD] whitespace-nowrap shrink-0"
                  >
                    {copiedSnippet === ep.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedSnippet === ep.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="bg-[#07090D] border border-white/[0.08] rounded-lg px-3 py-2 text-[11px] font-mono text-[#CBD5E1] w-full max-w-full overflow-x-auto">
                  {cmd}
                </pre>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
