/** API client. Locally the session token is a signed dev token; in production it's a Firebase ID token. */

export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8787';
export const AUTH_URL: string = (import.meta.env.VITE_AUTH_URL as string | undefined) ?? API_URL;

const KEY = 'makana.session';

interface Session {
  kind: 'session' | 'firebase';
  token: string;
  expiresAt?: string;
}

let session: Session | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
})();
const listeners = new Set<() => void>();
export const onAuthChange = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
const emit = () => listeners.forEach((f) => f());

export const signedIn = () => !!session;

async function firebaseAuth() {
  const { initializeApp, getApps } = await import('firebase/app');
  const { getAuth } = await import('firebase/auth');
  const app = getApps()[0] ?? initializeApp({ apiKey: import.meta.env.VITE_FIREBASE_API_KEY, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID });
  return getAuth(app);
}

async function bearer(): Promise<string | null> {
  if (!session) return null;
  if (session.kind === 'session') return session.token;
  const auth = await firebaseAuth();
  await auth.authStateReady();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function parse(res: Response) {
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    if (res.status === 401 && session) {
      session = null;
      localStorage.removeItem(KEY);
      emit();
    }
    // Validation errors list fields; theme errors list files (shown by the caller).
    const issues = (json?.error?.details?.issues ?? []) as { path?: (string | number)[]; message: string }[];
    const fields = issues.filter((i) => Array.isArray(i.path));
    const msg = json?.error?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, fields.length ? `${msg}: ${fields.map((i) => `${i.path!.join('.') || 'value'} ${i.message.toLowerCase()}`).join('; ')}` : msg, json?.error?.details);
  }
  return json;
}

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { raw?: Blob | ArrayBuffer | Uint8Array; type?: string; signal?: AbortSignal } = {}): Promise<T> {
  const token = await bearer();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (opts.raw) {
    headers['content-type'] = opts.type ?? 'application/octet-stream';
    payload = opts.raw as BodyInit;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API_URL}/v1${path}`, { method, headers, body: payload, signal: opts.signal });
  return parse(res);
}
export const get = <T = any>(path: string, signal?: AbortSignal) => api<T>('GET', path, undefined, { signal });

/** Downloads a file that needs the session token (e.g. a theme .zip). */
export async function download(path: string, filename: string) {
  const token = await bearer();
  const res = await fetch(`${API_URL}/v1${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) await parse(res);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function startSignIn(email: string): Promise<{ devCode?: string }> {
  const res = await fetch(`${AUTH_URL}/v1/auth/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  return parse(res);
}

export async function verifySignIn(email: string, code: string) {
  const res = await fetch(`${AUTH_URL}/v1/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code }) });
  const out = await parse(res);
  if (out.kind === 'custom') {
    const { signInWithCustomToken } = await import('firebase/auth');
    await signInWithCustomToken(await firebaseAuth(), out.token);
    session = { kind: 'firebase', token: '' };
  } else session = { kind: 'session', token: out.token, expiresAt: new Date(Date.now() + out.expiresIn * 1000).toISOString() };
  localStorage.setItem(KEY, JSON.stringify(session));
  emit();
}

export async function signOut() {
  if (session?.kind === 'firebase') {
    const { signOut: so } = await import('firebase/auth');
    await so(await firebaseAuth());
  }
  session = null;
  localStorage.removeItem(KEY);
  emit();
}

/* ---------- shapes returned by the API ---------- */

export type Role = 'owner' | 'admin' | 'sales' | 'captain' | 'guide' | 'accountant' | 'designer';
export type Level = 'none' | 'view' | 'full';
export interface Me {
  user: { id: string; email: string; name: string; staff: boolean };
  accounts: { id: string; name: string; handle: string; kind: string; role: Role }[];
}
export interface AccountInfo {
  account: { id: string; name: string; handle: string; kind: string; timezone: string; currency: string; locale: string; contactEmail: string; phone?: string };
  role: Role;
  permissions: Record<string, Level>;
}
export interface ImageRef {
  mediaId?: string;
  src: string;
  alt: string;
  width?: number;
  height?: number;
}
export interface Seo {
  title: string;
  description: string;
  noindex: boolean;
}
export interface Tour {
  id: string;
  name: string;
  slug: string;
  status: 'draft' | 'active' | 'archived';
  source: 'own' | 'resale';
  subtitle: string;
  description: string;
  highlights: string[];
  knowBefore: string[];
  faq: { q: string; a: string }[];
  durationMinutes: number;
  priceFrom: number;
  priceUnit: string;
  times: string[];
  capacity: number;
  categoryIds: string[];
  images: ImageRef[];
  location: { name: string; address: string; notes: string };
  rating?: { score: number; count: number } | null;
  template: string;
  seo: Seo;
  createdAt: string;
  updatedAt: string;
}
export interface Category {
  id: string;
  name: string;
  slug: string;
  status: 'published' | 'hidden';
  description: string;
  image?: ImageRef | null;
  gallery: ImageRef[];
  /** The account's order, 0 first (#22). */
  position: number;
  sort: string;
  tourOrder: string[];
  template: string;
  seo: Seo;
}
export interface Media {
  id: string;
  key: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
  width?: number;
  height?: number;
  alt: string;
  createdAt: string;
}
export interface DnsRecord {
  type: 'A' | 'AAAA' | 'CNAME' | 'TXT';
  name: string;
  value: string;
  purpose: 'point' | 'verify' | 'certificate';
  required: boolean;
  found: boolean;
  other: string[];
}
export interface SiteDomain {
  host: string;
  primary: boolean;
  status: 'pending-dns' | 'issuing-certificate' | 'active' | 'error';
  managed: boolean;
  token?: string;
  records?: DnsRecord[];
  addedAt?: string;
  checkedAt?: string | null;
  verifiedAt?: string | null;
  certAt?: string | null;
  liveAt?: string | null;
  certExpiresAt?: string | null;
  problem?: string | null;
}
export interface Site {
  id: string;
  name: string;
  handle: string;
  status: string;
  domains: SiteDomain[];
  security?: { forceHttps: boolean; hsts: boolean };
  /** GA4 and Meta pixel IDs, '' when not connected (#17); missing on sites made before it. */
  analytics?: { ga4: string; metaPixel: string };
  mainThemeId: string;
  liveVersion: number | null;
  publishedAt: string | null;
  /** Publish catalog changes automatically (#20); missing (off) on sites made before it. */
  autoPublish?: boolean;
  tours: 'all' | string[];
  tourPrefix: string;
  categoryPrefix: string;
  url: string;
}
/** GET /sites: each site with what its card on the Websites list shows (#16). */
export interface SiteCard extends Site {
  /** The main theme's look (packages/themes/src/preview.ts): menu band, buttons, and the hero's image or placeholder art. */
  preview: { brand: string; accent: string; scene: string; image: string | null };
  /** Pages in the live build; null when the site isn't published. */
  pages: number | null;
}
export interface Page {
  id: string;
  title: string;
  path: string;
  template: string;
  status: 'draft' | 'published';
  system: boolean;
  seo: Seo;
  updatedAt: string;
}
export interface MenuItem {
  title: string;
  url: string;
  items?: MenuItem[];
}
export interface Menu {
  handle: string;
  title: string;
  items: MenuItem[];
}
export interface Redirect {
  id: string;
  from: string;
  to: string;
  createdAt: string;
}
export interface Theme {
  id: string;
  name: string;
  role: 'main' | 'unpublished';
  base: { kind: string; name: string; version: string; key: string };
  rev: number;
  customized: number;
  added: number;
  updatedAt: string;
  updatedBy: string;
}
/** GET /sites/traffic: one row per site, last 30 days. Visits are counted by the sites' beacons (services/api/src/visits.ts). */
export interface SiteVisits {
  id: string;
  visits: number;
  orders: number;
  /** Orders ÷ visits. */
  rate: number;
  /** Cents, net of refunds; null for roles that can't see orders. */
  revenue: number | null;
  prevVisits: number;
}
/** GET /sites/:s/traffic?days=7|30|90: the site's totals, the days before for comparison, visits per day and top pages. */
export interface SiteTraffic extends Omit<SiteVisits, 'prevVisits'> {
  days: number;
  from: string;
  to: string;
  prev: { visits: number; orders: number; rate: number; revenue: number | null };
  series: { day: string; visits: number; orders: number }[];
  pages: { path: string; visits: number; orders: number; rate: number }[];
  otherVisits: number;
}
/** GET /sites/:s/status (#18): what the site page's header and Overview tab check besides traffic. */
/** The site page's Embeds tab (#19, GET /sites/:s/embeds in services/api/src/routes/sites.ts). */
export interface SiteEmbeds {
  /** The components script for any website, and the account handle that goes in its data-account. */
  script: string;
  account: string;
  /** The site's theme colours, for the live preview. */
  colors: { brand: string; accent: string };
  /** Tours the site sells, for the snippets and the preview. */
  tours: { id: string; slug: string; name: string }[];
  /** Each Makana site's address: the components always load there. */
  hosted: { site: string; name: string; host: string }[];
  /** The account's allowed sites (shared by all its websites), with the credited reseller's name. */
  allowed: { domain: string; partnerId: string; partner: string; addedAt: string; addedBy: string }[];
  resellers: { id: string; name: string; status: string }[];
}
export interface SiteStatus {
  /** Edits since the live version (pendingChanges in services/api/src/sites.ts); null when never published. */
  changes: number | null;
  /** Pages listed in the live build's sitemap.xml; null when never published. */
  sitemap: number | null;
  /** Tours the site sells, and the slug of one of them for the booking widget check. */
  tours: number;
  tour: string | null;
}
export interface Deploy {
  id: string;
  version: number;
  themeId: string;
  themeName: string;
  status: 'building' | 'live' | 'failed' | 'superseded';
  files: number;
  bytes: number;
  /** Pages in the build; missing on deploys made before #16. */
  pages?: number;
  error?: string;
  /** The teammate's email, or `auto` for an automatic publish of catalog changes (#20). */
  by: string;
  byName?: string;
  auto?: 'tour' | 'category';
  /** What it changed (labels, the first 20); null for the first publish; missing on deploys made before #20. */
  changes?: string[] | null;
  changeCount?: number;
  /** Where a build is while it runs (the publish dialog's steps). */
  step?: 'render' | 'upload' | 'switch';
  durationMs?: number;
  /** The last time someone rolled back or forward to it. */
  restored?: { by: string; at: string };
  /** Its files were deleted (only the newest 10 versions are kept). */
  pruned?: boolean;
  createdAt: string;
}
export interface Member {
  uid: string;
  email: string;
  name: string;
  role: Role;
  status: 'invited' | 'active';
  createdAt: string;
}
export interface CheckIssue {
  severity: 'error' | 'warning' | 'info';
  check: string;
  file: string;
  line?: number;
  message: string;
}
