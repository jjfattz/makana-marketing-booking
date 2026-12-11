/** Shared helpers for the API: errors, paths, auth context, validation and HTML sanitizing. */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { can, type Area, type Role, type Account, type Member, type User, z } from '@makana/core';
import type { Platform, SessionClaims } from '@makana/platform';
import { touchSession } from './support.ts';

export class HttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const notFound = (what = 'Not found') => new HttpError(404, what);
export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const forbidden = (msg = "You don't have access to this") => new HttpError(403, msg);
export const conflict = (msg: string) => new HttpError(409, msg);

/* ---------- Firestore paths ---------- */

export const emailKey = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 40);
export const P = {
  user: (uid: string) => `users/${uid}`,
  userEmail: (email: string) => `userEmails/${emailKey(email)}`,
  account: (a: string) => `accounts/${a}`,
  accountHandle: (h: string) => `accountHandles/${h}`,
  member: (a: string, uid: string) => `accounts/${a}/members/${uid}`,
  members: (a: string) => `accounts/${a}/members`,
  tour: (a: string, id: string) => `accounts/${a}/tours/${id}`,
  tours: (a: string) => `accounts/${a}/tours`,
  category: (a: string, id: string) => `accounts/${a}/categories/${id}`,
  categories: (a: string) => `accounts/${a}/categories`,
  media: (a: string, id: string) => `accounts/${a}/media/${id}`,
  medias: (a: string) => `accounts/${a}/media`,
  site: (a: string, s: string) => `accounts/${a}/sites/${s}`,
  sites: (a: string) => `accounts/${a}/sites`,
  /** Visits per day: { day, visits, pages: { "/path": n } }, written by `VisitCounter`. */
  siteStats: (a: string, s: string) => `accounts/${a}/sites/${s}/stats`,
  siteStat: (a: string, s: string, day: string) => `accounts/${a}/sites/${s}/stats/${day}`,
  siteHandle: (h: string) => `siteHandles/${h}`,
  host: (host: string) => `hosts/${host.toLowerCase()}`,
  /** Certificates of removed custom domains, until Certificate Manager confirms they're gone. */
  domainCleanup: (host: string) => `domainCleanup/${host.toLowerCase()}`,
  page: (a: string, s: string, id: string) => `accounts/${a}/sites/${s}/pages/${id}`,
  pages: (a: string, s: string) => `accounts/${a}/sites/${s}/pages`,
  menu: (a: string, s: string, h: string) => `accounts/${a}/sites/${s}/menus/${h}`,
  menus: (a: string, s: string) => `accounts/${a}/sites/${s}/menus`,
  redirect: (a: string, s: string, id: string) => `accounts/${a}/sites/${s}/redirects/${id}`,
  redirects: (a: string, s: string) => `accounts/${a}/sites/${s}/redirects`,
  theme: (a: string, s: string, t: string) => `accounts/${a}/sites/${s}/themes/${t}`,
  themes: (a: string, s: string) => `accounts/${a}/sites/${s}/themes`,
  deploy: (a: string, s: string, id: string) => `accounts/${a}/sites/${s}/deploys/${id}`,
  deploys: (a: string, s: string) => `accounts/${a}/sites/${s}/deploys`,
  submission: (a: string, id: string) => `accounts/${a}/formSubmissions/${id}`,
  /* booking */
  settings: (a: string) => `accounts/${a}/config/settings`,
  counter: (a: string, name: string) => `accounts/${a}/counters/${name}`,
  customers: (a: string) => `accounts/${a}/customers`,
  customer: (a: string, id: string) => `accounts/${a}/customers/${id}`,
  orders: (a: string) => `accounts/${a}/orders`,
  order: (a: string, id: string) => `accounts/${a}/orders/${id}`,
  bookings: (a: string) => `accounts/${a}/bookings`,
  booking: (a: string, id: string) => `accounts/${a}/bookings/${id}`,
  sessions: (a: string) => `accounts/${a}/sessions`,
  session: (a: string, id: string) => `accounts/${a}/sessions/${id}`,
  addons: (a: string) => `accounts/${a}/addons`,
  addon: (a: string, id: string) => `accounts/${a}/addons/${id}`,
  fields: (a: string) => `accounts/${a}/customFields`,
  field: (a: string, key: string) => `accounts/${a}/customFields/${key}`,
  promos: (a: string) => `accounts/${a}/promos`,
  promo: (a: string, id: string) => `accounts/${a}/promos/${id}`,
  autos: (a: string) => `accounts/${a}/autoDiscounts`,
  auto: (a: string, id: string) => `accounts/${a}/autoDiscounts/${id}`,
  giftcards: (a: string) => `accounts/${a}/giftCards`,
  giftcard: (a: string, id: string) => `accounts/${a}/giftCards/${id}`,
  partners: (a: string) => `accounts/${a}/partners`,
  partner: (a: string, id: string) => `accounts/${a}/partners/${id}`,
  notifications: (a: string) => `accounts/${a}/notifications`,
  notification: (a: string, id: string) => `accounts/${a}/notifications/${id}`,
  templates: (a: string) => `accounts/${a}/emailTemplates`,
  template: (a: string, id: string) => `accounts/${a}/emailTemplates/${id}`,
  messages: (a: string) => `accounts/${a}/messages`,
  message: (a: string, id: string) => `accounts/${a}/messages/${id}`,
  apiKeys: (a: string) => `accounts/${a}/apiKeys`,
  apiKey: (a: string, id: string) => `accounts/${a}/apiKeys/${id}`,
  /** API keys by the SHA-256 of the secret, so a request can find its account. */
  apiKeyIndex: (hash: string) => `apiKeyIndex/${hash}`,
  /** Markers for scheduled work already done, such as one day's summary. */
  job: (a: string, id: string) => `accounts/${a}/jobs/${id}`,
  /** Texts sent per month, for the plan's usage meter. */
  usage: (a: string, month: string) => `accounts/${a}/usage/${month}`,
  /** The Makana plan subscription (Stripe Billing) and its invoices. */
  billing: (a: string) => `accounts/${a}/config/billing`,
  invoices: (a: string) => `accounts/${a}/invoices`,
  invoice: (a: string, id: string) => `accounts/${a}/invoices/${id}`,
  webhooks: (a: string) => `accounts/${a}/webhooks`,
  webhook: (a: string, id: string) => `accounts/${a}/webhooks/${id}`,
  deliveries: (a: string) => `accounts/${a}/webhookDeliveries`,
  delivery: (a: string, id: string) => `accounts/${a}/webhookDeliveries/${id}`,
  audits: (a: string) => `accounts/${a}/audit`,
  audit: (a: string, id: string) => `accounts/${a}/audit/${id}`,
  payLink: (token: string) => `payLinks/${token}`,
  /** Seats held while a guest checks out on a website. */
  holds: (a: string) => `accounts/${a}/holds`,
  hold: (a: string, id: string) => `accounts/${a}/holds/${id}`,
  /* Makana HQ */
  requests: () => 'hqRequests',
  request: (id: string) => `hqRequests/${id}`,
  tickets: () => 'hqTickets',
  ticket: (id: string) => `hqTickets/${id}`,
  supportSessions: () => 'hqSupportSessions',
  supportSession: (uid: string) => `hqSupportSessions/${uid}`,
  plans: () => 'hqPlans',
  plan: (id: string) => `hqPlans/${id}`,
  coupons: () => 'hqCoupons',
  coupon: (id: string) => `hqCoupons/${id}`,
  hqAudits: () => 'hqAudit',
  hqAudit: (id: string) => `hqAudit/${id}`,
  hqCounter: (name: string) => `hqCounters/${name}`
};

/** A record of the account a host serves, read by the edge on every request. */
export interface HostRecord {
  accountId: string;
  siteId: string;
  version: number | null;
  primary: string;
  /** Redirect http:// to https:// (the site's Force HTTPS). Missing means yes. */
  https?: boolean;
  /** Send Strict-Transport-Security. Missing means yes. */
  hsts?: boolean;
}

/* ---------- request context ---------- */

export type Env = {
  Variables: {
    claims: SessionClaims;
    user: User;
    /** Set when the request signs in with an API key instead of a person's session. */
    apiKey?: { accountId: string; id: string; scope: 'read' | 'write' };
    account: Account;
    member: Member;
    role: Role;
  };
};

export function authenticate(p: Platform): MiddlewareHandler<Env> {
  return async (c, next) => {
    // Behind API Gateway the gateway sends its own identity token in Authorization and moves the caller's here.
    const h = c.req.header('x-forwarded-authorization') ?? c.req.header('authorization') ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) throw new HttpError(401, 'Sign in to continue');
    if (/^sk_(live|test)_/.test(token)) return keyAuth(p, c, token, next);
    let claims: SessionClaims;
    try {
      claims = await p.verifier.verify(token);
    } catch {
      throw new HttpError(401, 'Your sign-in has expired. Sign in again.');
    }
    const user = await p.db.get<User>(P.user(claims.uid));
    if (!user) throw new HttpError(401, 'Your sign-in has expired. Sign in again.');
    c.set('claims', claims);
    c.set('user', user);
    await next();
  };
}

/** Loads the account in :a and the caller's membership. Makana staff can open any account. */
/** What each API key scope may do: read keys act as an Accountant, write keys as a Sales rep. */
export const KEY_ROLE: Record<'read' | 'write', Role> = { read: 'accountant', write: 'sales' };

async function keyAuth(p: Platform, c: Context<Env>, secret: string, next: () => Promise<void>) {
  const hash = createHash('sha256').update(secret).digest('hex');
  const idx = await p.db.get<{ accountId: string; keyId: string }>(P.apiKeyIndex(hash));
  const key = idx ? await p.db.get<{ id: string; name: string; scope: 'read' | 'write'; hash: string; lastUsedAt: string | null; createdAt: string }>(P.apiKey(idx.accountId, idx.keyId)) : null;
  if (!idx || !key || key.hash !== hash) throw new HttpError(401, 'This API key isn’t valid. It may have been revoked.');
  const now = new Date().toISOString();
  if (!key.lastUsedAt || Date.parse(now) - Date.parse(key.lastUsedAt) > 60_000) await p.db.update(P.apiKey(idx.accountId, key.id), { lastUsedAt: now });
  const uid = `key:${key.id}`;
  c.set('claims', { uid, email: '', staff: false } as SessionClaims);
  c.set('user', { id: uid, email: '', name: `API key · ${key.name}`, staff: false, accountIds: [idx.accountId], createdAt: key.createdAt } as User);
  c.set('apiKey', { accountId: idx.accountId, id: key.id, scope: key.scope });
  await next();
}

export function withAccount(p: Platform): MiddlewareHandler<Env> {
  return async (c, next) => {
    const a = c.req.param('a');
    if (!a) throw notFound();
    const user = c.get('user');
    const [account, member] = await p.db.getMany<any>([P.account(a), P.member(a, user.id)]);
    if (!account) throw notFound('Account not found');
    let m = member as Member | null;
    const key = c.get('apiKey');
    if (key) {
      if (key.accountId !== a) throw forbidden('This API key belongs to another account');
      m = { uid: user.id, email: '', name: user.name, role: KEY_ROLE[key.scope], status: 'active', createdAt: user.createdAt };
    }
    if (!m && user.staff) {
      // Support mode: staff act as an Admin (read-only by default is planned), and the session is tracked and logged.
      m = { uid: user.id, email: user.email, name: user.name, role: 'admin', status: 'active', createdAt: account.createdAt };
      await touchSession(p, user, account as Account);
    }
    if (!m) throw forbidden();
    if (account.status === 'suspended' && !user.staff) throw forbidden('This account is suspended. Contact Makana support.');
    c.set('account', account as Account);
    c.set('member', m);
    c.set('role', m.role);
    await next();
  };
}

export function need(area: Area, lvl: 'view' | 'full' = 'view'): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (!can(c.get('role'), area, lvl)) throw forbidden(`Your role can't ${lvl === 'full' ? 'change' : 'see'} this`);
    await next();
  };
}

export async function body<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('The request body must be JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const issues = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw badRequest(issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('; '), issues);
  }
  return r.data;
}

/* ---------- signed tokens for previews and asset links ---------- */

export function signToken(secret: string, payload: Record<string, unknown>, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function readToken<T>(secret: string, token: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (typeof p.exp !== 'number' || p.exp < Date.now() / 1000) return null;
    return p as T;
  } catch {
    return null;
  }
}

/* ---------- HTML sanitizing for tour descriptions ---------- */

const ALLOWED = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'h4', 'blockquote']);
/** Keeps simple formatting and safe links. Everything else is dropped, keeping its text. */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-z0-9]+)\b([^>]*)>/gi, (m, tag: string, attrs: string) => {
      const t = tag.toLowerCase();
      if (!ALLOWED.has(t)) return '';
      if (m.startsWith('</')) return `</${t}>`;
      if (t === 'a') {
        const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
        const url = (href?.[2] ?? href?.[3] ?? href?.[4] ?? '').trim();
        if (!/^(https?:|mailto:|tel:|\/|#)/i.test(url)) return '<a>';
        return `<a href="${url.replace(/"/g, '&quot;')}">`;
      }
      return t === 'br' ? '<br>' : `<${t}>`;
    });
}

/** Rejects SVGs that could run script when opened directly. */
export function unsafeSvg(svg: string): boolean {
  return /<script|\bon[a-z]+\s*=|javascript:|<foreignObject|<iframe|<embed|<object/i.test(svg);
}
