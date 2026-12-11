/**
 * Website visits. Every page of a published site sends one beacon per page view (`navigator.sendBeacon`, added by
 * `buildSite`), with the page's path and nothing else: no cookies, no visitor id, no IP address stored. The CDN caches
 * the pages, so counting at the edge would miss most views; the beacon is never cached.
 *
 * The API ignores bots, headless browsers, pages shown inside a frame (the editor and share previews), and any page
 * whose Origin isn't a live host of that site (so previews on the API's own address and copies of a page elsewhere
 * don't count). Counts are kept in memory per site and day and written in batches, one transaction per site-day
 * document, so Firestore isn't written per request:
 *
 *   accounts/{a}/sites/{s}/stats/{day} = { day, visits, pages: { "/tours/sunset-sail": 412, … } }
 *
 * A day keeps up to MAX_PAGES paths; views of any further paths count in "(other)". Orders from a hosted site carry
 * the site (`order.siteId`) and the page the guest booked on (`order.landing`), so booking rate is orders ÷ visits,
 * for the site and for each page.
 */
import { addDays, dayIn, dayOfIso, type Account, type DayKey, type Order } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P, type HostRecord } from './lib.ts';

export interface DayStats {
  day: DayKey;
  visits: number;
  pages?: Record<string, number>;
}

/** Distinct paths kept per site and day. */
export const MAX_PAGES = 200;
export const OTHER_PAGES = '(other)';

const BOT_UA =
  /bot\b|bot\/|crawl|spider|slurp|archiver|scrap|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|facebookexternalhit|embedly|whatsapp|curl\/|wget|python|httpclient|okhttp|java\/|go-http|node-fetch|undici|axios|phantomjs|selenium|puppeteer|playwright|cypress/i;

/** Crawlers, link previewers, monitors, scripts and headless browsers. */
export const isBot = (ua: string | undefined) => !ua || ua.length < 20 || BOT_UA.test(ua);

/** A page path as reports show it: "/tours/sunset-sail" from a path or a full URL, without query, hash or trailing slash. */
export function pagePath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let path = raw;
  if (!raw.startsWith('/')) {
    try {
      path = new URL(raw).pathname;
    } catch {
      return null;
    }
  }
  path = path.split(/[?#]/)[0]!;
  try {
    path = decodeURI(path);
  } catch {
    /* keep it encoded */
  }
  path = path.replace(/\/{2,}/g, '/').replace(/\/index\.html$/, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (!path.startsWith('/') || path.length > 200 || /[\u0000-\u001f\u007f]/.test(path) || path.startsWith('/_makana')) return null;
  return path;
}

/** Adds counts to a stored day, keeping at most MAX_PAGES paths. */
export function mergeDay(cur: DayStats | null, day: DayKey, visits: number, pages: Iterable<[string, number]>): DayStats {
  const out: Record<string, number> = { ...(cur?.pages ?? {}) };
  let n = Object.keys(out).filter((k) => k !== OTHER_PAGES).length;
  for (const [path, k] of pages) {
    if (Object.hasOwn(out, path)) out[path]! += k;
    else if (path !== OTHER_PAGES && n < MAX_PAGES) {
      out[path] = k;
      n++;
    } else out[OTHER_PAGES] = (out[OTHER_PAGES] ?? 0) + k;
  }
  return { day, visits: (cur?.visits ?? 0) + visits, pages: out };
}

type Pending = { a: string; s: string; day: DayKey; visits: number; pages: Map<string, number> };

/**
 * Page views waiting to be written. `add` counts in memory; `flush` writes them. The API flushes when the oldest
 * count is `everyMs` old or `maxKeys` site-days are waiting (inside a beacon request, since Cloud Run only gives the
 * instance CPU during requests), from the job runner, from a timer when the CPU is there, and on shutdown.
 */
export class VisitCounter {
  private pending = new Map<string, Pending>();
  private oldest = 0;
  private running: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private p: Platform;
  readonly everyMs: number;
  readonly maxKeys: number;

  constructor(p: Platform, opts: { everyMs?: number; maxKeys?: number } = {}) {
    this.p = p;
    this.everyMs = opts.everyMs ?? 15_000;
    this.maxKeys = opts.maxKeys ?? 500;
  }

  add(a: string, s: string, day: DayKey, path: string | null, n = 1) {
    const key = `${a}/${s}/${day}`;
    let e = this.pending.get(key);
    if (!e) this.pending.set(key, (e = { a, s, day, visits: 0, pages: new Map() }));
    e.visits += n;
    if (path) {
      const k = e.pages.has(path) || e.pages.size < MAX_PAGES ? path : OTHER_PAGES;
      e.pages.set(k, (e.pages.get(k) ?? 0) + n);
    }
    if (!this.oldest) this.oldest = Date.now();
    if (!this.timer) {
      this.timer = setInterval(() => void this.flush(), this.everyMs);
      this.timer.unref?.();
    }
  }

  /** Page views not written yet. */
  get size() {
    let n = 0;
    for (const e of this.pending.values()) n += e.visits;
    return n;
  }

  get due() {
    return this.pending.size > 0 && (this.pending.size >= this.maxKeys || Date.now() - this.oldest >= this.everyMs);
  }

  /** Writes everything counted so far. Counts that fail to write are kept for the next flush. */
  async flush(): Promise<void> {
    while (this.running) await this.running;
    if (!this.pending.size) return;
    const batch = [...this.pending.values()];
    this.pending = new Map();
    this.oldest = 0;
    this.running = (async () => {
      const queue = [...batch];
      const worker = async () => {
        for (let e = queue.shift(); e; e = queue.shift()) {
          const item = e;
          try {
            await this.p.db.transaction(async (tx) => {
              const path = P.siteStat(item.a, item.s, item.day);
              tx.set(path, mergeDay(await tx.get<DayStats>(path), item.day, item.visits, item.pages));
            });
          } catch (err) {
            console.error('visits: write failed, kept for the next flush', err);
            let pageViews = 0;
            for (const [path, n] of item.pages) {
              this.add(item.a, item.s, item.day, path, n);
              pageViews += n;
            }
            if (item.visits > pageViews) this.add(item.a, item.s, item.day, null, item.visits - pageViews);
          }
        }
      };
      await Promise.all(Array.from({ length: 8 }, worker));
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/**
 * The live site an Origin header belongs to, from the edge's host records (cached for a minute). Locally,
 * http://<handle>.localhost:<port> is <handle>.<site domain>, as on the edge.
 */
export function hostOfOrigin(p: Platform, ttl = 60_000) {
  const cache = new Map<string, { rec: HostRecord | null; until: number }>();
  return async (origin: string | undefined): Promise<HostRecord | null> => {
    let host: string;
    try {
      host = new URL(origin ?? '').hostname.toLowerCase();
    } catch {
      return null;
    }
    if (!host) return null;
    if (p.config.env !== 'prod' && host.endsWith('.localhost')) host = `${host.slice(0, -'.localhost'.length)}.${p.config.siteDomain}`;
    const hit = cache.get(host);
    if (hit && hit.until > Date.now()) return hit.rec;
    const rec = await p.db.get<HostRecord>(P.host(host));
    if (cache.size > 20_000) cache.clear();
    cache.set(host, { rec, until: Date.now() + ttl });
    return rec;
  };
}

/* ---------- reading ---------- */

/** Days `from`..`to` (inclusive) for a site. */
export async function visitDays(p: Platform, a: string, s: string, from: DayKey, to: DayKey): Promise<DayStats[]> {
  const list = await p.db.list<DayStats>(P.siteStats(a, s), { where: [['day', '>=', from], ['day', '<=', to]] });
  return list.sort((x, y) => x.day.localeCompare(y.day));
}

/** Orders that count for a site's booking rate: placed on it and not cancelled unpaid. */
export const siteOrder = (o: Order, s: string) => o.channel === 'website' && o.siteId === s && (o.status !== 'cancelled' || o.paid > 0);
const net = (o: Order) => Math.max(0, o.paid - o.refunded);

export interface SiteTraffic {
  days: number;
  from: DayKey;
  to: DayKey;
  visits: number;
  orders: number;
  /** Orders ÷ visits; 0 with no visits. */
  rate: number;
  /** Net of refunds, in cents; null for roles that can't see orders. */
  revenue: number | null;
  prev: { visits: number; orders: number; rate: number; revenue: number | null };
  series: { day: DayKey; visits: number; orders: number }[];
  /** Most visited pages first, at most 10. `orders` are bookings made on that page. */
  pages: { path: string; visits: number; orders: number; rate: number }[];
  /** Views on paths beyond the per-day limit. */
  otherVisits: number;
}

/** Visits, orders and booking rate for a site over the last `days` days (today included), with the days before for comparison. */
export function siteTraffic(acct: Account, s: string, stats: DayStats[], orders: Order[], days: number, money: boolean, today = dayIn(acct.timezone)): SiteTraffic {
  const from = addDays(today, -(days - 1));
  const prevFrom = addDays(from, -days);
  const tz = acct.timezone;
  const mine = orders.filter((o) => siteOrder(o, s)).map((o) => ({ o, day: dayOfIso(o.createdAt, tz), page: pagePath(o.landing) }));
  const cur = mine.filter((x) => x.day >= from && x.day <= today);
  const old = mine.filter((x) => x.day >= prevFrom && x.day < from);
  const curStats = stats.filter((x) => x.day >= from && x.day <= today);
  const sum = (l: DayStats[]) => l.reduce((n, x) => n + (x.visits ?? 0), 0);
  const visits = sum(curStats);
  const prevVisits = sum(stats.filter((x) => x.day >= prevFrom && x.day < from));
  const rev = (l: typeof cur) => (money ? l.reduce((n, x) => n + net(x.o), 0) : null);

  const byDay = new Map(curStats.map((x) => [x.day, x.visits ?? 0]));
  const ordersByDay = new Map<string, number>();
  for (const x of cur) ordersByDay.set(x.day, (ordersByDay.get(x.day) ?? 0) + 1);
  const series = Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    return { day, visits: byDay.get(day) ?? 0, orders: ordersByDay.get(day) ?? 0 };
  });

  const pageVisits = new Map<string, number>();
  for (const x of curStats) for (const [path, n] of Object.entries(x.pages ?? {})) pageVisits.set(path, (pageVisits.get(path) ?? 0) + n);
  const otherVisits = pageVisits.get(OTHER_PAGES) ?? 0;
  pageVisits.delete(OTHER_PAGES);
  const pageOrders = new Map<string, number>();
  for (const x of cur) if (x.page) pageOrders.set(x.page, (pageOrders.get(x.page) ?? 0) + 1);
  const pages = [...pageVisits.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, 10)
    .map(([path, v]) => {
      const n = pageOrders.get(path) ?? 0;
      return { path, visits: v, orders: n, rate: v ? n / v : 0 };
    });

  return {
    days,
    from,
    to: today,
    visits,
    orders: cur.length,
    rate: visits ? cur.length / visits : 0,
    revenue: rev(cur),
    prev: { visits: prevVisits, orders: old.length, rate: prevVisits ? old.length / prevVisits : 0, revenue: rev(old) },
    series,
    pages,
    otherVisits
  };
}
