import assert from 'node:assert/strict';
import {
  calculateLatencyPercentiles,
  calculatePercentile,
  evaluateAntiFlapping,
  calculateUptimePercentage,
  computeOverallStatus,
  isMonitorInMaintenance,
  normalizeTags,
  selectAlertChannelsForMonitor,
} from '../src/lib/metrics.ts';
import type { Monitor } from '../src/types/pulsewatch.ts';
import {
  buildTelegramWebhookUrl,
  escapeHtmlText,
  escapeSlackText,
  isRestrictedIp,
  isValidExpoPushToken,
  isValidHeaderName,
  maskWebhookUrlForDisplay,
  parseTelegramWebhookUrl,
} from '../src/lib/url-safety.ts';

// 1. Percentile calculation tests
assert.equal(calculatePercentile([], 50), 0);
assert.equal(calculatePercentile([120], 95), 120);
assert.equal(calculatePercentile([10, 20, 30, 40, 50], 50), 30);
assert.equal(calculatePercentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95), 95);

const stats = calculateLatencyPercentiles([
  { ts: 1, ms: 100, isUp: true, code: 200, err: '' },
  { ts: 2, ms: 150, isUp: true, code: 200, err: '' },
  { ts: 3, ms: 200, isUp: true, code: 200, err: '' },
  { ts: 4, ms: 0, isUp: false, code: 502, err: 'Bad Gateway' },
  { ts: 5, ms: 500, isUp: true, code: 200, err: '' },
]);
assert.equal(stats.p50, 175);
assert.equal(stats.min, 100);
assert.equal(stats.max, 500);
assert.ok(stats.p95 >= stats.p50 && stats.p99 >= stats.p95);

// 2. Anti-flapping 2-strike rule tests
const strike1 = evaluateAntiFlapping({
  previousStatus: 'UP',
  previousConsecutiveFailures: 0,
  isUp: false,
  isPaused: false,
});
assert.equal(strike1.nextStatus, 'UP');
assert.equal(strike1.nextConsecutiveFailures, 1);
assert.equal(strike1.shouldOpenIncident, false);
assert.equal(strike1.shouldResolveIncident, false);

// Recovery after single blip -> ZERO false positive
const recoverAfterBlip = evaluateAntiFlapping({
  previousStatus: strike1.nextStatus,
  previousConsecutiveFailures: strike1.nextConsecutiveFailures,
  isUp: true,
  isPaused: false,
});
assert.equal(recoverAfterBlip.nextStatus, 'UP');
assert.equal(recoverAfterBlip.nextConsecutiveFailures, 0);
assert.equal(recoverAfterBlip.shouldOpenIncident, false);
assert.equal(recoverAfterBlip.shouldResolveIncident, false);

// Second consecutive failure -> opens incident!
const strike2 = evaluateAntiFlapping({
  previousStatus: strike1.nextStatus,
  previousConsecutiveFailures: strike1.nextConsecutiveFailures,
  isUp: false,
  isPaused: false,
});
assert.equal(strike2.nextStatus, 'DOWN');
assert.equal(strike2.nextConsecutiveFailures, 2);
assert.equal(strike2.shouldOpenIncident, true);
assert.equal(strike2.shouldResolveIncident, false);

// Third failure while already DOWN -> does NOT reopen incident
const strike3 = evaluateAntiFlapping({
  previousStatus: 'DOWN',
  previousConsecutiveFailures: 2,
  isUp: false,
  isPaused: false,
});
assert.equal(strike3.nextStatus, 'DOWN');
assert.equal(strike3.nextConsecutiveFailures, 3);
assert.equal(strike3.shouldOpenIncident, false);

// Single passing check while DOWN -> auto-resolves incident!
const resolveCheck = evaluateAntiFlapping({
  previousStatus: 'DOWN',
  previousConsecutiveFailures: 3,
  isUp: true,
  isPaused: false,
});
assert.equal(resolveCheck.nextStatus, 'UP');
assert.equal(resolveCheck.nextConsecutiveFailures, 0);
assert.equal(resolveCheck.shouldOpenIncident, false);
assert.equal(resolveCheck.shouldResolveIncident, true);

// 3. Uptime percentage tests (calendar-window aware)
const refNow = Date.parse('2026-12-20T12:00:00Z');
const uptime = calculateUptimePercentage(
  [
    { date: '2026-12-18', upCount: 98, totalCount: 100, avgMs: 80 },
    { date: '2026-12-19', upCount: 100, totalCount: 100, avgMs: 75 },
  ],
  '7d',
  [],
  refNow,
);
assert.equal(uptime, 99);

// Stale bucket older than 24h should NOT be counted as 24h uptime
const stale24h = calculateUptimePercentage(
  [{ date: '2026-10-01', upCount: 10, totalCount: 100, avgMs: 120 }],
  '24h',
  [],
  refNow,
);
assert.equal(stale24h, 100);

// 4. Overall status computation
const baseMonitor: Monitor = {
  id: 'm1',
  ownerId: 'u1',
  name: 'API',
  url: 'https://example.com',
  method: 'GET',
  intervalSeconds: 60,
  expectedStatus: 200,
  timeoutMs: 5000,
  customHeaders: {},
  isPublic: true,
  isPaused: false,
  currentStatus: 'UP',
  consecutiveFailures: 0,
  lastCheckedAt: 0,
  lastResponseMs: 0,
  lastStatusCode: 200,
  lastError: '',
  dailyHistory: [],
  recentLatencies: [],
};
assert.equal(computeOverallStatus([baseMonitor]), 'OPERATIONAL');
assert.equal(computeOverallStatus([{ ...baseMonitor, consecutiveFailures: 1 }]), 'DEGRADED');
assert.equal(computeOverallStatus([{ ...baseMonitor, currentStatus: 'DOWN', consecutiveFailures: 2 }]), 'OUTAGE');

// 5. Outbound IP & network safety tests
assert.equal(isRestrictedIp('127.0.0.1'), true);
assert.equal(isRestrictedIp('10.0.0.1'), true);
assert.equal(isRestrictedIp('169.254.169.254'), true);
assert.equal(isRestrictedIp('172.16.5.4'), true);
assert.equal(isRestrictedIp('192.168.1.1'), true);
assert.equal(isRestrictedIp('100.64.0.1'), true);
assert.equal(isRestrictedIp('0.0.0.0'), true);
assert.equal(isRestrictedIp('192.0.2.1'), true);
assert.equal(isRestrictedIp('198.18.0.1'), true);
assert.equal(isRestrictedIp('203.0.113.1'), true);
assert.equal(isRestrictedIp('[::1]'), true);
assert.equal(isRestrictedIp('::'), true);
assert.equal(isRestrictedIp('::ffff:127.0.0.1'), true);
assert.equal(isRestrictedIp('::ffff:7f00:1'), true); // hex-encoded loopback
assert.equal(isRestrictedIp('::ffff:a9fe:a9fe'), true); // hex-encoded metadata IP
assert.equal(isRestrictedIp('64:ff9b::127.0.0.1'), true); // NAT64 loopback
assert.equal(isRestrictedIp('2002:7f00:0001::1'), true); // 6to4 loopback
assert.equal(isRestrictedIp('fe80::1'), true);
assert.equal(isRestrictedIp('fc00::1'), true);
assert.equal(isRestrictedIp('8.8.8.8'), false);
assert.equal(isRestrictedIp('140.82.121.6'), false);
assert.equal(isRestrictedIp('2606:4700:4700::1111'), false);
assert.equal(isRestrictedIp('not-an-ip'), true);

// 6. Header, token, and Slack text sanitization tests
assert.equal(isValidHeaderName('Authorization'), true);
assert.equal(isValidHeaderName('X-Health-Key'), true);
assert.equal(isValidHeaderName('Bad Header\r\n'), false);
assert.equal(isValidHeaderName('Bad:Header'), false);
assert.equal(isValidExpoPushToken(''), true);
assert.equal(isValidExpoPushToken('ExponentPushToken[abc123_XYZ-9]'), true);
assert.equal(isValidExpoPushToken('invalid-token'), false);
assert.equal(escapeSlackText('<!channel> & <https://evil.example|click>'), '&lt;!channel&gt; &amp; &lt;https://evil.example|click&gt;');
assert.equal(escapeHtmlText('<b>Test</b> & "quote"'), '&lt;b&gt;Test&lt;/b&gt; &amp; &quot;quote&quot;');

// 7. Telegram Bot channel validation and token masking tests
const tgUrl = buildTelegramWebhookUrl('123456789:AAH_testTokenValue123456789', '-1009876543210');
const tgParsed = parseTelegramWebhookUrl(tgUrl);
assert.ok(tgParsed);
assert.equal(tgParsed.botToken, '123456789:AAH_testTokenValue123456789');
assert.equal(tgParsed.chatId, '-1009876543210');
assert.equal(tgParsed.endpointUrl, 'https://api.telegram.org/bot123456789:AAH_testTokenValue123456789/sendMessage');
assert.equal(parseTelegramWebhookUrl('https://evil.example/bot123456789:AAH_testTokenValue123456789/sendMessage?chat_id=12345'), null);
assert.equal(maskWebhookUrlForDisplay('TELEGRAM', tgUrl), 'Bot #123456789 · Chat ID -1009876543210');
assert.ok(!maskWebhookUrlForDisplay('TELEGRAM', tgUrl).includes('AAH_testTokenValue123456789'));

// 8. Maintenance windows, alert routing, and tag normalization tests
const maintWindow = { monitorIds: ['m1'], startsAt: 1000, endsAt: 5000 };
assert.equal(isMonitorInMaintenance('m1', [maintWindow], 2500), true);
assert.equal(isMonitorInMaintenance('m2', [maintWindow], 2500), false);
assert.equal(isMonitorInMaintenance('m1', [maintWindow], 6000), false);
assert.equal(
  isMonitorInMaintenance('m9', [{ monitorIds: [], startsAt: 1000, endsAt: 5000 }], 2500),
  true,
);
assert.equal(computeOverallStatus([baseMonitor], [maintWindow], 2500), 'MAINTENANCE');
assert.equal(
  computeOverallStatus([{ ...baseMonitor, currentStatus: 'DOWN', consecutiveFailures: 2 }], [maintWindow], 2500),
  'MAINTENANCE',
);
assert.equal(
  computeOverallStatus([{ ...baseMonitor, inMaintenance: true }], [], 6000),
  'OPERATIONAL',
);

const sampleChannels = [
  { id: 'c1', isEnabled: true },
  { id: 'c2', isEnabled: true },
  { id: 'c3', isEnabled: false },
];
assert.deepEqual(
  selectAlertChannelsForMonitor({ alertChannelIds: [] }, sampleChannels).map((c) => c.id),
  ['c1', 'c2'],
);
assert.deepEqual(
  selectAlertChannelsForMonitor({ alertChannelIds: ['c2', 'c3'] }, sampleChannels).map((c) => c.id),
  ['c2'],
);

assert.deepEqual(
  normalizeTags([' Prod ', 'Billing API', 'prod', 'us_east', '---']),
  ['prod', 'billing-api', 'us_east'],
);
assert.equal(normalizeTags(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']).length, 8);

console.log('All PulseWatch metric, anti-flapping, and safety unit tests passed.');
