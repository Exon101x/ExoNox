import assert from 'node:assert/strict';
import {
  buildRssFeedXml,
  calculateSlaBudget,
  evaluateAntiFlapping,
  formatTimestampInTz,
  isWindowActiveAt,
  isWithinQuietHours,
  parseImportedMonitors,
  serializeCsv,
} from '../src/lib/metrics.ts';
import { validateWebhookUrlForType } from '../src/lib/url-safety.ts';
import { evaluateJsonAssertion, parseJsonPath } from '../src/lib/json-assert.ts';

// 1. Configurable failureThreshold
const strike1of3 = evaluateAntiFlapping({
  previousStatus: 'UP',
  previousConsecutiveFailures: 0,
  isUp: false,
  isPaused: false,
  failureThreshold: 3,
});
assert.equal(strike1of3.nextStatus, 'UP');
assert.equal(strike1of3.shouldOpenIncident, false);
assert.equal(strike1of3.nextConsecutiveFailures, 1);

const strike2of3 = evaluateAntiFlapping({
  previousStatus: 'UP',
  previousConsecutiveFailures: 1,
  isUp: false,
  isPaused: false,
  failureThreshold: 3,
});
assert.equal(strike2of3.nextStatus, 'UP');
assert.equal(strike2of3.shouldOpenIncident, false);

const strike3of3 = evaluateAntiFlapping({
  previousStatus: 'UP',
  previousConsecutiveFailures: 2,
  isUp: false,
  isPaused: false,
  failureThreshold: 3,
});
assert.equal(strike3of3.nextStatus, 'DOWN');
assert.equal(strike3of3.shouldOpenIncident, true);

const strike1of1 = evaluateAntiFlapping({
  previousStatus: 'PENDING',
  previousConsecutiveFailures: 0,
  isUp: false,
  isPaused: false,
  failureThreshold: 1,
});
assert.equal(strike1of1.nextStatus, 'DOWN');
assert.equal(strike1of1.shouldOpenIncident, true);

// 2. Maintenance recurrence (WEEKLY & MONTHLY)
const baseStart = Date.UTC(2026, 0, 5, 2, 0, 0); // Jan 5 2026 02:00 UTC
const baseEnd = baseStart + 60 * 60_000; // 1h window
const weekly = { startsAt: baseStart, endsAt: baseEnd, recurrence: 'WEEKLY' as const };
assert.equal(isWindowActiveAt(weekly, baseStart + 30 * 60_000), true);
assert.equal(isWindowActiveAt(weekly, baseStart + 7 * 86_400_000 + 15 * 60_000), true);
assert.equal(isWindowActiveAt(weekly, baseStart + 7 * 86_400_000 + 90 * 60_000), false);

const monthly = { startsAt: baseStart, endsAt: baseEnd, recurrence: 'MONTHLY' as const };
assert.equal(isWindowActiveAt(monthly, Date.UTC(2026, 1, 5, 2, 20, 0)), true);
assert.equal(isWindowActiveAt(monthly, Date.UTC(2026, 1, 6, 2, 20, 0)), false);

// Jan 31 clamps cleanly to Feb 28 (non-leap year 2026) and spills over midnight into Mar 1
const monthEndStart = Date.UTC(2026, 0, 31, 23, 30, 0);
const monthEndWindow = { startsAt: monthEndStart, endsAt: monthEndStart + 60 * 60_000, recurrence: 'MONTHLY' as const };
assert.equal(isWindowActiveAt(monthEndWindow, Date.UTC(2026, 1, 28, 23, 45, 0)), true);
assert.equal(isWindowActiveAt(monthEndWindow, Date.UTC(2026, 2, 1, 0, 15, 0)), true);
assert.equal(isWindowActiveAt(monthEndWindow, Date.UTC(2026, 2, 3, 23, 45, 0)), false);

// 3. SLA budget calculation
const budgetOk = calculateSlaBudget(99.95, 99.9, '30d');
assert.equal(budgetOk.compliant, true);
assert.ok(budgetOk.remainingSeconds > 0);
const budgetBreached = calculateSlaBudget(99.5, 99.9, '30d');
assert.equal(budgetBreached.compliant, false);
assert.ok(budgetBreached.remainingSeconds < 0);

// 4. CSV formula-injection neutralization
const csv = serializeCsv(['Name', 'Note'], [['=SUM(A1:A2)', '+123,456']]);
assert.ok(csv.includes("'=SUM(A1:A2)"));
assert.ok(csv.includes('"\'+123,456"'));

// 5. Monitor import parsing (JSON + CSV + protocol check)
const importedJson = parseImportedMonitors(
  JSON.stringify([
    { name: 'API', url: 'https://api.example.com/health', checkType: 'HTTP', intervalSeconds: 60 },
    { name: 'DB', url: 'db.example.com:5432', checkType: 'TCP', intervalSeconds: 300 },
    { name: 'Bad', url: 'ftp://bad.example.com', checkType: 'HTTP' },
  ]),
);
assert.equal(importedJson.monitors.length, 2);
assert.equal(importedJson.errors.length, 1);

const importedCsv = parseImportedMonitors(
  'name,url,checkType,method,intervalSeconds\n"Main, API",https://example.com,HTTP,GET,30\nDNS Check,example.com,DNS,GET,60',
);
assert.equal(importedCsv.monitors.length, 2);
assert.equal(importedCsv.monitors[0].name, 'Main, API');
assert.equal(importedCsv.errors.length, 0);

// 6. RSS XML escaping
const xml = buildRssFeedXml({
  title: 'Acme <Status>',
  link: 'https://status.example.com/status/acme',
  description: 'Updates & alerts',
  incidents: [
    {
      id: 'inc_1',
      monitorName: 'Auth & Billing',
      status: 'RESOLVED',
      summary: '502 <gateway>',
      startedAt: Date.UTC(2026, 0, 10, 12, 0, 0),
    },
  ],
});
assert.ok(xml.includes('Acme &lt;Status&gt;'));
assert.ok(xml.includes('Auth &amp; Billing'));
assert.ok(xml.includes('502 &lt;gateway&gt;'));

// 7. Timezone formatting
const formatted = formatTimestampInTz(Date.UTC(2026, 0, 10, 12, 0, 0), 'UTC');
assert.ok(formatted.includes('2026'));

// 8. Provider-aware webhook URL validation
assert.equal(validateWebhookUrlForType('SLACK', 'https://hooks.slack.com/services/T000/B000/XXXX'), null);
assert.ok(validateWebhookUrlForType('SLACK', 'http://hooks.slack.com/services/T000/B000/XXXX'));
assert.ok(validateWebhookUrlForType('SLACK', 'https://discord.com/api/webhooks/12345/abcdef')?.includes('Discord'));
assert.ok(validateWebhookUrlForType('SLACK', 'https://example.com/hook'));

assert.equal(validateWebhookUrlForType('DISCORD', 'https://discord.com/api/webhooks/123456789/abcdef'), null);
assert.ok(validateWebhookUrlForType('DISCORD', 'https://hooks.slack.com/services/T000/B000/XXXX')?.includes('Slack'));
assert.ok(validateWebhookUrlForType('DISCORD', 'http://discord.com/api/webhooks/123456789/abcdef'));

assert.equal(validateWebhookUrlForType('GENERIC', 'https://example.com/webhook'), null);
assert.equal(validateWebhookUrlForType('GENERIC', 'http://example.com/webhook'), null);
assert.ok(validateWebhookUrlForType('GENERIC', 'ftp://example.com/webhook'));

assert.equal(
  validateWebhookUrlForType(
    'TELEGRAM',
    'https://api.telegram.org/bot123456789:AAHabcdefghijklmnopQRSTUVwxyz/sendMessage?chat_id=-1001234567890',
  ),
  null,
);
assert.ok(validateWebhookUrlForType('TELEGRAM', 'https://example.com/bad'));

// 9. Prototype-safe JSON path assertions
assert.equal(parseJsonPath('$.status').error, undefined);
assert.equal(parseJsonPath('services[0].ok').error, undefined);
assert.equal(parseJsonPath("meta['build-id']").error, undefined);
assert.ok(parseJsonPath('__proto__.polluted').error);
assert.ok(parseJsonPath('data.constructor.name').error);
assert.ok(parseJsonPath('a.b.c.d.e.f.g.h.i.j.k.l.m').error);

const jsonBody = JSON.stringify({
  status: 'ok',
  services: [{ name: 'db', healthy: true, count: 3 }],
  meta: { 'build-id': 'abc-123' },
});
assert.equal(evaluateJsonAssertion(jsonBody, '$.status', 'ok').matched, true);
assert.equal(evaluateJsonAssertion(jsonBody, '$.status', 'degraded').matched, false);
assert.equal(evaluateJsonAssertion(jsonBody, 'services[0].healthy', '').matched, true);
assert.equal(evaluateJsonAssertion(jsonBody, 'services[0].count', '3').matched, true);
assert.equal(evaluateJsonAssertion(jsonBody, "meta['build-id']", 'abc-123').matched, true);
assert.equal(evaluateJsonAssertion(jsonBody, '$.missing', '').matched, false);
assert.equal(evaluateJsonAssertion('not json', '$.status', 'ok').matched, false);
assert.equal(evaluateJsonAssertion(JSON.stringify({ ok: false }), '$.ok', '').matched, false);

// 10. Quiet hours evaluation (overnight, same-day, equal start/end, timezone)
const overnightPolicy = {
  quietHoursEnabled: true,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  quietHoursTimezone: 'UTC',
  quietHoursAllowCritical: true,
  escalationEnabled: false,
  escalationDelayMinutes: 15,
  escalationChannelIds: [] as string[],
};
assert.equal(isWithinQuietHours(overnightPolicy, Date.UTC(2026, 5, 1, 23, 30)), true);
assert.equal(isWithinQuietHours(overnightPolicy, Date.UTC(2026, 5, 1, 6, 59)), true);
assert.equal(isWithinQuietHours(overnightPolicy, Date.UTC(2026, 5, 1, 7, 0)), false);
assert.equal(isWithinQuietHours(overnightPolicy, Date.UTC(2026, 5, 1, 14, 0)), false);

const sameDayPolicy = {
  ...overnightPolicy,
  quietHoursStart: '09:00',
  quietHoursEnd: '17:00',
};
assert.equal(isWithinQuietHours(sameDayPolicy, Date.UTC(2026, 5, 1, 12, 0)), true);
assert.equal(isWithinQuietHours(sameDayPolicy, Date.UTC(2026, 5, 1, 18, 0)), false);
assert.equal(
  isWithinQuietHours({ ...overnightPolicy, quietHoursStart: '10:00', quietHoursEnd: '10:00' }, Date.UTC(2026, 5, 1, 10, 0)),
  false,
);
assert.equal(
  isWithinQuietHours({ ...overnightPolicy, quietHoursEnabled: false }, Date.UTC(2026, 5, 1, 23, 30)),
  false,
);

console.log('features.test.ts: all assertions passed');
