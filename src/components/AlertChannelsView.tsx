import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2, Send, Webhook, Pencil, RefreshCw, CheckCheck, MoonStar } from 'lucide-react';
import { formatRelativeTime } from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import {
  buildTelegramWebhookUrl,
  maskWebhookUrlForDisplay,
  parseTelegramWebhookUrl,
  validateWebhookUrlForType,
} from '../lib/url-safety.ts';
import type { AlertChannel, AlertDelivery, AlertPolicy, ChannelType } from '../types/pulsewatch.ts';

interface AlertChannelsViewProps {
  channels: AlertChannel[];
  deliveries: AlertDelivery[];
  onCreate: (input: { name: string; channelType: ChannelType; webhookUrl: string; isEnabled: boolean }) => Promise<void>;
  onUpdate?: (
    channel: AlertChannel,
    input: { name: string; channelType: ChannelType; webhookUrl: string; isEnabled: boolean },
  ) => Promise<void>;
  onToggle: (channel: AlertChannel) => Promise<void>;
  onDelete: (channelId: string) => Promise<void>;
  onTest: (channel: AlertChannel) => Promise<{ ok: boolean; status: string; error: string }>;
  onRetryDelivery?: (delivery: AlertDelivery) => Promise<{ ok: boolean; error: string }>;
  onMarkAllRead?: () => Promise<void>;
  hasMoreDeliveries?: boolean;
  loadingMoreDeliveries?: boolean;
  onLoadMoreDeliveries?: () => Promise<void>;
  alertPolicy?: AlertPolicy;
  onSaveAlertPolicy?: (policy: AlertPolicy) => Promise<void>;
}

type DeliveryFilter = 'ALL' | 'SENT' | 'FAILED' | 'PUSH' | 'WEBHOOK';

export function AlertChannelsView({
  channels,
  deliveries,
  onCreate,
  onUpdate,
  onToggle,
  onDelete,
  onTest,
  onRetryDelivery,
  onMarkAllRead,
  hasMoreDeliveries = false,
  loadingMoreDeliveries = false,
  onLoadMoreDeliveries,
  alertPolicy,
  onSaveAlertPolicy,
}: AlertChannelsViewProps) {
  const [editingChannel, setEditingChannel] = useState<AlertChannel | null>(null);
  const [name, setName] = useState('');
  const [channelType, setChannelType] = useState<ChannelType>('SLACK');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyChannelId, setBusyChannelId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>('ALL');
  const [deliverySearch, setDeliverySearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(20);
  const [markingRead, setMarkingRead] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const defaultTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);
  const [quietEnabled, setQuietEnabled] = useState(Boolean(alertPolicy?.quietHoursEnabled));
  const [quietStart, setQuietStart] = useState(alertPolicy?.quietHoursStart ?? '22:00');
  const [quietEnd, setQuietEnd] = useState(alertPolicy?.quietHoursEnd ?? '07:00');
  const [quietTz, setQuietTz] = useState(alertPolicy?.quietHoursTimezone ?? defaultTz);
  const [allowCriticalDuringQuiet, setAllowCriticalDuringQuiet] = useState(
    alertPolicy?.quietHoursAllowCritical ?? true,
  );
  const [escalationEnabled, setEscalationEnabled] = useState(Boolean(alertPolicy?.escalationEnabled));
  const [escalationMinutes, setEscalationMinutes] = useState(String(alertPolicy?.escalationDelayMinutes ?? 15));
  const [escalationChannelIds, setEscalationChannelIds] = useState<string[]>(
    alertPolicy?.escalationChannelIds ?? [],
  );
  const [policySaving, setPolicySaving] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const [policyFeedback, setPolicyFeedback] = useState('');

  useEffect(() => {
    if (!alertPolicy) return;
    setQuietEnabled(Boolean(alertPolicy.quietHoursEnabled));
    setQuietStart(alertPolicy.quietHoursStart || '22:00');
    setQuietEnd(alertPolicy.quietHoursEnd || '07:00');
    setQuietTz(alertPolicy.quietHoursTimezone || defaultTz);
    setAllowCriticalDuringQuiet(alertPolicy.quietHoursAllowCritical ?? true);
    setEscalationEnabled(Boolean(alertPolicy.escalationEnabled));
    setEscalationMinutes(String(alertPolicy.escalationDelayMinutes ?? 15));
    setEscalationChannelIds(alertPolicy.escalationChannelIds ?? []);
  }, [alertPolicy, defaultTz]);

  async function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    if (!onSaveAlertPolicy) return;
    setPolicyError('');
    setPolicyFeedback('');
    const hhmm = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (!hhmm.test(quietStart) || !hhmm.test(quietEnd)) {
      setPolicyError('Use 24-hour HH:MM format for quiet hours.');
      return;
    }
    const delayNum = Math.round(Number(escalationMinutes));
    if (!Number.isFinite(delayNum) || delayNum < 1 || delayNum > 1440) {
      setPolicyError('Escalation delay must be between 1 and 1440 minutes.');
      return;
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone: quietTz.trim() || 'UTC' });
    } catch {
      setPolicyError('Enter a valid IANA timezone (e.g., UTC or America/New_York).');
      return;
    }
    setPolicySaving(true);
    try {
      await onSaveAlertPolicy({
        quietHoursEnabled: quietEnabled,
        quietHoursStart: quietStart,
        quietHoursEnd: quietEnd,
        quietHoursTimezone: quietTz.trim() || 'UTC',
        quietHoursAllowCritical: allowCriticalDuringQuiet,
        escalationEnabled,
        escalationDelayMinutes: delayNum,
        escalationChannelIds: escalationChannelIds.filter((id) => channels.some((c) => c.id === id)).slice(0, 10),
      });
      setPolicyFeedback('Quiet hours & escalation policy saved.');
    } catch (err) {
      setPolicyError(formatUserError(err, 'Unable to save alert policy.'));
    } finally {
      setPolicySaving(false);
    }
  }

  const unreadPushCount = useMemo(
    () => deliveries.filter((d) => d.channelType === 'PUSH' && !d.isRead).length,
    [deliveries],
  );

  const filteredDeliveries = useMemo(() => {
    const q = deliverySearch.trim().toLowerCase();
    return deliveries.filter((dlv) => {
      if (deliveryFilter === 'SENT' && dlv.deliveryStatus !== 'SENT') return false;
      if (deliveryFilter === 'FAILED' && dlv.deliveryStatus !== 'FAILED') return false;
      if (deliveryFilter === 'PUSH' && dlv.channelType !== 'PUSH') return false;
      if (deliveryFilter === 'WEBHOOK' && dlv.channelType !== 'WEBHOOK') return false;
      if (!q) return true;
      return `${dlv.destination} ${dlv.eventType} ${dlv.body} ${dlv.monitorName ?? ''}`.toLowerCase().includes(q);
    });
  }, [deliveries, deliveryFilter, deliverySearch]);

  function resetForm() {
    setEditingChannel(null);
    setName('');
    setChannelType('SLACK');
    setWebhookUrl('');
    setTelegramBotToken('');
    setTelegramChatId('');
  }

  function startEdit(ch: AlertChannel) {
    setEditingChannel(ch);
    setName(ch.name);
    setChannelType(ch.channelType);
    if (ch.channelType === 'TELEGRAM') {
      const parsed = parseTelegramWebhookUrl(ch.webhookUrl);
      setTelegramBotToken(parsed ? parsed.botToken : '');
      setTelegramChatId(parsed ? parsed.chatId : '');
      setWebhookUrl('');
    } else {
      setWebhookUrl(ch.webhookUrl);
      setTelegramBotToken('');
      setTelegramChatId('');
    }
    setError('');
    setFeedback('');
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      nameInputRef.current?.focus();
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!name.trim()) {
      setError('Channel name is required.');
      return;
    }

    let finalWebhookUrl = '';
    if (channelType === 'TELEGRAM') {
      try {
        finalWebhookUrl = buildTelegramWebhookUrl(telegramBotToken, telegramChatId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Enter a valid Telegram bot token and chat ID.');
        return;
      }
    } else {
      const validationError = validateWebhookUrlForType(channelType, webhookUrl);
      if (validationError) {
        setError(validationError);
        return;
      }
      finalWebhookUrl = webhookUrl.trim();
    }

    setSaving(true);
    try {
      if (editingChannel && onUpdate) {
        await onUpdate(editingChannel, {
          name: name.trim(),
          channelType,
          webhookUrl: finalWebhookUrl,
          isEnabled: editingChannel.isEnabled,
        });
        resetForm();
        setFeedback('Alert channel updated.');
      } else {
        await onCreate({ name: name.trim(), channelType, webhookUrl: finalWebhookUrl, isEnabled: true });
        resetForm();
        setFeedback(channelType === 'TELEGRAM' ? 'Telegram bot channel added.' : 'Webhook channel added.');
      }
    } catch (err) {
      setError(formatUserError(err, editingChannel ? 'Failed to update channel.' : 'Failed to create channel.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(ch: AlertChannel) {
    setTestingId(ch.id);
    setFeedback('');
    setError('');
    try {
      const res = await onTest(ch);
      if (res.ok) {
        setFeedback(`Test webhook delivered to ${ch.name} (${res.status}).`);
      } else {
        setError(`Test webhook failed for ${ch.name}: ${res.error || res.status}`);
      }
    } catch (err) {
      setError(formatUserError(err, 'Test request failed.'));
    } finally {
      setTestingId(null);
    }
  }

  async function handleToggle(ch: AlertChannel) {
    setBusyChannelId(ch.id);
    setError('');
    setFeedback('');
    try {
      await onToggle(ch);
    } catch (err) {
      setError(formatUserError(err, 'Unable to update webhook channel.'));
    } finally {
      setBusyChannelId(null);
    }
  }

  async function handleDelete(channelId: string) {
    setBusyChannelId(channelId);
    setError('');
    setFeedback('');
    try {
      await onDelete(channelId);
      setConfirmDeleteId(null);
      if (editingChannel?.id === channelId) resetForm();
      setFeedback('Webhook channel removed.');
    } catch (err) {
      setError(formatUserError(err, 'Unable to delete webhook channel.'));
    } finally {
      setBusyChannelId(null);
    }
  }

  async function handleRetry(dlv: AlertDelivery) {
    if (!onRetryDelivery) return;
    setRetryingId(dlv.id);
    setError('');
    setFeedback('');
    try {
      const res = await onRetryDelivery(dlv);
      if (res.ok) {
        setFeedback(`Retried delivery to ${dlv.destination}.`);
      } else {
        setError(`Retry failed: ${res.error || 'Unknown error'}`);
      }
    } catch (err) {
      setError(formatUserError(err, 'Failed to retry webhook delivery.'));
    } finally {
      setRetryingId(null);
    }
  }

  async function handleMarkAllRead() {
    if (!onMarkAllRead) return;
    setMarkingRead(true);
    setError('');
    try {
      await onMarkAllRead();
      setFeedback('All push notifications marked as read.');
    } catch (err) {
      setError(formatUserError(err, 'Could not mark notifications read.'));
    } finally {
      setMarkingRead(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display fluid-page-title font-bold text-white">Alert Channels</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Configure Slack, Discord, Telegram bot, or generic JSON alerts fired with exponential backoff on incident transitions.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start min-w-0">
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="lg:col-span-5 ops-panel rounded-xl p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              {editingChannel ? `Edit ${editingChannel.name}` : 'Add alert channel'}
            </h2>
            {editingChannel && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-[#94A3B8] hover:text-white"
              >
                Cancel edit
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ch-name" className="block text-xs font-medium text-[#CBD5E1]">
              Label
            </label>
            <input
              ref={nameInputRef}
              id="ch-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder={channelType === 'TELEGRAM' ? 'On-Call Telegram Bot' : 'Backend On-Call Slack'}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ch-type" className="block text-xs font-medium text-[#CBD5E1]">
              Format
            </label>
            <select
              id="ch-type"
              value={channelType}
              onChange={(e) => {
                const nextType = e.target.value as ChannelType;
                setChannelType(nextType);
                if (editingChannel && nextType === editingChannel.channelType) {
                  if (nextType === 'TELEGRAM') {
                    const parsed = parseTelegramWebhookUrl(editingChannel.webhookUrl);
                    setTelegramBotToken(parsed ? parsed.botToken : '');
                    setTelegramChatId(parsed ? parsed.chatId : '');
                    setWebhookUrl('');
                  } else {
                    setWebhookUrl(editingChannel.webhookUrl);
                    setTelegramBotToken('');
                    setTelegramChatId('');
                  }
                } else {
                  setWebhookUrl('');
                  setTelegramBotToken('');
                  setTelegramChatId('');
                }
                setError('');
                setFeedback('');
              }}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            >
              <option value="SLACK">Slack Incoming Webhook</option>
              <option value="DISCORD">Discord Webhook Embed</option>
              <option value="TELEGRAM">Telegram Bot</option>
              <option value="GENERIC">Generic JSON Payload</option>
            </select>
          </div>
          {channelType === 'TELEGRAM' ? (
            <>
              <div className="space-y-1.5">
                <label htmlFor="ch-tg-token" className="block text-xs font-medium text-[#CBD5E1]">
                  Bot Token
                </label>
                <input
                  id="ch-tg-token"
                  type="password"
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  maxLength={120}
                  placeholder="123456789:AAH..."
                  autoComplete="off"
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ch-tg-chat" className="block text-xs font-medium text-[#CBD5E1]">
                  Chat ID
                </label>
                <input
                  id="ch-tg-chat"
                  type="text"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  maxLength={64}
                  placeholder="-1001234567890 or @my_channel"
                  className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
                />
                <p className="text-[11px] text-[#64748B]">
                  Create a bot via @BotFather, add it to your chat/channel, then paste the token and chat ID. Your token is masked in this list.
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="ch-url" className="block text-xs font-medium text-[#CBD5E1]">
                Webhook URL
              </label>
              <input
                id="ch-url"
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                maxLength={500}
                placeholder={
                  channelType === 'DISCORD'
                    ? 'https://discord.com/api/webhooks/...'
                    : channelType === 'GENERIC'
                      ? 'https://api.example.com/webhooks/exonox'
                      : 'https://hooks.slack.com/services/...'
                }
                className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
              />
              <p className="text-[11px] text-[#64748B]">
                {channelType === 'SLACK'
                  ? 'Required format: https://hooks.slack.com/services/...'
                  : channelType === 'DISCORD'
                    ? 'Required format: https://discord.com/api/webhooks/<id>/<token>'
                    : 'Accepts http:// or https:// endpoints receiving a structured JSON POST payload.'}
              </p>
            </div>
          )}
          {error && <p className="text-xs text-[#F87171]" role="alert">{error}</p>}
          {feedback && <p className="text-xs text-[#4ADE80]">{feedback}</p>}
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : editingChannel ? 'Save channel changes' : 'Add channel'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6 min-w-0">
          <div className="ops-panel rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08]">
              <h2 className="text-sm font-semibold text-white">Configured destinations</h2>
            </div>
            {channels.length === 0 ? (
              <div className="p-8 text-center">
                <Webhook className="w-5 h-5 text-[#64748B] mx-auto mb-2" />
                <p className="text-sm text-[#CBD5E1]">No webhook channels yet</p>
                <p className="text-xs text-[#64748B] mt-1">
                  Add a Slack, Discord, or Telegram bot channel to receive instant incident alerts.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {channels.map((ch) => (
                  <div key={ch.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#141923]/60 transition-colors">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">{ch.name}</span>
                        <span className="text-[11px] font-mono text-[#64748B]">· {ch.channelType}</span>
                      </div>
                      <p className="text-xs font-mono text-[#64748B] truncate">
                        {maskWebhookUrlForDisplay(ch.channelType, ch.webhookUrl)}
                      </p>
                      <p className="text-[11px] text-[#94A3B8]">
                        {ch.isEnabled ? 'Enabled' : 'Disabled'} · Last status: {ch.lastStatus}
                        {ch.lastTriggeredAt > 0 ? ` · ${formatRelativeTime(ch.lastTriggeredAt)}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTest(ch)}
                        disabled={testingId === ch.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        {testingId === ch.id ? 'Sending...' : 'Send test'}
                      </button>
                      {onUpdate && (
                        <button
                          type="button"
                          onClick={() => startEdit(ch)}
                          aria-label={`Edit ${ch.name}`}
                          className="p-1.5 text-[#94A3B8] hover:text-white border border-white/[0.1] rounded-lg hover:bg-[#141923] transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleToggle(ch)}
                        disabled={busyChannelId === ch.id}
                        className="px-3 py-1.5 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] disabled:opacity-50 text-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap"
                      >
                        {ch.isEnabled ? 'Disable' : 'Enable'}
                      </button>
                      {confirmDeleteId === ch.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDelete(ch.id)}
                            disabled={busyChannelId === ch.id}
                            className="px-2.5 py-1.5 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white rounded-lg whitespace-nowrap"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-xs text-[#94A3B8] hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ch.id)}
                          aria-label={`Delete ${ch.name}`}
                          className="p-1.5 text-[#64748B] hover:text-[#F87171] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ops-panel rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">Recent delivery audit</h2>
              {onMarkAllRead && unreadPushCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={markingRead}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark {unreadPushCount} push read
                </button>
              )}
            </div>
            <div className="px-5 py-3 border-b border-white/[0.06] flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={deliverySearch}
                onChange={(e) => setDeliverySearch(e.target.value)}
                placeholder="Search destination or event..."
                className="flex-1 min-w-[160px] ops-input rounded-lg px-3 py-1.5 text-xs"
              />
              <div className="flex items-center gap-1 p-0.5 bg-[#07090D] border border-white/[0.08] rounded-lg">
                {(['ALL', 'SENT', 'FAILED', 'PUSH', 'WEBHOOK'] as DeliveryFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setDeliveryFilter(f);
                      setVisibleCount(20);
                    }}
                    className={`px-2 py-1 text-[11px] font-mono rounded ${
                      deliveryFilter === f ? 'bg-[#141923] text-white' : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            {filteredDeliveries.length === 0 ? (
              <p className="p-5 text-xs text-[#64748B]">No delivery records match this filter.</p>
            ) : (
              <>
                <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
                  {filteredDeliveries.slice(0, visibleCount).map((dlv) => (
                    <div key={dlv.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-[#E2E8F0] truncate">
                          {dlv.channelType} · {dlv.eventType} · {dlv.destination}
                        </p>
                        <p className="text-[#64748B] font-mono text-[11px] truncate">{dlv.body}</p>
                        {dlv.deliveryStatus === 'FAILED' && dlv.errorMessage && (
                          <p className="text-[#F87171] font-mono text-[11px] mt-0.5 break-words">
                            {dlv.errorMessage}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {dlv.channelType === 'WEBHOOK' && dlv.deliveryStatus === 'FAILED' && onRetryDelivery && (
                          <button
                            type="button"
                            onClick={() => void handleRetry(dlv)}
                            disabled={retryingId === dlv.id}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded"
                          >
                            <RefreshCw className={`w-3 h-3 ${retryingId === dlv.id ? 'animate-spin' : ''}`} />
                            Retry
                          </button>
                        )}
                        <span
                          className={`font-mono text-[11px] whitespace-nowrap ${
                            dlv.deliveryStatus === 'SENT'
                              ? 'text-[#4ADE80]'
                              : dlv.deliveryStatus === 'PREVIEW'
                                ? 'text-[#60A5FA]'
                                : 'text-[#F87171]'
                          }`}
                        >
                          {dlv.deliveryStatus}
                          {dlv.attempts > 1 ? ` · ${dlv.attempts} tries` : ''}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                {(filteredDeliveries.length > visibleCount || (hasMoreDeliveries && onLoadMoreDeliveries)) && (
                  <div className="px-5 py-3 border-t border-white/[0.06] text-center">
                    {filteredDeliveries.length > visibleCount ? (
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + 20)}
                        className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                      >
                        Show more ({filteredDeliveries.length - visibleCount} remaining)
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={loadingMoreDeliveries}
                        onClick={() => {
                          if (!onLoadMoreDeliveries) return;
                          void onLoadMoreDeliveries().then(() => {
                            setVisibleCount((prev) => prev + 40);
                          });
                        }}
                        className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                      >
                        {loadingMoreDeliveries ? 'Loading...' : 'Load older deliveries'}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {onSaveAlertPolicy && (
        <form onSubmit={handleSavePolicy} className="ops-panel rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.08] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <MoonStar className="w-4 h-4 text-[#60A5FA]" />
                <h2 className="text-sm font-semibold text-white">Quiet Hours & Escalation Policy</h2>
              </div>
              <p className="text-xs text-[#94A3B8]">
                Suppress non-critical webhook noise overnight and automatically escalate unacknowledged OPEN incidents after a delay.
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={quietEnabled}
                  onChange={(e) => setQuietEnabled(e.target.checked)}
                  className="rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                />
                Enable quiet hours
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="qh-start" className="block text-[11px] font-medium text-[#CBD5E1]">
                    Start (HH:MM)
                  </label>
                  <input
                    id="qh-start"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    disabled={!quietEnabled}
                    className="w-full ops-input rounded-lg px-3 py-1.5 text-xs font-mono disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="qh-end" className="block text-[11px] font-medium text-[#CBD5E1]">
                    End (HH:MM)
                  </label>
                  <input
                    id="qh-end"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    disabled={!quietEnabled}
                    className="w-full ops-input rounded-lg px-3 py-1.5 text-xs font-mono disabled:opacity-50"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor="qh-tz" className="block text-[11px] font-medium text-[#CBD5E1]">
                  Timezone (IANA)
                </label>
                <input
                  id="qh-tz"
                  type="text"
                  value={quietTz}
                  onChange={(e) => setQuietTz(e.target.value)}
                  disabled={!quietEnabled}
                  placeholder="UTC"
                  className="w-full ops-input rounded-lg px-3 py-1.5 text-xs font-mono disabled:opacity-50"
                />
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCriticalDuringQuiet}
                  disabled={!quietEnabled}
                  onChange={(e) => setAllowCriticalDuringQuiet(e.target.checked)}
                  className="mt-0.5 rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6] disabled:opacity-50"
                />
                <span>Allow critical alerts (incident opened &amp; escalations) during quiet hours</span>
              </label>
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={escalationEnabled}
                  onChange={(e) => setEscalationEnabled(e.target.checked)}
                  className="rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                />
                Enable step-2 incident escalation
              </label>
              <div className="space-y-1">
                <label htmlFor="esc-delay" className="block text-[11px] font-medium text-[#CBD5E1]">
                  Escalate unacknowledged OPEN incidents after (minutes)
                </label>
                <input
                  id="esc-delay"
                  type="number"
                  min={1}
                  max={1440}
                  value={escalationMinutes}
                  onChange={(e) => setEscalationMinutes(e.target.value)}
                  disabled={!escalationEnabled}
                  className="w-full ops-input rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums disabled:opacity-50"
                />
              </div>
              {channels.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-[#CBD5E1]">
                    Secondary escalation channels (leave blank to reuse monitor channels)
                  </span>
                  <div className="space-y-1.5 bg-[#07090D] border border-white/[0.08] rounded-lg p-3 max-h-36 overflow-y-auto">
                    {channels.map((ch) => (
                      <label key={ch.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!escalationEnabled}
                            checked={escalationChannelIds.includes(ch.id)}
                            onChange={() =>
                              setEscalationChannelIds((prev) =>
                                prev.includes(ch.id) ? prev.filter((id) => id !== ch.id) : [...prev, ch.id],
                              )
                            }
                            className="rounded border-[#334155] bg-[#0E1219] text-[#2563EB] focus:ring-[#3B82F6]"
                          />
                          <span className="text-[#E2E8F0] truncate">{ch.name}</span>
                        </span>
                        <span className="text-[11px] font-mono text-[#64748B] shrink-0">{ch.channelType}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {policyError && <p className="text-xs text-[#F87171]" role="alert">{policyError}</p>}
          {policyFeedback && <p className="text-xs text-[#4ADE80]">{policyFeedback}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={policySaving}
              className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
            >
              {policySaving ? 'Saving policy...' : 'Save policy'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
