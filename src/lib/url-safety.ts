/**
 * Shared validation and sanitization helpers used by both the server and client.
 */

const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}
const EXPO_PUSH_TOKEN_RE = /^ExponentPushToken\[[A-Za-z0-9_-]+\]$/;

export const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'accept-encoding',
  'cookie',
  'origin',
  'referer',
  'proxy-authorization',
  'x-forwarded-for',
  'forwarded',
  'te',
  'trailer',
  'upgrade',
  'keep-alive',
  'expect',
]);

export function isValidHeaderName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (/[\r\n]/.test(name)) return false;
  return HTTP_HEADER_NAME_RE.test(trimmed);
}

export function isValidExpoPushToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return true; // blank clears token / uses preview mode
  return EXPO_PUSH_TOKEN_RE.test(trimmed);
}

export function escapeSlackText(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function escapeHtmlText(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const TELEGRAM_BOT_TOKEN_RE = /^\d{5,16}:[A-Za-z0-9_-]{20,80}$/;
const TELEGRAM_CHAT_ID_RE = /^(?:-?\d{1,20}|@[A-Za-z0-9_]{5,64})$/;

export function isValidTelegramBotToken(token: string): boolean {
  return TELEGRAM_BOT_TOKEN_RE.test(token.trim());
}

export function isValidTelegramChatId(chatId: string): boolean {
  return TELEGRAM_CHAT_ID_RE.test(chatId.trim());
}

/**
 * Builds the canonical Telegram Bot API sendMessage URL storing chat_id as a query param.
 */
export function buildTelegramWebhookUrl(botToken: string, chatId: string): string {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!isValidTelegramBotToken(token)) {
    throw new Error('Enter a valid Telegram bot token from @BotFather (e.g., 123456789:AA...).');
  }
  if (!isValidTelegramChatId(chat)) {
    throw new Error('Enter a valid Telegram chat ID (numeric ID or @channelname).');
  }
  return `https://api.telegram.org/bot${token}/sendMessage?chat_id=${encodeURIComponent(chat)}`;
}

/**
 * Parses and strictly validates a Telegram Bot API sendMessage URL.
 */
export function parseTelegramWebhookUrl(rawUrl: string): {
  botToken: string;
  chatId: string;
  endpointUrl: string;
} | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'api.telegram.org') {
    return null;
  }
  if (parsed.port && parsed.port !== '443') return null;
  const match = parsed.pathname.match(/^\/bot(\d{5,16}:[A-Za-z0-9_-]{20,80})\/sendMessage$/);
  if (!match) return null;
  const botToken = match[1];
  const chatId = (parsed.searchParams.get('chat_id') ?? '').trim();
  if (!isValidTelegramChatId(chatId)) return null;
  return {
    botToken,
    chatId,
    endpointUrl: `https://api.telegram.org/bot${botToken}/sendMessage`,
  };
}

/**
 * Masks sensitive bot tokens when rendering configured Telegram channels in the UI.
 */
export function maskWebhookUrlForDisplay(channelType: string, webhookUrl: string): string {
  if (channelType === 'TELEGRAM') {
    const parsed = parseTelegramWebhookUrl(webhookUrl);
    if (parsed) {
      const botId = parsed.botToken.split(':')[0];
      return `Bot #${botId} · Chat ID ${parsed.chatId}`;
    }
    return 'Telegram Bot (token hidden)';
  }
  return webhookUrl;
}

/**
 * Validates that a webhook URL matches the selected channel provider and protocol rules.
 * Returns null when valid, or a user-facing error message when invalid.
 */
export function validateWebhookUrlForType(
  channelType: 'SLACK' | 'DISCORD' | 'TELEGRAM' | 'GENERIC',
  rawUrl: string,
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return channelType === 'TELEGRAM'
      ? 'Enter your Telegram bot token and chat ID.'
      : 'Enter a webhook URL.';
  }

  if (channelType === 'TELEGRAM') {
    return parseTelegramWebhookUrl(trimmed)
      ? null
      : 'Invalid Telegram bot configuration. Check your @BotFather token and chat ID.';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return channelType === 'GENERIC'
      ? 'Enter a valid http:// or https:// webhook URL.'
      : 'Enter a valid https:// webhook URL.';
  }

  const host = parsed.hostname.toLowerCase();

  if (channelType === 'SLACK') {
    if (parsed.protocol !== 'https:') {
      return 'Slack incoming webhook URLs must use https://.';
    }
    if (hostMatchesDomain(host, 'discord.com') || hostMatchesDomain(host, 'discordapp.com')) {
      return 'That looks like a Discord webhook URL. Switch the channel type to Discord.';
    }
    if (host === 'api.telegram.org') {
      return 'That looks like a Telegram Bot API URL. Switch the channel type to Telegram.';
    }
    const isSlackHost =
      host === 'hooks.slack.com' ||
      host === 'hooks.slack-gov.com' ||
      host.endsWith('.slack.com');
    if (!isSlackHost) {
      return 'Slack webhook URLs should use https://hooks.slack.com/services/...';
    }
    if (!parsed.pathname.startsWith('/services/') && !parsed.pathname.startsWith('/triggers/')) {
      return 'Slack incoming webhook URLs should include /services/... or /triggers/...';
    }
    return null;
  }

  if (channelType === 'DISCORD') {
    if (parsed.protocol !== 'https:') {
      return 'Discord webhook URLs must use https://.';
    }
    if (host === 'hooks.slack.com' || host.endsWith('.slack.com')) {
      return 'That looks like a Slack webhook URL. Switch the channel type to Slack.';
    }
    if (host === 'api.telegram.org') {
      return 'That looks like a Telegram Bot API URL. Switch the channel type to Telegram.';
    }
    const isDiscordHost =
      host === 'discord.com' ||
      host === 'discordapp.com' ||
      host.endsWith('.discord.com');
    if (!isDiscordHost || !parsed.pathname.includes('/api/webhooks/')) {
      return 'Discord webhook URLs should look like https://discord.com/api/webhooks/<id>/<token>';
    }
    return null;
  }

  // GENERIC JSON webhook allows https:// and http://
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return 'Enter a valid http:// or https:// webhook URL.';
  }
  return null;
}

/**
 * Strips URL brackets from IPv6 literals, e.g. "[::1]" -> "::1".
 */
export function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

/**
 * Expands a valid IPv6 literal into 8 16-bit integer groups.
 * Returns null if the string cannot be parsed as IPv6.
 */
function parseIpv6Groups(raw: string): number[] | null {
  let addr = stripIpv6Brackets(raw).toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx);

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups
  const lastColon = addr.lastIndexOf(':');
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    const v4Octets = v4Part.split('.').map(Number);
    if (
      v4Octets.length !== 4 ||
      v4Octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    ) {
      return null;
    }
    const g1 = ((v4Octets[0] << 8) | v4Octets[1]).toString(16);
    const g2 = ((v4Octets[2] << 8) | v4Octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${g1}:${g2}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const parts = side.split(':');
    const out: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      out.push(parseInt(part, 16));
    }
    return out;
  };

  if (halves.length === 2) {
    const left = parseSide(halves[0]);
    const right = parseSide(halves[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const full = parseSide(addr);
  if (!full || full.length !== 8) return null;
  return full;
}

export function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) || !Number.isInteger(b) ||
    !Number.isInteger(c) || !Number.isInteger(d) ||
    a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255
  ) {
    return true;
  }
  if (a === 0) return true; // 0.0.0.0/8 ("this host")
  if (a === 10) return true; // RFC 1918 private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918 private
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC 1918 private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
  return false;
}

/**
 * Pure IP safety check rejecting loopback, private, link-local, metadata,
 * reserved, multicast, IPv4-mapped IPv6 (both dotted & hex), 6to4, and NAT64 addresses.
 */
export function isRestrictedIp(rawAddress: string): boolean {
  const addr = stripIpv6Brackets(rawAddress.trim());
  if (!addr) return true;

  // Plain dotted-quad IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) {
    const parts = addr.split('.').map(Number);
    return isPrivateIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
  }

  // IPv6 (including IPv4-mapped, 6to4, NAT64, Teredo, ULA, link-local)
  const g = parseIpv6Groups(addr);
  if (!g) return true; // unparseable address -> fail closed

  const allZeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
  // Unspecified (::) and loopback (::1)
  if (allZeroPrefix && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) {
    return true;
  }
  // IPv4-compatible IPv6 (::a.b.c.d)
  if (allZeroPrefix && g[5] === 0) {
    return isPrivateIpv4Octets(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
  }
  // IPv4-mapped IPv6 (::ffff:a.b.c.d or ::ffff:7f00:1)
  if (allZeroPrefix && g[5] === 0xffff) {
    return isPrivateIpv4Octets(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
  }
  // IPv4-translated (::ffff:0:a.b.c.d)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    return true;
  }
  // NAT64 well-known prefix (64:ff9b::/96) & local-use (64:ff9b:1::/48)
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    return true;
  }
  // Discard-only prefix (100::/64)
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) {
    return true;
  }
  // Teredo (2001::/32), benchmarking (2001:2::/48), documentation (2001:db8::/32)
  if (g[0] === 0x2001 && (g[1] === 0x0000 || g[1] === 0x0002 || g[1] === 0x0db8)) {
    return true;
  }
  // 6to4 (2002::/16) — embeds an IPv4 address in g[1..2]; block conservatively if private or always
  if (g[0] === 0x2002) {
    return isPrivateIpv4Octets(g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff);
  }
  // Unique Local Addresses (fc00::/7)
  if ((g[0] & 0xfe00) === 0xfc00) {
    return true;
  }
  // Link-local unicast (fe80::/10)
  if ((g[0] & 0xffc0) === 0xfe80) {
    return true;
  }
  // Multicast (ff00::/8)
  if ((g[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

/**
 * Masks an Expo push token for storage in workspace-readable delivery logs
 * so read-only team members cannot read the owner's full device token.
 */
export function maskExpoPushToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return 'Mobile Companion Preview';
  const match = /^(ExponentPushToken|ExpoPushToken)\[([^\]]+)\]$/i.exec(trimmed);
  if (!match) {
    return trimmed.length > 8 ? `••••${trimmed.slice(-4)}` : 'Push device';
  }
  const suffix = match[2].slice(-4);
  return `${match[1]}[••••${suffix}]`;
}

