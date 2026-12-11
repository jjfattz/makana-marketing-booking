/**
 * Scheduled work, run every few minutes: guest reminders and thank-you messages, alerts for payment links that
 * expired unpaid, each teammate's daily summary, Stripe transfers that failed, custom domain checks (DNS records,
 * certificates, and removing the certificates of removed domains), websites that publish catalog changes automatically (#20),
 * and Makana plan changes that wait for renewal. Cloud Scheduler calls
 * POST /internal/jobs in production; the local dev server runs it every minute. Each step marks its work before sending, so overlapping or repeated
 * runs never send the same message twice.
 */
import { addDays, AlertPrefs, can, dayIn, fmtDay, instant, money, nowIso, time12, type Account, type Booking, type Member, type Order, type Tour, type User } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P } from './lib.ts';
import { departures, notify, sendTemplate } from './booking.ts';
import { retryDue } from './webhooks.ts';
import { retryTransfers } from './connect.ts';
import { checkAccountDomains, cleanupCerts } from './domains.ts';
import { billingJobs } from './billing.ts';
import { autoPublish } from './sites.ts';
import { ThemeStore } from './theme-store.ts';

const H = 36e5;
export type JobCounts = { reminders: number; thanks: number; expired: number; summaries: number; domains: number; published: number };

export async function runJobs(p: Platform, now = Date.now(), store = new ThemeStore(p)): Promise<JobCounts> {
  const total: JobCounts = { reminders: 0, thanks: 0, expired: 0, summaries: 0, domains: 0, published: 0 };
  for (const acct of await p.db.list<Account>('accounts')) {
    if (acct.status !== 'active') continue;
    try {
      const n = await accountJobs(p, acct, now, store);
      for (const k of Object.keys(total) as (keyof JobCounts)[]) total[k] += n[k];
    } catch (e) {
      console.error(`jobs: account ${acct.id}:`, (e as Error).message);
    }
  }
  // Stripe transfers to suppliers and sellers that didn't go through the first time.
  await retryTransfers(p).catch((e) => console.error('jobs: transfers:', (e as Error).message));
  await cleanupCerts(p).catch((e) => console.error('jobs: certificates:', (e as Error).message));
  // Makana plans: downgrades whose month ended, coupons waiting on trials (and locally, the fake Stripe's renewals).
  await billingJobs(p, now).catch((e) => console.error('jobs: billing:', (e as Error).message));
  return total;
}

async function accountJobs(p: Platform, acct: Account, now: number, store: ThemeStore): Promise<JobCounts> {
  const a = acct.id;
  const today = dayIn(acct.timezone, now);
  const tours = await p.db.list<Tour>(P.tours(a));
  const n: JobCounts = { reminders: 0, thanks: 0, expired: 0, summaries: 0, domains: 0, published: 0 };

  /* ---------- websites: publish catalog changes automatically (#20) ---------- */
  n.published = await autoPublish(p, store, acct, now).catch((e) => (console.error(`jobs: auto-publish ${a}:`, (e as Error).message), 0));

  /* ---------- reminders and thank-yous ---------- */
  const bookings = await p.db.list<Booking>(P.bookings(a), { where: [['date', '>=', addDays(today, -3)], ['date', '<=', addDays(today, 1)]] });
  const orders = new Map<string, Order | null>();
  const orderOf = async (id: string) => {
    if (!orders.has(id)) orders.set(id, await p.db.get<Order>(P.order(a, id)));
    return orders.get(id)!;
  };
  for (const b of bookings) {
    if (b.status === 'cancelled' || b.status === 'pending') continue;
    const dep = instant(b.date, b.time, acct.timezone);
    const end = dep + (tours.find((t) => t.id === b.tourId)?.durationMinutes ?? 120) * 6e4;
    const made = Date.parse(b.createdAt);
    const sent = b.sent ?? [];
    const due: ['24h' | '2h' | 'thanks', string, string][] = [];
    // Guests who book inside a window already have their confirmation, so they skip that reminder.
    if (!sent.includes('24h') && now >= dep - 24 * H && now < dep - 2 * H && made < dep - 24 * H) due.push(['24h', 'remind24', '24-hour reminder sent']);
    if (!sent.includes('2h') && now >= dep - 2 * H && now < dep && made < dep - 2 * H) due.push(['2h', 'remind2', '2-hour reminder sent']);
    if (!sent.includes('thanks') && now >= end + 3 * H && now < end + 48 * H) due.push(['thanks', 'thanks', 'Thank-you and review request sent']);
    if (!due.length) continue;
    const o = await orderOf(b.orderId);
    const line = o?.lines.find((l) => l.booking === b.id);
    if (!o || !line || o.status === 'cancelled' || o.status === 'refunded' || o.status === 'awaiting') continue;
    await p.db.update(P.booking(a, b.id), { sent: [...sent, ...due.map((d) => d[0])] });
    const at = nowIso();
    for (const [k, tpl] of due) {
      // The template speaks about this booking, not the order's first tour.
      await sendTemplate(p, a, tpl, { ...o, lines: [line] }).catch((e) => console.error(`jobs: ${tpl} for ${b.id}:`, (e as Error).message));
      if (k === 'thanks') n.thanks++;
      else n.reminders++;
    }
    o.timeline = [...o.timeline, ...due.map(([, , text]) => ({ ic: 'mail', text: `${text} · #${b.id}`, at, by: '' }))];
    await p.db.update(P.order(a, o.id), { timeline: o.timeline });
  }

  /* ---------- payment links that ran out ---------- */
  for (const o of await p.db.list<Order>(P.orders(a), { where: [['status', '==', 'awaiting']] })) {
    if (!o.payLink || o.payLink.expiredNoticeAt || Date.parse(o.payLink.expiresAt) > now) continue;
    const at = nowIso();
    await p.db.update(P.order(a, o.id), { payLink: { ...o.payLink, expiredNoticeAt: at }, timeline: [...o.timeline, { ic: 'clock', text: 'Payment link expired unpaid · seats released', at, by: '' }] });
    await notify(p, a, { ic: 'link', tone: 'warn', kind: 'Payments', title: `Payment link expired · #${o.id}`, body: `${o.customer.name} didn’t pay ${money(o.totals.total - o.paid, true)}. The seats are free again.`, href: `/orders/${o.id}`, events: ['link'] });
    n.expired++;
  }

  /* ---------- webhook sends waiting to retry ---------- */
  await retryDue(p, a, now);

  /* ---------- custom domains: DNS records and certificates ---------- */
  n.domains += await checkAccountDomains(p, a, now);

  /* ---------- daily summary, from 6 AM local ---------- */
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: acct.timezone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour >= 6 && hour < 12) {
    const ref = P.job(a, `daily-${today}`);
    const claimed = await p.db.transaction(async (tx) => {
      if (await tx.get(ref)) return false;
      tx.set(ref, { at: nowIso() });
      return true;
    });
    if (claimed) n.summaries += await dailySummary(p, acct, today, tours);
  }
  return n;
}

async function dailySummary(p: Platform, acct: Account, today: string, tours: Tour[]) {
  const a = acct.id;
  const members = (await p.db.list<Member & { prefs?: unknown }>(P.members(a))).filter((m) => m.status === 'active' && m.prefs && AlertPrefs.parse(m.prefs).daily);
  if (!members.length) return 0;
  const yday = addDays(today, -1);
  const [deps, sold] = await Promise.all([
    departures(p, a, today, today, { tours }),
    p.db.list<Order>(P.orders(a), { where: [['createdAt', '>=', new Date(instant(yday, '00:00', acct.timezone)).toISOString()], ['createdAt', '<', new Date(instant(today, '00:00', acct.timezone)).toISOString()]] })
  ]);
  const running = deps.filter((d) => !d.closed && d.booked > 0).sort((x, y) => x.time.localeCompare(y.time));
  const paid = sold.filter((o) => o.status !== 'awaiting' && o.status !== 'cancelled');
  const revenue = paid.reduce((s, o) => s + o.totals.total, 0);
  const guests = running.reduce((s, d) => s + d.guests, 0);
  const lines = running.map((d) => `  ${time12(d.time).padStart(8)}  ${d.tour.name} · ${d.tour.unit ? 'private' : `${d.booked} of ${d.cap}`}`);
  const departuresText = `Today, ${fmtDay(today)}: ${running.length} departure${running.length === 1 ? '' : 's'}, ${guests} guest${guests === 1 ? '' : 's'}\n${lines.join('\n') || '  Nothing on the schedule.'}`;
  const salesText = `Yesterday: ${paid.length} order${paid.length === 1 ? '' : 's'}, ${money(revenue, true)}`;
  let sent = 0;
  for (const m of members) {
    const user = await p.db.get<User>(P.user(m.uid));
    if (!user?.email) continue;
    const body = [departuresText, can(m.role, 'reports') ? salesText : '', `${p.config.dashboardUrl}/a/${a}`, 'Turn this email off in Settings → Notification rules.'].filter(Boolean).join('\n\n');
    await p.mailer.send({ to: user.email, subject: `${acct.name}: ${running.length} departure${running.length === 1 ? '' : 's'} today`, text: body, category: 'daily-summary' }).catch(() => undefined);
    sent++;
  }
  return sent;
}
