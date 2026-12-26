import { useEffect, useState, type FormEvent } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  LogOut,
  Volume2,
  VolumeX,
  Bell,
  Sun,
  Moon,
  Download,
  AlertTriangle,
  KeyRound,
} from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard.ts';
import { slugify } from '../lib/metrics.ts';
import { changeUserPassword, formatUserError } from '../lib/firebase.ts';
import { isValidExpoPushToken } from '../lib/url-safety.ts';
import {
  getDesktopNotifyEnabled,
  getSoundTone,
  getSoundVolume,
  isDesktopNotifySupported,
  isWebAudioSupported,
  playCriticalOutageChime,
  primeSoundAlerts,
  requestDesktopNotifyPermission,
  sendDesktopNotification,
  setDesktopNotifyEnabled,
  setSoundTone,
  setSoundVolume,
} from '../lib/sound-alerts.ts';
import type { ConsoleTheme, SoundTone, UserProfile } from '../types/pulsewatch.ts';

interface SettingsViewProps {
  profile: UserProfile;
  soundAlertsEnabled: boolean;
  onToggleSoundAlerts: (enabled: boolean) => void;
  consoleTheme: ConsoleTheme;
  onChangeTheme: (theme: ConsoleTheme) => void;
  timeZone: string;
  onChangeTimeZone: (tz: string) => void;
  onSave: (updates: {
    displayName: string;
    statusSlug: string;
    statusTitle: string;
    expoPushToken: string;
    showInShowcase: boolean;
  }) => Promise<void>;
  onExportWorkspace?: () => void;
  onDeleteAllData?: () => Promise<void>;
  onOpenStatusPage: (slug: string) => void;
  onOpenDocs?: () => void;
  onOpenShowcase?: () => void;
  onSignOut: () => Promise<void>;
}

const TIMEZONE_OPTIONS = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Australia/Sydney',
];

export function SettingsView({
  profile,
  soundAlertsEnabled,
  onToggleSoundAlerts,
  consoleTheme,
  onChangeTheme,
  timeZone,
  onChangeTimeZone,
  onSave,
  onExportWorkspace,
  onDeleteAllData,
  onOpenStatusPage,
  onOpenDocs,
  onOpenShowcase,
  onSignOut,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [statusSlug, setStatusSlug] = useState(profile.statusSlug);
  const [statusTitle, setStatusTitle] = useState(profile.statusTitle);
  const [expoPushToken, setExpoPushToken] = useState(profile.expoPushToken);
  const [showInShowcase, setShowInShowcase] = useState(Boolean(profile.showInShowcase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [soundNotice, setSoundNotice] = useState('');
  const [volume, setVolume] = useState(() => getSoundVolume());
  const [tone, setTone] = useState<SoundTone>(() => getSoundTone());
  const [desktopEnabled, setDesktopEnabled] = useState(() => getDesktopNotifyEnabled());
  const [desktopNotice, setDesktopNotice] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [confirmWipeText, setConfirmWipeText] = useState('');
  const [wiping, setWiping] = useState(false);
  const [wipeErr, setWipeErr] = useState('');

  const audioSupported = isWebAudioSupported();
  const desktopSupported = isDesktopNotifySupported();

  useEffect(() => {
    setDisplayName(profile.displayName);
    setStatusSlug(profile.statusSlug);
    setStatusTitle(profile.statusTitle);
    setExpoPushToken(profile.expoPushToken);
    setShowInShowcase(Boolean(profile.showInShowcase));
  }, [
    profile.displayName,
    profile.statusSlug,
    profile.statusTitle,
    profile.expoPushToken,
    profile.showInShowcase,
  ]);

  const publishedUrl = `${window.location.origin}/status/${profile.statusSlug}`;
  const hasUnsavedSlug =
    slugify(statusSlug) !== profile.statusSlug && statusSlug.trim().length > 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    if (!isValidExpoPushToken(expoPushToken)) {
      setError('Expo push token must match ExponentPushToken[...] or be left blank.');
      return;
    }
    setSaving(true);
    try {
      await onSave({ displayName, statusSlug, statusTitle, expoPushToken, showInShowcase });
      setSavedMsg('Settings saved.');
    } catch (err) {
      setError(formatUserError(err, 'Unable to save settings.'));
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    setError('');
    const ok = await copyToClipboard(publishedUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      setError('Unable to copy link automatically. Please copy the URL from the status page.');
    }
  }

  async function handleSignOut() {
    setError('');
    try {
      await onSignOut();
    } catch (err) {
      setError(formatUserError(err, 'Unable to sign out right now.'));
    }
  }

  async function handleSoundToggle() {
    setSoundNotice('');
    const next = !soundAlertsEnabled;
    onToggleSoundAlerts(next);
    if (next) {
      const unlocked = await primeSoundAlerts();
      setSoundNotice(
        unlocked
          ? 'Audible outage alerts enabled for this browser.'
          : 'Enabled. Your browser may block sound until you click Test alert sound.',
      );
    } else {
      setSoundNotice('Audible outage alerts muted.');
    }
  }

  async function handlePreviewSound() {
    setSoundNotice('');
    const played = await playCriticalOutageChime(true, tone, volume);
    setSoundNotice(
      played
        ? `Played ${tone} outage tone.`
        : 'Unable to play audio in this browser context.',
    );
  }

  async function handleDesktopToggle() {
    setDesktopNotice('');
    if (desktopEnabled) {
      setDesktopEnabled(false);
      setDesktopNotifyEnabled(false);
      setDesktopNotice('Desktop notifications disabled.');
      return;
    }
    const perm = await requestDesktopNotifyPermission();
    if (perm === 'granted') {
      setDesktopEnabled(true);
      setDesktopNotifyEnabled(true);
      setDesktopNotice('Desktop notifications enabled.');
      sendDesktopNotification('PulseWatch Alerts Active', 'You will receive notifications when critical outages open.');
    } else {
      setDesktopEnabled(false);
      setDesktopNotifyEnabled(false);
      setDesktopNotice(
        perm === 'unsupported'
          ? 'Desktop Notification API is unavailable in this browser.'
          : 'Notification permission was denied by the browser.',
      );
    }
  }

  async function handlePasswordChange(e: FormEvent) {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    if (newPassword.length < 6) {
      setPwErr('Password must be at least 6 characters.');
      return;
    }
    setPwBusy(true);
    try {
      await changeUserPassword(newPassword);
      setNewPassword('');
      setPwMsg('Password updated successfully.');
    } catch (err) {
      setPwErr(formatUserError(err, 'Unable to change password. You may need to sign out and sign in again.'));
    } finally {
      setPwBusy(false);
    }
  }

  async function handleWipe() {
    if (!onDeleteAllData || confirmWipeText !== 'DELETE') return;
    setWiping(true);
    setWipeErr('');
    try {
      await onDeleteAllData();
      setConfirmWipeText('');
    } catch (err) {
      setWipeErr(formatUserError(err, 'Unable to delete workspace data.'));
    } finally {
      setWiping(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display fluid-page-title font-bold text-white">Settings</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Configure your public status page identity, preferences, alerts, and account security.
          </p>
        </div>
        {(onOpenDocs || onOpenShowcase) && (
          <div className="flex items-center gap-4 text-xs font-medium text-[#94A3B8]">
            {onOpenDocs && (
              <button
                type="button"
                onClick={onOpenDocs}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Docs &amp; Webhooks
              </button>
            )}
            {onOpenShowcase && (
              <button
                type="button"
                onClick={onOpenShowcase}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Public Showcase
              </button>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} noValidate className="ops-panel rounded-xl p-6 space-y-5">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[#CBD5E1]">Account email</label>
          <p className="text-sm font-mono text-[#94A3B8]">{profile.email}</p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="set-name" className="block text-xs font-medium text-[#CBD5E1]">
            Display name
          </label>
          <input
            id="set-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={100}
            className="w-full ops-input rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div className="border-t border-white/[0.08] pt-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Public status page</h2>
          <div className="space-y-1.5">
            <label htmlFor="set-title" className="block text-xs font-medium text-[#CBD5E1]">
              Page title
            </label>
            <input
              id="set-title"
              type="text"
              value={statusTitle}
              onChange={(e) => setStatusTitle(e.target.value)}
              maxLength={100}
              className="w-full ops-input rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-slug" className="block text-xs font-medium text-[#CBD5E1]">
              URL slug
            </label>
            <div className="flex items-center ops-input rounded-lg px-3">
              <span className="text-xs font-mono text-[#64748B] shrink-0">/status/</span>
              <input
                id="set-slug"
                type="text"
                value={statusSlug}
                onChange={(e) => setStatusSlug(e.target.value.toLowerCase())}
                maxLength={48}
                className="w-full bg-transparent py-2 pl-1 text-sm font-mono text-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied URL' : 'Copy shareable link'}
              </button>
              <button
                type="button"
                onClick={() => onOpenStatusPage(profile.statusSlug)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1] hover:text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open status page
              </button>
            </div>
            {hasUnsavedSlug && (
              <p className="text-[11px] text-[#FBBF24]">
                Save settings to publish the new slug. Copy link currently points to /status/{profile.statusSlug}.
              </p>
            )}
          </div>
          <label className="flex items-start gap-2.5 text-xs text-[#CBD5E1] cursor-pointer leading-relaxed pt-1">
            <input
              type="checkbox"
              checked={showInShowcase}
              onChange={(e) => setShowInShowcase(e.target.checked)}
              className="mt-0.5 rounded border-[#334155] bg-[#07090D] text-[#2563EB]"
            />
            <span>
              List this status page in the public Showcase directory
              <span className="block text-[#64748B] mt-0.5">
                Off by default. Only sanitized page title, overall status, and slug are shown.
              </span>
            </span>
          </label>
        </div>

        <div className="border-t border-white/[0.08] pt-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">Mobile push notifications</h2>
          <label htmlFor="set-token" className="block text-xs font-medium text-[#CBD5E1]">
            Expo push token
          </label>
          <input
            id="set-token"
            type="text"
            value={expoPushToken}
            onChange={(e) => setExpoPushToken(e.target.value)}
            maxLength={200}
            placeholder="ExponentPushToken[xxxxxxxxxxxxxxxx]"
            className="w-full ops-input rounded-lg px-3 py-2 text-sm font-mono"
          />
          <p className="text-xs text-[#64748B]">
            Leave blank to receive live push notifications inside the Mobile Companion view.
          </p>
        </div>

        {/* Display Theme & Timezone */}
        <div className="border-t border-white/[0.08] pt-5 grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#CBD5E1]">Console theme</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  consoleTheme === 'dark'
                    ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                    : 'border-white/[0.12] text-[#94A3B8] hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  consoleTheme === 'light'
                    ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                    : 'border-white/[0.12] text-[#94A3B8] hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-tz" className="block text-xs font-medium text-[#CBD5E1]">
              Preferred timezone
            </label>
            <select
              id="set-tz"
              value={timeZone}
              onChange={(e) => onChangeTimeZone(e.target.value)}
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono"
            >
              {Array.from(new Set([timeZone, ...TIMEZONE_OPTIONS])).map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Audible Outage Alerts + Volume & Tone */}
        <div className="border-t border-white/[0.08] pt-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                {soundAlertsEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#64748B] shrink-0" />
                )}
                <h2 className="text-sm font-semibold text-white">Audible outage alerts</h2>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Play an alert tone in this browser tab whenever a new critical outage incident opens.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundAlertsEnabled}
              aria-label="Enable audible sound alerts for critical outages"
              disabled={!audioSupported}
              onClick={() => void handleSoundToggle()}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
                soundAlertsEnabled
                  ? 'bg-[#2563EB] border-[#3B82F6]/60'
                  : 'bg-white/[0.08] border-white/[0.14]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                  soundAlertsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="sound-tone" className="block text-xs font-medium text-[#CBD5E1]">
                Alert tone
              </label>
              <select
                id="sound-tone"
                value={tone}
                onChange={(e) => {
                  const next = e.target.value as SoundTone;
                  setTone(next);
                  setSoundTone(next);
                }}
                className="w-full ops-input rounded-lg px-3 py-1.5 text-xs font-mono"
              >
                <option value="chime">Two-tone Chime</option>
                <option value="ping">Sonar Ping</option>
                <option value="pulse">Critical Pulse</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="sound-vol" className="block text-xs font-medium text-[#CBD5E1]">
                Volume ({Math.round(volume * 100)}%)
              </label>
              <input
                id="sound-vol"
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setSoundVolume(v);
                }}
                className="w-full accent-[#2563EB]"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={!audioSupported}
              onClick={() => void handlePreviewSound()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test alert sound
            </button>
            {audioSupported && soundNotice && (
              <span className="text-xs text-[#94A3B8]" role="status">
                {soundNotice}
              </span>
            )}
          </div>
        </div>

        {/* Desktop Notifications */}
        <div className="border-t border-white/[0.08] pt-5 space-y-2">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#60A5FA]" />
                <h2 className="text-sm font-semibold text-white">Desktop notifications</h2>
              </div>
              <p className="text-xs text-[#64748B]">
                Show native OS alerts via the browser Notification API when outages open.
              </p>
            </div>
            <button
              type="button"
              disabled={!desktopSupported}
              onClick={() => void handleDesktopToggle()}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                desktopEnabled
                  ? 'border-[#22C55E]/40 text-[#4ADE80] bg-[#22C55E]/10'
                  : 'border-white/[0.12] text-[#CBD5E1] hover:bg-[#141923]'
              }`}
            >
              {desktopEnabled ? 'Enabled' : 'Enable'}
            </button>
          </div>
          {desktopNotice && <p className="text-xs text-[#94A3B8]">{desktopNotice}</p>}
        </div>

        {error && <p className="text-xs text-[#F87171]" role="alert">{error}</p>}
        {savedMsg && <p className="text-xs text-[#4ADE80]">{savedMsg}</p>}

        <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#94A3B8] hover:text-[#F87171] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form onSubmit={handlePasswordChange} className="ops-panel rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#94A3B8]" />
          <h2 className="text-sm font-semibold text-white">Change password</h2>
        </div>
        <p className="text-xs text-[#64748B]">
          Available for email/password accounts. Google sign-in users manage passwords in Google Account settings.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={6}
            placeholder="New password (min 6 chars)"
            className="flex-1 min-w-[200px] ops-input rounded-lg px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={pwBusy}
            className="px-4 py-2 text-xs font-medium border border-white/[0.14] hover:bg-[#141923] disabled:opacity-60 text-white rounded-lg"
          >
            {pwBusy ? 'Updating...' : 'Update password'}
          </button>
        </div>
        {pwErr && <p className="text-xs text-[#F87171]">{pwErr}</p>}
        {pwMsg && <p className="text-xs text-[#4ADE80]">{pwMsg}</p>}
      </form>

      {/* Data Export & Danger Zone */}
      <div className="ops-panel rounded-xl p-6 space-y-5">
        {onExportWorkspace && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Export workspace data</h2>
              <p className="text-xs text-[#64748B]">
                Download monitors, incidents, maintenance windows, and settings as JSON.
              </p>
            </div>
            <button
              type="button"
              onClick={onExportWorkspace}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-white/[0.14] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>
        )}

        {onDeleteAllData && (
          <div className="border-t border-[#DC2626]/25 pt-5 space-y-3">
            <div className="flex items-center gap-2 text-[#F87171]">
              <AlertTriangle className="w-4 h-4" />
              <h2 className="text-sm font-semibold">Danger zone: Delete workspace data</h2>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Permanently deletes all monitors, incidents, maintenance windows, channels, API keys, audit logs, and your public status page. Type <code className="font-mono text-white">DELETE</code> to confirm.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={confirmWipeText}
                onChange={(e) => setConfirmWipeText(e.target.value)}
                placeholder="Type DELETE"
                className="flex-1 min-w-[160px] ops-input rounded-lg px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                disabled={wiping || confirmWipeText !== 'DELETE'}
                onClick={() => void handleWipe()}
                className="px-4 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-40 text-white rounded-lg"
              >
                {wiping ? 'Deleting...' : 'Delete all data'}
              </button>
            </div>
            {wipeErr && <p className="text-xs text-[#F87171]">{wipeErr}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
