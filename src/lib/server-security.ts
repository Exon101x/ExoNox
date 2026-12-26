import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

export interface EncryptedSnapshotEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

export interface DecryptSnapshotResult {
  plaintext: string | null;
  wasEncrypted: boolean;
  shouldMigrate: boolean;
  error?: string;
}

const SNAPSHOT_SALT_BYTES = 16;
const SNAPSHOT_IV_BYTES = 12;
const SNAPSHOT_KEY_BYTES = 32;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

function isEncryptedEnvelope(parsed: unknown): parsed is EncryptedSnapshotEnvelope {
  if (!parsed || typeof parsed !== 'object') return false;
  const rec = parsed as Record<string, unknown>;
  return (
    rec.v === 1 &&
    rec.alg === 'aes-256-gcm' &&
    typeof rec.salt === 'string' &&
    typeof rec.iv === 'string' &&
    typeof rec.tag === 'string' &&
    typeof rec.data === 'string'
  );
}

/**
 * Encrypts a UTF-8 snapshot string using AES-256-GCM with a random salt and IV.
 * Key material is derived via scrypt so any strong secret string can be supplied.
 */
export function encryptSnapshot(plaintext: string, secret: string): string {
  const cleanSecret = secret.trim();
  if (cleanSecret.length < 16) {
    throw new Error('WORKER_ENCRYPTION_KEY must be at least 16 characters.');
  }
  const salt = randomBytes(SNAPSHOT_SALT_BYTES);
  const iv = randomBytes(SNAPSHOT_IV_BYTES);
  const key = scryptSync(cleanSecret, salt, SNAPSHOT_KEY_BYTES, SCRYPT_PARAMS);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedSnapshotEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: ciphertext.toString('base64'),
  };
  return JSON.stringify(envelope);
}

/**
 * Decrypts a stored worker snapshot envelope. Transparently recognizes legacy
 * plaintext snapshots so existing deployments upgrade seamlessly on next write.
 * Fails closed on tampered ciphertext, wrong keys, or malformed envelopes.
 */
export function decryptSnapshot(rawContent: string, secret: string | undefined): DecryptSnapshotResult {
  const cleanSecret = (secret ?? '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    return {
      plaintext: null,
      wasEncrypted: false,
      shouldMigrate: false,
      error: 'Snapshot file is not valid JSON.',
    };
  }

  if (isEncryptedEnvelope(parsed)) {
    if (!cleanSecret) {
      return {
        plaintext: null,
        wasEncrypted: true,
        shouldMigrate: false,
        error: 'Encrypted snapshot found, but WORKER_ENCRYPTION_KEY is not configured.',
      };
    }
    try {
      const salt = Buffer.from(parsed.salt, 'base64');
      const iv = Buffer.from(parsed.iv, 'base64');
      const tag = Buffer.from(parsed.tag, 'base64');
      const data = Buffer.from(parsed.data, 'base64');
      if (salt.length !== SNAPSHOT_SALT_BYTES || iv.length !== SNAPSHOT_IV_BYTES || tag.length !== 16) {
        return {
          plaintext: null,
          wasEncrypted: true,
          shouldMigrate: false,
          error: 'Encrypted snapshot envelope metadata has invalid byte lengths.',
        };
      }
      const key = scryptSync(cleanSecret, salt, SNAPSHOT_KEY_BYTES, SCRYPT_PARAMS);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
      return { plaintext: decrypted, wasEncrypted: true, shouldMigrate: false };
    } catch {
      return {
        plaintext: null,
        wasEncrypted: true,
        shouldMigrate: false,
        error: 'Snapshot decryption failed (wrong key or tampered data).',
      };
    }
  }

  return {
    plaintext: rawContent,
    wasEncrypted: false,
    shouldMigrate: cleanSecret.length >= 16,
  };
}

/**
 * Builds a preview-safe Content Security Policy compatible with Firebase Auth
 * popups, Firestore web connections, Google Fonts, and custom HTTPS/HTTP status
 * page logos, while blocking untrusted scripts, plugins, and base-URI hijacks.
 */
export function buildCspHeader(isProduction: boolean): string {
  const scriptSrc = isProduction
    ? "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com";
  const connectSrc = isProduction
    ? "connect-src 'self' https://*.googleapis.com wss://*.googleapis.com https://firestore.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.googleusercontent.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com"
    : "connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:* https://*.googleapis.com wss://*.googleapis.com https://firestore.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.googleusercontent.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: http:",
    connectSrc,
    "worker-src 'self' blob:",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * Validates that a browser request's Origin or Referer matches an expected origin.
 * Requests with neither header (e.g. CLI or server-to-server bearer clients) are allowed.
 */
export function isAllowedBrowserOrigin(params: {
  origin?: string;
  referer?: string;
  requestHost?: string;
  configuredOrigins: string[];
  allowDevAndPreviewHosts: boolean;
}): { allowed: boolean; sourceOrigin: string } {
  const rawOrigin = (params.origin ?? '').trim();
  const rawReferer = (params.referer ?? '').trim();
  if (!rawOrigin && !rawReferer) {
    return { allowed: true, sourceOrigin: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawOrigin || rawReferer);
  } catch {
    return { allowed: false, sourceOrigin: rawOrigin || rawReferer };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, sourceOrigin: parsed.origin };
  }

  const candidateOrigin = parsed.origin.toLowerCase();
  const candidateHost = parsed.host.toLowerCase();
  const candidateHostname = parsed.hostname.toLowerCase();

  if (params.requestHost && candidateHost === params.requestHost.trim().toLowerCase()) {
    return { allowed: true, sourceOrigin: candidateOrigin };
  }
  for (const allowed of params.configuredOrigins) {
    if (allowed && candidateOrigin === allowed.trim().toLowerCase()) {
      return { allowed: true, sourceOrigin: candidateOrigin };
    }
  }
  if (params.allowDevAndPreviewHosts) {
    if (
      candidateHostname === 'localhost' ||
      candidateHostname === '127.0.0.1' ||
      candidateHostname.endsWith('.run.app')
    ) {
      return { allowed: true, sourceOrigin: candidateOrigin };
    }
  }
  return { allowed: false, sourceOrigin: candidateOrigin };
}

export function isJsonContentType(contentTypeHeader: string | undefined): boolean {
  if (!contentTypeHeader) return false;
  const mediaType = contentTypeHeader.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

export interface SecurityEventInput {
  level: 'info' | 'warn' | 'error';
  event: string;
  route?: string;
  method?: string;
  status?: number;
  ip?: string;
  reason?: string;
  detail?: string;
}

// All patterns use bounded quantifiers and run on a length-capped string so a
// malicious input cannot trigger excessive backtracking.
const MAX_REDACTION_INPUT = 2_000;
const SENSITIVE_TEXT_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{1,512}/gi,
  /pw_live_[A-Za-z0-9_-]{1,256}/gi,
  /hb_[A-Za-z0-9_-]{1,256}/gi,
  /(?:ExponentPushToken|ExpoPushToken)\[[^\]\[]{1,256}\]/gi,
  /https?:\/\/[^\s]{1,2048}/gi,
  /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,4}\.[A-Za-z]{2,24}/g,
];

export function redactSecurityText(value: string | undefined, maxLen = 180): string {
  if (!value) return '';
  let clean = value.slice(0, MAX_REDACTION_INPUT).replace(/[\r\n\t]+/g, ' ').trim();
  for (const pattern of SENSITIVE_TEXT_PATTERNS) {
    clean = clean.replace(pattern, '[redacted]');
  }
  return clean.slice(0, maxLen);
}

export function formatSecurityEvent(input: SecurityEventInput): string {
  const payload: Record<string, string | number> = {
    ts: new Date().toISOString(),
    level: input.level,
    type: 'security',
    event: redactSecurityText(input.event, 64),
  };
  if (input.route) payload.route = redactSecurityText(input.route, 120);
  if (input.method) payload.method = input.method.toUpperCase().slice(0, 12);
  if (typeof input.status === 'number') payload.status = input.status;
  if (input.ip) payload.ip = redactSecurityText(input.ip, 64);
  if (input.reason) payload.reason = redactSecurityText(input.reason, 120);
  if (input.detail) payload.detail = redactSecurityText(input.detail, 180);
  return JSON.stringify(payload);
}

export function logSecurityEvent(input: SecurityEventInput): void {
  const line = formatSecurityEvent(input);
  if (input.level === 'error' || input.level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

/**
 * Tracks repeated authentication failures per IP and applies a temporary cooldown
 * to slow down credential or token guessing without impacting valid traffic.
 */
export class AuthAbuseTracker {
  private failures = new Map<string, number[]>();
  private blockedUntil = new Map<string, number>();

  constructor(
    private readonly maxFailures = 20,
    private readonly windowMs = 5 * 60_000,
    private readonly cooldownMs = 5 * 60_000,
    private readonly maxEntries = 5000,
  ) {}

  check(ip: string, now = Date.now()): { blocked: boolean; retryAfterSeconds: number } {
    const key = ip || 'unknown';
    const until = this.blockedUntil.get(key) ?? 0;
    if (until > now) {
      return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil((until - now) / 1000)) };
    }
    if (until > 0) {
      this.blockedUntil.delete(key);
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  recordFailure(ip: string, now = Date.now()): { newlyBlocked: boolean; retryAfterSeconds: number } {
    const key = ip || 'unknown';
    const cutoff = now - this.windowMs;
    const recent = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    recent.push(now);
    this.failures.set(key, recent);

    if (recent.length >= this.maxFailures) {
      const until = now + this.cooldownMs;
      this.blockedUntil.set(key, until);
      this.failures.delete(key);
      this.prune(now, cutoff);
      return { newlyBlocked: true, retryAfterSeconds: Math.max(1, Math.ceil(this.cooldownMs / 1000)) };
    }

    this.prune(now, cutoff);
    return { newlyBlocked: false, retryAfterSeconds: 0 };
  }

  recordSuccess(ip: string): void {
    const key = ip || 'unknown';
    this.failures.delete(key);
  }

  private prune(now: number, cutoff: number): void {
    if (this.failures.size > this.maxEntries) {
      for (const [k, list] of this.failures.entries()) {
        if (list.every((t) => t <= cutoff)) this.failures.delete(k);
      }
    }
    if (this.blockedUntil.size > this.maxEntries) {
      for (const [k, until] of this.blockedUntil.entries()) {
        if (until <= now) this.blockedUntil.delete(k);
      }
    }
  }
}
