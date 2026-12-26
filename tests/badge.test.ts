import assert from 'node:assert/strict';
import {
  buildBadgeSnippets,
  buildBadgeUrl,
  buildBadgeValueText,
  normalizeHexColor,
  renderStatusBadgeSvg,
  sanitizeBadgeLabel,
} from '../src/lib/badge.ts';
import { maskExpoPushToken } from '../src/lib/url-safety.ts';

// Label sanitization removes HTML angle brackets and control chars
assert.equal(sanitizeBadgeLabel('  <script>API</script>  '), 'scriptAPI/script');
assert.equal(sanitizeBadgeLabel('   '), 'Status');
assert.equal(sanitizeBadgeLabel('A'.repeat(60)).length, 40);

// Hex color normalization
assert.equal(normalizeHexColor('10b981'), '#10B981');
assert.equal(normalizeHexColor('#2563eb'), '#2563EB');
assert.equal(normalizeHexColor('red'), '');
assert.equal(normalizeHexColor('#12345'), '');

// Value formatting across metrics
assert.equal(buildBadgeValueText('up', 'status', 99.5), 'operational');
assert.equal(buildBadgeValueText('up', 'uptime30d', 99.94), '99.94% (30d)');
assert.equal(buildBadgeValueText('up', 'uptime24h', 100), '100% (24h)');
assert.equal(buildBadgeValueText('degraded', 'both', 98.1), 'degraded · 98.10%');
assert.equal(buildBadgeValueText('down', 'uptime7d', null), 'outage');

// SVG rendering escapes special characters and supports all styles & themes
const svg = renderStatusBadgeSvg({
  label: 'Auth & "API" <v2>',
  status: 'up',
  uptimePercent: 99.98,
  metric: 'both',
  style: 'for-the-badge',
  theme: 'light',
  customColor: '#0EA5E9',
  showDot: true,
});
assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
assert.ok(svg.includes('height="28"'));
assert.ok(svg.includes('#F1F5F9'));
assert.ok(svg.includes('#0EA5E9'));
assert.ok(svg.includes('<circle'));
assert.ok(svg.includes('&amp;'));
assert.ok(svg.includes('&quot;'));
assert.ok(!svg.includes('<v2>'));

const pillSvg = renderStatusBadgeSvg({
  label: 'Core',
  status: 'down',
  style: 'pill',
  theme: 'dark',
});
assert.ok(pillSvg.includes('rx="10"'));
assert.ok(pillSvg.includes('#DC2626'));
assert.ok(!pillSvg.includes('<circle'));

const squareSvg = renderStatusBadgeSvg({
  label: 'DB',
  status: 'maintenance',
  style: 'flat-square',
  theme: 'slate',
});
assert.ok(squareSvg.includes('rx="0"'));
assert.ok(squareSvg.includes('#0F172A'));
assert.ok(squareSvg.includes('#2563EB'));

// URL & snippet builders
const url = buildBadgeUrl({
  origin: 'https://status.example.com/',
  slug: 'acme-api',
  monitorId: 'mon_abc123',
  label: 'Payments',
  status: 'up',
  metric: 'uptime30d',
  style: 'pill',
  theme: 'light',
  customColor: '#10b981',
  showDot: true,
  includeFallbackStatus: true,
});
assert.ok(url.startsWith('https://status.example.com/api/badge?'));
assert.ok(url.includes('slug=acme-api'));
assert.ok(url.includes('monitor=mon_abc123'));
assert.ok(url.includes('metric=uptime30d'));
assert.ok(url.includes('style=pill'));
assert.ok(url.includes('theme=light'));
assert.ok(url.includes('color=10B981'));
assert.ok(url.includes('dot=1'));
assert.ok(url.includes('status=up'));

const snippets = buildBadgeSnippets({
  badgeUrl: url,
  linkUrl: 'https://status.example.com/status/acme-api',
  label: 'Payments [v2]',
  linkEnabled: true,
  openInNewTab: true,
});
assert.ok(snippets.markdown.startsWith('[![Payments v2]('));
assert.ok(snippets.html.includes('target="_blank" rel="noopener noreferrer"'));
assert.ok(snippets.html.includes('&amp;monitor=mon_abc123'));
assert.ok(snippets.jsx.includes('target="_blank" rel="noopener noreferrer"'));
assert.ok(snippets.rst.includes('.. image::'));

const unlinked = buildBadgeSnippets({
  badgeUrl: url,
  linkUrl: 'https://status.example.com/status/acme-api',
  label: 'Payments',
  linkEnabled: false,
  openInNewTab: false,
});
assert.ok(!unlinked.html.includes('<a '));
assert.ok(!unlinked.markdown.startsWith('[!['));

const parenSnippets = buildBadgeSnippets({
  badgeUrl: 'https://status.example.com/api/badge?label=API+(prod)',
  linkUrl: 'https://status.example.com/status/acme(1)',
  label: 'API (prod)',
  linkEnabled: true,
  openInNewTab: false,
});
assert.ok(parenSnippets.markdown.includes('label=API+%28prod%29'));
assert.ok(parenSnippets.markdown.includes('/status/acme%281%29'));

// Reject unsafe URL schemes in badge embed snippets
const unsafeSnippets = buildBadgeSnippets({
  badgeUrl: 'javascript:alert(1)',
  linkUrl: '//evil.example/phish',
  label: 'API',
  linkEnabled: true,
  openInNewTab: true,
});
assert.equal(unsafeSnippets.url, '#');
assert.ok(unsafeSnippets.html.includes('href="#"'));
assert.ok(unsafeSnippets.html.includes('src="#"'));
assert.ok(!unsafeSnippets.markdown.includes('javascript:'));

// Mask Expo push tokens for workspace-readable alert delivery logs
assert.equal(maskExpoPushToken(''), 'Mobile Companion Preview');
assert.equal(maskExpoPushToken('ExponentPushToken[abcdefghijklmnop1234]'), 'ExponentPushToken[••••1234]');
assert.equal(maskExpoPushToken('ExpoPushToken[xyz9876]'), 'ExpoPushToken[••••9876]');
assert.equal(maskExpoPushToken('customtokenvalue'), '••••alue');
assert.equal(maskExpoPushToken('short'), 'Push device');

console.log('badge.test.ts: all assertions passed');
