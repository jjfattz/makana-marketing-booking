/** Makana HQ, for Makana staff: platform overview, access requests, accounts, domains and services, support, plans and the staff audit log. */
import { Hono } from 'hono';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  AccessRequest,
  Plan,
  PlanCoupon,
  addDays,
  dayIn,
  fmtDate,
  isReservedHandle,
  newId,
  nowIso,
  slugify,
  z,
  type Account,
  type AccountSettings,
  type Member,
  type Order,
  type Site,
  type SupportTicket,
  type User
} from '@makana/core';
import type { Platform, ServiceStats } from '@makana/platform';
import { P, body, badRequest, conflict, forbidden, notFound, type Env } from '../lib.ts';
import { addMember } from './account.ts';
import { provisionAccount } from '../provision.ts';
import { createSite } from '../sites.ts';
import { checkDomain } from '../domains.ts';
import { auditLog } from '../booking.ts';
import type { ThemeStore } from '../theme-store.ts';
import { activeSessions, createTicket, endSession, hqAudit, ownerEmail, startSession } from '../support.ts';
import { plansOf } from './settings.ts';
import { dueWords, ensureConnected, feeRules, MIN_FEE, onboardingUrls } from '../connect.ts';
import { billingOf, changePlan, FIRST_MONTH_FREE, monthlyRevenue, setCoupon, startPlan, TRIAL_DAYS } from '../billing.ts';

const NewAccount = z.object({
  name: z.string().trim().min(1).max(120),
  handle: z.string().optional(),
  kind: z.enum(['operator', 'reseller', 'both']).default('operator'),
  ownerEmail: z.string().email(),
  ownerName: z.string().max(120).default(''),
  plan: z.string().default('starter'),
  timezone: z.string().default('Pacific/Honolulu'),
  invite: z.boolean().default(true),
  /** A free address for the first website. Without one, `site: true` picks a free address from the name. */
  siteHandle: z.string().optional(),
  site: z.boolean().default(false),
  /** A 100% coupon on the first paid month, after the free trial. */
  waiveFirstMonth: z.boolean().default(false)
});

/** One provisioning step as it actually ran, for the "Creating …" dialog in HQ. */
export interface ProvisionStep {
  key: 'workspace' | 'payments' | 'plan' | 'website' | 'content' | 'invite';
  title: string;
  detail: string;
  state: 'done' | 'failed' | 'skipped' | 'planned';
}

/**
 * Creates an account with its owner, starter content and (optionally) a website on a free address, and says what
 * each step did. Only the workspace step can fail the whole call; a failed website or email leaves a working account
 * and is reported as a failed step. Used by HQ and the seed script.
 */
export async function createAccount(p: Platform, store: ThemeStore | null, b: z.input<typeof NewAccount>, by: string): Promise<{ account: Account; steps: ProvisionStep[] }> {
  const x = NewAccount.parse(b);
  const id = newId(12);
  const wanted = slugify(x.handle || x.name).slice(0, 40);
  if (wanted.length < 2) throw badRequest('Choose a longer handle');
  // A handle staff typed must be free; one taken from the business name gets a number added instead.
  let handle = '';
  for (let i = 0; i < (x.handle ? 1 : 20) && !handle; i++) {
    const h = i ? `${wanted.slice(0, 36)}-${i + 1}` : wanted;
    try {
      await p.db.create(P.accountHandle(h), { accountId: id });
      handle = h;
    } catch {
      /* taken */
    }
  }
  if (!handle) throw conflict(`The handle ${wanted} is taken`);
  const account: Account = { id, name: x.name, handle, kind: x.kind, status: 'active', plan: x.plan, timezone: x.timezone, currency: 'USD', locale: 'en-US', contactEmail: x.ownerEmail, createdAt: nowIso(), updatedAt: nowIso() };
  await p.db.set(P.account(id), account);
  await provisionAccount(p, id, x.name, x.ownerEmail);
  const owner = await addMember(p, id, x.ownerEmail, x.ownerName, 'owner');
  const who = owner.name || owner.email;
  const steps: ProvisionStep[] = [{ key: 'workspace', title: 'Create workspace', detail: `Account record, default roles, owner seat for ${who}`, state: 'done' }];
  try {
    const stripe = await ensureConnected(p, account);
    steps.push({ key: 'payments', title: 'Create Stripe connected account', detail: `Express account ${stripe}. The owner finishes Stripe’s verification from the welcome checklist.`, state: 'done' });
  } catch (e) {
    steps.push({ key: 'payments', title: 'Create Stripe connected account', detail: `${(e as Error).message}. The owner can still connect Stripe from Settings → Payments & payouts.`, state: 'failed' });
  }
  try {
    const plan = (await plansOf(p)).find((y) => y.id === account.plan);
    const b = await startPlan(p, account, { coupon: x.waiveFirstMonth ? FIRST_MONTH_FREE.id : undefined });
    steps.push({ key: 'plan', title: 'Start the Makana plan', detail: `${plan?.name ?? account.plan} in Stripe Billing (${b.subscription}), ${TRIAL_DAYS}-day free trial with no card${x.waiveFirstMonth ? ', then the first month free' : ''}`, state: 'done' });
  } catch (e) {
    steps.push({ key: 'plan', title: 'Start the Makana plan', detail: `${(e as Error).message}. The owner can start it from Settings → Makana plan.`, state: 'failed' });
  }
  if (store && (x.siteHandle || x.site)) {
    try {
      const site = await createSite(p, store, account, { name: x.name, handle: x.siteHandle || undefined }, by);
      steps.push({ key: 'website', title: 'Create website', detail: `Free address ${site.domains[0]?.host ?? ''} with the Harbor theme, as a draft`, state: 'done' });
    } catch (e) {
      steps.push({ key: 'website', title: 'Create website', detail: `${(e as Error).message} Add one from the account’s Websites page.`, state: 'failed' });
    }
  } else steps.push({ key: 'website', title: 'Create website', detail: 'No free address chosen. Add one from the account’s Websites page.', state: 'skipped' });
  steps.push({ key: 'content', title: 'Load starter content', detail: 'Email & SMS messages, Hawaii GET tax rate, cancellation policies and waivers', state: 'done' });
  if (x.invite) {
    try {
      await p.mailer.send({ to: owner.email, subject: `Your Makana account for ${x.name} is ready`, text: `Aloha${x.ownerName ? ` ${x.ownerName.split(' ')[0]}` : ''},\n\nYour Makana workspace for ${x.name} is ready. Sign in with this email address at ${p.config.dashboardUrl}. We'll email you a 6-digit code; there's no password.\n\nMahalo,\nMakana`, category: 'welcome' });
      steps.push({ key: 'invite', title: `Email ${who} how to sign in`, detail: owner.email, state: 'done' });
    } catch (e) {
      steps.push({ key: 'invite', title: `Email ${who} how to sign in`, detail: `${(e as Error).message}. Resend it from Accounts.`, state: 'failed' });
    }
  } else steps.push({ key: 'invite', title: `Email ${who} how to sign in`, detail: 'Not sent. You can send it later from Accounts.', state: 'skipped' });
  return { account, steps };
}


/** Light checks on an access request. Website and email checks run for real; the registry check is left to staff. */
export async function checkRequest(r: Pick<AccessRequest, 'website' | 'email' | 'phone'>) {
  const site = r.website.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
  let website = false;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) && !isIP(site) && !/\.(example|internal|local|localhost|test)$/.test(site)) {
    try {
      // Only public addresses: never let a request form reach internal services.
      const addrs = await lookup(site, { all: true });
      if (addrs.length && addrs.every((x) => publicAddress(x.address))) {
        const res = await fetch(`https://${site}`, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
        website = res.status >= 300 && res.status < 400 ? true : res.ok && /tour|activit|book|adventure|charter|excursion|snorkel|cruise/i.test((await res.text()).slice(0, 200_000));
      }
    } catch {
      website = false;
    }
  }
  const domain = r.email.split('@')[1]?.toLowerCase() ?? '';
  return { website, email: !!site && (domain === site || site.endsWith(`.${domain}`) || domain.endsWith(`.${site}`)), business: false, phone: /^\+?[\d\s().-]{10,}$/.test(r.phone) };
}

/** Makana's Cloud Run services: `makana-<name>` in infra/terraform/run.tf. */
const CLOUD_RUN = ['api', 'auth', 'edge'];
/** Status words for HQ's audit log, as the dashboard shows them. */
const REQUEST_STATUS = { new: 'moved to New', review: 'in review', info: 'needs info', approved: 'approved', declined: 'declined' } as const;
const TICKET_STATUS = { open: 'reopened', waiting: 'waiting on customer', solved: 'solved' } as const;

/** One row of HQ's Services table (`GET /hq/services`). p95 and err are null where nothing is measured. */
interface HqService {
  n: string;
  k: string;
  p95: number | null;
  err: number | null;
  inst: string;
  health: 'Healthy' | 'Degraded' | 'Unknown' | 'Configured' | 'Not set up';
  ok: boolean;
}

export function hqRoutes(p: Platform, store: ThemeStore) {
  const r = new Hono<Env>();
  r.use('*', async (c, next) => {
    if (!c.get('user').staff) throw forbidden('Only Makana staff can use Makana HQ');
    await next();
  });
  const me = (c: { get: (k: 'user') => User }) => c.get('user').name || c.get('user').email;

  /** Totals across every account. */
  async function accountStats() {
    const accounts = await p.db.list<Account>('accounts');
    const today = dayIn('Pacific/Honolulu');
    const from = addDays(today, -29);
    const prevFrom = addDays(today, -59);
    const plans = await plansOf(p);
    return Promise.all(
      accounts.map(async (a) => {
        const [orders, sites, settings, members, billing] = await Promise.all([
          p.db.list<Order>(P.orders(a.id)),
          p.db.list<Site>(P.sites(a.id)),
          p.db.get<AccountSettings>(P.settings(a.id)),
          p.db.list<Member>(P.members(a.id)),
          billingOf(p, a.id)
        ]);
        const counted = (o: Order) => o.status !== 'cancelled' || o.paid > 0;
        const recent = orders.filter((o) => o.createdAt.slice(0, 10) >= from && counted(o));
        const gmv = recent.reduce((s, o) => s + Math.max(0, o.paid - o.refunded), 0);
        // The 30 days before, for the overview's change figures.
        const gmvPrev = orders.filter((o) => o.createdAt.slice(0, 10) >= prevFrom && o.createdAt.slice(0, 10) < from && counted(o)).reduce((s, o) => s + Math.max(0, o.paid - o.refunded), 0);
        const plan = plans.find((x) => x.id === a.plan) ?? plans[0];
        const owner = members.find((m) => m.role === 'owner');
        const ownerUser = owner ? await p.db.get<User>(P.user(owner.uid)) : null;
        const stripe = settings?.payments?.status ?? 'not-connected';
        const live = sites.filter((s) => s.status === 'live').length;
        return {
          id: a.id,
          name: a.name,
          handle: a.handle,
          kind: a.kind,
          plan: plan.id,
          planName: plan.name,
          status: a.status === 'suspended' ? 'Suspended' : stripe === 'restricted' ? 'Attention' : stripe !== 'enabled' || (!live && !orders.length && a.kind === 'operator') ? 'Onboarding' : 'Active',
          stripe: stripe === 'enabled' ? 'Enabled' : stripe === 'restricted' ? 'Restricted' : stripe === 'pending' ? 'Pending' : 'Not connected',
          sites: sites.length,
          liveSites: live,
          /** Live sites made in the last 30 days. */
          newLiveSites: sites.filter((s) => s.status === 'live' && s.createdAt.slice(0, 10) >= from).length,
          owner: owner?.name || owner?.email || '',
          ownerEmail: owner?.email ?? '',
          /** When the owner last signed in, or null if they never have (the invite is still waiting). */
          ownerSignInAt: ownerUser?.lastSignInAt ?? null,
          since: a.createdAt,
          createdAt: a.createdAt,
          suspended: a.status === 'suspended',
          /** What Stripe still needs, in plain words, and why payouts or charges are off. */
          stripeDue: dueWords(settings?.payments?.due ?? []),
          stripeReason: settings?.payments?.disabledReason ?? '',
          /** Every address of every site, for search. */
          domains: [...new Set(sites.flatMap((s) => [`${s.handle}.${p.config.siteDomain}`, ...s.domains.map((d) => d.host)]))],
          gmv,
          fees: Math.round((gmv * plan.feePct) / 100),
          gmvPrev,
          feesPrev: Math.round((gmvPrev * plan.feePct) / 100),
          orders30: recent.length,
          monthly: plan.monthly,
          /** What the subscription brings in a month (0 in a trial), and its Stripe Billing status. */
          mrr: monthlyRevenue(billing),
          billing: billing.status,
          trialEnd: billing.status === 'trialing' ? billing.trialEnd : null,
          pendingPlan: billing.pending?.plan ?? '',
          coupon: billing.coupon?.id ?? '',
          weekly: Array.from({ length: 12 }, (_, i) => {
            const start = addDays(today, -7 * (11 - i) - 6);
            const end = addDays(start, 6);
            return orders.filter((o) => o.createdAt.slice(0, 10) >= start && o.createdAt.slice(0, 10) <= end).reduce((s, o) => s + Math.max(0, o.paid - o.refunded), 0);
          })
        };
      })
    );
  }

  r.get('/hq/overview', async (c) => {
    const [stats, requests, tickets, domains, plans] = await Promise.all([accountStats(), p.db.list<AccessRequest>(P.requests()), p.db.list<SupportTicket>(P.tickets()), domainList(), plansOf(p)]);
    const svc = await services(domains);
    const today = dayIn('Pacific/Honolulu');
    const weeks = Array.from({ length: 12 }, (_, i) => {
      const start = addDays(today, -7 * (11 - i) - 6);
      return { label: `Week of ${fmtDate(start)}`, short: fmtDate(start), v: stats.reduce((s, a) => s + a.weekly[i], 0), partial: i === 11 };
    });
    const open = requests.filter((x) => ['new', 'review', 'info'].includes(x.status));
    const since90 = addDays(today, -89);
    const recentReq = requests.filter((x) => x.createdAt.slice(0, 10) >= since90);
    const funnel = [
      ['Requested', recentReq.length],
      ['Approved', recentReq.filter((x) => x.status === 'approved').length],
      ['Stripe connected', stats.filter((a) => a.since.slice(0, 10) >= since90 && a.stripe === 'Enabled').length],
      ['First site live', stats.filter((a) => a.since.slice(0, 10) >= since90 && a.liveSites > 0).length],
      ['Site on own domain', stats.filter((a) => a.since.slice(0, 10) >= since90 && domains.some((d) => d.accountId === a.id && !d.managed && d.status === 'active')).length]
    ];
    return c.json({
      accounts: stats.length,
      active: stats.filter((a) => a.status === 'Active').length,
      gmv: stats.reduce((s, a) => s + a.gmv, 0),
      fees: stats.reduce((s, a) => s + a.fees, 0),
      /** The same figures for the 30 days before, for the change shown under each KPI. */
      gmvPrev: stats.reduce((s, a) => s + a.gmvPrev, 0),
      feesPrev: stats.reduce((s, a) => s + a.feesPrev, 0),
      mrr: stats.reduce((s, a) => s + a.mrr, 0),
      paying: stats.filter((a) => a.mrr > 0).length,
      trials: stats.filter((a) => a.billing === 'trialing').length,
      liveSites: stats.reduce((s, a) => s + a.liveSites, 0),
      newLiveSites: stats.reduce((s, a) => s + a.newLiveSites, 0),
      certProblems: domains.filter((d) => d.status === 'error'),
      /** Custom domains still waiting on DNS more than 3 days after they were added. */
      dnsWaiting: domains.filter((d) => d.status === 'pending-dns' && d.addedAt && Date.now() - Date.parse(d.addedAt) > 3 * 864e5).length,
      weeks,
      funnel,
      // In the plans' own order (cheapest first), as Plans & fees lists them.
      byPlan: plans.map((x) => [x.name, stats.filter((a) => a.plan === x.id).length] as const).filter(([, n]) => n > 0),
      byKind: { operator: stats.filter((a) => a.kind === 'operator').length, reseller: stats.filter((a) => a.kind === 'reseller').length, both: stats.filter((a) => a.kind === 'both').length },
      attention: [
        ...stats.filter((a) => a.billing === 'past_due' || a.billing === 'unpaid').map((a) => ({ ic: 'wallet', tone: 'danger', title: `Plan payment failing · ${a.name}`, sub: 'Stripe Billing is retrying the card', href: `/hq/accounts?open=${a.id}` })),
        ...stats.filter((a) => a.billing === 'paused').map((a) => ({ ic: 'wallet', tone: 'warn', title: `Trial ended without a card · ${a.name}`, sub: 'Plan paused', href: `/hq/accounts?open=${a.id}` })),
        ...stats.filter((a) => a.stripe === 'Restricted').map((a) => ({ ic: 'card', tone: 'danger', title: `Stripe restricted · ${a.name}`, sub: ['Payouts paused', a.stripeDue.length ? `needs ${a.stripeDue.join(', ')}` : ''].filter(Boolean).join(' · '), href: `/hq/accounts?open=${a.id}` })),
        ...domains.filter((d) => d.status === 'error').map((d) => ({ ic: 'lock', tone: 'danger', title: `${d.liveAt ? 'Domain problem' : 'Certificate failed'} · ${d.host}`, sub: d.problem || d.account, href: '/hq/infra' })),
        // Sample numbers never raise an attention item.
        ...(svc.sample ? [] : svc.services.filter((x) => x.health === 'Degraded').map((x) => ({ ic: 'server', tone: 'warn', title: `${x.n} error rate ${x.err}%`, sub: `${x.k} · last 1 hour`, href: '/hq/infra' }))),
        ...(svc.error ? [{ ic: 'server', tone: 'warn', title: 'Service health unknown', sub: svc.error, href: '/hq/infra' }] : []),
        ...(open.length ? [{ ic: 'inbox', tone: 'info', title: `${open.length} access request${open.length === 1 ? '' : 's'} waiting`, sub: `Oldest: ${ageText(open.map((x) => x.createdAt).sort()[0])}`, href: '/hq/requests' }] : []),
        ...tickets.filter((t) => t.status === 'open' && (t.priority === 'high' || t.priority === 'urgent')).map((t) => ({ ic: 'buoy', tone: 'warn', title: `${t.id} · ${t.subject}`, sub: t.accountName, href: `/hq/support?open=${t.id}` }))
      ],
      openRequests: open.length,
      services: svc.services,
      servicesSample: svc.sample
    });
  });

  r.get('/hq/nav', async (c) => {
    const [reqs, tickets] = await Promise.all([p.db.list<AccessRequest>(P.requests()), p.db.list<SupportTicket>(P.tickets())]);
    return c.json({ requests: reqs.filter((x) => x.status === 'new' || x.status === 'review' || x.status === 'info').length, tickets: tickets.filter((t) => t.status === 'open').length });
  });

  /* ---------- access requests ---------- */

  r.get('/hq/requests', async (c) => c.json((await p.db.list<AccessRequest>(P.requests())).sort((x, y) => y.createdAt.localeCompare(x.createdAt))));
  // Checks are spelled out: the stored schema's default would turn a missing `checks` into all-false.
  r.patch('/hq/requests/:id', async (c) => {
    const b = await body(c, z.object({ status: z.enum(['new', 'review', 'info', 'approved', 'declined']).optional(), note: z.string().max(2000).optional(), checks: z.object({ website: z.boolean(), email: z.boolean(), phone: z.boolean(), business: z.boolean() }).optional() }));
    const cur = await p.db.get<AccessRequest>(P.request(c.req.param('id')));
    if (!cur) throw notFound('Request not found');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.request(cur.id), next);
    const said = [
      b.status && b.status !== cur.status && REQUEST_STATUS[b.status],
      b.note !== undefined && b.note !== cur.note && 'internal note changed',
      ...(b.checks ? (Object.keys(b.checks) as (keyof typeof b.checks)[]).filter((k) => b.checks![k] !== cur.checks[k]).map((k) => `${k} ${b.checks![k] ? 'checked' : 'unchecked'}`) : [])
    ].filter(Boolean);
    if (said.length) await hqAudit(p, me(c), `Request · ${cur.business} · ${said.join(' · ')}`);
    return c.json(next);
  });
  r.post('/hq/requests/:id/ask', async (c) => {
    const b = await body(c, z.object({ message: z.string().trim().min(1).max(4000) }));
    const cur = await p.db.get<AccessRequest>(P.request(c.req.param('id')));
    if (!cur) throw notFound('Request not found');
    if (cur.status === 'approved') throw badRequest('This request is already approved');
    await p.mailer.send({ to: cur.email, subject: 'A question about your Makana request', text: `${b.message}\n\nReply to this email and we'll pick it up.\n\nMakana`, category: 'request-info' });
    await p.db.set(P.request(cur.id), { ...cur, status: 'info', updatedAt: nowIso() });
    await hqAudit(p, me(c), `Asked ${cur.business} for more information`);
    return c.json({ ok: true });
  });
  r.post('/hq/requests/:id/decline', async (c) => {
    const b = await body(c, z.object({ reason: z.string().max(300).default(''), email: z.boolean().default(true) }));
    const cur = await p.db.get<AccessRequest>(P.request(c.req.param('id')));
    if (!cur) throw notFound('Request not found');
    if (cur.status === 'approved') throw badRequest('This request is already approved');
    if (b.email) await p.mailer.send({ to: cur.email, subject: 'Your Makana request', text: `Aloha ${cur.name.split(' ')[0]},\n\nThanks for your interest in Makana. We're not able to open an account for ${cur.business} right now.${b.reason ? `\n\n${b.reason}` : ''}\n\nMakana`, category: 'request-declined' });
    await p.db.set(P.request(cur.id), { ...cur, status: 'declined', note: [cur.note, b.reason].filter(Boolean).join('\n'), updatedAt: nowIso() });
    await hqAudit(p, me(c), `Declined request · ${cur.business}${b.reason ? ` · ${b.reason}` : ''}`);
    return c.json({ ok: true });
  });
  r.post('/hq/requests/:id/approve', async (c) => {
    const b = await body(c, z.object({ plan: z.string().default('growth'), siteHandle: z.string().trim().min(2).max(40), note: z.string().max(2000).default('') }));
    const cur = await p.db.get<AccessRequest>(P.request(c.req.param('id')));
    if (!cur) throw notFound('Request not found');
    if (cur.status === 'approved') throw badRequest('Already approved');
    if (!(await plansOf(p)).some((x) => x.id === b.plan)) throw badRequest('Unknown plan');
    const siteHandle = slugify(b.siteHandle).slice(0, 40);
    if (siteHandle.length < 2) throw badRequest('Choose a longer free address');
    if (isReservedHandle(siteHandle)) throw badRequest(`${siteHandle}.${p.config.siteDomain} is kept for Makana. Choose another free address.`);
    // Check the address first, so a taken one doesn't leave a half-made account behind.
    if (await p.db.get(P.siteHandle(siteHandle))) throw conflict(`${siteHandle}.${p.config.siteDomain} is taken. Try another address.`);
    const { account, steps } = await createAccount(p, store, { name: cur.business, kind: cur.type, ownerEmail: cur.email, ownerName: cur.name, plan: b.plan, siteHandle }, me(c));
    const next: AccessRequest = { ...cur, status: 'approved', accountId: account.id, note: [cur.note, b.note].filter(Boolean).join('\n'), updatedAt: nowIso() };
    await p.db.set(P.request(cur.id), next);
    await hqAudit(p, me(c), `Approved ${cur.business} · plan ${b.plan}`);
    return c.json({ account, request: next, steps });
  });

  /* ---------- accounts ---------- */

  r.get('/hq/accounts', async (c) => c.json((await accountStats()).sort((x, y) => x.name.localeCompare(y.name))));
  r.post('/hq/accounts', async (c) => {
    const { account, steps } = await createAccount(p, store, await c.req.json(), me(c));
    await hqAudit(p, me(c), `Created account ${account.name} · plan ${account.plan}`);
    return c.json({ ...account, steps }, 201);
  });
  r.patch('/hq/accounts/:id', async (c) => {
    const b = await body(
      c,
      z.object({
        plan: z.string().optional(),
        /** now: prorated at once; renewal: when the paid month ends. Default: upgrades now, downgrades at renewal. */
        when: z.enum(['now', 'renewal']).optional(),
        /** A coupon id to put on the subscription, or '' to take it off. */
        coupon: z.string().optional(),
        status: z.enum(['active', 'suspended']).optional(),
        note: z.string().max(400).default('')
      })
    );
    const a = await p.db.get<Account>(P.account(c.req.param('id')));
    if (!a) throw notFound('Account not found');
    const said: string[] = [];
    if (b.plan && b.plan !== a.plan) {
      // Through Stripe Billing: if Stripe refuses (a declined upgrade), nothing changes.
      const r = await changePlan(p, a, b.plan, { when: b.when });
      said.push(`Changed plan ${a.plan} → ${b.plan}${r.effective === 'now' ? '' : ` from ${r.effective.slice(0, 10)}`}`);
    }
    if (b.coupon !== undefined) {
      await setCoupon(p, (await p.db.get<Account>(P.account(a.id)))!, b.coupon.trim().toUpperCase());
      said.push(b.coupon ? `Coupon ${b.coupon.toUpperCase()}` : 'Removed coupon');
    }
    if (b.status) {
      await p.db.update(P.account(a.id), { status: b.status, updatedAt: nowIso() });
      said.push(b.status === 'suspended' ? 'Suspended' : 'Reactivated');
    }
    if (said.length) await hqAudit(p, me(c), `${said.join(' · ')} · ${a.name}${b.note ? ` · ${b.note}` : ''}`);
    return c.json({ ...(await p.db.get<Account>(P.account(a.id)))!, billing: await billingOf(p, a.id) });
  });
  r.post('/hq/accounts/:id/invite', async (c) => {
    const a = await p.db.get<Account>(P.account(c.req.param('id')));
    if (!a) throw notFound('Account not found');
    const owner = (await p.db.list<Member>(P.members(a.id))).find((m) => m.role === 'owner');
    if (!owner) throw badRequest('This account has no owner');
    await p.mailer.send({ to: owner.email, subject: `Sign in to ${a.name} on Makana`, text: `Sign in with this email address at ${p.config.dashboardUrl}. We'll email you a code; there's no password.`, category: 'team-invite' });
    await hqAudit(p, me(c), `Resent owner invite · ${a.name}`);
    return c.json({ ok: true });
  });
  /**
   * Emails the owner a link to finish Stripe onboarding, creating the Express account first if needed. The link opens
   * Settings → Payments & payouts after sign-in, which makes a fresh Stripe link each time: Stripe's own links
   * expire within minutes and would let anyone holding one change the payout bank, so they're never emailed.
   */
  r.post('/hq/accounts/:id/stripe-link', async (c) => {
    const a = await p.db.get<Account>(P.account(c.req.param('id')));
    if (!a) throw notFound('Account not found');
    const owner = (await p.db.list<Member>(P.members(a.id))).find((m) => m.role === 'owner');
    if (!owner) throw badRequest('This account has no owner');
    const stripe = await ensureConnected(p, a);
    const url = onboardingUrls(p, a.id).refreshUrl;
    await p.mailer.send({
      to: owner.email,
      subject: `Finish setting up payments for ${a.name}`,
      text: `Aloha${owner.name ? ` ${owner.name.split(' ')[0]}` : ''},\n\nStripe needs a few details before ${a.name} can take card payments and receive payouts. Sign in and continue to Stripe here:\n\n${url}\n\nIt takes about 5 minutes.\n\nMahalo,\nMakana`,
      category: 'stripe-onboarding'
    });
    await hqAudit(p, me(c), `Sent Stripe onboarding link · ${a.name}`);
    return c.json({ url, to: owner.email, stripeAccount: stripe });
  });
  /** Starts a support session (logged in the business's audit log and HQ's); the Accounts drawer calls this before opening the account. */
  r.post('/hq/accounts/:id/support', async (c) => {
    const a = await p.db.get<Account>(P.account(c.req.param('id')));
    if (!a) throw notFound('Account not found');
    return c.json(await startSession(p, c.get('user'), a));
  });

  /* ---------- domains and services ---------- */

  /** Every domain on every site, for HQ's Domains & services page and the overview. */
  async function domainList() {
    const accounts = await p.db.list<Account>('accounts');
    const out = [];
    for (const a of accounts)
      for (const s of await p.db.list<Site>(P.sites(a.id)))
        for (const d of s.domains)
          out.push({
            host: d.host,
            account: a.name,
            accountId: a.id,
            site: s.name,
            siteId: s.id,
            status: d.status,
            managed: d.managed,
            primary: d.primary,
            problem: d.problem ?? null,
            records: (d.records ?? []).map((r) => ({ type: r.type, name: r.name, found: r.found, required: r.required })),
            addedAt: d.addedAt ?? null,
            checkedAt: d.checkedAt ?? null,
            liveAt: d.liveAt ?? null,
            certExpiresAt: d.certExpiresAt ?? null
          });
    return out;
  }
  /**
   * Makana's services for HQ: the Cloud Run services with latency, errors and instances over the last hour from
   * Cloud Monitoring (sample numbers locally, `sample: true`), then what the API depends on, which is only checked for
   * being set up. `domains` is `domainList()`, for the certificate count.
   */
  async function services(domains: Awaited<ReturnType<typeof domainList>>) {
    let stats: ServiceStats[] | null = null;
    let error = '';
    try {
      stats = await p.monitoring.services(CLOUD_RUN.map((n) => `makana-${n}`));
    } catch (e) {
      error = (e as Error).message;
    }
    const prod = p.config.env === 'prod';
    const set = (ok: boolean, inst: string) => ({ p95: null, err: null, inst, health: ok ? ('Configured' as const) : ('Not set up' as const), ok });
    const certs = domains.filter((d) => !d.managed && d.certExpiresAt).length;
    const rows: HqService[] = [
      ...CLOUD_RUN.map((n, i): HqService => {
        const s = stats?.[i];
        if (!s) return { n, k: 'Cloud Run', p95: null, err: null, inst: '—', health: 'Unknown', ok: false };
        // Two decimals, as 0.04%: under 1% is the normal range and the difference matters there.
        const err = s.requests ? Math.round((s.errors / s.requests) * 10_000) / 100 : null;
        return { n, k: 'Cloud Run', p95: s.p95Ms, err, inst: s.instances == null ? '—' : String(s.instances), health: (err ?? 0) >= 1 ? 'Degraded' : 'Healthy', ok: (err ?? 0) < 1 };
      }),
      { n: 'database', k: prod ? 'Firestore' : 'Local file store', ...set(true, prod ? '—' : 'in memory · .data (local)') },
      { n: 'email', k: 'SendGrid', ...set(!prod || !!process.env.SENDGRID_API_KEY, prod ? (process.env.SENDGRID_API_KEY ? 'configured' : 'not configured') : 'console (local)') },
      { n: 'texts', k: 'Twilio', ...set(!prod || !!process.env.TWILIO_ACCOUNT_SID, prod ? (process.env.TWILIO_ACCOUNT_SID ? 'configured' : 'not configured') : 'console (local)') },
      { n: 'payments', k: 'Stripe', ...set(p.payments.kind === 'fake' || !!process.env.STRIPE_SECRET_KEY, p.payments.kind === 'fake' ? 'test cards (local)' : process.env.STRIPE_SECRET_KEY ? 'configured' : 'not configured') },
      { n: 'domain-certs', k: 'Certificate Manager', ...set(p.certs.kind !== 'missing', p.certs.kind === 'missing' ? 'not configured' : `${certs} cert${certs === 1 ? '' : 's'}${p.certs.kind === 'local' ? ' · simulated' : ''}`) }
    ];
    return {
      /** True when the Cloud Run numbers are made up (no Cloud Monitoring locally). */
      sample: p.monitoring.sample,
      /** Where the Cloud Run services run (REGION, set by Terraform); empty locally. */
      region: process.env.REGION ?? '',
      /** Why Cloud Monitoring couldn't be read, when it couldn't. */
      error,
      /** Where custom domains' certificates come from: Certificate Manager, simulated locally, or not set up. */
      certs: p.certs.kind,
      services: rows
    };
  }
  r.get('/hq/domains', async (c) => c.json(await domainList()));
  // Retry: check the records now and, if the certificate failed, ask Google for a new one.
  r.post('/hq/domains/check', async (c) => {
    const b = await body(c, z.object({ accountId: z.string(), siteId: z.string(), host: z.string() }));
    const site = await checkDomain(p, b.accountId, b.siteId, b.host.toLowerCase(), { retry: true });
    await hqAudit(p, me(c), `Re-checked domain ${b.host}`);
    return c.json(site.domains.find((d) => d.host === b.host.toLowerCase()));
  });
  r.get('/hq/services', async (c) => c.json(await services(await domainList())));

  /* ---------- support ---------- */

  r.get('/hq/tickets', async (c) => c.json((await p.db.list<SupportTicket>(P.tickets())).sort((x, y) => y.number - x.number)));
  /** Makana staff, for the assignee menus. */
  r.get('/hq/staff', async (c) => {
    const users = await p.db.list<User>('users', { where: [['staff', '==', true]] });
    return c.json(users.map((u) => ({ id: u.id, name: u.name || u.email, email: u.email })).sort((x, y) => x.name.localeCompare(y.name)));
  });
  r.post('/hq/tickets', async (c) => {
    const b = await body(c, z.object({ accountId: z.string(), subject: z.string().trim().min(1).max(200), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), assignee: z.string().max(120).default(''), details: z.string().trim().max(10000).default(''), email: z.boolean().default(true) }));
    const a = await p.db.get<Account>(P.account(b.accountId));
    if (!a) throw notFound('Account not found');
    const to = await ownerEmail(p, a);
    const t = await createTicket(p, { account: a, subject: b.subject, priority: b.priority, assignee: b.assignee, email: to, first: b.details ? { by: me(c), text: b.details, staff: true } : undefined });
    let emailed = '';
    if (b.email && to) {
      await p.mailer.send({ to, subject: `[${t.id}] ${t.subject}`, text: `${b.details || t.subject}\n\n${me(c)}, Makana support`, category: 'support' }).then(() => (emailed = to), () => undefined);
    }
    await hqAudit(p, me(c), `Opened ticket ${t.id} · ${a.name}`);
    return c.json({ ...t, emailed }, 201);
  });
  r.patch('/hq/tickets/:id', async (c) => {
    const b = await body(c, z.object({ status: z.enum(['open', 'waiting', 'solved']).optional(), assignee: z.string().max(120).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }));
    const t = await p.db.get<SupportTicket>(P.ticket(c.req.param('id')));
    if (!t) throw notFound('Ticket not found');
    const next = { ...t, ...b, updatedAt: nowIso() };
    await p.db.set(P.ticket(t.id), next);
    const said = [
      b.status && b.status !== t.status && TICKET_STATUS[b.status],
      b.assignee !== undefined && b.assignee !== t.assignee && (b.assignee ? `assigned to ${b.assignee}` : 'unassigned'),
      b.priority && b.priority !== t.priority && `priority ${b.priority}`
    ].filter(Boolean);
    if (said.length) await hqAudit(p, me(c), `Ticket ${t.id} · ${t.accountName} · ${said.join(' · ')}`);
    return c.json(next);
  });
  /** A reply, emailed to the ticket's address, or an internal note when the text starts with /note. */
  r.post('/hq/tickets/:id/reply', async (c) => {
    const b = await body(c, z.object({ text: z.string().trim().min(1).max(10000) }));
    const t = await p.db.get<SupportTicket>(P.ticket(c.req.param('id')));
    if (!t) throw notFound('Ticket not found');
    const internal = /^\/note\b/i.test(b.text);
    const text = internal ? b.text.replace(/^\/note\s*/i, '') : b.text;
    if (!text) throw badRequest('Write the note after /note');
    const at = nowIso();
    const next: SupportTicket = { ...t, messages: [...t.messages, { by: me(c), text, at, internal, staff: true }], status: internal ? t.status : 'waiting', updatedAt: at };
    await p.db.set(P.ticket(t.id), next);
    let emailed = '';
    if (!internal) {
      const a = await p.db.get<Account>(P.account(t.accountId));
      const to = t.email || (a ? await ownerEmail(p, a) : '');
      if (to) await p.mailer.send({ to, subject: `Re: [${t.id}] ${t.subject}`, text: `${text}\n\n${me(c)}, Makana support`, category: 'support' }).then(() => (emailed = to), () => undefined);
    }
    await hqAudit(p, me(c), `${internal ? 'Internal note on' : 'Replied to'} ticket ${t.id} · ${t.accountName}`);
    return c.json({ ...next, emailed });
  });
  /** Staff viewing an account they're not on, active in the last 30 minutes. */
  r.get('/hq/support/sessions', async (c) => c.json(await activeSessions(p)));
  /** Exit in the support-mode banner. */
  r.post('/hq/support/end', async (c) => {
    const s = await endSession(p, c.get('user'));
    return c.json({ ended: !!s });
  });

  /* ---------- plans and the audit log ---------- */

  r.get('/hq/plans', async (c) => {
    const [plans, stats, rules, coupons] = await Promise.all([plansOf(p), accountStats(), feeRules(p), p.db.list<PlanCoupon>(P.coupons())]);
    const on = (id: string) => stats.filter((a) => a.plan === id);
    return c.json({
      plans: plans.map((x) => ({ ...x, accounts: on(x.id).length, trials: on(x.id).filter((a) => a.billing === 'trialing').length, mrr: on(x.id).reduce((s, a) => s + a.mrr, 0) })),
      rules,
      minFee: MIN_FEE,
      trialDays: TRIAL_DAYS,
      coupons: coupons.filter((x) => x.active).map((x) => ({ ...x, accounts: stats.filter((a) => a.coupon === x.id).length }))
    });
  });
  /** Coupons staff can put on subscriptions. Removing one stops new uses; subscriptions that have it keep it. */
  r.post('/hq/coupons', async (c) => {
    const b = await body(c, PlanCoupon.omit({ active: true, createdAt: true }));
    if (b.id === FIRST_MONTH_FREE.id || (await p.db.get(P.coupon(b.id)))) throw conflict(`There’s already a coupon ${b.id}`);
    const coupon: PlanCoupon = { ...b, active: true, createdAt: nowIso() };
    await p.billing.coupon(coupon);
    await p.db.set(P.coupon(b.id), coupon);
    await hqAudit(p, me(c), `Created coupon ${b.id} · ${b.percentOff}% off ${b.months ? `${b.months} month${b.months === 1 ? '' : 's'}` : 'forever'}`);
    return c.json(coupon, 201);
  });
  r.delete('/hq/coupons/:id', async (c) => {
    const id = c.req.param('id');
    if (!(await p.db.get(P.coupon(id)))) throw notFound('Coupon not found');
    await p.db.update(P.coupon(id), { active: false });
    await hqAudit(p, me(c), `Removed coupon ${id}`);
    return c.json({ ok: true });
  });
  /**
   * Creates or changes a plan (HQ → Plans & fees). The first save copies the built-in plans into the database so
   * they're all editable. A new price reaches Stripe Billing as a new Price the next time an account moves to the
   * plan; subscribers keep the price they have. A new fee applies to every account on the plan from its next charge.
   */
  r.put('/hq/plans/:id', async (c) => {
    const b = await body(c, Plan.omit({ accounts: true }));
    if (b.id !== c.req.param('id') || !/^[a-z0-9-]{1,40}$/.test(b.id)) throw badRequest('Plan id mismatch');
    const plans = await plansOf(p);
    const before = plans.find((x) => x.id === b.id);
    if (plans.some((x) => x.id !== b.id && x.name.trim().toLowerCase() === b.name.trim().toLowerCase())) throw conflict(`There’s already a plan called ${b.name}`);
    for (const x of plans) if (!(await p.db.get(P.plan(x.id)))) await p.db.set(P.plan(x.id), x);
    await p.db.set(P.plan(b.id), { ...b, accounts: 0 });
    const usd = (n: number) => `$${(n / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    const lim = (n: number) => (n >= 1000 ? 'unlimited' : String(n));
    const changes = before
      ? [
          before.name !== b.name && `renamed from ${before.name}`,
          before.monthly !== b.monthly && `${usd(before.monthly)} → ${usd(b.monthly)} a month`,
          (before.feePct !== b.feePct || before.feeFixed !== b.feeFixed) && `fee ${before.feePct}% → ${b.feePct}%${b.feeFixed || before.feeFixed ? ` + ${usd(b.feeFixed)}` : ''}`,
          before.sites !== b.sites && `websites ${lim(before.sites)} → ${lim(b.sites)}`,
          before.seats !== b.seats && `seats ${lim(before.seats)} → ${lim(b.seats)}`
        ].filter(Boolean)
      : [`${usd(b.monthly)} a month`, `${b.feePct}% per booking`];
    await hqAudit(p, me(c), `${before ? 'Changed' : 'Created'} plan ${b.name}${changes.length ? ` · ${changes.join(' · ')}` : ''}`);
    return c.json(b, before ? 200 : 201);
  });
  r.put('/hq/fee-rules', async (c) => {
    const b = await body(c, z.object({ resale: z.boolean(), refundFee: z.boolean(), minFee: z.boolean() }));
    const before = await feeRules(p);
    await p.db.set('hqConfig/fees', b);
    const words: Record<keyof typeof b, string> = { resale: 'Platform fee on reseller sales', refundFee: 'Refund platform fee with full refunds', minFee: `Minimum fee per booking ($${(MIN_FEE / 100).toFixed(2)})` };
    for (const k of Object.keys(words) as (keyof typeof b)[]) if (before[k] !== b[k]) await hqAudit(p, me(c), `Fee rule · ${words[k]} ${b[k] ? 'on' : 'off'}`);
    return c.json(b);
  });
  /** HQ's staff audit log: search with `q`, download with `format=csv` (see `auditLog`). */
  r.get('/hq/audit', (c) => auditLog(c, p, P.hqAudits(), 'makana-hq-audit-log.csv'));

  return r;
}

function publicAddress(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return !(a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  const x = ip.toLowerCase();
  return !(x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('::ffff:'));
}

function ageText(iso?: string) {
  if (!iso) return '';
  const m = (Date.now() - Date.parse(iso)) / 6e4;
  return m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${Math.round(m / 60)} hr` : `${Math.round(m / 1440)} d`;
}
