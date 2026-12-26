import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import type tls from 'node:tls';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  BLOCKED_HEADERS,
  escapeHtmlText,
  escapeSlackText,
  isRestrictedIp,
  isValidExpoPushToken,
  isValidHeaderName,
  maskExpoPushToken,
  parseTelegramWebhookUrl,
  stripIpv6Brackets,
} from './src/lib/url-safety.ts';
import {
  AuthAbuseTracker,
  buildCspHeader,
  decryptSnapshot,
  encryptSnapshot,
  isAllowedBrowserOrigin,
  isJsonContentType,
  logSecurityEvent,
} from './src/lib/server-security.ts';
import {
  buildRssFeedXml,
  evaluateAntiFlapping,
  formatDuration,
  isMonitorInMaintenance,
  isWithinQuietHours,
  selectAlertChannelsForMonitor,
} from './src/lib/metrics.ts';
import { evaluateJsonAssertion } from './src/lib/json-assert.ts';
import { buildDemoStatusPageData } from './src/lib/demo-status.ts';
import {
  normalizeBadgeMetric,
  normalizeBadgeStyle,
  normalizeBadgeTheme,
  normalizeHexColor,
  renderStatusBadgeSvg,
  sanitizeBadgeLabel,
} from './src/lib/badge.ts';
import type {
  AlertEventType,
  AlertPolicy,
  ChannelType,
  CheckType,
  IncidentStatus,
  MaintenanceRecurrence,
  MonitorStatus,
  ProbeResponse,
  WorkerEvent,
} from './src/types/pulsewatch.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_KEYWORD_BODY_BYTES = 131_072; // 128 KB cap for response keyword assertions
const FORBIDDEN_HEADER_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_WORKER_EVENTS_PER_USER = 200;
const WORKER_TICK_MS = 5_000;

// Initialize Firebase Admin strictly with projectId for ID token signature verification (zero IAM needed).
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const authAbuseTracker = new AuthAbuseTracker(20, 5 * 60_000, 5 * 60_000);

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function sendRateLimited(
  req: Request,
  res: Response,
  retryAfterSeconds: number,
  eventName: string,
  reason: string,
): void {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  logSecurityEvent({
    level: 'warn',
    event: eventName,
    route: req.path,
    method: req.method,
    status: 429,
    ip: getClientIp(req),
    reason,
  });
  res.status(429).json({
    error: 'Rate limit exceeded. Please wait before retrying.',
    code: 'RATE_LIMITED',
    retryAfterSeconds,
  });
}

function checkAuthCooldown(req: Request, res: Response): boolean {
  const status = authAbuseTracker.check(getClientIp(req));
  if (status.blocked) {
    sendRateLimited(req, res, status.retryAfterSeconds, 'auth.cooldown', 'Repeated auth failures');
    return false;
  }
  return true;
}

const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  if (!checkAuthCooldown(req, res)) return;
  const ip = getClientIp(req);
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    const tracked = authAbuseTracker.recordFailure(ip);
    logSecurityEvent({
      level: 'warn',
      event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'auth.missing_token',
      route: req.path,
      method: req.method,
      status: 401,
      ip,
      reason: 'Missing bearer token',
    });
    res.status(401).json({ error: 'Unauthorized: Missing bearer token', code: 'UNAUTHORIZED' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token || token.split('.').length !== 3) {
    const tracked = authAbuseTracker.recordFailure(ip);
    logSecurityEvent({
      level: 'warn',
      event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'auth.invalid_token_format',
      route: req.path,
      method: req.method,
      status: 401,
      ip,
      reason: 'Invalid bearer token format',
    });
    res.status(401).json({ error: 'Unauthorized: Invalid bearer token format', code: 'UNAUTHORIZED' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.email_verified !== true) {
      logSecurityEvent({
        level: 'warn',
        event: 'auth.unverified_email',
        route: req.path,
        method: req.method,
        status: 403,
        ip,
        reason: 'Email not verified',
      });
      res.status(403).json({ error: 'Forbidden: Verified email required', code: 'EMAIL_UNVERIFIED' });
      return;
    }
    authAbuseTracker.recordSuccess(ip);
    req.user = decoded;
    next();
  } catch (err) {
    const tracked = authAbuseTracker.recordFailure(ip);
    logSecurityEvent({
      level: 'warn',
      event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'auth.invalid_token',
      route: req.path,
      method: req.method,
      status: 401,
      ip,
      reason: err instanceof Error ? err.message : 'Invalid or expired token',
    });
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token', code: 'UNAUTHORIZED' });
  }
};

// Lightweight sliding-window per-user / per-IP rate limiter with standard headers.
const rateBuckets = new Map<string, number[]>();
function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const uid = req.user?.uid ?? getClientIp(req);
    const key = `${bucketName}:${uid}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (rateBuckets.get(key) ?? []).filter((t) => t > cutoff);
    const resetSeconds = timestamps.length > 0
      ? Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000))
      : Math.max(1, Math.ceil(windowMs / 1000));

    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (timestamps.length >= maxRequests) {
      res.setHeader('RateLimit-Remaining', '0');
      sendRateLimited(req, res, resetSeconds, 'rate_limit.exceeded', `Bucket ${bucketName}`);
      return;
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    res.setHeader('RateLimit-Remaining', String(Math.max(0, maxRequests - timestamps.length)));
    if (rateBuckets.size > 5000) {
      for (const [k, list] of rateBuckets.entries()) {
        if (list.every((t) => t <= cutoff)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

interface ResolvedTarget {
  url: URL;
  pinnedIp: string;
  family: 4 | 6;
}

async function resolveAndValidateOutboundUrl(rawUrl: string): Promise<ResolvedTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in target URLs are not permitted.');
  }
  const rawHostname = parsed.hostname.toLowerCase();
  const hostname = stripIpv6Brackets(rawHostname).replace(/\.+$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Internal or localhost addresses are blocked for security.');
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isRestrictedIp(hostname)) {
      throw new Error('Private or reserved IP ranges are blocked.');
    }
    return { url: parsed, pinnedIp: hostname, family: ipVersion };
  }

  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`DNS lookup failed for ${hostname}`);
  }
  if (!records.length || records.some((r) => isRestrictedIp(r.address))) {
    throw new Error('Target host resolves to a restricted network address.');
  }
  const chosen = records[0];
  const family: 4 | 6 = chosen.family === 6 ? 6 : 4;
  return { url: parsed, pinnedIp: chosen.address, family };
}

interface TlsMetadata {
  sslDaysRemaining?: number;
  sslIssuer?: string;
  sslValidTo?: string;
  sslError?: string;
}

interface PinnedHttpResult extends TlsMetadata {
  statusCode: number;
  elapsedMs: number;
  bodyText: string;
}

function extractTlsMetadata(socket: unknown): TlsMetadata {
  const tlsSock = socket as Partial<tls.TLSSocket> | null | undefined;
  if (!tlsSock || typeof tlsSock.getPeerCertificate !== 'function') {
    return {};
  }
  try {
    const cert = tlsSock.getPeerCertificate();
    if (!cert || !cert.valid_to) {
      return {};
    }
    const validToMs = Date.parse(cert.valid_to);
    if (!Number.isFinite(validToMs)) {
      return {};
    }
    const rawDays = Math.floor((validToMs - Date.now()) / 86_400_000);
    const sslDaysRemaining = Math.max(-1, Math.min(36500, rawDays));
    const issuerObj = cert.issuer as { O?: string | string[]; CN?: string | string[] } | undefined;
    const rawIssuer =
      (Array.isArray(issuerObj?.O) ? issuerObj.O[0] : issuerObj?.O) ??
      (Array.isArray(issuerObj?.CN) ? issuerObj.CN[0] : issuerObj?.CN) ??
      '';
    const sslIssuer = String(rawIssuer).slice(0, 120);
    const sslValidTo = new Date(validToMs).toISOString().slice(0, 32);
    const sslError = rawDays < 0 ? 'TLS certificate has expired.' : '';
    return { sslDaysRemaining, sslIssuer, sslValidTo, sslError };
  } catch {
    return {};
  }
}

function isTlsErrorCode(code: string): boolean {
  return (
    code.startsWith('ERR_TLS_') ||
    code.startsWith('UNABLE_TO_VERIFY_') ||
    code.includes('CERT_') ||
    code.includes('SELF_SIGNED') ||
    code === 'ERR_SSL_WRONG_VERSION_NUMBER'
  );
}

/**
 * Performs a single outbound HTTP(S) request pinned to the pre-validated IP address
 * (preserving the Host header and TLS SNI) with redirects disabled.
 * Optionally inspects TLS certificate expiry and reads a bounded UTF-8 body snippet.
 */
function executePinnedRequest(
  target: ResolvedTarget,
  options: {
    method: 'GET' | 'POST' | 'HEAD';
    headers: Record<string, string>;
    body?: string;
    timeoutMs: number;
    captureBodyMaxBytes?: number;
    inspectTls?: boolean;
  },
): Promise<PinnedHttpResult> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const port = target.url.port ? Number(target.url.port) : isHttps ? 443 : 80;
    const requestPath = `${target.url.pathname || '/'}${target.url.search || ''}`;
    const originalHost = target.url.host;
    const servername = stripIpv6Brackets(target.url.hostname);

    const reqHeaders: Record<string, string> = {
      ...options.headers,
      Host: originalHost,
    };
    if (options.body !== undefined) {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
    }

    const started = performance.now();
    let settled = false;
    const finishResolve = (val: PinnedHttpResult) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        hostname: servername,
        port,
        path: requestPath,
        method: options.method,
        headers: reqHeaders,
        servername: isHttps && !net.isIP(servername) ? servername : undefined,
        lookup: (_hostname, opts, cb) => {
          if (opts && typeof opts === 'object' && opts.all) {
            cb(null, [{ address: target.pinnedIp, family: target.family }]);
          } else {
            cb(null, target.pinnedIp, target.family);
          }
        },
        agent: false,
      },
      (res) => {
        const elapsedMs = Math.max(1, Math.round(performance.now() - started));
        const statusCode = res.statusCode ?? 0;
        const tlsMeta: TlsMetadata =
          isHttps && options.inspectTls ? extractTlsMetadata(res.socket) : {};
        const maxBytes =
          options.method === 'HEAD' ? 0 : Math.max(0, options.captureBodyMaxBytes ?? 0);

        if (maxBytes === 0) {
          res.resume();
          res.destroy();
          finishResolve({ statusCode, elapsedMs, bodyText: '', ...tlsMeta });
          return;
        }

        const chunks: Buffer[] = [];
        let received = 0;
        let finalized = false;
        const finalizeBody = () => {
          if (finalized) return;
          finalized = true;
          const bodyText = Buffer.concat(chunks, Math.min(received, maxBytes)).toString('utf8');
          res.destroy();
          finishResolve({ statusCode, elapsedMs, bodyText, ...tlsMeta });
        };

        res.on('data', (chunk: Buffer) => {
          if (finalized) return;
          const remaining = maxBytes - received;
          if (remaining > 0) {
            chunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
            received += Math.min(chunk.length, remaining);
          }
          if (received >= maxBytes) {
            finalizeBody();
          }
        });
        res.on('end', finalizeBody);
        res.on('error', finalizeBody);
      },
    );

    req.setTimeout(options.timeoutMs, () => {
      const timeoutErr = new Error('Request exceeded configured timeout threshold.');
      timeoutErr.name = 'TimeoutError';
      req.destroy(timeoutErr);
    });

    req.on('error', (err) => {
      finishReject(err instanceof Error ? err : new Error(String(err)));
    });

    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

const probeSchema = z.object({
  url: z.string().min(1).max(500),
  checkType: z.enum(['HTTP', 'TCP', 'DNS', 'HEARTBEAT']).default('HTTP'),
  method: z.enum(['GET', 'POST', 'HEAD']).default('GET'),
  expectedStatus: z.number().int().min(100).max(599).default(200),
  expectedStatusMax: z.number().int().min(100).max(599).optional(),
  timeoutMs: z.number().int().min(500).max(30000).default(5000),
  customHeaders: z.record(z.string(), z.string()).default({}),
  requestBody: z.string().max(4096).default(''),
  expectedKeyword: z.string().max(200).default(''),
  expectedJsonPath: z.string().max(200).default(''),
  expectedJsonValue: z.string().max(200).default(''),
  failOnSlowLatency: z.boolean().default(false),
  latencyThresholdMs: z.number().min(0).max(60000).default(0),
});

const webhookSchema = z.object({
  channelType: z.enum(['SLACK', 'DISCORD', 'TELEGRAM', 'GENERIC']),
  webhookUrl: z.string().min(8).max(500),
  eventType: z.enum(['OPENED', 'RESOLVED', 'ACKNOWLEDGED', 'ESCALATION', 'TEST']),
  monitorName: z.string().min(1).max(80),
  monitorUrl: z.string().max(500).default(''),
  rootCauseCode: z.string().max(64).default(''),
  rootCauseMessage: z.string().max(300).default(''),
  durationSeconds: z.number().min(0).default(0),
});

const pushSchema = z.object({
  expoPushToken: z.string().max(200).default(''),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(300),
  incidentId: z.string().max(128).default(''),
  monitorId: z.string().max(128).default(''),
});

const alertPolicySchema = z
  .object({
    quietHoursEnabled: z.boolean().default(false),
    quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('22:00'),
    quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('07:00'),
    quietHoursTimezone: z.string().min(1).max(64).default('UTC'),
    quietHoursAllowCritical: z.boolean().default(true),
    escalationEnabled: z.boolean().default(false),
    escalationDelayMinutes: z.number().int().min(1).max(1440).default(15),
    escalationChannelIds: z.array(z.string().max(128)).max(10).default([]),
  })
  .optional();

const schedulerSyncSchema = z.object({
  expoPushToken: z.string().max(200).default(''),
  statusTitle: z.string().max(100).default(''),
  statusSlug: z.string().max(48).default(''),
  alertPolicy: alertPolicySchema,
  monitors: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().min(1).max(80),
        url: z.string().min(1).max(500),
        checkType: z.enum(['HTTP', 'TCP', 'DNS', 'HEARTBEAT']).default('HTTP'),
        method: z.enum(['GET', 'POST', 'HEAD']).default('GET'),
        intervalSeconds: z.number().int().min(30).max(900),
        expectedStatus: z.number().int().min(100).max(599).default(200),
        expectedStatusMax: z.number().int().min(100).max(599).optional(),
        timeoutMs: z.number().int().min(500).max(30000).default(5000),
        customHeaders: z.record(z.string(), z.string()).default({}),
        requestBody: z.string().max(4096).default(''),
        expectedKeyword: z.string().max(200).default(''),
        expectedJsonPath: z.string().max(200).default(''),
        expectedJsonValue: z.string().max(200).default(''),
        failOnSlowLatency: z.boolean().default(false),
        latencyThresholdMs: z.number().min(0).max(60000).default(0),
        heartbeatToken: z.string().max(64).default(''),
        heartbeatGraceSeconds: z.number().int().min(0).max(86400).default(60),
        lastHeartbeatAt: z.number().min(0).default(0),
        failureThreshold: z.number().int().min(1).max(10).default(2),
        alertChannelIds: z.array(z.string().max(128)).max(20).default([]),
        isPaused: z.boolean().default(false),
        currentStatus: z.enum(['UP', 'DOWN', 'PENDING', 'PAUSED']).default('PENDING'),
        consecutiveFailures: z.number().int().min(0).max(10000).default(0),
        lastCheckedAt: z.number().min(0).default(0),
        lastResponseMs: z.number().min(0).max(60000).default(0),
        lastStatusCode: z.number().int().min(0).max(599).default(0),
        lastError: z.string().max(300).default(''),
        isPublic: z.boolean().default(true),
      }),
    )
    .max(50),
  channels: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().min(1).max(80),
        channelType: z.enum(['SLACK', 'DISCORD', 'TELEGRAM', 'GENERIC']),
        webhookUrl: z.string().min(8).max(500),
        isEnabled: z.boolean(),
      }),
    )
    .max(30)
    .default([]),
  maintenanceWindows: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        monitorIds: z.array(z.string().max(128)).max(50),
        startsAt: z.number().min(0),
        endsAt: z.number().min(0),
        recurrence: z.enum(['NONE', 'WEEKLY', 'MONTHLY']).default('NONE'),
      }),
    )
    .max(30)
    .default([]),
  apiKeys: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        label: z.string().min(1).max(80),
        prefix: z.string().min(6).max(24),
        keyHash: z.string().regex(/^[a-f0-9]{64}$/),
        lastUsedAt: z.number().min(0).default(0),
      }),
    )
    .max(30)
    .default([]),
  incidents: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        monitorId: z.string().min(1).max(128),
        monitorName: z.string().min(1).max(80),
        monitorUrl: z.string().min(1).max(500),
        status: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']),
        rootCauseCode: z.string().max(64).default(''),
        rootCauseMessage: z.string().max(300).default(''),
        startedAt: z.number().min(0),
        acknowledgedAt: z.number().min(0).default(0),
        resolvedAt: z.number().min(0).default(0),
        durationSeconds: z.number().min(0).default(0),
      }),
    )
    .max(100)
    .default([]),
});

const schedulerRemoveSchema = z.object({
  monitorIds: z.array(z.string().min(1).max(128)).max(50),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildWebhookPayload(
  input: z.infer<typeof webhookSchema>,
  telegramChatId?: string,
): Record<string, unknown> {
  const statusLabel =
    input.eventType === 'OPENED'
      ? 'INCIDENT OPENED'
      : input.eventType === 'RESOLVED'
        ? 'INCIDENT RESOLVED'
        : input.eventType === 'ACKNOWLEDGED'
          ? 'INCIDENT ACKNOWLEDGED'
          : input.eventType === 'ESCALATION'
            ? 'ESCALATION ALERT'
            : 'TEST ALERT';
  const durationLabel = formatDuration(input.durationSeconds);
  const summary =
    input.eventType === 'TEST'
      ? `ExoNox Telegram verification for ${input.monitorName}.`
      : input.eventType === 'RESOLVED'
        ? `${input.monitorName} recovered after ${durationLabel}.`
        : input.eventType === 'ESCALATION'
          ? `Unacknowledged incident on ${input.monitorName} (${input.monitorUrl}) exceeded escalation delay (${durationLabel}).`
          : `${input.monitorName} (${input.monitorUrl}) — ${input.rootCauseCode}: ${input.rootCauseMessage}`;
  const genericSummary =
    input.eventType === 'TEST'
      ? `ExoNox webhook verification for ${input.monitorName}.`
      : summary;

  if (input.channelType === 'TELEGRAM') {
    const safeStatus = escapeHtmlText(statusLabel);
    const safeName = escapeHtmlText(input.monitorName);
    const safeSummary = escapeHtmlText(summary);
    return {
      chat_id: telegramChatId ?? '',
      text: `<b>${safeStatus}</b> · <b>${safeName}</b>\n${safeSummary}`,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };
  }

  if (input.channelType === 'DISCORD') {
    const color =
      input.eventType === 'OPENED' || input.eventType === 'ESCALATION'
        ? 0xdc2626
        : input.eventType === 'RESOLVED'
          ? 0x16a34a
          : input.eventType === 'ACKNOWLEDGED'
            ? 0xd97706
            : 0x3b82f6;
    return {
      username: 'ExoNox',
      embeds: [
        {
          title: `${statusLabel}: ${input.monitorName}`,
          description: genericSummary,
          color,
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  if (input.channelType === 'SLACK') {
    const safeName = escapeSlackText(input.monitorName);
    const safeSummary = escapeSlackText(genericSummary);
    return {
      text: `[${statusLabel}] ${safeSummary}`,
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*${statusLabel}* · *${safeName}*\n${safeSummary}`,
          },
        },
      ],
    };
  }

  return {
    source: 'ExoNox',
    event: input.eventType,
    monitor: { name: input.monitorName, url: input.monitorUrl },
    incident: {
      rootCauseCode: input.rootCauseCode,
      rootCauseMessage: input.rootCauseMessage,
      durationSeconds: input.durationSeconds,
    },
    message: genericSummary,
    timestamp: new Date().toISOString(),
  };
}

function classifyNetworkError(err: unknown): { code: string; message: string } {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return { code: 'ETIMEDOUT', message: 'Request exceeded configured timeout threshold.' };
    }
    const errCode = (err as { code?: string; cause?: { code?: string } }).code
      ?? (err as { cause?: { code?: string } }).cause?.code;
    if (errCode) {
      return { code: errCode, message: err.message.slice(0, 280) };
    }
    return { code: 'NETWORK_ERROR', message: err.message.slice(0, 280) };
  }
  return { code: 'UNKNOWN_ERROR', message: 'Unexpected health-check failure.' };
}

function statusTextForCode(code: number): string {
  const map: Record<number, string> = {
    400: '400 Bad Request',
    401: '401 Unauthorized',
    403: '403 Forbidden',
    404: '404 Not Found',
    429: '429 Too Many Requests',
    500: '500 Internal Server Error',
    502: '502 Bad Gateway',
    503: '503 Service Unavailable',
    504: '504 Gateway Timeout',
  };
  return map[code] ?? `HTTP ${code}`;
}

async function performTcpProbe(rawTarget: string, timeoutMs: number): Promise<ProbeResponse> {
  const checkedAt = Date.now();
  const cleaned = rawTarget.trim().replace(/^tcp:\/\//i, '');
  let host = '';
  let port = 443;
  if (cleaned.startsWith('[')) {
    const closeIdx = cleaned.indexOf(']');
    if (closeIdx === -1) {
      return {
        statusCode: 0,
        responseTimeMs: 0,
        isUp: false,
        errorCode: 'INVALID_TCP_TARGET',
        errorMessage: 'Use [ipv6]:port format for IPv6 targets (e.g., [2001:db8::1]:443).',
        checkedAt,
      };
    }
    host = cleaned.slice(1, closeIdx);
    const rest = cleaned.slice(closeIdx + 1);
    if (rest.startsWith(':')) {
      port = Number(rest.slice(1));
    } else if (rest.length > 0) {
      port = NaN;
    }
  } else {
    const colonCount = (cleaned.match(/:/g) ?? []).length;
    if (colonCount > 1) {
      // Bare IPv6 literal without brackets
      host = cleaned;
      port = 443;
    } else if (colonCount === 1) {
      const colonIdx = cleaned.lastIndexOf(':');
      host = cleaned.slice(0, colonIdx);
      port = Number(cleaned.slice(colonIdx + 1));
    } else {
      host = cleaned;
      port = 443;
    }
  }
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return {
      statusCode: 0,
      responseTimeMs: 0,
      isUp: false,
      errorCode: 'INVALID_TCP_TARGET',
      errorMessage: 'Use host:port format (e.g., db.example.com:5432).',
      checkedAt,
    };
  }
  let normalizedHost = stripIpv6Brackets(host).toLowerCase();
  while (normalizedHost.endsWith('.')) {
    normalizedHost = normalizedHost.slice(0, -1);
  }
  if (
    !normalizedHost ||
    normalizedHost === 'localhost' ||
    normalizedHost.endsWith('.localhost') ||
    normalizedHost.endsWith('.local') ||
    normalizedHost.endsWith('.internal')
  ) {
    return {
      statusCode: 0,
      responseTimeMs: 0,
      isUp: false,
      errorCode: 'BLOCKED_URL',
      errorMessage: 'Internal or localhost TCP targets are blocked.',
      checkedAt,
    };
  }
  let resolvedIp = normalizedHost;
  if (net.isIP(normalizedHost)) {
    if (isRestrictedIp(normalizedHost)) {
      return {
        statusCode: 0,
        responseTimeMs: 0,
        isUp: false,
        errorCode: 'BLOCKED_URL',
        errorMessage: 'Private or loopback TCP targets are blocked.',
        checkedAt,
      };
    }
  } else {
    try {
      const records = await dns.lookup(normalizedHost, { all: true, verbatim: true });
      if (!records.length || records.some((r) => isRestrictedIp(r.address))) {
        return {
          statusCode: 0,
          responseTimeMs: 0,
          isUp: false,
          errorCode: 'BLOCKED_URL',
          errorMessage: 'TCP target resolved to a blocked or private IP address.',
          checkedAt,
        };
      }
      resolvedIp = records[0].address;
    } catch (err) {
      const { code, message } = classifyNetworkError(err);
      return { statusCode: 0, responseTimeMs: 0, isUp: false, errorCode: code, errorMessage: message, checkedAt };
    }
  }
  const started = performance.now();
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: resolvedIp, port });
    let done = false;
    const finish = (res: ProbeResponse) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(res);
    };
    socket.setTimeout(timeoutMs, () => {
      finish({
        statusCode: 0,
        responseTimeMs: Math.round(performance.now() - started),
        isUp: false,
        errorCode: 'ETIMEDOUT',
        errorMessage: `TCP connect to ${host}:${port} timed out.`,
        checkedAt,
      });
    });
    socket.once('connect', () => {
      finish({
        statusCode: 200,
        responseTimeMs: Math.max(1, Math.round(performance.now() - started)),
        isUp: true,
        errorCode: '',
        errorMessage: '',
        checkedAt,
      });
    });
    socket.once('error', (err) => {
      const { code, message } = classifyNetworkError(err);
      finish({
        statusCode: 0,
        responseTimeMs: Math.max(0, Math.round(performance.now() - started)),
        isUp: false,
        errorCode: code,
        errorMessage: message,
        checkedAt,
      });
    });
  });
}

function isValidDomainName(value: string): boolean {
  if (value.length < 4 || value.length > 253) return false;
  const labels = value.split('.');
  if (labels.length < 2) return false;
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return false;
  }
  const tld = labels[labels.length - 1];
  return /^[a-z]{2,63}$/.test(tld) || /^xn--[a-z0-9-]{2,60}$/.test(tld);
}

async function performDnsProbe(rawTarget: string): Promise<ProbeResponse> {
  const checkedAt = Date.now();
  let stripped = rawTarget
    .trim()
    .replace(/^dns:\/\//i, '')
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/:\d+$/, '')
    .toLowerCase();
  while (stripped.endsWith('.')) {
    stripped = stripped.slice(0, -1);
  }
  const isBlockedDomain =
    stripped === 'localhost' ||
    stripped.endsWith('.localhost') ||
    stripped.endsWith('.local') ||
    stripped.endsWith('.internal');
  const isValidDomain = isValidDomainName(stripped);
  if (!stripped || /\s/.test(stripped) || isBlockedDomain || !isValidDomain) {
    return {
      statusCode: 0,
      responseTimeMs: 0,
      isUp: false,
      errorCode: isBlockedDomain ? 'BLOCKED_URL' : 'INVALID_DOMAIN',
      errorMessage: isBlockedDomain
        ? 'Local or internal domain names are blocked.'
        : 'Enter a valid domain name (e.g., api.example.com).',
      checkedAt,
    };
  }
  const host = stripped;
  const started = performance.now();
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    const elapsedMs = Math.max(1, Math.round(performance.now() - started));
    if (!records.length) {
      return {
        statusCode: 0,
        responseTimeMs: elapsedMs,
        isUp: false,
        errorCode: 'ENODATA',
        errorMessage: `No DNS records returned for ${host}.`,
        checkedAt,
      };
    }
    return {
      statusCode: 200,
      responseTimeMs: elapsedMs,
      isUp: true,
      errorCode: '',
      errorMessage: '',
      checkedAt,
    };
  } catch (err) {
    const { code, message } = classifyNetworkError(err);
    return {
      statusCode: 0,
      responseTimeMs: Math.max(0, Math.round(performance.now() - started)),
      isUp: false,
      errorCode: code,
      errorMessage: message,
      checkedAt,
    };
  }
}

async function performProbe(input: z.infer<typeof probeSchema>): Promise<ProbeResponse> {
  const checkedAt = Date.now();
  if (input.checkType === 'TCP') {
    return performTcpProbe(input.url, input.timeoutMs);
  }
  if (input.checkType === 'DNS') {
    return performDnsProbe(input.url);
  }
  if (input.checkType === 'HEARTBEAT') {
    return {
      statusCode: 0,
      responseTimeMs: 0,
      isUp: false,
      errorCode: 'HEARTBEAT_AWAITING_PING',
      errorMessage: 'Heartbeat monitors expect an inbound ping to /api/heartbeat/:token.',
      checkedAt,
    };
  }

  let target: ResolvedTarget;
  try {
    target = await resolveAndValidateOutboundUrl(input.url);
  } catch (err) {
    return {
      statusCode: 0,
      responseTimeMs: 0,
      isUp: false,
      errorCode: 'BLOCKED_URL',
      errorMessage: err instanceof Error ? err.message : 'Invalid target URL.',
      checkedAt,
    };
  }

  // Build request headers in a Map so an untrusted header name can never write
  // onto an object prototype, then convert once for the HTTP client.
  const headerMap = new Map<string, string>([['user-agent', 'ExoNox-Probe/1.0']]);
  let headerCount = 0;
  let hasContentType = false;
  for (const [k, v] of Object.entries(input.customHeaders)) {
    if (headerCount >= 10) break;
    if (!isValidHeaderName(k) || /[\r\n]/.test(v)) continue;
    const lower = k.trim().toLowerCase();
    if (BLOCKED_HEADERS.has(lower) || FORBIDDEN_HEADER_NAMES.has(lower)) continue;
    if (lower === 'content-type') hasContentType = true;
    if (headerMap.has(lower)) continue;
    headerMap.set(lower, v.slice(0, 500));
    headerCount++;
  }

  const requestBody = input.method === 'POST' && input.requestBody ? input.requestBody : undefined;
  if (requestBody && !hasContentType) {
    headerMap.set(
      'content-type',
      requestBody.trim().startsWith('{') || requestBody.trim().startsWith('[')
        ? 'application/json'
        : 'text/plain; charset=utf-8',
    );
  }
  const headers: Record<string, string> = Object.fromEntries(headerMap);

  const expectedMin = input.expectedStatus;
  const expectedMax = Math.max(expectedMin, input.expectedStatusMax ?? expectedMin);
  const keyword = input.expectedKeyword.trim();
  const jsonPath = input.expectedJsonPath.trim();
  const jsonValue = input.expectedJsonValue;
  const shouldCaptureBody = (keyword.length > 0 || jsonPath.length > 0) && input.method !== 'HEAD';
  const started = performance.now();

  try {
    const result = await executePinnedRequest(target, {
      method: input.method,
      headers,
      body: requestBody,
      timeoutMs: input.timeoutMs,
      inspectTls: true,
      captureBodyMaxBytes: shouldCaptureBody ? MAX_KEYWORD_BODY_BYTES : 0,
    });

    const code = result.statusCode;
    const statusOk = code >= expectedMin && code <= expectedMax;
    let keywordMatched: boolean | null = null;
    if (keyword.length > 0 && input.method !== 'HEAD' && statusOk) {
      keywordMatched = result.bodyText.includes(keyword);
    }

    let jsonMatched: boolean | null = null;
    let jsonActualValue = '';
    let jsonErrorMessage = '';
    if (jsonPath.length > 0 && input.method !== 'HEAD' && statusOk && keywordMatched !== false) {
      const jsonCheck = evaluateJsonAssertion(result.bodyText, jsonPath, jsonValue);
      jsonMatched = jsonCheck.matched;
      jsonActualValue = jsonCheck.actualValue;
      jsonErrorMessage = jsonCheck.errorMessage;
    }

    const slowLatency = Boolean(
      input.failOnSlowLatency &&
        input.latencyThresholdMs > 0 &&
        result.elapsedMs > input.latencyThresholdMs,
    );

    const isUp =
      statusOk &&
      (keywordMatched === null || keywordMatched) &&
      (jsonMatched === null || jsonMatched) &&
      !slowLatency;

    const errorCode = !statusOk
      ? statusTextForCode(code)
      : keywordMatched === false
        ? 'KEYWORD_MISSING'
        : jsonMatched === false
          ? 'JSON_ASSERT_FAILED'
          : slowLatency
            ? 'SLOW_LATENCY'
            : '';
    const rangeLabel = expectedMax > expectedMin ? `${expectedMin}-${expectedMax}` : String(expectedMin);
    const errorMessage = !statusOk
      ? `Expected HTTP ${rangeLabel}, received ${code}.`
      : keywordMatched === false
        ? `Response body did not contain expected keyword "${keyword.slice(0, 60)}".`
        : jsonMatched === false
          ? jsonErrorMessage.slice(0, 260)
          : slowLatency
            ? `Response time ${result.elapsedMs}ms exceeded threshold ${Math.round(input.latencyThresholdMs)}ms.`
            : '';

    const isHttps = target.url.protocol === 'https:';
    return {
      statusCode: code,
      responseTimeMs: result.elapsedMs,
      isUp,
      errorCode,
      errorMessage,
      checkedAt,
      sslDaysRemaining: isHttps ? (result.sslDaysRemaining ?? -1) : -1,
      sslIssuer: isHttps ? (result.sslIssuer ?? '') : '',
      sslValidTo: isHttps ? (result.sslValidTo ?? '') : '',
      sslError: isHttps ? (result.sslError ?? '') : '',
      keywordMatched,
      jsonMatched,
      jsonActualValue,
      slowLatency,
    };
  } catch (err) {
    const elapsedMs = Math.max(0, Math.round(performance.now() - started));
    const { code, message } = classifyNetworkError(err);
    const tlsFailed = isTlsErrorCode(code);
    return {
      statusCode: 0,
      responseTimeMs: elapsedMs,
      isUp: false,
      errorCode: code,
      errorMessage: message,
      checkedAt,
      ...(tlsFailed ? { sslDaysRemaining: -1, sslError: message.slice(0, 200) } : {}),
    };
  }
}

interface DispatchOutcome {
  deliveryStatus: 'SENT' | 'FAILED' | 'PREVIEW';
  httpStatus: number;
  attempts: number;
  errorMessage: string;
}

async function sendWebhookDispatch(input: z.infer<typeof webhookSchema>): Promise<DispatchOutcome> {
  let outboundUrl = input.webhookUrl;
  let telegramChatId: string | undefined;
  let telegramToken: string | undefined;
  if (input.channelType === 'TELEGRAM') {
    const tg = parseTelegramWebhookUrl(input.webhookUrl);
    if (!tg) {
      return {
        deliveryStatus: 'FAILED',
        httpStatus: 0,
        attempts: 1,
        errorMessage: 'Invalid Telegram bot configuration. Check bot token and chat ID.',
      };
    }
    outboundUrl = tg.endpointUrl;
    telegramChatId = tg.chatId;
    telegramToken = tg.botToken;
  }

  let target: ResolvedTarget;
  try {
    target = await resolveAndValidateOutboundUrl(outboundUrl);
  } catch (err) {
    return {
      deliveryStatus: 'FAILED',
      httpStatus: 0,
      attempts: 1,
      errorMessage: err instanceof Error ? err.message : 'Invalid webhook URL.',
    };
  }

  const payload = JSON.stringify(buildWebhookPayload(input, telegramChatId));
  const maxAttempts = 3;
  let lastStatus = 0;
  let lastError = '';
  let attemptsExecuted = 0;
  const providerLabel = input.channelType === 'TELEGRAM' ? 'Telegram Bot API' : 'Webhook endpoint';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attemptsExecuted = attempt;
    try {
      const result = await executePinnedRequest(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ExoNox-Webhook/1.0',
        },
        body: payload,
        timeoutMs: 5000,
        captureBodyMaxBytes: 4096,
      });
      lastStatus = result.statusCode;
      const safeBody = telegramToken
        ? (result.bodyText || '').replaceAll(telegramToken, '[redacted]')
        : (result.bodyText || '');
      const trimmedBody = safeBody.trim();

      if (result.statusCode >= 200 && result.statusCode < 300) {
        if (input.channelType === 'TELEGRAM') {
          if (trimmedBody) {
            try {
              const parsedTg = JSON.parse(trimmedBody) as { ok?: boolean; description?: string };
              if (parsedTg && parsedTg.ok === false) {
                lastError = parsedTg.description
                  ? `Telegram API error: ${parsedTg.description}`
                  : 'Telegram API rejected the message.';
                break;
              }
            } catch {
              lastError = `Telegram returned unexpected non-JSON response: ${trimmedBody.replace(/\s+/g, ' ').slice(0, 140)}`;
              break;
            }
          }
        } else if (input.channelType === 'SLACK') {
          if (trimmedBody && trimmedBody.toLowerCase() !== 'ok') {
            lastError = `Slack returned: ${trimmedBody.slice(0, 180)}`;
            break;
          }
        }
        return {
          deliveryStatus: 'SENT',
          httpStatus: result.statusCode,
          attempts: attempt,
          errorMessage: '',
        };
      }

      // Extract provider-specific error detail on non-2xx responses
      let detail = '';
      if (trimmedBody) {
        try {
          const parsedErr = JSON.parse(trimmedBody) as {
            description?: string;
            message?: string;
            error?: string;
          };
          if (typeof parsedErr.description === 'string' && parsedErr.description.trim()) {
            detail = parsedErr.description.trim();
          } else if (typeof parsedErr.message === 'string' && parsedErr.message.trim()) {
            detail = parsedErr.message.trim();
          } else if (typeof parsedErr.error === 'string' && parsedErr.error.trim()) {
            detail = parsedErr.error.trim();
          }
        } catch {
          detail = trimmedBody.replace(/\s+/g, ' ').slice(0, 180);
        }
      }

      lastError =
        result.statusCode >= 300 && result.statusCode < 400
          ? `${providerLabel} returned redirect HTTP ${result.statusCode}; redirects are blocked.`
          : detail
            ? `${providerLabel} returned HTTP ${result.statusCode}: ${detail}`
            : `${providerLabel} returned HTTP ${result.statusCode}.`;

      if (result.statusCode >= 300 && result.statusCode < 500 && result.statusCode !== 429) {
        break;
      }
    } catch (err) {
      const msg = classifyNetworkError(err).message;
      lastError = telegramToken ? msg.replaceAll(telegramToken, '[redacted]') : msg;
    }

    if (attempt < maxAttempts) {
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }

  return {
    deliveryStatus: 'FAILED',
    httpStatus: lastStatus,
    attempts: Math.max(1, attemptsExecuted),
    errorMessage: lastError.slice(0, 280),
  };
}

async function sendPushDispatch(input: z.infer<typeof pushSchema>): Promise<DispatchOutcome> {
  const token = input.expoPushToken.trim();
  if (!token || !isValidExpoPushToken(token)) {
    return { deliveryStatus: 'PREVIEW', httpStatus: 0, attempts: 1, errorMessage: '' };
  }

  let target: ResolvedTarget;
  try {
    target = await resolveAndValidateOutboundUrl('https://exp.host/--/api/v2/push/send');
  } catch (err) {
    return {
      deliveryStatus: 'FAILED',
      httpStatus: 0,
      attempts: 1,
      errorMessage: err instanceof Error ? err.message : 'Unable to reach Expo Push API.',
    };
  }

  const payload = JSON.stringify({
    to: token,
    sound: 'default',
    title: input.title,
    body: input.body,
    data: {
      incidentId: input.incidentId,
      monitorId: input.monitorId,
      deepLink: `/incidents/${input.incidentId}`,
    },
  });

  const maxAttempts = 3;
  let lastStatus = 0;
  let lastError = '';
  let attemptsExecuted = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attemptsExecuted = attempt;
    try {
      const result = await executePinnedRequest(target, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'ExoNox-Push/1.0',
        },
        body: payload,
        timeoutMs: 5000,
        captureBodyMaxBytes: 4096,
      });
      lastStatus = result.statusCode;
      if (result.statusCode >= 200 && result.statusCode < 300) {
        const trimmedBody = (result.bodyText || '').trim();
        if (trimmedBody) {
          try {
            const parsedPush = JSON.parse(trimmedBody) as {
              data?:
                | { status?: string; message?: string; details?: { error?: string } }
                | Array<{ status?: string; message?: string; details?: { error?: string } }>;
            };
            const ticket = Array.isArray(parsedPush.data) ? parsedPush.data[0] : parsedPush.data;
            if (ticket && ticket.status === 'error') {
              lastError =
                ticket.message ||
                ticket.details?.error ||
                'Expo Push API rejected the notification.';
              break;
            }
          } catch {
            // Ignore unparseable 2xx body from Expo push gateway
          }
        }
        return {
          deliveryStatus: 'SENT',
          httpStatus: result.statusCode,
          attempts: attempt,
          errorMessage: '',
        };
      }
      lastError = `Expo Push API returned HTTP ${result.statusCode}.`;
      if (result.statusCode >= 300 && result.statusCode < 500 && result.statusCode !== 429) {
        break;
      }
    } catch (err) {
      lastError = classifyNetworkError(err).message;
    }
    if (attempt < maxAttempts) {
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }

  return {
    deliveryStatus: 'FAILED',
    httpStatus: lastStatus,
    attempts: Math.max(1, attemptsExecuted),
    errorMessage: lastError.slice(0, 280),
  };
}

// ── In-Memory Server-Side Background Worker (runs even when browser tabs are closed) ──
interface WorkerMonitor {
  id: string;
  name: string;
  url: string;
  checkType: CheckType;
  method: 'GET' | 'POST' | 'HEAD';
  intervalSeconds: number;
  expectedStatus: number;
  expectedStatusMax?: number;
  timeoutMs: number;
  customHeaders: Record<string, string>;
  requestBody: string;
  expectedKeyword: string;
  expectedJsonPath: string;
  expectedJsonValue: string;
  failOnSlowLatency: boolean;
  latencyThresholdMs: number;
  heartbeatToken: string;
  heartbeatGraceSeconds: number;
  lastHeartbeatAt: number;
  failureThreshold: number;
  alertChannelIds: string[];
  isPaused: boolean;
  currentStatus: MonitorStatus;
  consecutiveFailures: number;
  lastCheckedAt: number;
  lastResponseMs: number;
  lastStatusCode: number;
  lastError: string;
  isPublic: boolean;
  openStartedAt: number;
}

interface WorkerChannel {
  id: string;
  name: string;
  channelType: ChannelType;
  webhookUrl: string;
  isEnabled: boolean;
}

interface WorkerMaintenance {
  id: string;
  monitorIds: string[];
  startsAt: number;
  endsAt: number;
  recurrence: MaintenanceRecurrence;
}

interface WorkerApiKey {
  id: string;
  label: string;
  prefix: string;
  keyHash: string;
  lastUsedAt: number;
}

interface WorkerIncidentSummary {
  id: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  rootCauseCode: string;
  rootCauseMessage: string;
  startedAt: number;
  acknowledgedAt: number;
  resolvedAt: number;
  durationSeconds: number;
}

interface WorkerUserState {
  expoPushToken: string;
  statusTitle: string;
  statusSlug: string;
  alertPolicy?: AlertPolicy;
  monitors: Map<string, WorkerMonitor>;
  channels: WorkerChannel[];
  maintenanceWindows: WorkerMaintenance[];
  apiKeys: WorkerApiKey[];
  apiKeyUsageUpdates: Map<string, number>;
  incidents: WorkerIncidentSummary[];
  escalatedIncidentIds: Set<string>;
  events: WorkerEvent[];
  lastTickAt: number;
}

const MAX_WORKER_USERS = 500;
const MAX_CONCURRENT_WORKER_PROBES = 5;
const WORKER_SNAPSHOT_PATH = process.env.WORKER_DATA_PATH
  ? path.resolve(process.env.WORKER_DATA_PATH)
  : path.resolve(process.cwd(), '.pulsewatch-worker.json');
const workerUsers = new Map<string, WorkerUserState>();
const inFlightMonitors = new Set<string>();
let persistTimer: NodeJS.Timeout | null = null;

const WORKER_ENCRYPTION_KEY = (process.env.WORKER_ENCRYPTION_KEY ?? '').trim();

function flushWorkerSnapshot() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    const parentDir = path.dirname(WORKER_SNAPSHOT_PATH);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    const serialized = Array.from(workerUsers.entries()).map(([uid, state]) => ({
      uid,
      expoPushToken: state.expoPushToken,
      statusTitle: state.statusTitle,
      statusSlug: state.statusSlug,
      alertPolicy: state.alertPolicy,
      monitors: Array.from(state.monitors.values()),
      channels: state.channels,
      maintenanceWindows: state.maintenanceWindows,
      apiKeys: state.apiKeys,
      incidents: state.incidents,
      escalatedIncidentIds: Array.from(state.escalatedIncidentIds).slice(-300),
      lastTickAt: state.lastTickAt,
    }));
    const plaintext = JSON.stringify({ users: serialized });
    const payload = WORKER_ENCRYPTION_KEY.length >= 16
      ? encryptSnapshot(plaintext, WORKER_ENCRYPTION_KEY)
      : plaintext;
    const tmpPath = `${WORKER_SNAPSHOT_PATH}.tmp`;
    fs.writeFileSync(tmpPath, payload, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, WORKER_SNAPSHOT_PATH);
    try {
      fs.chmodSync(WORKER_SNAPSHOT_PATH, 0o600);
    } catch {
      // Best-effort permission tightening
    }
  } catch (err) {
    logSecurityEvent({
      level: 'error',
      event: 'snapshot.write_failed',
      reason: err instanceof Error ? err.message : 'Write error',
    });
  }
}

function scheduleWorkerPersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    flushWorkerSnapshot();
  }, 1500);
  if (typeof persistTimer.unref === 'function') persistTimer.unref();
}

function loadWorkerSnapshot() {
  try {
    if (!fs.existsSync(WORKER_SNAPSHOT_PATH)) return;
    try {
      fs.chmodSync(WORKER_SNAPSHOT_PATH, 0o600);
    } catch {
      // Best-effort permission tightening
    }
    const rawFile = fs.readFileSync(WORKER_SNAPSHOT_PATH, 'utf8');
    const decoded = decryptSnapshot(rawFile, WORKER_ENCRYPTION_KEY);
    if (!decoded.plaintext) {
      logSecurityEvent({
        level: 'error',
        event: 'snapshot.load_rejected',
        reason: decoded.error || 'Snapshot rejected',
      });
      return;
    }
    if (decoded.shouldMigrate) {
      logSecurityEvent({
        level: 'info',
        event: 'snapshot.encryption_migration_scheduled',
        reason: 'Legacy plaintext snapshot will be encrypted on next write',
      });
      scheduleWorkerPersist();
    }
    const raw = JSON.parse(decoded.plaintext) as {
      users?: Array<{
        uid: string;
        expoPushToken: string;
        statusTitle?: string;
        statusSlug?: string;
        alertPolicy?: AlertPolicy;
        monitors: WorkerMonitor[];
        channels: WorkerChannel[];
        maintenanceWindows: WorkerMaintenance[];
        apiKeys?: WorkerApiKey[];
        incidents?: WorkerIncidentSummary[];
        escalatedIncidentIds?: string[];
        lastTickAt: number;
      }>;
    };
    for (const u of raw.users ?? []) {
      if (!u.uid) continue;
      const monMap = new Map<string, WorkerMonitor>();
      for (const m of u.monitors ?? []) {
        if (m.id) monMap.set(m.id, m);
      }
      workerUsers.set(u.uid, {
        expoPushToken: u.expoPushToken ?? '',
        statusTitle: u.statusTitle ?? '',
        statusSlug: u.statusSlug ?? '',
        alertPolicy: u.alertPolicy,
        monitors: monMap,
        channels: u.channels ?? [],
        maintenanceWindows: u.maintenanceWindows ?? [],
        apiKeys: u.apiKeys ?? [],
        apiKeyUsageUpdates: new Map(),
        incidents: u.incidents ?? [],
        escalatedIncidentIds: new Set(u.escalatedIncidentIds ?? []),
        events: [],
        lastTickAt: u.lastTickAt ?? Date.now(),
      });
    }
  } catch {
    // Ignore corrupt snapshot file
  }
}

function isSuppressedByQuietHours(
  policy: AlertPolicy | undefined,
  eventType: AlertEventType,
  nowMs: number,
): boolean {
  if (!policy || !policy.quietHoursEnabled) return false;
  if (!isWithinQuietHours(policy, nowMs)) return false;
  if (policy.quietHoursAllowCritical && (eventType === 'OPENED' || eventType === 'ESCALATION')) {
    return false;
  }
  return true;
}

function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function timingSafeHexMatch(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

async function dispatchTransitionAlerts(params: {
  userState: WorkerUserState;
  mon: WorkerMonitor;
  alertEvent: AlertEventType;
  probe: ProbeResponse;
  durationSeconds: number;
  now: number;
  overrideChannels?: WorkerChannel[];
  titleOverride?: string;
  bodyOverride?: string;
}): Promise<WorkerEvent['deliveries']> {
  const { userState, mon, alertEvent, probe, durationSeconds, now } = params;
  const deliveries: WorkerEvent['deliveries'] = [];
  const title =
    params.titleOverride ??
    (alertEvent === 'OPENED'
      ? `DOWN: ${mon.name}`
      : alertEvent === 'ESCALATION'
        ? `ESCALATED: ${mon.name}`
        : `RESOLVED: ${mon.name}`);
  const body =
    params.bodyOverride ??
    (alertEvent === 'OPENED'
      ? `${probe.errorCode || 'Check failed'} — ${probe.errorMessage}`.slice(0, 280)
      : alertEvent === 'ESCALATION'
        ? `Unacknowledged outage after ${formatDuration(durationSeconds)}.`
        : `Service recovered after ${formatDuration(durationSeconds)}.`);

  if (isSuppressedByQuietHours(userState.alertPolicy, alertEvent, now)) {
    deliveries.push({
      channelType: 'PUSH',
      eventType: alertEvent,
      destination: 'Quiet Hours Policy',
      title: title.slice(0, 120),
      body: `${body} (Suppressed by quiet hours)`.slice(0, 300),
      deliveryStatus: 'PREVIEW',
      httpStatus: 0,
      attempts: 1,
      errorMessage: 'Suppressed during configured quiet hours window.',
    });
    return deliveries;
  }

  const pushRes = await sendPushDispatch({
    expoPushToken: userState.expoPushToken,
    title,
    body,
    incidentId: '',
    monitorId: mon.id,
  });
  deliveries.push({
    channelType: 'PUSH',
    eventType: alertEvent,
    destination: maskExpoPushToken(userState.expoPushToken),
    title: title.slice(0, 120),
    body: body.slice(0, 300),
    deliveryStatus: pushRes.deliveryStatus,
    httpStatus: pushRes.httpStatus,
    attempts: pushRes.attempts,
    errorMessage: pushRes.errorMessage,
  });

  const routedChannels = params.overrideChannels ?? selectAlertChannelsForMonitor(mon, userState.channels);
  for (const ch of routedChannels) {
    const whRes = await sendWebhookDispatch({
      channelType: ch.channelType,
      webhookUrl: ch.webhookUrl,
      eventType: alertEvent,
      monitorName: mon.name,
      monitorUrl: mon.url,
      rootCauseCode: probe.errorCode || (probe.statusCode ? `HTTP ${probe.statusCode}` : 'ERROR'),
      rootCauseMessage:
        probe.errorMessage || `Endpoint failed ${mon.failureThreshold ?? 2} consecutive health checks.`,
      durationSeconds,
    });
    deliveries.push({
      channelType: 'WEBHOOK',
      eventType: alertEvent,
      destination: ch.name.slice(0, 200),
      title: title.slice(0, 120),
      body: body.slice(0, 300),
      deliveryStatus: whRes.deliveryStatus === 'SENT' ? 'SENT' : 'FAILED',
      httpStatus: whRes.httpStatus,
      attempts: whRes.attempts,
      errorMessage: whRes.errorMessage,
      channelId: ch.id,
    });
  }
  return deliveries;
}

async function executeWorkerProbeForMonitor(
  uid: string,
  userState: WorkerUserState,
  mon: WorkerMonitor,
  now: number,
): Promise<void> {
  const flightKey = `${uid}:${mon.id}`;
  if (inFlightMonitors.has(flightKey)) return;
  inFlightMonitors.add(flightKey);
  try {
    const inMaintBefore = isMonitorInMaintenance(mon.id, userState.maintenanceWindows, now);
    let probe: ProbeResponse;

    if ((mon.checkType ?? 'HTTP') === 'HEARTBEAT') {
      const graceMs = Math.max(0, mon.heartbeatGraceSeconds ?? 60) * 1000;
      const expectedWindowMs = mon.intervalSeconds * 1000 + graceMs;
      const lastBeat = mon.lastHeartbeatAt ?? 0;
      const ageMs = lastBeat > 0 ? now - lastBeat : expectedWindowMs + 1;
      const overdue = lastBeat <= 0 || ageMs > expectedWindowMs;
      probe = overdue
        ? {
            statusCode: 0,
            responseTimeMs: 0,
            isUp: false,
            errorCode: lastBeat <= 0 ? 'HEARTBEAT_NEVER_RECEIVED' : 'HEARTBEAT_MISSED',
            errorMessage:
              lastBeat <= 0
                ? 'No heartbeat ping has been received yet.'
                : `Missed heartbeat check-in (${formatDuration(Math.round(ageMs / 1000))} since last ping).`,
            checkedAt: now,
          }
        : {
            statusCode: 200,
            responseTimeMs: 1,
            isUp: true,
            errorCode: '',
            errorMessage: '',
            checkedAt: now,
          };
    } else {
      probe = await performProbe({
        url: mon.url,
        checkType: mon.checkType ?? 'HTTP',
        method: mon.method,
        expectedStatus: mon.expectedStatus,
        expectedStatusMax: mon.expectedStatusMax,
        timeoutMs: mon.timeoutMs,
        customHeaders: mon.customHeaders,
        requestBody: mon.requestBody ?? '',
        expectedKeyword: mon.expectedKeyword,
        expectedJsonPath: mon.expectedJsonPath ?? '',
        expectedJsonValue: mon.expectedJsonValue ?? '',
        failOnSlowLatency: Boolean(mon.failOnSlowLatency),
        latencyThresholdMs: mon.latencyThresholdMs ?? 0,
      });
    }

    // Re-read live monitor state in case it was paused, deleted, or modified mid-probe
    const liveMon = userState.monitors.get(mon.id);
    if (
      !liveMon ||
      liveMon.isPaused ||
      liveMon.url !== mon.url ||
      (liveMon.checkType ?? 'HTTP') !== (mon.checkType ?? 'HTTP') ||
      liveMon.method !== mon.method ||
      liveMon.expectedStatus !== mon.expectedStatus ||
      (liveMon.expectedStatusMax ?? liveMon.expectedStatus) !== (mon.expectedStatusMax ?? mon.expectedStatus) ||
      (liveMon.requestBody ?? '') !== (mon.requestBody ?? '') ||
      liveMon.expectedKeyword !== mon.expectedKeyword ||
      (liveMon.expectedJsonPath ?? '') !== (mon.expectedJsonPath ?? '') ||
      (liveMon.expectedJsonValue ?? '') !== (mon.expectedJsonValue ?? '') ||
      Boolean(liveMon.failOnSlowLatency) !== Boolean(mon.failOnSlowLatency) ||
      (liveMon.latencyThresholdMs ?? 0) !== (mon.latencyThresholdMs ?? 0)
    ) {
      return;
    }

    // If a heartbeat ping arrived mid-evaluation, skip emitting a stale overdue failure
    if ((liveMon.checkType ?? 'HTTP') === 'HEARTBEAT' && (liveMon.lastHeartbeatAt ?? 0) > (mon.lastHeartbeatAt ?? 0)) {
      return;
    }

    const inMaint =
      inMaintBefore || isMonitorInMaintenance(liveMon.id, userState.maintenanceWindows, probe.checkedAt);
    probe.inMaintenance = inMaint;

    // Always advance lastCheckedAt so we never spin in a tight retry loop
    liveMon.lastCheckedAt = probe.checkedAt;
    liveMon.lastResponseMs = probe.responseTimeMs;
    liveMon.lastStatusCode = probe.statusCode;
    liveMon.lastError = probe.errorMessage;

    let nextStatus: MonitorStatus = liveMon.currentStatus;
    let nextFailures = liveMon.consecutiveFailures;
    let transitionType: WorkerEvent['transition'] = 'NONE';
    let deliveries: WorkerEvent['deliveries'] = [];

    if (!inMaint) {
      const evalResult = evaluateAntiFlapping({
        previousStatus: liveMon.currentStatus,
        previousConsecutiveFailures: liveMon.consecutiveFailures,
        isUp: probe.isUp,
        isPaused: false,
        failureThreshold: liveMon.failureThreshold ?? 2,
      });
      nextStatus = evalResult.nextStatus;
      nextFailures = evalResult.nextConsecutiveFailures;
      liveMon.currentStatus = nextStatus;
      liveMon.consecutiveFailures = nextFailures;

      let alertEvent: AlertEventType | null = null;
      let durationSeconds = 0;
      if (evalResult.shouldOpenIncident) {
        transitionType = 'INCIDENT_OPENED';
        alertEvent = 'OPENED';
        liveMon.openStartedAt = probe.checkedAt;
      } else if (evalResult.shouldResolveIncident) {
        transitionType = 'INCIDENT_RESOLVED';
        alertEvent = 'RESOLVED';
        durationSeconds = liveMon.openStartedAt
          ? Math.max(1, Math.round((probe.checkedAt - liveMon.openStartedAt) / 1000))
          : 0;
        liveMon.openStartedAt = 0;
      } else if (!probe.isUp && nextFailures === 1) {
        transitionType = 'STRIKE_1';
      }

      if (alertEvent) {
        deliveries = await dispatchTransitionAlerts({
          userState,
          mon: liveMon,
          alertEvent,
          probe,
          durationSeconds,
          now: probe.checkedAt,
        });
      }
    }

    userState.events.push({
      id: `wev_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      monitorId: liveMon.id,
      monitorName: liveMon.name,
      monitorUrl: liveMon.url,
      probe,
      nextStatus,
      nextConsecutiveFailures: nextFailures,
      transition: transitionType,
      deliveries,
    });
    if (userState.events.length > MAX_WORKER_EVENTS_PER_USER) {
      userState.events.splice(0, userState.events.length - MAX_WORKER_EVENTS_PER_USER);
    }
  } catch (err) {
    console.error('Background worker probe error:', err instanceof Error ? err.message : err);
  } finally {
    inFlightMonitors.delete(flightKey);
  }
}

async function runEscalationSweepForUser(userState: WorkerUserState, now: number): Promise<boolean> {
  const policy = userState.alertPolicy;
  if (!policy || !policy.escalationEnabled) return false;
  const delayMs = Math.max(1, policy.escalationDelayMinutes) * 60_000;
  let changed = false;

  for (const inc of userState.incidents) {
    if (inc.status !== 'OPEN') continue;
    if (userState.escalatedIncidentIds.has(inc.id)) continue;
    if (now - inc.startedAt < delayMs) continue;

    const mon = userState.monitors.get(inc.monitorId);
    if (!mon || mon.isPaused) continue;
    if (isMonitorInMaintenance(mon.id, userState.maintenanceWindows, now)) continue;

    userState.escalatedIncidentIds.add(inc.id);
    if (userState.escalatedIncidentIds.size > 300) {
      const oldest = userState.escalatedIncidentIds.values().next().value;
      if (oldest) userState.escalatedIncidentIds.delete(oldest);
    }
    changed = true;

    const escalationSet = new Set(policy.escalationChannelIds ?? []);
    const escalationChannels =
      escalationSet.size > 0
        ? userState.channels.filter((c) => c.isEnabled && escalationSet.has(c.id))
        : selectAlertChannelsForMonitor(mon, userState.channels);
    const durationSeconds = Math.max(1, Math.round((now - inc.startedAt) / 1000));
    const syntheticProbe: ProbeResponse = {
      statusCode: mon.lastStatusCode ?? 0,
      responseTimeMs: mon.lastResponseMs ?? 0,
      isUp: false,
      errorCode: inc.rootCauseCode || 'UNACKNOWLEDGED_OUTAGE',
      errorMessage: inc.rootCauseMessage || 'Incident remained open past escalation delay.',
      checkedAt: now,
    };

    const deliveries = await dispatchTransitionAlerts({
      userState,
      mon,
      alertEvent: 'ESCALATION',
      probe: syntheticProbe,
      durationSeconds,
      now,
      overrideChannels: escalationChannels,
    });

    userState.events.push({
      id: `wev_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      monitorId: mon.id,
      monitorName: mon.name,
      monitorUrl: mon.url,
      probe: syntheticProbe,
      nextStatus: mon.currentStatus,
      nextConsecutiveFailures: mon.consecutiveFailures,
      transition: 'ESCALATION',
      incidentId: inc.id,
      deliveries,
    });
    if (userState.events.length > MAX_WORKER_EVENTS_PER_USER) {
      userState.events.splice(0, userState.events.length - MAX_WORKER_EVENTS_PER_USER);
    }
  }
  return changed;
}

let workerTickRunning = false;

async function runBackgroundWorkerTick(): Promise<void> {
  if (workerTickRunning) return;
  workerTickRunning = true;
  try {
    const now = Date.now();
    const tasks: { uid: string; userState: WorkerUserState; mon: WorkerMonitor }[] = [];
    let escalatedAny = false;

    for (const [uid, userState] of workerUsers.entries()) {
      userState.lastTickAt = now;
      for (const mon of userState.monitors.values()) {
        if (mon.isPaused) continue;
        if ((mon.checkType ?? 'HTTP') === 'HEARTBEAT') {
          const graceMs = Math.max(0, mon.heartbeatGraceSeconds ?? 60) * 1000;
          const windowMs = mon.intervalSeconds * 1000 + graceMs;
          const lastBeat = mon.lastHeartbeatAt ?? 0;
          // Evaluate heartbeat every interval once initialized, or if overdue
          if (mon.lastCheckedAt > 0 && now < mon.lastCheckedAt + Math.min(30_000, mon.intervalSeconds * 1000)) {
            continue;
          }
          if (lastBeat <= 0 && mon.lastCheckedAt <= 0) continue;
          if (lastBeat > 0 && now <= lastBeat + windowMs && mon.currentStatus === 'UP') continue;
        } else {
          if (mon.lastCheckedAt <= 0) continue;
          if (now < mon.lastCheckedAt + mon.intervalSeconds * 1000) continue;
        }
        if (inFlightMonitors.has(`${uid}:${mon.id}`)) continue;
        tasks.push({ uid, userState, mon: { ...mon } });
      }
      if (await runEscalationSweepForUser(userState, now)) {
        escalatedAny = true;
      }
    }

    for (let i = 0; i < tasks.length; i += MAX_CONCURRENT_WORKER_PROBES) {
      const batch = tasks.slice(i, i + MAX_CONCURRENT_WORKER_PROBES);
      await Promise.all(
        batch.map((t) => executeWorkerProbeForMonitor(t.uid, t.userState, t.mon, now)),
      );
    }
    if (tasks.length > 0 || escalatedAny) {
      scheduleWorkerPersist();
    }
  } finally {
    workerTickRunning = false;
  }
}

function normalizePublicOrigin(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function resolvePublicBaseUrl(req?: Request): string {
  const configured =
    normalizePublicOrigin(process.env.PUBLIC_SITE_URL) ||
    normalizePublicOrigin(process.env.APP_URL);
  if (configured) return configured;
  if (!req) return '';
  const protoHeader = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim()
    : req.protocol;
  const hostHeader = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : req.get('host') || '';
  if (!hostHeader || !/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(hostHeader)) return '';
  const safeProto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : 'https';
  return `${safeProto}://${hostHeader}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectCanonicalAndSocialMeta(html: string, baseUrl: string, requestPath: string): string {
  if (!baseUrl) return html;
  const safePath = `/${requestPath.replace(/^\/+/, '')}`;
  const canonicalUrl = `${baseUrl}${safePath === '/' ? '/' : safePath.replace(/\/+$/, '')}`;
  const bannerUrl = `${baseUrl}/brand/pulsewatch-repo-banner.jpg`;

  let updated = html
    .replace(
      /(<meta\s+property="og:image"\s+content=")[^"]*(")/i,
      `$1${escapeHtmlAttr(bannerUrl)}$2`,
    )
    .replace(
      /(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i,
      `$1${escapeHtmlAttr(bannerUrl)}$2`,
    );

  const injection = [
    `    <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `    <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
  ].join('\n');

  if (!/rel="canonical"/i.test(updated)) {
    updated = updated.replace('</head>', `${injection}\n  </head>`);
  }
  return updated;
}

const PUBLIC_SITEMAP_ROUTES = [
  '/',
  '/showcase',
  '/pricing',
  '/docs',
  '/contact',
  '/security',
  '/privacy',
  '/terms',
];

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const isProduction = process.env.NODE_ENV === 'production';
  const cspHeader = buildCspHeader(isProduction);
  const configuredAllowedOrigins = [
    normalizePublicOrigin(process.env.PUBLIC_SITE_URL),
    normalizePublicOrigin(process.env.APP_URL),
  ].filter(Boolean);

  if (isProduction && WORKER_ENCRYPTION_KEY.length < 16) {
    logSecurityEvent({
      level: 'warn',
      event: 'snapshot.encryption_disabled',
      reason: 'Set WORKER_ENCRYPTION_KEY (16+ chars) to encrypt worker snapshots at rest',
    });
  }

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', cspHeader);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

    const isEmbedPublicApi =
      req.path === '/api/badge' || req.path.startsWith('/api/status-feed/');
    res.setHeader('Cross-Origin-Resource-Policy', isEmbedPublicApi ? 'cross-origin' : 'same-origin');

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (isProduction && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (
      req.path.startsWith('/api/v1/') ||
      req.path.startsWith('/api/scheduler/') ||
      req.path === '/api/probe' ||
      req.path === '/api/webhook' ||
      req.path === '/api/push'
    ) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.use(express.json({ limit: '128kb' }));

  const enforceOriginAndJson = (options?: { requireBody?: boolean }) => {
    const requireBody = options?.requireBody ?? true;
    return (req: Request, res: Response, next: NextFunction): void => {
      const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : undefined;
      const requestHost = forwardedHost || req.get('host');
      const originCheck = isAllowedBrowserOrigin({
        origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        referer: typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
        requestHost,
        configuredOrigins: configuredAllowedOrigins,
        allowDevAndPreviewHosts: !isProduction || Boolean(requestHost?.endsWith('.run.app')),
      });
      if (!originCheck.allowed) {
        logSecurityEvent({
          level: 'warn',
          event: 'request.origin_blocked',
          route: req.path,
          method: req.method,
          status: 403,
          ip: getClientIp(req),
          reason: `Disallowed origin ${originCheck.sourceOrigin}`,
        });
        res.status(403).json({ error: 'Forbidden: Cross-origin request blocked.', code: 'ORIGIN_BLOCKED' });
        return;
      }

      const contentLength = Number(req.headers['content-length'] ?? '0');
      const hasBody = (Number.isFinite(contentLength) && contentLength > 0) || Boolean(req.headers['transfer-encoding']);
      if ((requireBody || hasBody) && !isJsonContentType(req.headers['content-type'])) {
        logSecurityEvent({
          level: 'warn',
          event: 'request.invalid_content_type',
          route: req.path,
          method: req.method,
          status: 415,
          ip: getClientIp(req),
          reason: 'Expected application/json content type',
        });
        res.status(415).json({ error: 'Unsupported Media Type: Expected application/json.', code: 'UNSUPPORTED_MEDIA_TYPE' });
        return;
      }
      next();
    };
  };

  const probeRateLimiter = createRateLimiter('probe', 60, 60_000);
  const webhookRateLimiter = createRateLimiter('webhook', 20, 60_000);
  const pushRateLimiter = createRateLimiter('push', 20, 60_000);
  const schedulerRateLimiter = createRateLimiter('scheduler', 40, 60_000);
  const badgeRateLimiter = createRateLimiter('badge', 120, 60_000);
  const publicFeedRateLimiter = createRateLimiter('public-feed', 60, 60_000);

  // Restore previously synced background worker schedules from local snapshot
  loadWorkerSnapshot();

  // Start server-side background probe engine
  const workerTimer = setInterval(() => {
    void runBackgroundWorkerTick();
  }, WORKER_TICK_MS);
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }

  // Lightweight self health & readiness endpoint
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      service: 'exonox',
      env: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: Date.now(),
    });
  });

  // Dynamic robots.txt and sitemap.xml respecting PUBLIC_SITE_URL / APP_URL
  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /login',
      'Disallow: /signup',
      'Disallow: /reset-password',
    ];
    if (baseUrl) {
      lines.push(`Sitemap: ${baseUrl}/sitemap.xml`);
    }
    res.type('text/plain').send(`${lines.join('\n')}\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const urls = PUBLIC_SITEMAP_ROUTES.map((route) => {
      const loc = baseUrl ? `${baseUrl}${route}` : route;
      return `  <url><loc>${escapeHtmlText(loc)}</loc><changefreq>weekly</changefreq></url>`;
    }).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(xml);
  });

  // Dynamic embeddable SVG status badge (escaped, cached 30s, supports live public slug & monitor lookup)
  interface BadgeLookupResult {
    status: string;
    label?: string;
    uptime24h?: number;
    uptime7d?: number;
    uptime30d?: number;
  }
  const badgeCache = new Map<string, { expiresAt: number; data: BadgeLookupResult }>();
  const BADGE_CACHE_TTL_MS = 30_000;
  const BADGE_SLUG_RE = /^[a-z0-9-]{3,48}$/;
  const BADGE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

  function readFirestoreNumber(field: unknown): number | undefined {
    if (!field || typeof field !== 'object') return undefined;
    const rec = field as { doubleValue?: number; integerValue?: string };
    if (typeof rec.doubleValue === 'number' && Number.isFinite(rec.doubleValue)) return rec.doubleValue;
    if (typeof rec.integerValue === 'string') {
      const n = Number(rec.integerValue);
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  }

  function readFirestoreString(field: unknown): string | undefined {
    if (!field || typeof field !== 'object') return undefined;
    const rec = field as { stringValue?: string };
    return typeof rec.stringValue === 'string' ? rec.stringValue : undefined;
  }

  async function lookupLivePublicBadge(
    slug: string,
    monitorId: string,
    includeUptimeAvg: boolean,
  ): Promise<BadgeLookupResult | null> {
    const cacheKey = `${slug}|${monitorId}|${includeUptimeAvg ? 'u' : 's'}`;
    const now = Date.now();
    const cached = badgeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const setBadgeCache = (key: string, data: BadgeLookupResult) => {
      if (badgeCache.size >= 500) {
        for (const [k, entry] of badgeCache.entries()) {
          if (entry.expiresAt <= now) badgeCache.delete(k);
        }
        if (badgeCache.size >= 500) badgeCache.clear();
      }
      badgeCache.set(key, { expiresAt: now + BADGE_CACHE_TTL_MS, data });
    };

    if (slug === 'demo') {
      const demo = buildDemoStatusPageData();
      let result: BadgeLookupResult | null = null;
      if (monitorId) {
        const mon = demo.monitors.find((m) => m.id === monitorId);
        if (mon) {
          result = {
            status: mon.status,
            label: mon.name,
            uptime24h: mon.uptime24h,
            uptime7d: mon.uptime7d,
            uptime30d: mon.uptime30d,
          };
        }
      } else {
        const avg = (fn: (m: (typeof demo.monitors)[number]) => number) =>
          demo.monitors.length ? demo.monitors.reduce((sum, m) => sum + fn(m), 0) / demo.monitors.length : undefined;
        result = {
          status: demo.page?.overallStatus ?? 'OPERATIONAL',
          label: demo.page?.title,
          uptime24h: includeUptimeAvg ? avg((m) => m.uptime24h) : undefined,
          uptime7d: includeUptimeAvg ? avg((m) => m.uptime7d) : undefined,
          uptime30d: includeUptimeAvg ? avg((m) => m.uptime30d) : undefined,
        };
      }
      if (result) {
        setBadgeCache(cacheKey, result);
      }
      return result;
    }

    const baseRest = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/publicStatusPages/${encodeURIComponent(slug)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      if (monitorId) {
        const resp = await fetch(`${baseRest}/monitors/${encodeURIComponent(monitorId)}`, {
          signal: controller.signal,
        });
        if (!resp.ok) return null;
        const json = (await resp.json()) as { fields?: Record<string, unknown> };
        const fields = json.fields ?? {};
        const status = readFirestoreString(fields.status);
        if (!status) return null;
        const data: BadgeLookupResult = {
          status,
          label: readFirestoreString(fields.name),
          uptime24h: readFirestoreNumber(fields.uptime24h),
          uptime7d: readFirestoreNumber(fields.uptime7d),
          uptime30d: readFirestoreNumber(fields.uptime30d),
        };
        setBadgeCache(cacheKey, data);
        return data;
      }

      const pageResp = await fetch(baseRest, { signal: controller.signal });
      if (!pageResp.ok) return null;
      const pageJson = (await pageResp.json()) as { fields?: Record<string, unknown> };
      const pFields = pageJson.fields ?? {};
      const status = readFirestoreString(pFields.overallStatus);
      if (!status) return null;
      const data: BadgeLookupResult = {
        status,
        label: readFirestoreString(pFields.title),
      };

      if (includeUptimeAvg) {
        const monResp = await fetch(`${baseRest}/monitors?pageSize=50`, { signal: controller.signal });
        if (monResp.ok) {
          const monJson = (await monResp.json()) as { documents?: Array<{ fields?: Record<string, unknown> }> };
          const docs = monJson.documents ?? [];
          const avgField = (key: string): number | undefined => {
            const vals = docs
              .map((docItem) => readFirestoreNumber(docItem.fields?.[key]))
              .filter((v): v is number => v !== undefined);
            if (vals.length === 0) return undefined;
            return vals.reduce((a, b) => a + b, 0) / vals.length;
          };
          data.uptime24h = avgField('uptime24h');
          data.uptime7d = avgField('uptime7d');
          data.uptime30d = avgField('uptime30d');
        }
      }

      setBadgeCache(cacheKey, data);
      return data;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  app.get('/api/badge', badgeRateLimiter, async (req, res) => {
    const slug = typeof req.query.slug === 'string' && BADGE_SLUG_RE.test(req.query.slug.trim()) ? req.query.slug.trim() : '';
    const monitorId = typeof req.query.monitor === 'string' && BADGE_ID_RE.test(req.query.monitor.trim()) ? req.query.monitor.trim() : '';
    const style = normalizeBadgeStyle(typeof req.query.style === 'string' ? req.query.style : undefined);
    const theme = normalizeBadgeTheme(typeof req.query.theme === 'string' ? req.query.theme : undefined);
    const metric = normalizeBadgeMetric(typeof req.query.metric === 'string' ? req.query.metric : undefined);
    const customColor = normalizeHexColor(typeof req.query.color === 'string' ? req.query.color : undefined);
    const showDot = req.query.dot === '1' || req.query.dot === 'true';

    const hasExplicitStatus = typeof req.query.status === 'string' && req.query.status.trim().length > 0;
    let status = hasExplicitStatus ? String(req.query.status).trim() : 'operational';
    let labelOverride = typeof req.query.label === 'string' ? req.query.label : '';
    let uptimePercent: number | null = null;

    if (typeof req.query.uptime === 'string') {
      const parsedUptime = Number(req.query.uptime);
      if (Number.isFinite(parsedUptime)) {
        uptimePercent = Math.max(0, Math.min(100, parsedUptime));
      }
    }

    if (slug) {
      const live = await lookupLivePublicBadge(slug, monitorId, metric !== 'status');
      if (live) {
        status = live.status;
        if (!labelOverride && live.label) labelOverride = live.label;
        if (metric === 'uptime24h' && live.uptime24h !== undefined) uptimePercent = live.uptime24h;
        if (metric === 'uptime7d' && live.uptime7d !== undefined) uptimePercent = live.uptime7d;
        if ((metric === 'uptime30d' || metric === 'both') && live.uptime30d !== undefined) uptimePercent = live.uptime30d;
      } else if (!hasExplicitStatus) {
        status = 'unknown';
      }
    }

    const svg = renderStatusBadgeSvg({
      label: sanitizeBadgeLabel(labelOverride || 'ExoNox'),
      status,
      uptimePercent,
      metric,
      style,
      theme,
      customColor,
      showDot,
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', slug ? 'public, max-age=30, s-maxage=30' : 'no-cache, max-age=60');
    res.send(svg);
  });

  // Real JSON & RSS feeds for the public demo status page
  app.get('/api/status-feed/demo.json', publicFeedRateLimiter, (_req, res) => {
    const demo = buildDemoStatusPageData();
    res.json({
      page: demo.page,
      monitors: demo.monitors.map((m) => ({
        id: m.id,
        name: m.name,
        componentGroup: m.componentGroup ?? '',
        status: m.status,
        uptime24h: m.uptime24h,
        uptime7d: m.uptime7d,
        uptime30d: m.uptime30d,
        p50Ms: m.p50Ms,
        p95Ms: m.p95Ms,
        p99Ms: m.p99Ms,
      })),
      incidents: demo.incidents,
      maintenances: demo.maintenances,
    });
  });

  app.get('/api/status-feed/demo.xml', publicFeedRateLimiter, (req, res) => {
    const demo = buildDemoStatusPageData();
    const baseOrigin = resolvePublicBaseUrl(req) || `http://localhost:${PORT}`;
    const xml = buildRssFeedXml({
      title: demo.page?.title ?? 'ExoNox Demo Status',
      link: `${baseOrigin}/status/demo`,
      description: 'Live incident history feed for the ExoNox demo status page.',
      incidents: demo.incidents,
    });
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.send(xml);
  });

  // Real DNS-pinned HTTP(S) probe route with TLS cert inspection & optional body keyword assertion
  app.post('/api/probe', probeRateLimiter, enforceOriginAndJson(), requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = probeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid probe configuration.', code: 'INVALID_INPUT' });
      return;
    }
    const result = await performProbe(parsed.data);
    if (result.errorCode === 'BLOCKED_URL') {
      logSecurityEvent({
        level: 'warn',
        event: 'outbound.probe_blocked',
        route: req.path,
        method: req.method,
        status: 200,
        ip: getClientIp(req),
        reason: result.errorMessage,
      });
    }
    res.json(result);
  });

  // Real Slack/Discord/Telegram/Generic webhook dispatcher
  app.post('/api/webhook', webhookRateLimiter, enforceOriginAndJson(), requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook dispatch payload.', code: 'INVALID_INPUT' });
      return;
    }
    const result = await sendWebhookDispatch(parsed.data);
    if (result.deliveryStatus === 'FAILED' && /blocked|private|internal|localhost/i.test(result.errorMessage)) {
      logSecurityEvent({
        level: 'warn',
        event: 'outbound.webhook_blocked',
        route: req.path,
        method: req.method,
        status: 200,
        ip: getClientIp(req),
        reason: result.errorMessage,
      });
    }
    res.json({
      deliveryStatus: result.deliveryStatus === 'SENT' ? 'SENT' : 'FAILED',
      httpStatus: result.httpStatus,
      attempts: result.attempts,
      errorMessage: result.errorMessage,
    });
  });

  // Expo Push API forwarder
  app.post('/api/push', pushRateLimiter, enforceOriginAndJson(), requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = pushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid push notification payload.', code: 'INVALID_INPUT' });
      return;
    }
    const result = await sendPushDispatch(parsed.data);
    res.json(result);
  });

  // Live Heartbeat / Cron-Job Check-in Endpoint (unauthenticated, token-verified, rate-limited)
  const heartbeatRateLimiter = createRateLimiter('heartbeat', 120, 60_000);
  app.all('/api/heartbeat/:token', heartbeatRateLimiter, async (req: Request, res: Response) => {
    if (!checkAuthCooldown(req, res)) return;
    const rawToken = String(req.params.token ?? '').trim();
    if (!/^[a-zA-Z0-9_-]{12,64}$/.test(rawToken)) {
      authAbuseTracker.recordFailure(getClientIp(req));
      res.status(404).json({ error: 'Heartbeat token not found.', code: 'NOT_FOUND' });
      return;
    }

    let matchedUser: WorkerUserState | null = null;
    let matchedMon: WorkerMonitor | null = null;
    for (const userState of workerUsers.values()) {
      for (const mon of userState.monitors.values()) {
        if ((mon.checkType ?? 'HTTP') !== 'HEARTBEAT' || !mon.heartbeatToken) continue;
        if (timingSafeHexMatch(mon.heartbeatToken, rawToken)) {
          matchedUser = userState;
          matchedMon = mon;
          break;
        }
      }
      if (matchedMon) break;
    }

    if (!matchedUser || !matchedMon) {
      const ip = getClientIp(req);
      const tracked = authAbuseTracker.recordFailure(ip);
      logSecurityEvent({
        level: 'warn',
        event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'heartbeat.unknown_token',
        route: '/api/heartbeat/:token',
        method: req.method,
        status: 404,
        ip,
        reason: 'Heartbeat token not found',
      });
      res.status(404).json({ error: 'Heartbeat token not found.', code: 'NOT_FOUND' });
      return;
    }

    authAbuseTracker.recordSuccess(getClientIp(req));
    const now = Date.now();
    const wasDown = matchedMon.currentStatus === 'DOWN';
    const durationSeconds =
      wasDown && matchedMon.openStartedAt
        ? Math.max(1, Math.round((now - matchedMon.openStartedAt) / 1000))
        : 0;

    matchedMon.lastHeartbeatAt = now;
    matchedMon.lastCheckedAt = now;
    matchedMon.lastResponseMs = 1;
    matchedMon.lastStatusCode = 200;
    matchedMon.lastError = '';
    matchedMon.consecutiveFailures = 0;
    if (!matchedMon.isPaused) {
      matchedMon.currentStatus = 'UP';
    }
    if (wasDown) matchedMon.openStartedAt = 0;

    const syntheticProbe: ProbeResponse = {
      statusCode: 200,
      responseTimeMs: 1,
      isUp: true,
      errorCode: '',
      errorMessage: '',
      checkedAt: now,
    };

    let deliveries: WorkerEvent['deliveries'] = [];
    if (wasDown && !matchedMon.isPaused) {
      deliveries = await dispatchTransitionAlerts({
        userState: matchedUser,
        mon: matchedMon,
        alertEvent: 'RESOLVED',
        probe: syntheticProbe,
        durationSeconds,
        now,
      });
    }

    matchedUser.events.push({
      id: `wev_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      monitorId: matchedMon.id,
      monitorName: matchedMon.name,
      monitorUrl: matchedMon.url,
      probe: syntheticProbe,
      nextStatus: matchedMon.currentStatus,
      nextConsecutiveFailures: 0,
      transition: wasDown ? 'INCIDENT_RESOLVED' : 'HEARTBEAT_PING',
      lastHeartbeatAt: now,
      deliveries,
    });
    if (matchedUser.events.length > MAX_WORKER_EVENTS_PER_USER) {
      matchedUser.events.splice(0, matchedUser.events.length - MAX_WORKER_EVENTS_PER_USER);
    }

    scheduleWorkerPersist();
    res.json({
      ok: true,
      monitor: { id: matchedMon.id, name: matchedMon.name, status: matchedMon.currentStatus },
      receivedAt: now,
    });
  });

  // External REST API v1 authenticated with SHA-256 hashed workspace API keys
  interface ApiKeyRequest extends Request {
    apiOwnerUid?: string;
    apiState?: WorkerUserState;
    apiKeyId?: string;
  }
  const apiV1RateLimiter = createRateLimiter('apiv1', 60, 60_000);
  const requireApiKey = (req: ApiKeyRequest, res: Response, next: NextFunction): void => {
    if (!checkAuthCooldown(req, res)) return;
    const ip = getClientIp(req);
    const authHeader = req.headers.authorization;
    const xApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : '';
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    const rawKey = (xApiKey || bearer).trim();
    if (!rawKey || !rawKey.startsWith('pw_live_') || rawKey.length < 20 || rawKey.length > 128) {
      const tracked = authAbuseTracker.recordFailure(ip);
      logSecurityEvent({
        level: 'warn',
        event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'api_key.missing_or_invalid_format',
        route: req.path,
        method: req.method,
        status: 401,
        ip,
        reason: 'Missing or malformed API key',
      });
      res.status(401).json({ error: 'Unauthorized: Valid API key required (Authorization: Bearer pw_live_... or X-API-Key).', code: 'UNAUTHORIZED' });
      return;
    }

    const candidateHash = sha256Hex(rawKey);
    let matchedUid: string | null = null;
    let matchedState: WorkerUserState | null = null;
    let matchedKey: WorkerApiKey | null = null;
    for (const [uid, state] of workerUsers.entries()) {
      for (const k of state.apiKeys) {
        if (timingSafeHexMatch(k.keyHash, candidateHash)) {
          matchedUid = uid;
          matchedState = state;
          matchedKey = k;
          break;
        }
      }
      if (matchedKey) break;
    }

    if (!matchedUid || !matchedState || !matchedKey) {
      const tracked = authAbuseTracker.recordFailure(ip);
      logSecurityEvent({
        level: 'warn',
        event: tracked.newlyBlocked ? 'auth.cooldown_triggered' : 'api_key.unrecognized',
        route: req.path,
        method: req.method,
        status: 401,
        ip,
        reason: 'API key not recognized or revoked',
      });
      res.status(401).json({ error: 'Unauthorized: API key not recognized or revoked.', code: 'UNAUTHORIZED' });
      return;
    }

    authAbuseTracker.recordSuccess(ip);
    const now = Date.now();
    matchedKey.lastUsedAt = now;
    matchedState.apiKeyUsageUpdates.set(matchedKey.id, now);
    scheduleWorkerPersist();

    req.apiOwnerUid = matchedUid;
    req.apiState = matchedState;
    req.apiKeyId = matchedKey.id;
    next();
  };

  function redactMonitorForApi(m: WorkerMonitor) {
    return {
      id: m.id,
      name: m.name,
      url: m.url,
      checkType: m.checkType ?? 'HTTP',
      method: m.method,
      intervalSeconds: m.intervalSeconds,
      expectedStatus: m.expectedStatus,
      expectedStatusMax: m.expectedStatusMax ?? m.expectedStatus,
      isPublic: m.isPublic,
      isPaused: m.isPaused,
      currentStatus: m.currentStatus,
      consecutiveFailures: m.consecutiveFailures,
      lastCheckedAt: m.lastCheckedAt,
      lastResponseMs: m.lastResponseMs ?? 0,
      lastStatusCode: m.lastStatusCode ?? 0,
      lastError: m.lastError ?? '',
      lastHeartbeatAt: m.lastHeartbeatAt ?? 0,
    };
  }

  app.get('/api/v1/status', apiV1RateLimiter, requireApiKey, (req: ApiKeyRequest, res: Response) => {
    const state = req.apiState!;
    const monitors = Array.from(state.monitors.values());
    const active = monitors.filter((m) => !m.isPaused);
    const downCount = active.filter((m) => m.currentStatus === 'DOWN').length;
    const overallStatus =
      active.length === 0
        ? 'OPERATIONAL'
        : downCount >= 2 || (downCount === 1 && active.length === 1)
          ? 'OUTAGE'
          : downCount === 1
            ? 'DEGRADED'
            : 'OPERATIONAL';
    res.json({
      title: state.statusTitle || 'ExoNox Workspace',
      slug: state.statusSlug || '',
      overallStatus,
      summary: {
        totalMonitors: monitors.length,
        up: monitors.filter((m) => m.currentStatus === 'UP').length,
        down: monitors.filter((m) => m.currentStatus === 'DOWN').length,
        paused: monitors.filter((m) => m.isPaused).length,
        openIncidents: state.incidents.filter((i) => i.status !== 'RESOLVED').length,
      },
      generatedAt: Date.now(),
    });
  });

  app.get('/api/v1/monitors', apiV1RateLimiter, requireApiKey, (req: ApiKeyRequest, res: Response) => {
    const state = req.apiState!;
    const monitors = Array.from(state.monitors.values()).map(redactMonitorForApi);
    res.json({ monitors, count: monitors.length });
  });

  app.get('/api/v1/monitors/:id', apiV1RateLimiter, requireApiKey, (req: ApiKeyRequest, res: Response) => {
    const state = req.apiState!;
    const mon = state.monitors.get(String(req.params.id ?? ''));
    if (!mon) {
      res.status(404).json({ error: 'Monitor not found.' });
      return;
    }
    res.json({ monitor: redactMonitorForApi(mon) });
  });

  app.get('/api/v1/incidents', apiV1RateLimiter, requireApiKey, (req: ApiKeyRequest, res: Response) => {
    const state = req.apiState!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
    const filtered = state.incidents.filter((i) =>
      statusFilter && ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(statusFilter)
        ? i.status === statusFilter
        : true,
    );
    res.json({ incidents: filtered, count: filtered.length });
  });

  // Register/refresh authenticated user's monitors, channels, alert policy, API keys, and incidents in the server worker
  app.post('/api/scheduler/sync', schedulerRateLimiter, enforceOriginAndJson(), requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const parsed = schedulerSyncSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid scheduler sync payload.' });
      return;
    }

    let state = workerUsers.get(uid);
    if (!state) {
      if (workerUsers.size >= MAX_WORKER_USERS) {
        let oldestKey: string | null = null;
        let oldestTick = Infinity;
        for (const [k, u] of workerUsers.entries()) {
          if (u.lastTickAt < oldestTick) {
            oldestTick = u.lastTickAt;
            oldestKey = k;
          }
        }
        if (oldestKey) workerUsers.delete(oldestKey);
      }
      state = {
        expoPushToken: parsed.data.expoPushToken,
        statusTitle: parsed.data.statusTitle,
        statusSlug: parsed.data.statusSlug,
        alertPolicy: parsed.data.alertPolicy,
        monitors: new Map(),
        channels: [],
        maintenanceWindows: [],
        apiKeys: [],
        apiKeyUsageUpdates: new Map(),
        incidents: [],
        escalatedIncidentIds: new Set(),
        events: [],
        lastTickAt: Date.now(),
      };
      workerUsers.set(uid, state);
    }

    state.expoPushToken = parsed.data.expoPushToken;
    state.statusTitle = parsed.data.statusTitle;
    state.statusSlug = parsed.data.statusSlug;
    state.alertPolicy = parsed.data.alertPolicy;
    state.channels = parsed.data.channels;
    state.maintenanceWindows = parsed.data.maintenanceWindows;
    state.incidents = parsed.data.incidents;

    // Preserve newer server-recorded lastUsedAt timestamps for API keys
    const prevKeyUsage = new Map(state.apiKeys.map((k) => [k.id, k.lastUsedAt]));
    state.apiKeys = parsed.data.apiKeys.map((k) => ({
      ...k,
      lastUsedAt: Math.max(k.lastUsedAt, prevKeyUsage.get(k.id) ?? 0),
    }));

    const claimedHeartbeatTokens = new Set<string>();
    for (const [otherUid, otherState] of workerUsers.entries()) {
      if (otherUid === uid) continue;
      for (const otherMon of otherState.monitors.values()) {
        if ((otherMon.checkType ?? 'HTTP') === 'HEARTBEAT' && otherMon.heartbeatToken) {
          claimedHeartbeatTokens.add(otherMon.heartbeatToken);
        }
      }
    }

    const nextIds = new Set<string>();
    for (const incoming of parsed.data.monitors) {
      nextIds.add(incoming.id);
      const prev = state.monitors.get(incoming.id);
      const safeHeartbeatToken =
        incoming.heartbeatToken && claimedHeartbeatTokens.has(incoming.heartbeatToken)
          ? ''
          : incoming.heartbeatToken;
      const targetChanged =
        Boolean(prev) &&
        (prev!.url !== incoming.url ||
          (prev!.checkType ?? 'HTTP') !== (incoming.checkType ?? 'HTTP') ||
          prev!.method !== incoming.method ||
          prev!.expectedStatus !== incoming.expectedStatus ||
          (prev!.expectedStatusMax ?? prev!.expectedStatus) !== (incoming.expectedStatusMax ?? incoming.expectedStatus) ||
          (prev!.requestBody ?? '') !== (incoming.requestBody ?? '') ||
          (prev!.expectedKeyword ?? '') !== (incoming.expectedKeyword ?? '') ||
          (prev!.expectedJsonPath ?? '') !== (incoming.expectedJsonPath ?? '') ||
          (prev!.expectedJsonValue ?? '') !== (incoming.expectedJsonValue ?? '') ||
          Boolean(prev!.failOnSlowLatency) !== Boolean(incoming.failOnSlowLatency) ||
          (prev!.latencyThresholdMs ?? 0) !== (incoming.latencyThresholdMs ?? 0));
      const serverIsNewer = !targetChanged && prev && prev.lastCheckedAt > incoming.lastCheckedAt;
      state.monitors.set(incoming.id, {
        ...incoming,
        heartbeatToken: safeHeartbeatToken,
        lastHeartbeatAt: Math.max(incoming.lastHeartbeatAt ?? 0, prev?.lastHeartbeatAt ?? 0),
        currentStatus: serverIsNewer ? prev.currentStatus : incoming.currentStatus,
        consecutiveFailures: serverIsNewer ? prev.consecutiveFailures : targetChanged ? 0 : incoming.consecutiveFailures,
        lastCheckedAt: serverIsNewer ? prev.lastCheckedAt : incoming.lastCheckedAt,
        lastResponseMs: serverIsNewer ? prev.lastResponseMs : incoming.lastResponseMs,
        lastStatusCode: serverIsNewer ? prev.lastStatusCode : incoming.lastStatusCode,
        lastError: serverIsNewer ? prev.lastError : incoming.lastError,
        openStartedAt: serverIsNewer
          ? prev.openStartedAt
          : !targetChanged && incoming.currentStatus === 'DOWN'
            ? prev?.openStartedAt || incoming.lastCheckedAt
            : 0,
      });
    }
    for (const existingId of state.monitors.keys()) {
      if (!nextIds.has(existingId)) {
        state.monitors.delete(existingId);
      }
    }

    scheduleWorkerPersist();
    res.json({
      activeMonitors: Array.from(state.monitors.values()).filter((m) => !m.isPaused && (m.lastCheckedAt > 0 || m.checkType === 'HEARTBEAT')).length,
      pendingEvents: state.events.length,
      lastTickAt: state.lastTickAt,
    });
  });

  // Drain queued background check events for reconciliation into Firestore
  app.get('/api/scheduler/results', schedulerRateLimiter, requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const state = workerUsers.get(uid);
    if (!state) {
      res.json({ events: [], apiKeyUsage: {}, activeMonitors: 0, lastTickAt: 0 });
      return;
    }
    const events = state.events.splice(0, state.events.length);
    const apiKeyUsage: Record<string, number> = {};
    for (const [kId, ts] of state.apiKeyUsageUpdates.entries()) {
      apiKeyUsage[kId] = ts;
    }
    state.apiKeyUsageUpdates.clear();
    res.json({
      events,
      apiKeyUsage,
      activeMonitors: Array.from(state.monitors.values()).filter((m) => !m.isPaused && (m.lastCheckedAt > 0 || m.checkType === 'HEARTBEAT')).length,
      lastTickAt: state.lastTickAt,
    });
  });

  // Lightweight worker status endpoint
  app.get('/api/scheduler/status', schedulerRateLimiter, requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const state = workerUsers.get(uid);
    res.json({
      enabled: Boolean(state),
      activeMonitors: state
        ? Array.from(state.monitors.values()).filter((m) => !m.isPaused && (m.lastCheckedAt > 0 || m.checkType === 'HEARTBEAT')).length
        : 0,
      pendingEvents: state ? state.events.length : 0,
      lastTickAt: state?.lastTickAt ?? 0,
    });
  });

  // Explicitly remove deleted monitors from server worker memory
  app.post('/api/scheduler/remove', schedulerRateLimiter, enforceOriginAndJson(), requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const parsed = schedulerRemoveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid remove payload.', code: 'INVALID_INPUT' });
      return;
    }
    const state = workerUsers.get(uid);
    if (state) {
      for (const id of parsed.data.monitorIds) {
        state.monitors.delete(id);
      }
      scheduleWorkerPersist();
    }
    res.json({ ok: true });
  });

  // Purge all worker state (monitors, channels, maintenance windows, push token, events) for the signed-in user
  app.post('/api/scheduler/clear', schedulerRateLimiter, enforceOriginAndJson({ requireBody: false }), requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    if (workerUsers.delete(uid)) {
      scheduleWorkerPersist();
    }
    res.json({ ok: true });
  });

  // Always return JSON 404 for unknown /api/* routes instead of serving SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // JSON parse / middleware error handler (never leaks stack traces in production)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    console.error('Unhandled request error:', err instanceof Error ? err.message : 'unknown error');
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'Internal server error.' });
    } else {
      res.status(500).send('Internal server error.');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8') : '';
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      if (!cachedIndexHtml) {
        res.status(404).send('Build output not found.');
        return;
      }
      const baseUrl = resolvePublicBaseUrl(req);
      const html = injectCanonicalAndSocialMeta(cachedIndexHtml, baseUrl, req.path);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(html);
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`ExoNox server running on http://${HOST}:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; flushing worker state and shutting down...`);
    clearInterval(workerTimer);
    flushWorkerSnapshot();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(0);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start ExoNox server:', err);
  process.exit(1);
});
