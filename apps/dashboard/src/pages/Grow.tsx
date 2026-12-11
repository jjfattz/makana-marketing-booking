/** Notifications, Reports and Promotions. Ports of the mockup's pages-core views of the same names. */
import { useState } from 'react';
import type { AccountSettings, AlertPrefs, AutoDiscount, GiftCard, Notification, Promo, Tour } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Btn, Callout, Card, Empty, ErrorBox, Field, Icon, Link, Loading, Modal, PageHead, Pill, Seg, Switch, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct, useMe, useShared } from '../shared.tsx';
import { Check, Columns, Dl, HBar, Kbd, Kpi, Table, ToggleRow, num, pct, rel, signedPct, stampIn, usd, usd2, useBusy, useQuery, type Bar } from '../kit.tsx';
import { fmtK, todayIn } from './tourKit.tsx';
import { ALERT_EVENTS } from '@makana/core/calc';

/* ================= Notifications ================= */

type NoteRow = Notification & { unread: boolean };
const FILTERS = ['All', 'Unread', 'Bookings', 'Payments', 'Websites', 'System'] as const;

export function Notifications() {
  const { a, base, refreshCounts, can } = useAcct();
  const { me } = useMe();
  const { go } = useRoute();
  const toast = useToast();
  const [f, setF] = useState<(typeof FILTERS)[number]>('All');
  const d = useLoad((s) => get<{ rows: NoteRow[]; unread: number }>(a('/notifications'), s), []);
  const prefs = useLoad((s) => get<AlertPrefs>(a('/me/alerts'), s), []);
  const st = useLoad((s) => (can('account') ? get<{ settings: AccountSettings }>(a('/settings'), s) : Promise.resolve(null)), []);
  const read = async (ids?: string[]) => {
    await api('POST', a('/notifications/read'), ids ? { ids } : {});
    d.set((x) => ({ ...x, rows: x.rows.map((n) => (!ids || ids.includes(n.id) ? { ...n, unread: false } : n)), unread: ids ? Math.max(0, x.unread - ids.length) : 0 }));
    refreshCounts();
  };
  const list = (d.data?.rows ?? []).filter((n) => f === 'All' || (f === 'Unread' ? n.unread : n.kind === f));
  const cut = Date.now() - 12 * 3600_000;
  const groups: [string, NoteRow[]][] = [
    ['Today', list.filter((n) => Date.parse(n.at) >= cut)],
    ['Earlier', list.filter((n) => Date.parse(n.at) < cut)]
  ];
  // Each channel lists the events it gets; until rules are saved, everything goes to the dashboard only.
  const on = (i: number) => ALERT_EVENTS.filter(([k]) => (prefs.data?.events[k] ?? [true, false, false, false])[i]).map(([, l]) => l);
  const say = (i: number) => {
    const l = on(i);
    if (!l.length) return 'Nothing';
    if (l.length === ALERT_EVENTS.length) return 'Everything';
    const words = l.map((x, j) => (j ? x.charAt(0).toLowerCase() + x.slice(1) : x));
    return words.length > 4 ? `${words.slice(0, 3).join(', ')} and ${words.length - 3} more` : words.join(', ');
  };
  const slack = st.data?.settings.slack.channel;
  return (
    <>
      <Crumbs items={[[null, 'Notifications']]} />
      <PageHead title="Notifications" sub="Everything that happened across bookings, payments, websites and your team. Choose what reaches your inbox or phone in notification rules.">
        <Btn icon="check" disabled={!d.data?.unread} onClick={() => read().then(() => toast('All notifications marked as read'))}>
          Mark all as read
        </Btn>
        <Btn icon="sliders" onClick={() => go(`${base}/settings/alerts`)}>
          Notification rules
        </Btn>
      </PageHead>
      <div className="grid g-main">
        <section className="card">
          <div className="toolbar">
            <Seg value={f} onChange={setF} options={FILTERS.map((x) => [x, x] as [typeof x, string])} />
          </div>
          {d.error ? (
            <div className="card-b">
              <ErrorBox error={d.error} retry={d.reload} />
            </div>
          ) : !d.data ? (
            <Loading />
          ) : list.length ? (
            groups
              .filter(([, items]) => items.length)
              .map(([g, items]) => (
                <div key={g}>
                  <div className="nav-label" style={{ padding: '12px 16px 2px' }}>
                    {g}
                  </div>
                  {items.map((n) => (
                    <a
                      key={n.id}
                      className="list-row"
                      href={`${base}${n.href}`}
                      style={{ alignItems: 'flex-start' }}
                      onClick={(e) => {
                        e.preventDefault();
                        if (n.unread) read([n.id]);
                        if (n.href) go(`${base}${n.href}`);
                      }}
                    >
                      <span className={`ico-tile t-${n.tone}`}>
                        <Icon n={n.ic} />
                      </span>
                      <span className="grow">
                        <b>{n.title}</b>
                        <span className="sub" style={{ display: 'block', fontSize: 13.5, marginTop: 2 }}>
                          {n.body}
                        </span>
                      </span>
                      <span className="muted nowrap" style={{ fontSize: 12.5 }}>
                        {rel(n.at)}
                      </span>
                      {n.unread && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', marginTop: 6, flex: 'none' }} aria-label="Unread" />}
                    </a>
                  ))}
                </div>
              ))
          ) : (
            <Empty icon="bell" title="You’re all caught up">
              Nothing in this filter right now.
            </Empty>
          )}
        </section>
        <div className="stack">
          <Card
            title="Where alerts go"
            actions={
              <Btn size="sm" onClick={() => go(`${base}/settings/alerts`)}>
                Edit
              </Btn>
            }
          >
            <div className="stack sm">
              {(
                [
                  ['bell', 'In the dashboard', say(0)],
                  ['mail', `Email to ${me.user.email.replace(/@.*/, '@…')}`, say(1)],
                  ['sms', (me.user as { phone?: string }).phone ? `Text to ${(me.user as { phone?: string }).phone}` : 'Text messages', (me.user as { phone?: string }).phone ? say(2) : 'Add your mobile in Your profile'],
                  ['zap', slack ? `Slack ${slack}` : 'Slack', slack ? `${say(3)} · planned` : 'Not set up']
                ] as [string, string, string][]
              ).map(([ic, t, s]) => (
                <div className="row" key={ic} style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                  <span className="ico-tile">
                    <Icon n={ic} />
                  </span>
                  <span>
                    <b style={{ fontWeight: 600 }}>{t}</b>
                    <span className="sub muted" style={{ display: 'block', fontSize: 13 }}>
                      {prefs.data ? s : '…'}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </Card>
          <Callout tone="info">
            <b>Guest messages are separate.</b> Confirmations, reminders and weather notices to guests are set up in{' '}
            <Link to={`${base}/settings/emails`} cls="u-link">
              email templates
            </Link>
            .
          </Callout>
        </div>
      </div>
    </>
  );
}

/* ================= Reports ================= */

interface Report {
  days: number;
  tourId: string | null;
  kpis: { revenue: number; orders: number; guests: number; avg: number; refundRate: number };
  prev: Report['kpis'];
  series: Bar[];
  bySite: { id: string; name: string; domain: string; live: boolean; visits: number; orders: number; rate: number; revenue: number; share: number }[];
  byTour: { id: string; name: string; source: 'own' | 'resale'; v: number }[];
  byChannel: { channel: string; detail: string; orders: number; revenue: number; share: number }[];
  commissions: { name: string; kind: string; sales: number; rate: number; amount: number }[];
  byTicket: { name: string; share: number }[];
}
const change = (a: number, b: number) => (b ? signedPct((a - b) / b, 1) : undefined);

export function Reports() {
  const { a, base } = useAcct();
  const { go } = useRoute();
  const { exportData } = useShared();
  const [qp, setQp] = useQuery();
  const days = qp.get('days') ?? '30';
  const tour = qp.get('tour') ?? '';
  const d = useLoad((s) => get<Report>(`${a('/reports')}?days=${days}${tour ? `&tourId=${tour}` : ''}`, s), [days, tour]);
  const tours = useLoad((s) => (tour ? get<Tour>(a(`/tours/${tour}`), s) : Promise.resolve(null)), [tour]);
  const r = d.data;
  const k = r?.kpis;
  const p = r?.prev;
  const tmax = Math.max(1, ...(r?.byTour ?? []).map((t) => t.v));
  const smax = Math.max(0, ...(r?.bySite ?? []).map((x) => x.share));
  const kmax = Math.max(0.0001, ...(r?.byTicket ?? []).map((x) => x.share));
  return (
    <>
      <Crumbs items={[[null, 'Reports']]} />
      <PageHead title="Reports" sub="Sales, guests and commissions across every channel. Figures are paid orders, net of refunds, in Hawaii time.">
        <Seg
          value={days}
          onChange={(v) => setQp({ days: v === '30' ? null : v })}
          options={[
            ['7', '7 days'],
            ['30', '30 days'],
            ['90', '90 days'],
            ['365', '12 months']
          ]}
        />
        <Btn icon="download" onClick={() => exportData('orders', days === '365' ? '365' : days)}>
          Export
        </Btn>
      </PageHead>
      {tour && (
        <div className="row tight" style={{ marginBottom: 12 }}>
          <span className="chip">
            <Icon n="compass" cls="sm" />
            Only {tours.data?.name ?? 'one tour'}
            <button type="button" className="x-btn" aria-label="Show all tours" onClick={() => setQp({ tour: null })}>
              <Icon n="x" cls="sm" />
            </button>
          </span>
        </div>
      )}
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!r || !k || !p ? (
        !d.error && <Loading />
      ) : (
        <>
          <div className="kpis" style={{ marginBottom: 16 }}>
            <Kpi l="Revenue" v={usd(k.revenue)} d={change(k.revenue, p.revenue)} up={k.revenue >= p.revenue} />
            <Kpi l="Orders" v={num(k.orders)} d={change(k.orders, p.orders)} up={k.orders >= p.orders} />
            <Kpi l="Guests" v={num(k.guests)} d={change(k.guests, p.guests)} up={k.guests >= p.guests} />
            <Kpi l="Average order" v={usd(k.avg)} d={change(k.avg, p.avg)} up={k.avg >= p.avg} />
            <Kpi l="Refund rate" v={pct(k.refundRate)} d={`${k.refundRate >= p.refundRate ? '+' : '−'}${Math.abs((k.refundRate - p.refundRate) * 100).toFixed(1)} pts`} up={k.refundRate <= p.refundRate} />
          </div>
          <div className="grid g2">
            <section className="card span2">
              <div className="card-h">
                <h2>Revenue by {days === '365' ? 'month' : days === '90' ? 'week' : 'day'}</h2>
              </div>
              <div className="card-b">
                <Columns data={r.series} label="Revenue" height={260} />
              </div>
            </section>
            {!tour && (
              <section className="card span2">
                <div className="card-h">
                  <h2>Revenue by website</h2>
                  <Btn size="sm" onClick={() => go(`${base}/websites`)}>
                    Websites
                  </Btn>
                </div>
                <div className="card-b flush">
                  <Table
                    id="rep-sites"
                    rows={r.bySite}
                    sort={[4, 'desc']}
                    href={(x) => `${base}/websites/${x.id}`}
                    cols={[
                      { l: 'Website', f: (x) => <><b>{x.domain}</b><span className="sub">{x.name}{x.live ? '' : ' · not live yet'}</span></>, s: (x) => x.domain },
                      { l: 'Visits', r: true, f: (x) => (x.visits ? num(x.visits) : '—'), s: (x) => x.visits },
                      { l: 'Orders', r: true, f: (x) => (x.orders ? num(x.orders) : '—'), s: (x) => x.orders },
                      { l: 'Booking rate', r: true, f: (x) => (x.rate ? pct(x.rate) : '—'), s: (x) => x.rate },
                      { l: 'Revenue', r: true, f: (x) => <b>{usd(x.revenue)}</b>, s: (x) => x.revenue },
                      {
                        l: 'Share of all sales',
                        f: (x) => (
                          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(60px,1fr) 3em', gap: 10, alignItems: 'center' }}>
                            <div className="hbar" style={{ padding: 0, display: 'block' }}>
                              <div className="bar" style={{ width: `${smax ? Math.max(1, (x.share / smax) * 100) : 0}%` }} />
                            </div>
                            <span className="num muted" style={{ textAlign: 'right' }}>
                              {Math.round(x.share * 100)}%
                            </span>
                          </div>
                        ),
                        s: (x) => x.share
                      }
                    ]}
                  />
                  <p className="muted" style={{ fontSize: 12.5, padding: '10px 16px 14px' }}>
                    Websites Makana hosts for you. Sales from booking buttons on other people’s sites are under Partner embeds.
                  </p>
                </div>
              </section>
            )}
            <section className="card">
              <div className="card-h">
                <h2>Revenue by tour</h2>
                <span className="legend">
                  <span>
                    <i style={{ background: 'var(--accent)' }} />
                    Own
                  </span>
                  <span>
                    <i style={{ background: 'color-mix(in oklab,var(--ink) 30%,var(--panel-2))' }} />
                    Resold
                  </span>
                </span>
              </div>
              <div className="card-b">
                {r.byTour.map((t) => (
                  <HBar key={t.id} name={t.name} v={t.v} max={tmax} label={usd(t.v)} cls={t.source === 'resale' ? 'q' : ''} href={`${base}/tours/${t.id}`} />
                ))}
                {!r.byTour.length && <p className="muted">No sales in this period.</p>}
              </div>
            </section>
            <section className="card">
              <div className="card-h">
                <h2>Revenue by channel</h2>
              </div>
              <div className="card-b flush">
                <Table
                  id="rep-ch"
                  rows={r.byChannel}
                  sort={[2, 'desc']}
                  cols={[
                    { l: 'Channel', f: (x) => <><b>{x.channel}</b><span className="sub">{x.detail}</span></>, s: (x) => x.channel + x.detail },
                    { l: 'Orders', r: true, f: (x) => num(x.orders), s: (x) => x.orders },
                    { l: 'Revenue', r: true, f: (x) => usd(x.revenue), s: (x) => x.revenue },
                    { l: 'Share', r: true, f: (x) => `${Math.round(x.share * 100)}%`, s: (x) => x.share }
                  ]}
                />
              </div>
            </section>
            <section className="card">
              <div className="card-h">
                <h2>Commissions</h2>
                <Btn size="sm" onClick={() => go(`${base}/partners`)}>
                  Partners
                </Btn>
              </div>
              <div className="card-b flush">
                <Table
                  id="rep-comm"
                  rows={r.commissions}
                  sortable={false}
                  empty={<p className="muted" style={{ padding: 16 }}>No partner sales in this period.</p>}
                  cols={[
                    { l: 'Partner', f: (x) => <><b>{x.name}</b><span className="sub">{x.kind}</span></> },
                    { l: 'Sales', r: true, f: (x) => usd(x.sales) },
                    { l: 'Rate', r: true, f: (x) => `${x.rate}%` },
                    { l: 'Commission', r: true, f: (x) => <b>{usd2(x.amount)}</b> }
                  ]}
                />
              </div>
            </section>
            <section className="card">
              <div className="card-h">
                <h2>Guests by ticket type</h2>
              </div>
              <div className="card-b">
                {r.byTicket.map((x) => (
                  <HBar key={x.name} name={x.name} v={x.share} max={kmax} label={`${Math.round(x.share * 100)}%`} />
                ))}
                <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  Share of guests, not revenue.
                </p>
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}

/* ================= Promotions ================= */

type PromoRow = Promo & { status: 'Active' | 'Scheduled' | 'Expired' | 'Paused' };
type CardRow = GiftCard & { status: 'Active' | 'Expired' | 'Used' | 'Disabled' };
const PROMO_TONE = { Active: 'ok', Scheduled: 'info', Expired: 'mute', Paused: 'mute' } as const;
const promoOff = (p: Pick<Promo, 'kind' | 'value'>) => (p.kind === 'pct' ? `${p.value}% off` : p.kind === 'order' ? `${usd(p.value)} off per order` : `${usd(p.value)} off per guest`);
const AUTO_IC: Record<AutoDiscount['cond'], string> = { lead: 'clock', group: 'users', fill: 'zap', multi: 'cart', dow: 'calendar', first: 'star' };
const AUTO_COND: [AutoDiscount['cond'], string, string][] = [
  ['lead', 'Booked ahead of time', 'Days before departure'],
  ['group', 'Group size', 'Guests in one booking'],
  ['fill', 'Departure not filling', 'Percent full, 24 hours before'],
  ['multi', 'More than one tour in an order', 'Tours in the order'],
  ['first', 'Customer’s first booking', '']
];
const autoWhen = (x: Pick<AutoDiscount, 'cond' | 'n'>) =>
  x.cond === 'lead' ? `Booked ${x.n}+ days before departure` : x.cond === 'group' ? `${x.n} or more guests in one booking` : x.cond === 'fill' ? `Departure under ${x.n}% full, 24 hours before` : x.cond === 'multi' ? `${x.n} or more tours in one order` : x.cond === 'first' ? 'Customer’s first booking' : 'Selected days';
/** Short date; the year only when it's more than a year away. */
const shortDay = (k: string, today: string) => fmtK(k, Math.abs(Date.parse(k) - Date.parse(today)) > 365 * 864e5 ? undefined : { month: 'short', day: 'numeric' });

export function Promotions() {
  const { a, can, tz } = useAcct();
  const today = todayIn(tz);
  const promos = useLoad((s) => get<PromoRow[]>(a('/promos'), s), []);
  const autos = useLoad((s) => get<AutoDiscount[]>(a('/auto-discounts'), s), []);
  const cards = useLoad((s) => get<{ rows: CardRow[]; outstanding: number }>(a('/gift-cards'), s), []);
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const toast = useToast();
  const [dlg, setDlg] = useState<null | { k: 'promo'; p: PromoRow | null } | { k: 'auto'; x: AutoDiscount | null } | { k: 'card'; g: CardRow } | { k: 'issue' } | { k: 'gcs' }>(null);
  const edit = can('catalog', 'full');
  const sell = can('orders', 'full');
  const tourNames = (ids: string[]) => (tours.data ?? []).filter((t) => ids.includes(t.id)).map((t) => t.name).join(', ') || 'Selected tours';
  const applies = (x: { applies: 'all' | 'own' | 'tours'; tourIds: string[] }, own = 'Own tours only') => (x.applies === 'all' ? 'All tours' : x.applies === 'own' ? own : tourNames(x.tourIds));
  const d = (k: string) => shortDay(k, today);
  const valid = (x: Promo) => (!x.from && !x.to ? 'Always' : x.from && x.to ? `${d(x.from)} – ${d(x.to)}` : x.from ? `From ${d(x.from)}` : `Until ${d(x.to)}`);
  const toggleAuto = async (x: AutoDiscount, on: boolean) => {
    try {
      await api('PATCH', a(`/auto-discounts/${x.id}`), { on });
      autos.set((l) => l.map((y) => (y.id === x.id ? { ...y, on } : y)));
      toast(`${x.name} ${on ? 'turned on' : 'turned off'}`);
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  return (
    <>
      <Crumbs items={[[null, 'Promotions']]} />
      <PageHead title="Promotions" sub="Promo codes, automatic discounts and gift cards. They work on your websites, embeds and point of sale.">
        {can('account', 'full') && (
          <Btn icon="sliders" onClick={() => setDlg({ k: 'gcs' })}>
            Gift card settings
          </Btn>
        )}
        {edit && (
          <Btn icon="plus" kind="primary" onClick={() => setDlg({ k: 'promo', p: null })}>
            Create promo code
          </Btn>
        )}
      </PageHead>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Promo codes</h2>
            <span className="muted" style={{ fontSize: 13 }}>
              Customers type these at checkout
            </span>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'promo', p: null })}>
                Create code
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {!promos.data ? (
              <Loading />
            ) : (
              <Table<PromoRow>
                id="promos"
                rows={promos.data}
                onRow={edit ? (p) => setDlg({ k: 'promo', p }) : undefined}
                empty={<p className="muted" style={{ padding: 16 }}>No promo codes yet.</p>}
                cols={[
                  { l: 'Code', f: (r) => <Kbd>{r.code}</Kbd>, s: (r) => r.code },
                  { l: 'Discount', f: (r) => promoOff(r), s: (r) => r.value },
                  { l: 'Applies to', f: (r) => applies(r), s: (r) => r.applies },
                  { l: 'Valid', f: valid, s: (r) => r.from || '0' },
                  { l: 'Used', r: true, f: (r) => `${num(r.uses)}${r.limit ? ` / ${num(r.limit)}` : ''}`, s: (r) => r.uses },
                  { l: 'Status', f: (r) => <Pill tone={PROMO_TONE[r.status]}>{r.status}</Pill>, s: (r) => r.status }
                ]}
              />
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Automatic discounts</h2>
            <span className="muted" style={{ fontSize: 13 }}>
              Applied at checkout when the conditions match, no code needed
            </span>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'auto', x: null })}>
                Create discount
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {!autos.data ? (
              <Loading />
            ) : (
              autos.data.map((x) => (
                <div className="item-row" key={x.id}>
                  <span className={`ico-tile ${x.on ? 't-ok' : ''}`}>
                    <Icon n={AUTO_IC[x.cond] ?? 'percent'} />
                  </span>
                  <span className="grow">
                    <b>
                      {x.name} · {x.kind === 'pct' ? `${x.value}% off` : `${usd(x.value)} off`}
                    </b>
                    <span className="sub">
                      {autoWhen(x)} · {applies(x, 'Own tours')}
                      {x.combine ? ' · combines with codes' : ''} · used {num(x.used)} times
                    </span>
                  </span>
                  {edit && <Switch on={x.on} label={x.name} onChange={(v) => toggleAuto(x, v)} />}
                  {edit && (
                    <Btn size="sm" onClick={() => setDlg({ k: 'auto', x })}>
                      Edit
                    </Btn>
                  )}
                </div>
              ))
            )}
            {autos.data && !autos.data.length && <p className="muted" style={{ padding: 16 }}>No automatic discounts.</p>}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Gift cards</h2>
            <span className="muted num" style={{ fontSize: 13 }}>
              {cards.data ? `${usd(cards.data.outstanding)} outstanding` : ''}
            </span>
            {sell && (
              <Btn size="sm" icon="gift" onClick={() => setDlg({ k: 'issue' })}>
                Issue gift card
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {!cards.data ? (
              <Loading />
            ) : (
              <Table<CardRow>
                id="gcs"
                rows={cards.data.rows}
                onRow={(g) => setDlg({ k: 'card', g })}
                empty={<p className="muted" style={{ padding: 16 }}>No gift cards yet.</p>}
                cols={[
                  { l: 'Card', f: (r) => <Kbd>•••• {r.code.slice(-4)}</Kbd>, s: (r) => r.code },
                  { l: 'Bought by', f: (r) => <>{r.buyer}<span className="sub">For {r.recipient}</span></>, s: (r) => r.buyer },
                  { l: 'Issued', f: (r) => d(r.createdAt.slice(0, 10)), s: (r) => r.createdAt },
                  { l: 'Status', f: (r) => <Pill tone={r.status === 'Active' ? 'ok' : r.status === 'Disabled' ? 'danger' : 'mute'}>{r.status}</Pill>, s: (r) => r.status },
                  {
                    l: 'Balance',
                    r: true,
                    f: (r) => (
                      <>
                        <b>{usd(r.balance)}</b> <span className="muted">of {usd(r.original)}</span>
                      </>
                    ),
                    s: (r) => r.balance
                  }
                ]}
              />
            )}
          </div>
        </section>
      </div>
      {dlg?.k === 'promo' && <PromoModal p={dlg.p} tours={tours.data ?? []} onClose={() => setDlg(null)} onDone={promos.reload} />}
      {dlg?.k === 'auto' && <AutoModal x={dlg.x} tours={tours.data ?? []} onClose={() => setDlg(null)} onDone={autos.reload} />}
      {dlg?.k === 'card' && <CardModal g={dlg.g} onClose={() => setDlg(null)} onDone={cards.reload} />}
      {dlg?.k === 'issue' && <IssueModal onClose={() => setDlg(null)} onDone={cards.reload} />}
      {dlg?.k === 'gcs' && <GiftSettingsModal onClose={() => setDlg(null)} />}
    </>
  );
}

function TourPicker({ tours, ids, onChange }: { tours: Tour[]; ids: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="grid g2" style={{ gap: 8 }}>
      {tours
        .filter((t) => t.status !== 'archived')
        .map((t) => (
          <Check key={t.id} label={t.name} on={ids.includes(t.id)} onChange={(v) => onChange(v ? [...ids, t.id] : ids.filter((x) => x !== t.id))} />
        ))}
    </div>
  );
}

function PromoModal({ p, tours, onClose, onDone }: { p: PromoRow | null; tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a, tz } = useAcct();
  const confirm = useConfirm();
  const { busy, run } = useBusy();
  const [v, setV] = useState({
    code: p?.code ?? '',
    kind: p?.kind ?? ('pct' as Promo['kind']),
    value: p ? String(p.kind === 'pct' ? p.value : p.value / 100) : '15',
    applies: p?.applies ?? ('all' as Promo['applies']),
    tourIds: p?.tourIds ?? [],
    from: p?.from ?? todayIn(tz),
    to: p?.to ?? '',
    limit: p?.limit ? String(p.limit) : '',
    minSpend: p?.minSpend ? String(p.minSpend / 100) : '',
    once: p ? p.perCustomer === 1 : true,
    web: p?.channels.web ?? true,
    pos: p?.channels.pos ?? true,
    paused: p?.paused ?? false,
    note: p?.note ?? ''
  });
  const body = {
    code: v.code.trim().toUpperCase(),
    kind: v.kind,
    value: v.kind === 'pct' ? Math.min(100, Number(v.value) || 0) : Math.round((Number(v.value) || 0) * 100),
    applies: v.applies,
    tourIds: v.applies === 'tours' ? v.tourIds : [],
    from: v.from,
    to: v.to,
    limit: v.limit ? Number(v.limit) : null,
    minSpend: Math.round((Number(v.minSpend) || 0) * 100),
    perCustomer: v.once ? 1 : null,
    channels: { web: v.web, pos: v.pos },
    paused: v.paused,
    note: v.note
  };
  const save = () =>
    run(async () => {
      await api(p ? 'PATCH' : 'POST', a(p ? `/promos/${p.id}` : '/promos'), body);
      onDone();
      onClose();
    }, p ? `${body.code} saved` : `Promo code ${body.code} created`);
  const del = async () => {
    if (!p || !(await confirm({ title: `Delete ${p.code}?`, body: <p>Customers can’t use the code after this. Orders that already used it keep their discount.</p>, ok: 'Delete code', danger: true }))) return;
    await run(async () => {
      await api('DELETE', a(`/promos/${p.id}`));
      onDone();
      onClose();
    }, 'Promo code deleted');
  };
  return (
    <Modal
      title={p ? `Edit ${p.code}` : 'Create promo code'}
      onClose={onClose}
      foot={
        <>
          {p && (
            <Btn kind="ghost danger" onClick={del}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!/^[A-Z0-9_-]{3,30}$/.test(body.code)} onClick={save}>
            {p ? 'Save changes' : 'Create code'}
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Code" cls="full" hint="Customers type this at checkout. Not case-sensitive.">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="in" style={{ textTransform: 'uppercase', fontFamily: 'var(--mono)' }} value={v.code} placeholder="ALOHA15" onChange={(e) => setV({ ...v, code: e.target.value.replace(/[^a-z0-9_-]/gi, '') })} />
            <Btn size="sm" onClick={() => setV({ ...v, code: `KAI${Math.random().toString(36).slice(2, 7).toUpperCase()}` })}>
              Generate
            </Btn>
          </div>
        </Field>
        <Field label="Discount type">
          <select className="sel" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as Promo['kind'] })}>
            <option value="pct">Percent off the order</option>
            <option value="order">Fixed amount off the order</option>
            <option value="guest">Fixed amount off each guest</option>
          </select>
        </Field>
        <Field label="Amount">
          <div className="affix">
            {v.kind !== 'pct' && <span>$</span>}
            <input className="in" value={v.value} inputMode="decimal" onChange={(e) => setV({ ...v, value: e.target.value.replace(/[^\d.]/g, '') })} />
            {v.kind === 'pct' && <span className="after">%</span>}
          </div>
        </Field>
        <Field label="Applies to" cls="full">
          <select className="sel" value={v.applies} onChange={(e) => setV({ ...v, applies: e.target.value as Promo['applies'] })}>
            <option value="all">All tours</option>
            <option value="own">Own tours only</option>
            <option value="tours">Selected tours</option>
          </select>
        </Field>
        {v.applies === 'tours' && (
          <div className="field full">
            <TourPicker tours={tours} ids={v.tourIds} onChange={(ids) => setV({ ...v, tourIds: ids })} />
          </div>
        )}
        <Field label="Starts">
          <input className="in" type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} />
        </Field>
        <Field label="Ends" hint="Leave empty to run until you turn it off">
          <input className="in" type="date" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} />
        </Field>
        <Field label="Total uses">
          <input className="in" value={v.limit} placeholder="No limit" inputMode="numeric" onChange={(e) => setV({ ...v, limit: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="Minimum order">
          <div className="affix">
            <span>$</span>
            <input className="in" value={v.minSpend} placeholder="None" inputMode="decimal" onChange={(e) => setV({ ...v, minSpend: e.target.value.replace(/[^\d.]/g, '') })} />
          </div>
        </Field>
      </div>
      <ToggleRow title="One use per customer" sub="Matched by email and phone" on={v.once} onChange={(x) => setV({ ...v, once: x })} />
      {p && <ToggleRow title="Paused" sub="Customers can’t use it until you turn this off" on={v.paused} onChange={(x) => setV({ ...v, paused: x })} />}
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Where it works
        </div>
        <div className="row">
          <Check label="Websites and embeds" on={v.web} onChange={(x) => setV({ ...v, web: x })} />
          <Check label="Point of sale" on={v.pos} onChange={(x) => setV({ ...v, pos: x })} />
        </div>
        <p className="notice" style={{ marginTop: 6 }}>
          Codes never apply to reseller sales, to protect partners’ net rates.
        </p>
      </div>
      {p && (
        <p className="notice">
          Used {num(p.uses)} times so far · {p.status}
        </p>
      )}
    </Modal>
  );
}

function AutoModal({ x, tours, onClose, onDone }: { x: AutoDiscount | null; tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const confirm = useConfirm();
  const { busy, run } = useBusy();
  const [v, setV] = useState({
    name: x?.name ?? 'Book early and save',
    kind: x?.kind ?? ('pct' as AutoDiscount['kind']),
    value: x ? String(x.kind === 'pct' ? x.value : x.value / 100) : '10',
    cond: x?.cond ?? ('lead' as AutoDiscount['cond']),
    n: String(x?.n ?? 30),
    applies: x?.applies ?? ('all' as AutoDiscount['applies']),
    tourIds: x?.tourIds ?? [],
    combine: x?.combine ?? false,
    on: x?.on ?? true
  });
  const cur = AUTO_COND.find((c) => c[0] === v.cond);
  const value = v.kind === 'pct' ? Math.min(100, Number(v.value) || 0) : Math.round((Number(v.value) || 0) * 100);
  const save = () =>
    run(async () => {
      await api(x ? 'PATCH' : 'POST', a(x ? `/auto-discounts/${x.id}` : '/auto-discounts'), { name: v.name.trim() || 'Automatic discount', kind: v.kind, value, cond: v.cond, n: Number(v.n) || 0, applies: v.applies, tourIds: v.applies === 'tours' ? v.tourIds : [], combine: v.combine, on: v.on });
      onDone();
      onClose();
    }, x ? 'Discount saved' : 'Automatic discount created');
  const del = async () => {
    if (!x || !(await confirm({ title: 'Delete this discount?', body: <p>It stops applying right away. Past orders keep their discount.</p>, ok: 'Delete', danger: true }))) return;
    await run(async () => {
      await api('DELETE', a(`/auto-discounts/${x.id}`));
      onDone();
      onClose();
    }, 'Discount deleted');
  };
  return (
    <Modal
      title={x ? `Edit “${x.name}”` : 'Create automatic discount'}
      onClose={onClose}
      foot={
        <>
          {x && (
            <Btn kind="ghost danger" onClick={del}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={save}>
            {x ? 'Save changes' : 'Create discount'}
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name" cls="full" hint="Shown to guests at checkout">
          <input className="in" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Discount">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="in" style={{ width: 90 }} value={v.value} inputMode="decimal" onChange={(e) => setV({ ...v, value: e.target.value.replace(/[^\d.]/g, '') })} />
            <select className="sel" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as AutoDiscount['kind'] })}>
              <option value="pct">% off</option>
              <option value="amount">$ off</option>
            </select>
          </div>
        </Field>
        <Field label="Applies to">
          <select className="sel" value={v.applies} onChange={(e) => setV({ ...v, applies: e.target.value as AutoDiscount['applies'] })}>
            <option value="all">All tours</option>
            <option value="own">Own tours</option>
            <option value="tours">Selected tours</option>
          </select>
        </Field>
        {v.applies === 'tours' && (
          <div className="field full">
            <TourPicker tours={tours} ids={v.tourIds} onChange={(ids) => setV({ ...v, tourIds: ids })} />
          </div>
        )}
        <Field label="When" cls="full">
          <select className="sel" value={v.cond} onChange={(e) => setV({ ...v, cond: e.target.value as AutoDiscount['cond'] })}>
            {AUTO_COND.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {cur?.[2] && (
          <Field label={cur[2]} cls="full">
            <input className="in" value={v.n} inputMode="numeric" onChange={(e) => setV({ ...v, n: e.target.value.replace(/\D/g, '') })} />
          </Field>
        )}
      </div>
      <ToggleRow title="Combine with promo codes" sub="Otherwise the bigger discount wins" on={v.combine} onChange={(c) => setV({ ...v, combine: c })} />
      <ToggleRow title="On" sub="Off keeps it here without applying it" on={v.on} onChange={(c) => setV({ ...v, on: c })} />
      <div className="sumbox">
        <span className="notice">Preview at checkout</span>
        <div className="row between" style={{ fontSize: 13.5 }}>
          <span>{v.name || 'Automatic discount'}</span>
          <b className="num" style={{ color: 'var(--ok)' }}>
            −{v.kind === 'pct' ? `${value}%` : usd(value)}
          </b>
        </div>
      </div>
    </Modal>
  );
}

function CardModal({ g, onClose, onDone }: { g: CardRow; onClose: () => void; onDone: () => void }) {
  const { a, name, tz, can } = useAcct();
  const { busy, run } = useBusy();
  const [adj, setAdj] = useState('');
  const [why, setWhy] = useState('');
  const edit = can('orders', 'full');
  const cents = Math.round(Number(adj.replace(/[^\d.-]/g, '').replace(/^−/, '-')) * 100) || 0;
  const patch = (b: Record<string, unknown>, ok: string) =>
    run(async () => {
      await api('PATCH', a(`/gift-cards/${g.id}`), b);
      onDone();
      onClose();
    }, ok);
  return (
    <Modal
      wide
      title={`Gift card •••• ${g.code.slice(-4)}`}
      onClose={onClose}
      foot={
        edit ? (
          <>
            <Btn kind="ghost danger" onClick={() => patch({ disabled: !g.disabled }, g.disabled ? 'Card enabled' : 'Card disabled')}>
              {g.disabled ? 'Enable card' : 'Disable card'}
            </Btn>
            <span className="spacer" />
            {g.email && (
              <Btn icon="send" onClick={() => run(() => api('POST', a(`/gift-cards/${g.id}/resend`)), `Gift card emailed to ${g.email}`)}>
                Resend to recipient
              </Btn>
            )}
            <Btn kind="primary" busy={busy} disabled={!cents} onClick={() => patch({ adjust: cents, reason: why }, 'Balance adjusted')}>
              Save
            </Btn>
          </>
        ) : (
          <Btn onClick={onClose}>Close</Btn>
        )
      }
    >
      <div className="split2">
        <div style={{ aspectRatio: '1.6', borderRadius: 14, padding: 18, color: '#fff', background: 'linear-gradient(135deg,#e2553f,#f59a5a)', display: 'grid', alignContent: 'space-between' }}>
          <span className="row between">
            <span>{name}</span>
            <Icon n="gift" />
          </span>
          <b style={{ font: '800 34px/1 var(--display)' }}>{usd(g.balance)}</b>
          <span style={{ fontFamily: 'var(--mono)', opacity: 0.85 }}>{g.code}</span>
        </div>
        <Dl
          items={[
            ['Status', <Pill tone={g.status === 'Active' ? 'ok' : g.status === 'Disabled' ? 'danger' : 'mute'}>{g.status}</Pill>],
            ['Original', usd(g.original)],
            ['Bought by', g.buyer],
            [
              'For',
              <>
                {g.recipient}
                {g.email && (
                  <>
                    <br />
                    <span className="muted">{g.email}</span>
                  </>
                )}
              </>
            ],
            ['Issued', fmtK(g.createdAt.slice(0, 10))],
            ['Expires', g.expiresAt ? fmtK(g.expiresAt) : 'Never']
          ]}
        />
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 6 }}>
          History
        </div>
        <div className="card">
          {[...g.history].reverse().map((h, i) => (
            <div className="list-row" key={i}>
              <span className="grow">
                {h.text}
                <span className="sub" style={{ display: 'block' }}>
                  {stampIn(h.at, tz)}
                </span>
              </span>
              {h.amount !== 0 && <b className={`num ${h.amount < 0 ? '' : 'up'}`}>{h.amount < 0 ? '−' : '+'}{usd(Math.abs(h.amount))}</b>}
            </div>
          ))}
        </div>
      </div>
      {edit && (
        <div className="fgrid">
          <Field label="Adjust balance">
            <div className="affix">
              <span>$</span>
              <input className="in" value={adj} placeholder="+25 or −10" onChange={(e) => setAdj(e.target.value)} />
            </div>
          </Field>
          <Field label="Reason">
            <input className="in" value={why} placeholder="Shown in the history" onChange={(e) => setWhy(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function IssueModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const { busy, run } = useBusy();
  const [v, setV] = useState({ amount: '100', recipient: '', email: '', message: 'Mahalo for being part of our ‘ohana!', reason: 'Service recovery', send: true });
  const amt = Math.round((Number(v.amount) || 0) * 100);
  const go = () =>
    run(async () => {
      await api('POST', a('/gift-cards'), { amount: amt, recipient: v.recipient.trim(), email: v.email.trim(), message: v.message, reason: v.reason.toLowerCase(), send: v.send && !!v.email.trim() });
      onDone();
      onClose();
    }, `${usd(amt)} gift card issued to ${v.recipient.trim()}`);
  return (
    <Modal
      title="Issue a gift card"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="gift" busy={busy} disabled={amt < 100 || !v.recipient.trim()} onClick={go}>
            Issue gift card
          </Btn>
        </>
      }
    >
      <Field label="Amount">
        <div className="row tight">
          {[50, 100, 150, 200].map((x) => (
            <button key={x} type="button" className="chip" style={String(x) === v.amount ? { background: 'var(--primary)', color: 'var(--primary-ink)', borderColor: 'var(--primary)' } : undefined} onClick={() => setV({ ...v, amount: String(x) })}>
              ${x}
            </button>
          ))}
          <div className="affix" style={{ width: 120 }}>
            <span>$</span>
            <input className="in" value={v.amount} inputMode="decimal" onChange={(e) => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} />
          </div>
        </div>
      </Field>
      <div className="fgrid">
        <Field label="Recipient name">
          <input className="in" value={v.recipient} placeholder="Who it’s for" onChange={(e) => setV({ ...v, recipient: e.target.value })} />
        </Field>
        <Field label="Recipient email">
          <input className="in" type="email" value={v.email} placeholder="name@example.com" onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <Field label="Message" cls="full">
          <textarea className="ta" style={{ minHeight: 70 }} value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} />
        </Field>
        <Field label="Reason" cls="full" hint="Shown in the card’s history">
          <select className="sel" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })}>
            {['Service recovery', 'Partner thank-you', 'Prize or giveaway', 'Sold in person', 'Staff gift'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      </div>
      <ToggleRow title="Email it now" sub={v.email ? `Sends the code to ${v.email}` : 'Add an email address to send it'} on={v.send && !!v.email} onChange={(x) => setV({ ...v, send: x })} />
    </Modal>
  );
}

const DESIGNS: [string, string, string, string][] = [
  ['night', 'Island night', '#18181b', '#3f3f46'],
  ['sunset', 'Sunset', '#e2553f', '#f59a5a'],
  ['reef', 'Reef', '#0b5876', '#36c2c9']
];
function GiftSettingsModal({ onClose }: { onClose: () => void }) {
  const { a } = useAcct();
  const st = useLoad((s) => get<{ settings: AccountSettings }>(a('/settings'), s), []);
  const g0 = st.data?.settings.giftcards;
  const [g, setG] = useState<AccountSettings['giftcards'] | null>(null);
  const [add, setAdd] = useState('');
  const { busy, run } = useBusy();
  const cur = g ?? g0;
  const set = (p: Partial<AccountSettings['giftcards']>) => cur && setG({ ...cur, ...p });
  const save = () =>
    run(async () => {
      await api('PATCH', a('/settings'), { giftcards: cur });
      onClose();
    }, 'Gift card settings saved');
  return (
    <Modal
      wide
      title="Gift card settings"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!cur} onClick={save}>
            Save settings
          </Btn>
        </>
      }
    >
      {!cur ? (
        <Loading />
      ) : (
        <>
          <ToggleRow title="Sell gift cards on your websites" sub="Adds a gift card page and checkout to your sites" on={cur.on} onChange={(v) => set({ on: v })} />
          <div>
            <div className="lbl" style={{ marginBottom: 8 }}>
              Amounts guests can pick
            </div>
            <div className="chips-x">
              {cur.amounts.map((v) => (
                <span className="chip" key={v}>
                  {usd(v)}
                  <button type="button" aria-label={`Remove ${usd(v)}`} onClick={() => set({ amounts: cur.amounts.filter((x) => x !== v) })}>
                    <Icon n="x" cls="sm" />
                  </button>
                </span>
              ))}
              <span className="affix" style={{ width: 130 }}>
                <span>$</span>
                <input
                  className="in"
                  value={add}
                  placeholder="Add amount"
                  inputMode="numeric"
                  onChange={(e) => setAdd(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && Number(add) > 0) {
                      set({ amounts: [...new Set([...cur.amounts, Number(add) * 100])].sort((x, y) => x - y) });
                      setAdd('');
                    }
                  }}
                />
              </span>
            </div>
          </div>
          <div className="fgrid">
            <Field label="Custom amount from" hint={cur.custom ? 'Guests can type their own amount' : 'Custom amounts are off'}>
              <div className="affix">
                <span>$</span>
                <input className="in" value={String(cur.min / 100)} inputMode="numeric" disabled={!cur.custom} onChange={(e) => set({ min: (Number(e.target.value.replace(/\D/g, '')) || 0) * 100 })} />
              </div>
            </Field>
            <Field label="Expiry">
              <select className="sel" value={cur.years} onChange={(e) => set({ years: Number(e.target.value) })}>
                {[1, 2, 3, 5, 10].map((y) => (
                  <option key={y} value={y}>
                    {y} year{y > 1 ? 's' : ''} after purchase
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <ToggleRow title="Let guests type any amount" on={cur.custom} onChange={(v) => set({ custom: v })} />
          <div>
            <div className="lbl" style={{ marginBottom: 8 }}>
              Card design
            </div>
            <div className="grid g3">
              {DESIGNS.map(([k, l, c1, c2]) => (
                <label key={k} className={`opt ${cur.design === k ? 'on' : ''}`} style={{ display: 'grid', gap: 8, padding: 8 }}>
                  <span style={{ display: 'block', aspectRatio: '1.6', borderRadius: 8, background: `linear-gradient(135deg,${c1},${c2})` }} />
                  <span className="row tight">
                    <input type="radio" name="gcd" checked={cur.design === k} onChange={() => set({ design: k })} />
                    {l}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
