import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** A random lowercase id, 16 characters by default (about 82 bits). */
export function newId(length = 16): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % 36];
  return out;
}

/** "Sunset Sail & Mai Tai!" -> "sunset-sail-mai-tai" */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u02bb\u02bc]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Format integer cents as money, e.g. 12900 -> "$129" (or "$129.50"). */
export function formatMoney(cents: number, currency = 'USD', locale = 'en-US'): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2
  }).format(cents / 100);
}

/** "17:15" -> "5:15 PM" */
export { time12 } from './calc.ts';

/** Minutes -> "2 hr", "2.5 hr", "45 min" */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1).replace(/\.0$/, '')} hr`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/* ---------- handles and domains ---------- */

/**
 * Free-address handles that would look like Makana's own pages or services (help.makana.marketing,
 * login.makana.marketing), so no business can claim them.
 */
export const RESERVED_HANDLES = new Set([
  'www', 'app', 'api', 'admin', 'administrator', 'help', 'support', 'mail', 'email', 'status', 'login', 'logout', 'signin', 'sign-in', 'signup', 'sign-up',
  'register', 'auth', 'oauth', 'sso', 'account', 'accounts', 'billing', 'pay', 'payment', 'payments', 'checkout', 'dashboard', 'hq', 'staff', 'team',
  'makana', 'makanamarketing', 'makana-marketing', 'official', 'docs', 'developer', 'developers', 'blog', 'news', 'about', 'legal', 'terms', 'privacy',
  'security', 'secure', 'trust', 'abuse', 'postmaster', 'hostmaster', 'webmaster', 'noreply', 'no-reply', 'info', 'contact', 'sales', 'press',
  'smtp', 'imap', 'pop', 'pop3', 'mx', 'webmail', 'autodiscover', 'autoconfig', 'ftp', 'dns', 'ns', 'ns1', 'ns2', 'ns3', 'ns4', 'cdn', 'static',
  'assets', 'media', 'content', 'files', 'img', 'images', 'edge', 'sites', 'site', 'preview', 'previews', 'embed', 'widget', 'book', 'booking',
  'dev', 'staging', 'stage', 'test', 'demo', 'sandbox', 'beta', 'internal', 'intranet', 'root', 'system', 'localhost', 'stripe', 'google'
]);

/** True for a handle no business can use: one of RESERVED_HANDLES, or "makana-" followed by one of them. */
export function isReservedHandle(handle: string): boolean {
  const h = handle.trim().toLowerCase();
  return RESERVED_HANDLES.has(h) || (h.startsWith('makana-') && RESERVED_HANDLES.has(h.slice('makana-'.length)));
}

/** Two-label public suffixes common enough to matter (example.co.uk is a whole domain, not a subdomain of co.uk). */
const SECOND_LEVEL = new Set(['co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'net.nz', 'org.nz', 'co.jp', 'ne.jp', 'or.jp', 'com.br', 'com.mx', 'com.ar', 'co.za', 'com.sg', 'com.hk', 'co.in', 'co.kr', 'com.tw', 'com.cn', 'com.tr', 'co.il', 'com.my', 'com.ph', 'co.id', 'com.co', 'com.pe', 'com.ec', 'co.cr']);

/**
 * The registrable domain a host belongs to: "www.konanightdives.com" -> "konanightdives.com",
 * "book.example.co.uk" -> "example.co.uk". DNS records are named relative to it.
 */
export function apexOf(host: string): string {
  const parts = host.toLowerCase().split('.');
  const n = parts.length > 2 && SECOND_LEVEL.has(parts.slice(-2).join('.')) ? 3 : 2;
  return parts.slice(-n).join('.');
}

/**
 * Cleans a domain typed into Embeds → Allowed sites (#19): "https://www.Hotel.com/book" -> "www.hotel.com". Looser
 * than `normalizeHost`, because this is only compared with the Origin of a page, never put in DNS: test names
 * (.example, .test) and "localhost" are fine. Returns null for anything that isn't a host name, and for IP addresses.
 */
export function embedDomain(input: string): string | null {
  const raw = input.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (raw === 'localhost') return raw;
  if (!raw || raw.length > 253 || !raw.includes('.') || /^[\d.]+$/.test(raw)) return null;
  const labels = raw.split('.');
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return null;
  if (!/^[a-z]{2,63}$|^xn--[a-z0-9-]+$/.test(labels.at(-1)!)) return null;
  return raw;
}

/** True when `host` is `domain` or one of its subdomains ("www.hotel.com" is covered by "hotel.com"). */
export function hostCovered(host: string, domain: string): boolean {
  const h = host.toLowerCase();
  const d = domain.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

/** A record name as a registrar wants it: relative to the domain, "@" for the domain itself. */
export function relativeName(name: string, apex: string): string {
  const n = name.toLowerCase().replace(/\.$/, '');
  if (n === apex) return '@';
  return n.endsWith(`.${apex}`) ? n.slice(0, -apex.length - 1) : n;
}

/**
 * Cleans what someone typed as their domain ("https://www.Example.com/tours" -> "www.example.com").
 * Returns null when it isn't a public host name (an IP address, one label, a reserved or local name).
 */
export function normalizeHost(input: string): string | null {
  let raw = input.trim().toLowerCase();
  if (!raw) return null;
  raw = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  let host: string;
  try {
    host = new URL(`http://${raw}`).hostname;
  } catch {
    return null;
  }
  if (host.length > 253 || !host.includes('.')) return null;
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  const labels = host.split('.');
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return null;
  if (/\.(example|invalid|local|localhost|test|internal|arpa|onion)$/.test(host) || /^(example)\.(com|net|org)$/.test(apexOf(host))) return null;
  if (!/^[a-z]{2,63}$|^xn--[a-z0-9-]+$/.test(labels.at(-1)!)) return null;
  return host;
}
