/**
 * Webhooks: signed POSTs to an account's endpoints when orders, bookings, customers and availability change.
 * Each event is sent at once. A failed send is retried by the job runner after 1 min, 5 min, 30 min, 2 h and 8 h,
 * then dropped. Endpoints keep daily send counts for the success rate shown in Settings → Developers.
 *
 * Signature: header "makana-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${body}` with the endpoint secret>".
 * Body: { id, type, created, account, data }. What `data` holds for each event:
 *   order.created       { order, bookings }            an order was placed (adding tours to an order sends booking.created only)
 *   order.paid          { order, amount }              a payment was taken: in full, a deposit, or the rest of a deposit
 *   order.refunded      { order, amount }              money went back to the guest (a refund, or a cancellation that refunded)
 *   order.cancelled     { order, bookings, amount }    one or more bookings on the order were cancelled; amount is what went back
 *   booking.created     { booking }                    one per booking in a new order
 *   booking.updated     { booking, change }            change: confirmed (paid), rescheduled (with `from`), cancelled or details
 *   booking.checked_in  { booking }                    the first guest on a booking checked in
 *   customer.created    { customer }                   a new customer record, from a sale or an import
 *   availability.changed { tourId, sessions, reason }  sessions closed, reopened, added, resized or repriced
 */
import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { addDays, dayIn, newId, nowIso, type Account, type Webhook, type WEBHOOK_EVENTS } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P } from './lib.ts';

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number] | 'ping';
export interface Delivery {
  id: string;
  webhookId: string;
  type: string;
  payload: string;
  /** Sends tried so far. */
  attempts: number;
  /** When to try next, in ms since the epoch. */
  nextAt: number;
  lastStatus: number;
  createdAt: string;
}

const BACKOFF = [60e3, 5 * 60e3, 30 * 60e3, 2 * 36e5, 8 * 36e5];

/** Loopback, private, link-local (cloud metadata) and other addresses a webhook must never reach. */
export function privateAddress(ip: string) {
  const v = ip.toLowerCase().replace(/^::ffff:/, '');
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
  }
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

/** Sends one request. Tests swap this out; it refuses private addresses and never follows redirects. */
export const transport = {
  async send(url: string, init: { headers: Record<string, string>; body: string }): Promise<number> {
    const u = new URL(url);
    if (u.protocol !== 'https:') return 0;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return 0;
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((x) => privateAddress(x.address))) return 0;
    try {
      const res = await fetch(url, { method: 'POST', headers: init.headers, body: init.body, redirect: 'manual', signal: AbortSignal.timeout(8000) });
      return res.status;
    } catch {
      return 0;
    }
  }
};

export const signature = (secret: string, t: number, body: string) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

/** First tries still running, so tests and shutdown can wait for them. */
const inflight = new Set<Promise<unknown>>();
export const settle = () => Promise.all([...inflight]);

/**
 * Queues an event for every endpoint that subscribed to it and starts the first send without waiting for it,
 * so a slow endpoint never slows a sale. If the process stops first, the job runner sends it later.
 * Never throws: the change that raised the event has already been saved.
 */
export async function emit(p: Platform, a: string, type: WebhookEvent, data: unknown) {
  try {
    const hooks = (await p.db.list<Webhook>(P.webhooks(a))).filter((w) => w.on && (w.events as string[]).includes(type));
    if (!hooks.length) return;
    const payload = JSON.stringify({ id: `evt_${newId(16)}`, type, created: nowIso(), account: a, data });
    for (const w of hooks) {
      const d: Delivery = { id: newId(14), webhookId: w.id, type, payload, attempts: 0, nextAt: Date.now(), lastStatus: 0, createdAt: nowIso() };
      await p.db.set(P.delivery(a, d.id), d);
      const run = attempt(p, a, w, d).catch((e) => console.error(`webhook ${w.id}:`, (e as Error).message));
      inflight.add(run);
      void run.finally(() => inflight.delete(run));
    }
  } catch (e) {
    console.error(`webhook ${type}:`, (e as Error).message);
  }
}

/** Tries one delivery, records the result and schedules the next try or drops it. */
export async function attempt(p: Platform, a: string, w: Webhook, d: Delivery): Promise<number> {
  const t = Math.floor(Date.now() / 1000);
  const status = await transport.send(w.url, { headers: { 'content-type': 'application/json', 'user-agent': 'Makana-Webhooks/1', 'makana-signature': signature(w.secret, t, d.payload), 'makana-event': d.type }, body: d.payload });
  const ok = status >= 200 && status < 300;
  const acct = await p.db.get<Account>(P.account(a));
  const day = dayIn(acct?.timezone ?? 'UTC');
  await p.db.transaction(async (tx) => {
    const cur = await tx.get<Webhook>(P.webhook(a, w.id));
    if (!cur) return;
    const keep = addDays(day, -13);
    const stats = Object.fromEntries(Object.entries(cur.stats ?? {}).filter(([k]) => k >= keep));
    const [okN, n] = stats[day] ?? [0, 0];
    stats[day] = [okN + (ok ? 1 : 0), n + 1];
    tx.update(P.webhook(a, w.id), { stats, lastStatus: status, lastAt: nowIso() });
  });
  const done = ok || d.attempts + 1 > BACKOFF.length;
  if (done) await p.db.delete(P.delivery(a, d.id)).catch(() => undefined);
  else await p.db.set(P.delivery(a, d.id), { ...d, attempts: d.attempts + 1, nextAt: Date.now() + BACKOFF[d.attempts]!, lastStatus: status });
  return status;
}

/** Retries deliveries that are due. A first try that never finished (the server stopped) is picked up after 2 minutes. */
export async function retryDue(p: Platform, a: string, now = Date.now()) {
  const due = (await p.db.list<Delivery>(P.deliveries(a), { where: [['nextAt', '<=', now]] })).filter((d) => d.attempts > 0 || d.nextAt <= now - 120e3);
  if (!due.length) return 0;
  const hooks = new Map((await p.db.list<Webhook>(P.webhooks(a))).map((w) => [w.id, w]));
  let n = 0;
  for (const d of due) {
    const w = hooks.get(d.webhookId);
    if (!w || !w.on) {
      await p.db.delete(P.delivery(a, d.id)).catch(() => undefined);
      continue;
    }
    await attempt(p, a, w, d);
    n++;
  }
  return n;
}

/** Success rate over the last 7 days and sends waiting to retry, for the endpoint list. */
export function health(w: Webhook, retrying: number, today: string) {
  const from = addDays(today, -6);
  const [ok, n] = Object.entries(w.stats ?? {})
    .filter(([k]) => k >= from)
    .reduce(([o, t], [, [x, y]]) => [o + x, t + y], [0, 0]);
  return { success7: n ? ok / n : null, sent7: n, retrying };
}
