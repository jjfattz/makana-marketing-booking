/** Overview: today at a glance. A port of the mockup's home page on live data. */
import { useEffect, useRef, useState } from 'react';
import { fmtDay, fmtLong, MONTHS } from '@makana/core/calc';
import { Crumbs } from '../App.tsx';
import { get } from '../api.ts';
import { Avatar, Btn, ErrorBox, Icon, Link, Loading, Seg, useLoad, useRoute } from '../ui.tsx';
import { useAcct } from '../shared.tsx';
import { Columns, DepRow, Kpi, Live, Meter, pct, rel, signedPct, usd, usd2, useNowMinutes, useTick, type Departure } from '../kit.tsx';

interface OverviewData {
  today: string;
  departures: Departure[];
  guests: number;
  tight: { name: string; left: number; time: string } | null;
  kpis: { sold24: number; sold24Change: number | null; sold24Spark: number[]; fill7: number; fill7Change: number; fillSpark: number[]; openLinks: number; openLinksAmount: number };
  revenue: { range: number; series: { date: string; v: number; partial: boolean }[]; total: number; change: number | null } | null;
  setup: { label: string; done: boolean; href: string }[];
  attention: { ic: string; tone: string; title: string; sub: string; href: string; amount?: number }[];
  activity: { id: string; name: string; tour: string; channel: string; total: number; at: string; status: string }[];
  mix: { label: string; v: number; share: number; subs?: { label: string; v: number; share?: number; siteId: string }[] }[];
}

export function Overview() {
  const { a, base, tz, can } = useAcct();
  const { go } = useRoute();
  const [range, setRange] = useState<'30' | '90'>('30');
  const d = useLoad((signal) => get<OverviewData>(`${a('/overview')}?range=${range}`, signal), [range]);
  const nowMin = useNowMinutes(tz);
  useTick(d.reload, 60_000);
  // Rows that arrive while the page is open get the flash animation.
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!d.data) return;
    const ids = d.data.activity.map((x) => x.id);
    if (seen.current) setFresh(new Set(ids.filter((id) => !seen.current!.has(id))));
    seen.current = new Set(ids);
  }, [d.data]);
  if (d.error && !d.data) return <ErrorBox error={d.error} retry={d.reload} />;
  if (!d.data) return <Loading />;
  const o = d.data;
  const money = can('orders');
  const links = o.kpis.openLinks;
  const deps = o.departures.filter((x) => !x.closed);
  const done = o.setup.filter((s) => s.done).length;
  const total = o.revenue?.total ?? 0;
  const series = (o.revenue?.series ?? []).map((x) => {
    const [, m, day] = x.date.split('-').map(Number) as [number, number, number];
    return { label: fmtDay(x.date), short: (o.revenue?.range ?? 30) > 31 ? `${MONTHS[m - 1]} ${day}` : String(day), v: x.v, partial: x.partial };
  });
  const sub = [fmtLong(o.today), o.tight ? `${o.tight.name} has ${o.tight.left} ${o.tight.left === 1 ? 'seat' : 'seats'} left` : null, money ? (links ? `${links} payment ${links === 1 ? 'link' : 'links'} waiting` : 'No payment links waiting') : null].filter(Boolean).join(' · ');
  const mixTotal = o.mix.reduce((s, m) => s + m.v, 0);
  return (
    <>
      <Crumbs items={[[null, 'Overview']]} />
      <div className="hello">
        <div className="t">
          <h1>
            {o.guests} {o.guests === 1 ? 'guest' : 'guests'} across {deps.length} {deps.length === 1 ? 'departure' : 'departures'} today
          </h1>
          <p className="muted" style={{ marginTop: 6, fontSize: 14.5 }}>
            {sub}
          </p>
        </div>
        <div className="row">
          {can('bookings') && (
            <Btn icon="calcheck" onClick={() => go(`${base}/bookings`)}>
              Open manifest
            </Btn>
          )}
          {can('pos', 'full') && (
            <Btn icon="headset" kind="primary" onClick={() => go(`${base}/pos`)}>
              Phone booking
            </Btn>
          )}
        </div>
      </div>
      <div className="kpis" style={{ marginBottom: 16 }}>
        {money && <Kpi l="Sold in the last 24 h" v={usd2(o.kpis.sold24)} d={o.kpis.sold24Change != null ? `${signedPct(o.kpis.sold24Change)} vs last week` : undefined} up={(o.kpis.sold24Change ?? 0) >= 0} spark={o.kpis.sold24Spark} />}
        <Kpi l="Guests today" v={o.guests} d={`${deps.length} ${deps.length === 1 ? 'departure' : 'departures'}`} up />
        <Kpi l="Seats filled, next 7 days" v={pct(o.kpis.fill7, 0)} d={`${o.kpis.fill7Change >= 0 ? '+' : '−'}${Math.abs(Math.round(o.kpis.fill7Change * 100))} pts vs last week`} up={o.kpis.fill7Change >= 0} spark={o.kpis.fillSpark} />
        {money && <Kpi l="Open payment links" v={links} d={`${usd2(o.kpis.openLinksAmount)} waiting`} up={false} />}
      </div>
      <div className="grid g-main">
        <div className="stack">
          {money && o.revenue && (
            <section className="card">
              <div className="card-h">
                <h2>Revenue, last {range} days</h2>
                <Seg
                  value={range}
                  onChange={setRange}
                  options={[
                    ['30', '30 days'],
                    ['90', '90 days']
                  ]}
                />
              </div>
              <div className="card-b">
                <div className="row" style={{ gap: '8px 16px', marginBottom: 6 }}>
                  <span style={{ font: '700 26px var(--display)', letterSpacing: '-.02em' }}>{usd(total)}</span>
                  {o.revenue.change != null && (
                    <span className={`d ${o.revenue.change >= 0 ? 'up' : 'down'}`} style={{ fontWeight: 600, fontSize: 13 }}>
                      {signedPct(o.revenue.change)} vs prior {range} days
                    </span>
                  )}
                  <span className="spacer" />
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    Paid orders, before refunds · today is partial
                  </span>
                </div>
                <Columns data={series} label="Daily revenue" />
              </div>
            </section>
          )}
          <section className="card">
            <div className="card-h">
              <h2>Today’s departures</h2>
              <Live />
              {can('bookings') && (
                <Btn size="sm" icon="chevr" onClick={() => go(`${base}/bookings`)}>
                  Manifests
                </Btn>
              )}
            </div>
            <div className="card-b flush">
              <div className="sched">
                {deps.length ? (
                  deps.slice(0, 7).map((x) => <DepRow key={x.key} dep={x} today={o.today} nowMin={nowMin} />)
                ) : (
                  <p className="muted" style={{ padding: '18px 16px' }}>
                    Nothing is scheduled today.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
        <div className="stack">
          {done < o.setup.length && (
            <section className="card">
              <div className="card-h">
                <h2>Finish setting up</h2>
                <span className="muted num">
                  {done} of {o.setup.length}
                </span>
              </div>
              <div className="card-b">
                <Meter v={done / o.setup.length} cls="ok tall" />
                <div style={{ height: 10 }} />
                {o.setup.map((s) => (
                  <Link key={s.label} to={base + s.href} cls="check">
                    <Icon n={s.done ? 'okc' : 'clock'} cls={s.done ? 'up' : ''} />
                    <span style={{ flex: 1, ...(s.done ? { color: 'var(--muted)' } : { fontWeight: 600 }) }}>{s.label}</span>
                    {!s.done && <Icon n="chevr" cls="sm" />}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {o.attention.length > 0 && (
            <section className="card">
              <div className="card-h">
                <h2>Needs attention</h2>
              </div>
              <div className="card-b flush">
                {o.attention.map((x, i) => (
                  <Link key={i} to={x.href.startsWith('/') ? base + x.href : x.href} cls="list-row">
                    <span className={`ico-tile t-${x.tone}`}>
                      <Icon n={x.ic} />
                    </span>
                    <span className="grow">
                      <b>{x.title}</b>
                      <span className="sub" style={{ display: 'block' }}>
                        {x.sub}
                      </span>
                    </span>
                    {x.amount != null && money && <span className="num">{usd2(x.amount)}</span>}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {money && (
            <section className="card">
              <div className="card-h">
                <h2>Live activity</h2>
                <Live />
              </div>
              <div className="card-b flush">
                {o.activity.length ? (
                  o.activity.map((x) => (
                    <Link key={x.id} to={`${base}/orders/${x.id}`} cls={`list-row ${fresh.has(x.id) ? 'flash' : ''}`}>
                      <Avatar name={x.name} cls="sm" />
                      <span className="grow" style={{ fontSize: 13.5 }}>
                        <b>{x.name}</b> booked {x.tour}
                        <span className="sub" style={{ display: 'block' }}>
                          {x.channel} · {rel(x.at)}
                        </span>
                      </span>
                      <span className="num" style={{ fontWeight: 600 }}>
                        {usd2(x.total)}
                      </span>
                    </Link>
                  ))
                ) : (
                  <p className="muted" style={{ padding: '14px 16px' }}>
                    No orders yet.
                  </p>
                )}
              </div>
            </section>
          )}
          {money && mixTotal > 0 && (
            <section className="card">
              <div className="card-h">
                <h2>Sales by channel, 30 days</h2>
              </div>
              <div className="card-b stack sm">
                <div className="segbar" role="img" aria-label={o.mix.map((m) => `${m.label} ${Math.round(m.share * 100)}%`).join(', ')}>
                  {o.mix.map((m, i) => (
                    <i key={m.label} className={`c${i + 1}`} style={{ width: `${m.share * 100}%` }} title={`${m.label} ${Math.round(m.share * 100)}%`} />
                  ))}
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {o.mix.map((m, i) => (
                    <div key={m.label} style={{ display: 'contents' }}>
                      <div className="row" style={{ fontSize: 13.5, flexWrap: 'nowrap' }}>
                        <span className="legend">
                          <span>
                            <i className={`c${i + 1}`} />
                            {m.label}
                          </span>
                        </span>
                        <span className="spacer" />
                        <span className="num">{usd(m.v)}</span>
                        <span className="num muted" style={{ width: '3em', textAlign: 'right' }}>
                          {Math.round(m.share * 100)}%
                        </span>
                      </div>
                      {m.subs && m.subs.length > 0 && (
                        <div className="subrows">
                          {m.subs.map((s) => (
                            <div className="row" style={{ flexWrap: 'nowrap' }} key={s.label}>
                              {s.siteId ? (
                                <Link to={`${base}/websites/${s.siteId}`} cls="grow">
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{s.label}</span>
                                </Link>
                              ) : (
                                <span className="grow">{s.label}</span>
                              )}
                              <span className="num">{usd(s.v)}</span>
                              <span className="num" style={{ width: '3em', textAlign: 'right' }}>
                                {Math.round((s.v / (mixTotal || 1)) * 100)}%
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
