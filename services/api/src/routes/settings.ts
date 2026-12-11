/** Account settings: business, taxes and fees, policies, payments and payouts, message templates, API keys, webhooks, plan and audit log. */
import { Hono } from 'hono';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  AccountSettings,
  AlertPrefs,
  EmailTemplate,
  WEBHOOK_EVENTS,
  addDays,
  fmtDate,
  money,
  newId,
  nowIso,
  z,
  type ApiKey,
  type AuditEntry,
  type Member,
  type Order,
  type Plan,
  type Site,
  type User,
  type Webhook
} from '@makana/core';
import type { Platform } from '@makana/platform';
import { HttpError, P, body, badRequest, forbidden, need, notFound, withAccount, type Env } from '../lib.ts';
import { billingOf, billingView, changePlan, payOpen, saveCard, startPlan } from '../billing.ts';
import { audit, fill, settingsOf, templateVars, todayFor } from '../booking.ts';
import { attempt, health, type Delivery } from '../webhooks.ts';
import { applyConnected, feeRules, onboardingLink, plansOf } from '../connect.ts';
import { localDay } from './sell.ts';

export { DEFAULT_PLANS, plansOf } from '../connect.ts';
/** Stripe's US card pricing, for payout estimates. */
const stripeFee = (cents: number) => Math.round(cents * 0.029) + 30;
const CARDISH = /card|apple pay|google pay|link|moto|gift card \+ card/i;

export function settingsRoutes(p: Platform) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));
  const who = (c: { get: (k: 'member') => Member }) => ({ name: c.get('member').name || c.get('member').email, uid: c.get('member').uid });

  r.get('/settings', async (c) => {
    const a = c.get('account').id;
    const [settings, counter, orders] = await Promise.all([settingsOf(p, a), p.db.get<{ next: number }>(P.counter(a, 'orders')), p.db.list<Order>(P.orders(a))]);
    return c.json({ settings, nextOrder: counter?.next ?? 1001, orders: orders.length });
  });
  /** Changes settings. Sections merge one level deep; lists replace. */
  r.patch('/settings', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const raw = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') throw badRequest('Send settings as JSON');
    const cur = await settingsOf(p, a);
    const next: Record<string, unknown> = { ...cur };
    for (const [k, v] of Object.entries(raw)) {
      if (!(k in cur)) continue;
      if (k === 'payments') {
        // Connection state comes from Stripe, not the dashboard.
        const { status: _s, accountId: _a, connectedAt: _c, bankLast4: _b, due: _d, disabledReason: _r, ...rest } = v as Record<string, unknown>;
        if (!['owner'].includes(c.get('role')) && Object.keys(rest).length) throw forbidden('Only the owner changes payment settings');
        next[k] = { ...cur.payments, ...rest };
        continue;
      }
      const curV = (cur as Record<string, unknown>)[k];
      next[k] = curV && typeof curV === 'object' && !Array.isArray(curV) && v && typeof v === 'object' && !Array.isArray(v) ? { ...curV, ...v } : v;
    }
    const parsed = AccountSettings.safeParse(next);
    if (!parsed.success) throw badRequest(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    await p.db.set(P.settings(a), parsed.data);
    await audit(p, a, who(c), `Changed settings · ${Object.keys(raw).join(', ')}`);
    return c.json(parsed.data);
  });

  /* ---------- payments ---------- */

  /**
   * Starts or continues Stripe onboarding: creates the Express account if there isn't one, then returns a fresh link
   * into Stripe's onboarding (they expire within minutes, so one per visit). Stripe sends the owner back to Settings →
   * Payments, which calls /payments/sync. Locally the fake finishes onboarding at once and links straight back.
   */
  r.post('/payments/connect', need('payments', 'full'), async (c) => {
    if (c.get('role') !== 'owner') throw forbidden('Only the owner can connect payments');
    const acct = c.get('account');
    const before = (await settingsOf(p, acct.id)).payments;
    const link = await onboardingLink(p, acct);
    if (!before.accountId) await audit(p, acct.id, who(c), 'Started Stripe onboarding');
    return c.json(link);
  });
  /** Reads the connected account's status from Stripe, after onboarding or whenever the page wants it fresh. */
  r.post('/payments/sync', need('payments'), async (c) => {
    const acct = c.get('account');
    const cur = (await settingsOf(p, acct.id)).payments;
    if (!cur.accountId) return c.json(cur);
    const { before, after } = await applyConnected(p, acct.id, await p.payments.getAccount(cur.accountId));
    if (before.status !== after.status) await audit(p, acct.id, who(c), `Stripe account ${after.status === 'enabled' ? 'connected · payouts on' : after.status}`);
    return c.json(after);
  });
  /** A one-time sign-in link to the business's Stripe Express dashboard (payouts, bank account, tax forms). */
  r.post('/payments/dashboard', need('payments', 'full'), async (c) => {
    const cur = (await settingsOf(p, c.get('account').id)).payments;
    if (!cur.accountId || cur.status === 'pending' || cur.status === 'not-connected') throw badRequest('Finish connecting Stripe first');
    return c.json(await p.payments.loginLink(cur.accountId));
  });
  /** Payouts, worked out from card payments: Stripe pays out daily on a 2-day rolling basis. */
  r.get('/payouts', need('payments'), async (c) => {
    const acct = c.get('account');
    const today = todayFor(acct);
    const [orders, plans] = await Promise.all([p.db.list<Order>(P.orders(acct.id)), plansOf(p)]);
    const plan = plans.find((x) => x.id === acct.plan) ?? plans[0];
    const byDay = new Map<string, { n: number; gross: number; fees: number }>();
    for (const o of orders) {
      if (!CARDISH.test(o.method) || o.paid <= 0) continue;
      const d = addDays(localDay(o.createdAt, acct.timezone), 2);
      const x = byDay.get(d) ?? { n: 0, gross: 0, fees: 0 };
      x.n++;
      x.gross += o.paid - o.refunded;
      // Makana's fee as charged; orders from before charges were recorded use the plan's rate.
      const makana = o.charges?.length ? o.charges.reduce((s, ch) => s + ch.fee, 0) : Math.round((o.paid * plan.feePct) / 100);
      x.fees += stripeFee(o.paid) + makana;
      byDay.set(d, x);
    }
    const rows = [...byDay.entries()]
      .sort((x, y) => y[0].localeCompare(x[0]))
      .slice(0, 30)
      .map(([d, x]) => ({ date: d, label: fmtDate(d), payments: x.n, gross: x.gross, fees: x.fees, net: x.gross - x.fees, status: d > addDays(today, 1) ? 'Pending' : d > today ? 'In transit' : 'Paid' }));
    const next = rows.filter((x) => x.date > today).sort((x, y) => x.date.localeCompare(y.date))[0] ?? null;
    const pending = rows.filter((x) => x.date >= today).reduce((s, x) => s + x.net, 0);
    const rules = await feeRules(p);
    return c.json({ rows, next, pending, feePct: plan.feePct, feeFixed: plan.feeFixed, minFee: rules.minFee });
  });

  /* ---------- templates ---------- */

  // In the order a booking meets them; custom templates after.
  const TPL_ORDER = ['confirm', 'paylink', 'remind24', 'remind2', 'weather', 'cancel', 'refund', 'thanks', 'voucher', 'login'];
  const rank = (id: string) => (TPL_ORDER.includes(id) ? TPL_ORDER.indexOf(id) : 99);
  r.get('/templates', need('account'), async (c) => c.json((await p.db.list<EmailTemplate>(P.templates(c.get('account').id))).sort((x, y) => rank(x.id) - rank(y.id) || x.id.localeCompare(y.id))));
  r.put('/templates/:id', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const cur = await p.db.get<EmailTemplate>(P.template(a, c.req.param('id')));
    if (!cur) throw notFound('Template not found');
    const b = await body(c, z.object({ subject: z.string().max(300).optional(), body: z.string().max(20000).optional(), sms: z.string().max(640).optional(), on: z.boolean().optional(), channel: z.enum(['email', 'sms', 'both']).optional() }));
    if (cur.system && b.on === false) throw badRequest('System messages can’t be turned off');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.template(a, cur.id), next);
    return c.json(next);
  });
  /** A template filled in with a real order. */
  r.get('/templates/:id/preview', need('account'), async (c) => {
    const acct = c.get('account');
    const t = await p.db.get<EmailTemplate>(P.template(acct.id, c.req.param('id')));
    if (!t) throw notFound('Template not found');
    const id = c.req.query('order');
    const o = id ? await p.db.get<Order>(P.order(acct.id, id)) : (await p.db.list<Order>(P.orders(acct.id), { orderBy: ['number', 'desc'], limit: 1 }))[0];
    const vars = o ? await templateVars(p, acct, o, { code: '123456' }) : { 'account.name': acct.name };
    return c.json({ order: o ? { id: o.id, name: o.customer.name } : null, subject: fill(t.subject, vars), body: fill(t.body, vars), sms: fill(t.sms, vars) });
  });
  r.post('/templates/:id/test', need('account'), async (c) => {
    const acct = c.get('account');
    const b = await body(c, z.object({ to: z.string().email(), order: z.string().optional() }));
    const t = await p.db.get<EmailTemplate>(P.template(acct.id, c.req.param('id')));
    if (!t) throw notFound('Template not found');
    const o = b.order ? await p.db.get<Order>(P.order(acct.id, b.order)) : null;
    const vars = o ? await templateVars(p, acct, o) : { 'account.name': acct.name, 'customer.first_name': 'Maya', 'tour.name': 'Sample tour', 'booking.guests': '2 adults', code: '123456' };
    await p.mailer.send({ to: b.to, subject: `[Test] ${fill(t.subject, vars)}`, text: fill(t.body || t.sms, vars), category: 'template-test' });
    return c.json({ ok: true });
  });

  /* ---------- notification rules (each person sets their own) ---------- */

  r.get('/me/alerts', async (c) => {
    const m = await p.db.get<Member & { prefs?: unknown }>(P.member(c.get('account').id, c.get('member').uid));
    return c.json(AlertPrefs.parse(m?.prefs ?? {}));
  });
  r.put('/me/alerts', async (c) => {
    const a = c.get('account').id;
    const b = await body(c, AlertPrefs);
    const m = await p.db.get<Member>(P.member(a, c.get('member').uid));
    if (!m) throw forbidden('Staff viewing in support mode can’t change alert rules');
    await p.db.update(P.member(a, m.uid), { prefs: b });
    return c.json(b);
  });

  /* ---------- team extras ---------- */

  r.get('/team', need('team'), async (c) => {
    const a = c.get('account').id;
    const members = await p.db.list<Member & { tourIds?: string[] }>(P.members(a));
    const users = await p.db.getMany<User>(members.map((m) => P.user(m.uid)));
    const [plans, acct] = [await plansOf(p), c.get('account')];
    const plan = plans.find((x) => x.id === acct.plan) ?? plans[0];
    return c.json({ members: members.map((m, i) => ({ ...m, lastSignInAt: users[i]?.lastSignInAt ?? null })), seats: plan.seats });
  });
  r.post('/members/:uid/resend', need('team', 'full'), async (c) => {
    const a = c.get('account');
    const m = await p.db.get<Member>(P.member(a.id, c.req.param('uid')));
    if (!m) throw notFound('Member not found');
    await p.mailer.send({ to: m.email, subject: m.status === 'invited' ? `Reminder: you're invited to ${a.name} on Makana` : `Sign in to ${a.name} on Makana`, text: `Sign in with this email address at ${p.config.dashboardUrl}. We'll email you a code; there's no password.`, category: 'team-invite' });
    return c.json({ ok: true });
  });
  r.put('/members/:uid/tours', need('team', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ tourIds: z.array(z.string()).max(200) }));
    const m = await p.db.get<Member>(P.member(a, c.req.param('uid')));
    if (!m) throw notFound('Member not found');
    await p.db.update(P.member(a, m.uid), { tourIds: b.tourIds });
    await audit(p, a, who(c), `Limited ${m.name || m.email} to ${b.tourIds.length ? `${b.tourIds.length} tours` : 'all tours'}`);
    return c.json({ ok: true });
  });

  /* ---------- developers ---------- */

  r.get('/api-keys', need('account', 'full'), async (c) => {
    const list = await p.db.list<ApiKey>(P.apiKeys(c.get('account').id));
    return c.json(list.map(({ hash: _h, ...k }) => k));
  });
  r.post('/api-keys', need('account', 'full'), async (c) => {
    if (!['owner', 'admin'].includes(c.get('role'))) throw forbidden('Only owners and admins create API keys');
    const a = c.get('account');
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), scope: z.enum(['read', 'write']).default('read') }));
    const secret = `sk_${p.config.env === 'prod' ? 'live' : 'test'}_${a.handle.replace(/-/g, '').slice(0, 6)}_${randomBytes(18).toString('base64url')}`;
    const key: ApiKey = { id: newId(10), name: b.name, prefix: `${secret.slice(0, 12)}…${secret.slice(-4)}`, hash: createHash('sha256').update(secret).digest('hex'), scope: b.scope, lastUsedAt: null, createdBy: who(c).name, createdAt: nowIso() };
    await p.db.set(P.apiKey(a.id, key.id), key);
    await p.db.set(P.apiKeyIndex(key.hash), { accountId: a.id, keyId: key.id });
    await audit(p, a.id, who(c), `Created API key “${b.name}”`);
    const { hash: _h, ...rest } = key;
    return c.json({ ...rest, secret }, 201);
  });
  r.delete('/api-keys/:id', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const k = await p.db.get<ApiKey>(P.apiKey(a, c.req.param('id')));
    if (!k) throw notFound('Key not found');
    await p.db.delete(P.apiKey(a, k.id));
    await p.db.delete(P.apiKeyIndex(k.hash));
    await audit(p, a, who(c), `Revoked API key “${k.name}”`);
    return c.json({ ok: true });
  });
  r.get('/webhooks', need('account', 'full'), async (c) => {
    const acct = c.get('account');
    const [hooks, pending] = await Promise.all([p.db.list<Webhook>(P.webhooks(acct.id)), p.db.list<Delivery>(P.deliveries(acct.id))]);
    const today = todayFor(acct);
    return c.json(hooks.map(({ secret: _s, ...w }) => ({ ...w, ...health(w as Webhook, pending.filter((d) => d.webhookId === w.id && d.attempts > 0).length, today) })));
  });
  r.post('/webhooks', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ url: z.string().url().refine((u) => u.startsWith('https://'), 'Webhook URLs must use https'), events: z.array(z.enum(WEBHOOK_EVENTS)).min(1) }));
    const w: Webhook = { id: newId(10), url: b.url, events: b.events, secret: `whsec_${randomBytes(18).toString('base64url')}`, on: true, lastStatus: null, lastAt: null, stats: {}, createdAt: nowIso() };
    await p.db.set(P.webhook(a, w.id), w);
    await audit(p, a, who(c), `Added webhook ${b.url}`);
    return c.json(w, 201);
  });
  r.patch('/webhooks/:id', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ on: z.boolean().optional(), events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional() }));
    const w = await p.db.get<Webhook>(P.webhook(a, c.req.param('id')));
    if (!w) throw notFound('Webhook not found');
    const next = { ...w, ...b };
    await p.db.set(P.webhook(a, w.id), next);
    const { secret: _s, ...rest } = next;
    return c.json(rest);
  });
  r.delete('/webhooks/:id', need('account', 'full'), async (c) => {
    await p.db.delete(P.webhook(c.get('account').id, c.req.param('id')));
    return c.json({ ok: true });
  });
  /** Sends a signed test event. */
  r.post('/webhooks/:id/test', need('account', 'full'), async (c) => {
    const a = c.get('account').id;
    const w = await p.db.get<Webhook>(P.webhook(a, c.req.param('id')));
    if (!w) throw notFound('Webhook not found');
    const d: Delivery = { id: newId(14), webhookId: w.id, type: 'ping', payload: JSON.stringify({ id: `evt_${newId(16)}`, type: 'ping', created: nowIso(), account: a, data: {} }), attempts: 0, nextAt: Date.now(), lastStatus: 0, createdAt: nowIso() };
    await p.db.set(P.delivery(a, d.id), d);
    const status = await attempt(p, a, w, d);
    return c.json({ status });
  });

  /* ---------- the Makana plan: Stripe Billing on Makana's account (billing.ts) ---------- */

  r.get('/billing', need('payments'), async (c) => {
    const acct = c.get('account');
    const month = todayFor(acct).slice(0, 7);
    const [plans, sites, members, usage, view] = await Promise.all([plansOf(p), p.db.list<Site>(P.sites(acct.id)), p.db.list<Member>(P.members(acct.id)), p.db.get<{ texts: number }>(P.usage(acct.id, month)), billingView(p, acct.id)]);
    const plan = plans.find((x) => x.id === acct.plan) ?? plans[0];
    return c.json({
      plan,
      plans,
      usage: { sites: sites.length, seats: members.length, texts: usage?.texts ?? 0, textLimit: plan.id === 'starter' ? 0 : plan.id === 'growth' ? 2500 : 10000 },
      ...view,
      // The card field: Stripe Elements with Makana's own key in production, test card fields locally.
      payments: { kind: p.billing.kind, publishableKey: p.billing.kind === 'stripe' ? (process.env.STRIPE_PUBLISHABLE_KEY ?? '') : '' }
    });
  });
  const ownerOnly = (c: { get: (k: 'role') => string }) => {
    if (c.get('role') !== 'owner') throw forbidden('Only the owner manages the Makana plan');
  };
  r.post('/plan', need('payments', 'full'), async (c) => {
    ownerOnly(c);
    const acct = c.get('account');
    const b = await body(c, z.object({ plan: z.string() }));
    const plans = await plansOf(p);
    const plan = plans.find((x) => x.id === b.plan);
    if (!plan) throw badRequest('Unknown plan');
    const sites = await p.db.list<Site>(P.sites(acct.id));
    const members = await p.db.list<Member>(P.members(acct.id));
    if (sites.length > plan.sites || members.length > plan.seats) throw badRequest(`You’re over the ${plan.name} limits: ${sites.length} websites (limit ${plan.sites}) and ${members.length} team seats (limit ${plan.seats}).`);
    const was = (await billingOf(p, acct.id)).pending;
    const r = await changePlan(p, acct, plan.id);
    const what =
      plan.id === acct.plan ? (was ? `Kept the ${plan.name} plan · cancelled the switch to ${plans.find((x) => x.id === was.plan)?.name ?? was.plan}` : '') : r.effective === 'now' ? `Changed plan to ${plan.name} · ${money(plan.monthly)} a month` : `Scheduled plan change to ${plan.name} on ${r.effective.slice(0, 10)} · ${money(plan.monthly)} a month`;
    if (what) await audit(p, acct.id, who(c), what);
    return c.json({ ok: true, effective: r.effective });
  });
  /** Saves the card for the Makana plan; a paused plan starts again and overdue invoices are paid. */
  r.post('/billing/card', need('payments', 'full'), async (c) => {
    ownerOnly(c);
    const acct = c.get('account');
    const b = await body(c, z.object({ card: z.object({ number: z.string().max(30), exp: z.string().max(10), cvc: z.string().max(6), zip: z.string().max(12).optional() }).optional(), paymentMethod: z.string().max(100).optional(), setupIntent: z.string().max(100).optional() }));
    if (b.card && p.billing.kind !== 'fake') throw badRequest('Card details must come from Stripe’s secure card field.');
    const r = await saveCard(p, acct, b);
    await audit(p, acct.id, who(c), `Updated the card for the Makana plan · ${r.billing.card?.brand ?? 'card'} ••${r.billing.card?.last4 ?? ''}`);
    return c.json({ error: r.error, status: r.billing.status });
  });
  /** "Pay now" on an unpaid invoice: tries the card on file. */
  r.post('/billing/pay', need('payments', 'full'), async (c) => {
    ownerOnly(c);
    const r = await payOpen(p, c.get('account').id);
    if (r.error) throw new HttpError(402, r.error);
    return c.json({ paid: r.paid, status: r.billing.status });
  });
  /** Starts a subscription when there is none (the first one failed to start, or it ended). */
  r.post('/billing/start', need('payments', 'full'), async (c) => {
    ownerOnly(c);
    const acct = c.get('account');
    const b = await startPlan(p, acct);
    await audit(p, acct.id, who(c), `Started the Makana plan${b.status === 'trialing' ? ' · free trial' : ''}`);
    return c.json({ status: b.status });
  });
  r.post('/close-request', need('account', 'full'), async (c) => {
    if (c.get('role') !== 'owner') throw forbidden('Only the owner can close the account');
    const acct = c.get('account');
    const b = await body(c, z.object({ confirm: z.string(), export: z.boolean().default(true) }));
    if (b.confirm.trim() !== acct.name) throw badRequest('Type the business name exactly to confirm');
    const s = await settingsOf(p, acct.id);
    s.closeRequestedAt = nowIso();
    await p.db.set(P.settings(acct.id), s);
    const n = (await p.db.get<{ next: number }>(P.hqCounter('tickets')))?.next ?? 2300;
    await p.db.set(P.hqCounter('tickets'), { next: n + 1 });
    const id = `S-${n}`;
    await p.db.set(P.ticket(id), { id, number: n, subject: `Close account request${b.export ? ' · export requested' : ''}`, accountId: acct.id, accountName: acct.name, priority: 'high', status: 'open', assignee: '', messages: [{ by: who(c).name, text: 'Please close our account.', at: nowIso(), internal: false }], createdAt: nowIso(), updatedAt: nowIso() });
    await audit(p, acct.id, who(c), 'Requested account closure');
    return c.json({ ok: true, ticket: id });
  });

  /** Help & support form in the dashboard: opens a ticket for Makana staff. */
  r.post('/help', async (c) => {
    const acct = c.get('account');
    const b = await body(c, z.object({ subject: z.string().trim().min(1).max(200), message: z.string().trim().min(1).max(5000) }));
    const n = (await p.db.get<{ next: number }>(P.hqCounter('tickets')))?.next ?? 2300;
    await p.db.set(P.hqCounter('tickets'), { next: n + 1 });
    const id = `S-${n}`;
    const at = nowIso();
    await p.db.set(P.ticket(id), { id, number: n, subject: b.subject, accountId: acct.id, accountName: acct.name, priority: 'normal', status: 'open', assignee: '', messages: [{ by: who(c).name, text: b.message, at, internal: false }], createdAt: at, updatedAt: at });
    return c.json({ ok: true, ticket: id });
  });

  /* ---------- audit log ---------- */

  r.get('/audit', need('account', 'full'), async (c) => {
    const q = (c.req.query('q') ?? '').toLowerCase();
    let list = await p.db.list<AuditEntry>(P.audits(c.get('account').id), { orderBy: ['at', 'desc'], limit: 2000 });
    if (q) list = list.filter((x) => `${x.who} ${x.what} ${x.ip}`.toLowerCase().includes(q));
    if (c.req.query('format') === 'csv') {
      c.header('content-type', 'text/csv; charset=utf-8');
      c.header('content-disposition', 'attachment; filename="audit-log.csv"');
      return c.body(['When,Who,Action,IP', ...list.map((x) => [x.at, x.who, x.what, x.ip].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n') + '\n');
    }
    return c.json(list.slice(0, Number(c.req.query('limit') ?? 200)));
  });

  return r;
}
