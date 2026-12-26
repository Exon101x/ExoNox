import type { ConsoleTheme, SoundTone } from '../types/pulsewatch.ts';

const SOUND_ALERTS_STORAGE_KEY = 'pulsewatch:sound-alerts-enabled';
const SOUND_VOLUME_STORAGE_KEY = 'pulsewatch:sound-alerts-volume';
const SOUND_TONE_STORAGE_KEY = 'pulsewatch:sound-alerts-tone';
const DESKTOP_NOTIFY_STORAGE_KEY = 'pulsewatch:desktop-notify-enabled';
const TIMEZONE_STORAGE_KEY = 'pulsewatch:timezone';
const THEME_STORAGE_KEY = 'pulsewatch:console-theme';
const MIN_REPLAY_GAP_MS = 2_500;

let sharedAudioContext: AudioContext | null = null;
let lastChimeAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!ctor) return null;
  if (!sharedAudioContext) {
    sharedAudioContext = new ctor();
  }
  return sharedAudioContext;
}

export function getSoundAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SOUND_ALERTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_ALERTS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function getSoundVolume(): number {
  if (typeof window === 'undefined') return 0.7;
  try {
    const raw = Number(window.localStorage.getItem(SOUND_VOLUME_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 0.1 && raw <= 1) return raw;
    return 0.7;
  } catch {
    return 0.7;
  }
}

export function setSoundVolume(vol: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_VOLUME_STORAGE_KEY, String(Math.max(0.1, Math.min(1, vol))));
  } catch {
    // Ignore storage errors
  }
}

export function getSoundTone(): SoundTone {
  if (typeof window === 'undefined') return 'chime';
  try {
    const raw = window.localStorage.getItem(SOUND_TONE_STORAGE_KEY);
    if (raw === 'ping' || raw === 'pulse' || raw === 'chime') return raw;
    return 'chime';
  } catch {
    return 'chime';
  }
}

export function setSoundTone(tone: SoundTone): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_TONE_STORAGE_KEY, tone);
  } catch {
    // Ignore storage errors
  }
}

export function getDesktopNotifyEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DESKTOP_NOTIFY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDesktopNotifyEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DESKTOP_NOTIFY_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function isDesktopNotifySupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestDesktopNotifyPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isDesktopNotifySupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendDesktopNotification(title: string, body: string): void {
  if (!isDesktopNotifySupported() || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, tag: `pulsewatch-${Date.now()}` });
  } catch {
    // Ignore browsers blocking Notification constructor in sandboxed iframes
  }
}

export function getPreferredTimezone(): string {
  if (typeof window === 'undefined') return 'UTC';
  try {
    const stored = window.localStorage.getItem(TIMEZONE_STORAGE_KEY);
    if (stored) return stored;
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function setPreferredTimezone(tz: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TIMEZONE_STORAGE_KEY, tz || 'UTC');
  } catch {
    // Ignore storage errors
  }
}

export function getConsoleTheme(): ConsoleTheme {
  if (typeof window === 'undefined') return 'dark';
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function setConsoleTheme(theme: ConsoleTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function isWebAudioSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext,
  );
}

export async function primeSoundAlerts(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export async function playCriticalOutageChime(
  ignoreCooldown = false,
  overrideTone?: SoundTone,
  overrideVolume?: number,
): Promise<boolean> {
  const nowMs = Date.now();
  if (!ignoreCooldown && nowMs - lastChimeAt < MIN_REPLAY_GAP_MS) {
    return false;
  }
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    lastChimeAt = nowMs;
    const tone = overrideTone ?? getSoundTone();
    const vol = Math.max(0.1, Math.min(1, overrideVolume ?? getSoundVolume()));
    const scale = vol * 0.18;
    const start = ctx.currentTime + 0.01;

    const pattern: { freq: number; offset: number; duration: number; type: OscillatorType; peak: number }[] =
      tone === 'ping'
        ? [{ freq: 783.99, offset: 0, duration: 0.34, type: 'sine', peak: scale }]
        : tone === 'pulse'
          ? [
              { freq: 523.25, offset: 0, duration: 0.13, type: 'sawtooth', peak: scale * 0.55 },
              { freq: 523.25, offset: 0.18, duration: 0.13, type: 'sawtooth', peak: scale * 0.55 },
              { freq: 392.0, offset: 0.36, duration: 0.24, type: 'triangle', peak: scale * 0.9 },
            ]
          : [
              { freq: 587.33, offset: 0, duration: 0.19, type: 'triangle', peak: scale * 0.85 },
              { freq: 440.0, offset: 0.21, duration: 0.28, type: 'triangle', peak: scale },
            ];

    for (const note of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, start + note.offset);
      gain.gain.setValueAtTime(0.0001, start + note.offset);
      gain.gain.linearRampToValueAtTime(note.peak, start + note.offset + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + note.offset);
      osc.stop(start + note.offset + note.duration + 0.03);
    }
    return true;
  } catch {
    return false;
  }
}
