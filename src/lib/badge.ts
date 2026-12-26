import { escapeHtmlText } from './url-safety.ts';

export type BadgeStyle = 'flat' | 'flat-square' | 'pill' | 'for-the-badge';
export type BadgeTheme = 'dark' | 'light' | 'slate';
export type BadgeMetric = 'status' | 'uptime24h' | 'uptime7d' | 'uptime30d' | 'both';
export type BadgeSnippetFormat = 'markdown' | 'html' | 'jsx' | 'rst' | 'url';

export interface BadgeRenderOptions {
  label: string;
  status: string;
  uptimePercent?: number | null;
  metric?: BadgeMetric;
  style?: BadgeStyle;
  theme?: BadgeTheme;
  customColor?: string;
  showDot?: boolean;
}

export interface BadgeUrlOptions {
  origin: string;
  slug?: string;
  monitorId?: string;
  label: string;
  status: string;
  metric: BadgeMetric;
  style: BadgeStyle;
  theme: BadgeTheme;
  customColor?: string;
  showDot?: boolean;
  includeFallbackStatus?: boolean;
}

export interface BadgeSnippets {
  url: string;
  markdown: string;
  html: string;
  jsx: string;
  rst: string;
}

const HEX_COLOR_RE = /^#?[0-9a-fA-F]{6}$/;

export function normalizeHexColor(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return '';
  return trimmed.startsWith('#') ? trimmed.toUpperCase() : `#${trimmed.toUpperCase()}`;
}

export function sanitizeBadgeLabel(raw?: string): string {
  const cleaned = String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 40);
  return cleaned || 'Status';
}

export function normalizeBadgeStyle(raw?: string): BadgeStyle {
  if (raw === 'flat-square' || raw === 'pill' || raw === 'for-the-badge') return raw;
  return 'flat';
}

export function normalizeBadgeTheme(raw?: string): BadgeTheme {
  if (raw === 'light' || raw === 'slate') return raw;
  return 'dark';
}

export function normalizeBadgeMetric(raw?: string): BadgeMetric {
  if (raw === 'uptime24h' || raw === 'uptime7d' || raw === 'uptime30d' || raw === 'both') return raw;
  return 'status';
}

export function getBadgeStatusTone(rawStatus?: string): { text: string; color: string; dotColor: string } {
  const key = String(rawStatus ?? 'operational').toLowerCase();
  const palette: Record<string, { text: string; color: string; dotColor: string }> = {
    up: { text: 'operational', color: '#16A34A', dotColor: '#86EFAC' },
    operational: { text: 'operational', color: '#16A34A', dotColor: '#86EFAC' },
    degraded: { text: 'degraded', color: '#D97706', dotColor: '#FDE68A' },
    down: { text: 'outage', color: '#DC2626', dotColor: '#FCA5A5' },
    outage: { text: 'outage', color: '#DC2626', dotColor: '#FCA5A5' },
    maintenance: { text: 'maintenance', color: '#2563EB', dotColor: '#BFDBFE' },
    paused: { text: 'paused', color: '#64748B', dotColor: '#CBD5E1' },
    pending: { text: 'pending', color: '#475569', dotColor: '#CBD5E1' },
  };
  return palette[key] ?? { text: 'unknown', color: '#64748B', dotColor: '#CBD5E1' };
}

function getThemeColors(theme: BadgeTheme): { labelBg: string; labelText: string } {
  if (theme === 'light') return { labelBg: '#F1F5F9', labelText: '#0F172A' };
  if (theme === 'slate') return { labelBg: '#0F172A', labelText: '#F8FAFC' };
  return { labelBg: '#1E293B', labelText: '#FFFFFF' };
}

function formatMetricSuffix(metric: BadgeMetric): string {
  if (metric === 'uptime24h') return '24h';
  if (metric === 'uptime7d') return '7d';
  if (metric === 'uptime30d') return '30d';
  return '';
}

function formatUptimeValue(val?: number | null): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  const clamped = Math.max(0, Math.min(100, val));
  return clamped === 100 ? '100%' : `${clamped.toFixed(2)}%`;
}

export function buildBadgeValueText(
  status: string,
  metric: BadgeMetric,
  uptimePercent?: number | null,
): string {
  const tone = getBadgeStatusTone(status);
  if (metric === 'status') return tone.text;
  const formatted = formatUptimeValue(uptimePercent);
  if (formatted === '—') return tone.text;
  if (metric === 'both') return `${tone.text} · ${formatted}`;
  return `${formatted} (${formatMetricSuffix(metric)})`;
}

export function renderStatusBadgeSvg(options: BadgeRenderOptions): string {
  const style = normalizeBadgeStyle(options.style);
  const theme = normalizeBadgeTheme(options.theme);
  const metric = normalizeBadgeMetric(options.metric);
  const showDot = Boolean(options.showDot);

  const labelRaw = sanitizeBadgeLabel(options.label);
  const tone = getBadgeStatusTone(options.status);
  const valueRaw = buildBadgeValueText(options.status, metric, options.uptimePercent);
  const customHex = normalizeHexColor(options.customColor);
  const statusBg = customHex || tone.color;
  const { labelBg, labelText } = getThemeColors(theme);

  const isForBadge = style === 'for-the-badge';
  const labelDisplay = isForBadge ? labelRaw.toUpperCase() : labelRaw;
  const valueDisplay = isForBadge ? valueRaw.toUpperCase() : valueRaw;

  const height = isForBadge ? 28 : 20;
  const rx = style === 'flat-square' ? 0 : style === 'pill' ? 10 : 4;
  const fontSize = isForBadge ? 10 : 11;
  const charWidth = isForBadge ? 8.1 : 6.7;
  const pad = isForBadge ? 24 : 18;
  const dotSpace = showDot ? (isForBadge ? 14 : 12) : 0;

  const labelW = Math.round(Math.max(isForBadge ? 68 : 54, labelDisplay.length * charWidth + pad));
  const statusW = Math.round(Math.max(isForBadge ? 82 : 64, valueDisplay.length * charWidth + pad + dotSpace));
  const totalW = labelW + statusW;
  const textY = isForBadge ? 18 : 14;
  const dotCx = labelW + (isForBadge ? 13 : 11);
  const dotCy = height / 2;
  const valueCenterX = labelW + dotSpace / 2 + statusW / 2;

  const safeLabel = escapeHtmlText(labelDisplay);
  const safeValue = escapeHtmlText(valueDisplay);
  const ariaLabel = escapeHtmlText(`${labelRaw}: ${valueRaw}`);
  const letterSpacing = isForBadge ? ' letter-spacing="0.8"' : '';
  const fontWeight = isForBadge ? ' font-weight="700"' : ' font-weight="500"';

  const gradientDef =
    style === 'flat-square' || isForBadge
      ? ''
      : '<linearGradient id="pw-g" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>';
  const gradientRect =
    style === 'flat-square' || isForBadge
      ? ''
      : `<rect width="${totalW}" height="${height}" fill="url(#pw-g)"/>`;
  const dotEl = showDot
    ? `<circle cx="${dotCx}" cy="${dotCy}" r="${isForBadge ? 3.5 : 3}" fill="${tone.dotColor}"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${height}" role="img" aria-label="${ariaLabel}">${gradientDef}<clipPath id="pw-r"><rect width="${totalW}" height="${height}" rx="${rx}" fill="#fff"/></clipPath><g clip-path="url(#pw-r)"><rect width="${labelW}" height="${height}" fill="${labelBg}"/><rect x="${labelW}" width="${statusW}" height="${height}" fill="${statusBg}"/>${gradientRect}</g>${dotEl}<g text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="${fontSize}"${fontWeight}${letterSpacing}><text x="${Math.round(labelW / 2)}" y="${textY}" fill="${labelText}">${safeLabel}</text><text x="${Math.round(valueCenterX)}" y="${textY}" fill="#FFFFFF">${safeValue}</text></g></svg>`;
}

export function buildBadgeUrl(options: BadgeUrlOptions): string {
  const params = new URLSearchParams();
  if (options.slug) {
    params.set('slug', options.slug);
    if (options.monitorId) {
      params.set('monitor', options.monitorId);
    }
  }
  const cleanLabel = sanitizeBadgeLabel(options.label);
  params.set('label', cleanLabel);
  if (options.metric !== 'status') {
    params.set('metric', options.metric);
  }
  if (options.style !== 'flat') {
    params.set('style', options.style);
  }
  if (options.theme !== 'dark') {
    params.set('theme', options.theme);
  }
  const customHex = normalizeHexColor(options.customColor);
  if (customHex) {
    params.set('color', customHex.slice(1));
  }
  if (options.showDot) {
    params.set('dot', '1');
  }
  if (!options.slug || options.includeFallbackStatus) {
    params.set('status', options.status);
  }
  const baseOrigin = options.origin.replace(/\/+$/, '');
  return `${baseOrigin}/api/badge?${params.toString()}`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeMarkdownAlt(value: string): string {
  return value.replace(/[[\]]/g, '');
}

function escapeMarkdownUrl(value: string): string {
  return value.replace(/\(/g, '%28').replace(/\)/g, '%29');
}

function sanitizeSnippetUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '#';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // invalid URL
  }
  return '#';
}

export function buildBadgeSnippets(options: {
  badgeUrl: string;
  linkUrl: string;
  label: string;
  linkEnabled: boolean;
  openInNewTab: boolean;
}): BadgeSnippets {
  const cleanLabel = sanitizeBadgeLabel(options.label);
  const safeRawBadgeUrl = sanitizeSnippetUrl(options.badgeUrl);
  const safeRawLinkUrl = sanitizeSnippetUrl(options.linkUrl);
  const altMd = escapeMarkdownAlt(cleanLabel);
  const mdBadgeUrl = escapeMarkdownUrl(safeRawBadgeUrl);
  const mdLinkUrl = escapeMarkdownUrl(safeRawLinkUrl);
  const altAttr = escapeAttr(`${cleanLabel} status`);
  const safeBadgeUrl = escapeAttr(safeRawBadgeUrl);
  const safeLinkUrl = escapeAttr(safeRawLinkUrl);

  const markdown = options.linkEnabled
    ? `[![${altMd}](${mdBadgeUrl})](${mdLinkUrl})`
    : `![${altMd}](${mdBadgeUrl})`;

  const targetAttrs = options.openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
  const html = options.linkEnabled
    ? `<a href="${safeLinkUrl}"${targetAttrs}><img src="${safeBadgeUrl}" alt="${altAttr}" /></a>`
    : `<img src="${safeBadgeUrl}" alt="${altAttr}" />`;

  const jsx = options.linkEnabled
    ? `<a href="${safeLinkUrl}"${targetAttrs}>\n  <img src="${safeBadgeUrl}" alt="${altAttr}" />\n</a>`
    : `<img src="${safeBadgeUrl}" alt="${altAttr}" />`;

  const rst = options.linkEnabled
    ? `.. image:: ${safeRawBadgeUrl}\n   :target: ${safeRawLinkUrl}\n   :alt: ${cleanLabel} status`
    : `.. image:: ${safeRawBadgeUrl}\n   :alt: ${cleanLabel} status`;

  return {
    url: safeRawBadgeUrl,
    markdown,
    html,
    jsx,
    rst,
  };
}
