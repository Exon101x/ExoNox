import assert from 'node:assert/strict';
import {
  AuthAbuseTracker,
  buildCspHeader,
  decryptSnapshot,
  encryptSnapshot,
  formatSecurityEvent,
  isAllowedBrowserOrigin,
  isJsonContentType,
  redactSecurityText,
} from '../src/lib/server-security.ts';

// 1. AES-256-GCM snapshot encryption round-trip, tamper detection, wrong key, and legacy migration
const samplePayload = JSON.stringify({ users: [{ uid: 'u1', token: 'secret-token-value' }] });
const strongKey = 'test-encryption-key-with-plenty-of-length';
const encrypted = encryptSnapshot(samplePayload, strongKey);
const envelope = JSON.parse(encrypted) as Record<string, unknown>;
assert.equal(envelope.v, 1);
assert.equal(envelope.alg, 'aes-256-gcm');
assert.ok(!encrypted.includes('secret-token-value'));

const decrypted = decryptSnapshot(encrypted, strongKey);
assert.equal(decrypted.plaintext, samplePayload);
assert.equal(decrypted.wasEncrypted, true);
assert.equal(decrypted.shouldMigrate, false);

// Wrong key fails closed
const wrongKeyRes = decryptSnapshot(encrypted, 'different-encryption-key-value-1234');
assert.equal(wrongKeyRes.plaintext, null);
assert.equal(wrongKeyRes.wasEncrypted, true);
assert.ok(wrongKeyRes.error?.includes('failed'));

// Missing key on encrypted file fails closed
const missingKeyRes = decryptSnapshot(encrypted, '');
assert.equal(missingKeyRes.plaintext, null);
assert.equal(missingKeyRes.wasEncrypted, true);
assert.ok(missingKeyRes.error?.includes('not configured'));

// Tampered ciphertext fails authentication tag check
const tamperedEnv = { ...envelope, data: Buffer.from('tampered-bytes').toString('base64') };
const tamperedRes = decryptSnapshot(JSON.stringify(tamperedEnv), strongKey);
assert.equal(tamperedRes.plaintext, null);
assert.equal(tamperedRes.wasEncrypted, true);

// Legacy plaintext snapshot is readable and flagged for upgrade when key is set
const legacyWithKey = decryptSnapshot(samplePayload, strongKey);
assert.equal(legacyWithKey.plaintext, samplePayload);
assert.equal(legacyWithKey.wasEncrypted, false);
assert.equal(legacyWithKey.shouldMigrate, true);

const legacyWithoutKey = decryptSnapshot(samplePayload, '');
assert.equal(legacyWithoutKey.plaintext, samplePayload);
assert.equal(legacyWithoutKey.wasEncrypted, false);
assert.equal(legacyWithoutKey.shouldMigrate, false);

// Reject too-short encryption keys
assert.throws(() => encryptSnapshot(samplePayload, 'short'));

// 2. Preview-safe CSP header checks
function cspTokens(header: string, directive: string): string[] {
  for (const part of header.split(';')) {
    const tokens = part.trim().split(/\s+/);
    if (tokens[0] === directive) return tokens.slice(1);
  }
  return [];
}

const prodCsp = buildCspHeader(true);
assert.deepEqual(cspTokens(prodCsp, 'object-src'), ["'none'"]);
assert.deepEqual(cspTokens(prodCsp, 'base-uri'), ["'self'"]);
assert.deepEqual(cspTokens(prodCsp, 'form-action'), ["'self'"]);
function cspAllows(header: string, directive: string, source: string): boolean {
  return cspTokens(header, directive).some((token) => token === source);
}

assert.ok(cspAllows(prodCsp, 'connect-src', 'https://*.googleapis.com'));
assert.ok(cspAllows(prodCsp, 'connect-src', 'wss://*.googleapis.com'));
assert.ok(cspAllows(prodCsp, 'script-src', 'https://www.gstatic.com'));
assert.deepEqual(cspTokens(prodCsp, 'worker-src'), ["'self'", 'blob:']);
assert.ok(cspAllows(prodCsp, 'frame-src', 'https://accounts.google.com'));
assert.equal(cspTokens(prodCsp, 'frame-ancestors').length, 0);
assert.equal(cspTokens(prodCsp, 'script-src').includes("'unsafe-eval'"), false);

const devCsp = buildCspHeader(false);
assert.ok(cspTokens(devCsp, 'script-src').includes("'unsafe-eval'"));
assert.ok(cspTokens(devCsp, 'connect-src').includes('ws:'));
assert.deepEqual(cspTokens(devCsp, 'worker-src'), ["'self'", 'blob:']);

// 3. Browser Origin / Referer verification
assert.equal(
  isAllowedBrowserOrigin({
    configuredOrigins: ['https://status.example.com'],
    requestHost: 'status.example.com',
    allowDevAndPreviewHosts: false,
  }).allowed,
  true,
);
assert.equal(
  isAllowedBrowserOrigin({
    origin: 'https://status.example.com',
    configuredOrigins: ['https://status.example.com'],
    requestHost: 'api.example.com',
    allowDevAndPreviewHosts: false,
  }).allowed,
  true,
);
assert.equal(
  isAllowedBrowserOrigin({
    origin: 'https://evil.example',
    configuredOrigins: ['https://status.example.com'],
    requestHost: 'status.example.com',
    allowDevAndPreviewHosts: false,
  }).allowed,
  false,
);
assert.equal(
  isAllowedBrowserOrigin({
    origin: 'https://evil.example',
    configuredOrigins: [],
    requestHost: 'my-preview.run.app',
    allowDevAndPreviewHosts: true,
  }).allowed,
  false,
);
assert.equal(
  isAllowedBrowserOrigin({
    origin: 'https://ais-dev-abc.run.app',
    configuredOrigins: [],
    requestHost: 'ais-dev-abc.run.app',
    allowDevAndPreviewHosts: true,
  }).allowed,
  true,
);
assert.equal(
  isAllowedBrowserOrigin({
    origin: 'javascript:alert(1)',
    configuredOrigins: [],
    requestHost: 'localhost:3000',
    allowDevAndPreviewHosts: true,
  }).allowed,
  false,
);

// 4. JSON Content-Type guard
assert.equal(isJsonContentType('application/json'), true);
assert.equal(isJsonContentType('application/json; charset=utf-8'), true);
assert.equal(isJsonContentType('application/problem+json'), true);
assert.equal(isJsonContentType('text/plain'), false);
assert.equal(isJsonContentType('application/x-www-form-urlencoded'), false);
assert.equal(isJsonContentType(undefined), false);

// 5. Structured security event redaction
const redacted = redactSecurityText(
  'Failed Bearer eyJhbGciOi.aaa.bbb key pw_live_1234567890 hb_abcdef123456 user@example.com https://hooks.slack.com/services/T1/B1/SECRET ExponentPushToken[abc123] https://api.telegram.org/bot12345:SECRET/sendMessage',
  500,
);
assert.ok(!redacted.includes('eyJhbGciOi'));
assert.ok(!redacted.includes('pw_live_1234567890'));
assert.ok(!redacted.includes('hb_abcdef123456'));
assert.ok(!redacted.includes('user@example.com'));
assert.ok(!redacted.includes('T1/B1/SECRET'));
assert.ok(!redacted.includes('ExponentPushToken[abc123]'));
assert.ok(!redacted.includes('bot12345:SECRET'));

const formatted = JSON.parse(
  formatSecurityEvent({
    level: 'warn',
    event: 'auth.invalid_token',
    route: '/api/probe',
    method: 'post',
    status: 401,
    ip: '203.0.113.10',
    reason: 'Bearer secret-value',
  }),
) as Record<string, unknown>;
assert.equal(formatted.type, 'security');
assert.equal(formatted.method, 'POST');
assert.equal(formatted.status, 401);
assert.ok(!String(formatted.reason).includes('secret-value'));

// 6. Auth abuse cooldown tracker
const tracker = new AuthAbuseTracker(3, 60_000, 120_000);
assert.equal(tracker.check('1.2.3.4', 1000).blocked, false);
assert.equal(tracker.recordFailure('1.2.3.4', 1000).newlyBlocked, false);
assert.equal(tracker.recordFailure('1.2.3.4', 2000).newlyBlocked, false);
const third = tracker.recordFailure('1.2.3.4', 3000);
assert.equal(third.newlyBlocked, true);
assert.equal(third.retryAfterSeconds, 120);
assert.equal(tracker.check('1.2.3.4', 60_000).blocked, true);
assert.equal(tracker.check('1.2.3.4', 124_000).blocked, false);

// Success clears failure history
tracker.recordFailure('5.6.7.8', 1000);
tracker.recordFailure('5.6.7.8', 2000);
tracker.recordSuccess('5.6.7.8');
assert.equal(tracker.recordFailure('5.6.7.8', 3000).newlyBlocked, false);

console.log('security.test.ts: all assertions passed');
