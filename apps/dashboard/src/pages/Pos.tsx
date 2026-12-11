/** Point of sale: phone and desk bookings. A port of the mockup's POS on live availability and pricing. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DOWS, addDays, dowOf, DOWS_LONG, fmtDay, time12, parseKey } from '@makana/core/calc';
import type { Addon, Customer, Order } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get, type Category, type Tour } from '../api.ts';
import { Avatar, Btn, Callout, ErrorBox, Field, Icon, Loading, Modal, PageHead, Pill, Thumb, duration, useAction, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct, useShared } from '../shared.tsx';
import { Check, Opt, Sel, Stepper, Steps, rel, usd, usd2, type Departure } from '../kit.tsx';

interface PosSetup {
  approvers: { uid: string; name: string; role: string }[];
  payments: { kind: 'fake' | 'stripe'; publishableKey: string; status: string };
  holdMinutes: number;
  payLater: boolean;
  taxes: { name: string; rate: number }[];
}
interface Quote {
  lines: { tickets: { id: string; name: string; price: number; qty: number }[]; addons: { id: string; name: string; price: number; qty: number }[]; fees: { name: string; amount: number }[]; rules: { name: string; amount: number }[]; guests: number; seats: number; total: number }[];
  totals: { sub: number; add: number; fees: number; adjust: number; discount: number; tax: number; total: number; guests: number };
  taxes: { name: string; rate: number }[];
  discounts: { kind: 'promo' | 'auto'; id: string; name: string; code: string; amount: number }[];
  promo: string;
  promoError: string;
  promoNote: string;
  giftcards: { code: string; masked: string; amount: number; balance: number }[];
  giftError: string;
  /** What's left to pay after gift cards. */
  due: number;
}
type FullTour = Tour & { tickets: { id: string; name: string; desc: string; price: number; on: boolean; seat: boolean; idCheck: boolean }[]; addons: { id: string; on: boolean }[]; questions: { id: string; label: string; type: string; per: string; req: boolean; help: string; options: string[] }[]; priceUnit: 'person' | 'group'; groupSize: number; groupMax: number; extraGuest: number; source: 'own' | 'resale'; resale: { supplier: string } };
type Pay = 'link' | 'card' | 'cash' | 'later';

export function Pos() {
  const { a, base, me } = useAcct();
  const { path } = useRoute();
  const data = useLoad(async (signal) => {
    const [tours, cats, addons, setup] = await Promise.all([get<FullTour[]>(a('/tours'), signal), get<Category[]>(a('/categories'), signal), get<Addon[]>(a('/addons'), signal), get<PosSetup>(a('/pos/setup'), signal)]);
    return { tours: tours.filter((t) => t.status === 'active'), cats, addons, setup };
  }, []);
  const preCustomer = new URLSearchParams(path.split('?')[1] ?? '').get('customer');
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  if (!data.data) return <Loading />;
  if (!data.data.tours.length)
    return (
      <>
        <Crumbs items={[[null, 'Point of sale']]} />
        <PageHead title="Point of sale" sub="Take bookings over the phone or at the desk." />
        <Callout>Make a tour active to start selling. Tours are under Catalog → Tours.</Callout>
      </>
    );
  return <PosScreen {...data.data} preCustomer={preCustomer} rep={me.user.name || me.user.email} base={base} />;
}

function PosScreen({ tours, cats, addons, setup, preCustomer, rep, base }: { tours: FullTour[]; cats: Category[]; addons: Addon[]; setup: PosSetup; preCustomer: string | null; rep: string; base: string }) {
  const { a } = useAcct();
  const { go } = useRoute();
  const shared = useShared();
  const [tourId, setTourId] = useState(tours[0]!.id);
  const [cat, setCat] = useState('All');
  const [q2, setQ2] = useState('');
  const [day, setDay] = useState(0);
  const [tm, setTm] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [adds, setAdds] = useState<Record<string, number>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [cust, setCust] = useState<Customer | null>(null);
  const [pay, setPay] = useState<Pay>('link');
  const [dialog, setDialog] = useState<null | Pay | 'links'>(null);
  const [done, setDone] = useState<null | { order: Order; kind: Pay }>(null);
  const [openLinks, setOpenLinks] = useState(0);
  const [promo, setPromo] = useState('');
  const [gifts, setGifts] = useState<string[]>([]);
  const t = tours.find((x) => x.id === tourId) ?? tours[0]!;
  const unit = t.priceUnit === 'group';
  const room = unit && t.extraGuest ? Math.max(0, (t.groupMax ?? t.groupSize) - t.groupSize) : 0;
  const tickets = unit
    ? [{ id: 'unit', name: `Private boat (${t.groupSize || 6} guests included)`, desc: '', price: t.priceFrom, on: true, seat: true, idCheck: false }, ...(room ? [{ id: 'extra', name: 'Extra guest', desc: '', price: t.extraGuest, on: true, seat: false, idCheck: false }] : [])]
    : t.tickets.filter((x) => x.on);
  const tourAddons = t.addons.filter((x) => x.on).map((x) => addons.find((y) => y.id === x.id)).filter((x): x is Addon => !!x && x.channels.pos);
  // Reset the cart when the tour changes.
  useEffect(() => {
    setQty(unit ? { unit: 1 } : Object.fromEntries(tickets.map((x, i) => [x.id, i === 0 ? 2 : 0])));
    setAdds({});
    setAnswers({});
    setTm(null);
  }, [tourId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (preCustomer) get<{ customer: Customer }>(a(`/customers/${preCustomer}`)).then((r) => setCust(r.customer), () => {});
  }, [preCustomer]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadLinks = () => get<{ counts: { attn: number } }>(`${a('/orders')}?tab=attn&channel=phone&limit=1`).then((r) => setOpenLinks(r.counts.attn), () => {});
  useEffect(() => {
    loadLinks();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const avail = useLoad((signal) => get<{ today: string; sessions: Departure[] }>(`${a(`/tours/${t.id}/availability`)}?days=14`, signal), [t.id, done]);
  const today = avail.data?.today ?? '';
  const date = today ? addDays(today, day) : '';
  const deps = (avail.data?.sessions ?? []).filter((d) => d.date === date && !d.closed);
  const free = (d: Departure) => d.cap - d.booked - d.held;
  // Pick the first open time when the day changes or the chosen one is gone.
  useEffect(() => {
    if (!avail.data) return;
    if (!tm || !deps.some((d) => d.time === tm && free(d) > 0)) setTm(deps.find((d) => free(d) > 0)?.time ?? null);
  }, [avail.data, date]); // eslint-disable-line react-hooks/exhaustive-deps

  const guests = Object.entries(qty).reduce((s, [, n]) => s + n, 0);
  const seated = tickets.filter((x) => x.seat).reduce((s, x) => s + (qty[x.id] ?? 0), 0);
  const addonQty = useMemo(() => Object.fromEntries(tourAddons.filter((x) => adds[x.id]).map((x) => [x.id, x.per === 'guest' ? (unit ? t.groupSize + (qty.extra ?? 0) : seated) : 1])), [adds, seated, tourAddons, unit, t.groupSize, qty]);
  const line = tm && date ? { tourId: t.id, date, time: tm, tickets: Object.fromEntries(Object.entries(qty).filter(([, n]) => n > 0)), addons: addonQty } : null;
  const [quote, setQuote] = useState<Quote | null>(null);
  const lineKey = JSON.stringify([line, promo, gifts, cust?.id]);
  useEffect(() => {
    if (!line || !guests) return setQuote(null);
    const ctl = new AbortController();
    const tm2 = setTimeout(() => api<Quote>('POST', a('/quote'), { lines: [line], promo, giftCards: gifts, customerId: cust?.id }, { signal: ctl.signal }).then(setQuote, () => {}), 120);
    return () => {
      clearTimeout(tm2);
      ctl.abort();
    };
  }, [lineKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = quote?.totals.total ?? 0;
  const due = quote?.due ?? total;
  const byGift = !!quote?.giftcards.length && due <= 0;
  const ready = !!tm && !!cust && guests > 0 && !!quote && !quote.promoError && !quote.giftError;
  const bookingQs = t.questions.filter((q) => q.per === 'booking');
  const guestQ = t.questions.find((q) => q.per === 'guest');
  const catNames = ['All', ...cats.filter((c) => tours.some((x) => x.categoryIds.includes(c.id))).map((c) => c.name)];
  const list = tours.filter((x) => (cat === 'All' || x.categoryIds.includes(cats.find((c) => c.name === cat)?.id ?? '')) && x.name.toLowerCase().includes(q2.toLowerCase()));
  const strip = Array.from({ length: 14 }, (_, i) => {
    const d = today ? addDays(today, i) : '';
    const ds = (avail.data?.sessions ?? []).filter((x) => x.date === d && !x.closed);
    const f = ds.reduce((s, x) => s + Math.max(0, free(x)), 0);
    return { i, d, label: i === 0 ? 'Today' : d ? DOWS[dowOf(d)] : '', n: d ? parseKey(d)[2] : '', note: !ds.length ? 'Closed' : unit ? (f ? 'Open' : 'Booked') : `${f} left` };
  });
  const lineOut = line ? { ...line, answers } : null;
  const order = async (extra: Record<string, unknown>) => {
    const r = await api<{ order: Order }>('POST', a('/orders'), { customerId: cust!.id, lines: [lineOut], pay: dialog ?? pay, promo, giftCards: gifts, ...extra });
    return r.order;
  };
  const finish = (o: Order, kind: Pay) => {
    setDialog(null);
    setDone({ order: o, kind });
    loadLinks();
  };
  const reset = () => {
    setDone(null);
    setCust(null);
    setPromo('');
    setGifts([]);
    setQty(unit ? { unit: 1 } : Object.fromEntries(tickets.map((x, i) => [x.id, i === 0 ? 2 : 0])));
    setAdds({});
    setAnswers({});
  };
  const toast = useToast();
  const sendLink = async () => {
    try {
      finish(await order({}), 'link');
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  /** Gift cards cover everything: place the order as paid. */
  const payByGift = async () => {
    try {
      finish(await order({}), 'cash');
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  const priceLabel = (x: FullTour) => (x.priceUnit === 'group' ? `${usd(x.priceFrom)} per boat` : `from ${usd(x.priceFrom)}`);

  return (
    <>
      <Crumbs items={[[null, 'Point of sale']]} />
      <PageHead title="Point of sale" sub="Take bookings over the phone or at the desk. Hold seats while the guest pays by link, or charge a card on file.">
        <span className="chip">
          <Icon n="headset" cls="sm" />
          {rep}
        </span>
        <Btn icon="link" onClick={() => setDialog('links')}>
          Open payment links · {openLinks}
        </Btn>
      </PageHead>
      <div className="pos">
        <section className="card">
          <div className="card-h">
            <h2>Choose a tour</h2>
          </div>
          <div className="card-b" style={{ paddingBottom: 8 }}>
            <div className="search">
              <Icon n="search" cls="sm" />
              <input className="in" placeholder="Search tours" value={q2} onChange={(e) => setQ2(e.target.value)} />
            </div>
            <div className="row tight" style={{ marginTop: 10 }}>
              {catNames.map((x) => (
                <button key={x} type="button" className="chip" onClick={() => setCat(x)} style={x === cat ? { background: 'var(--primary)', color: 'var(--primary-ink)', borderColor: 'var(--primary)' } : undefined}>
                  {x}
                </button>
              ))}
            </div>
          </div>
          <div className="pos-list" style={{ padding: '0 6px 8px' }}>
            {list.map((x) => (
              <button key={x.id} type="button" className={`pos-tour ${x.id === t.id ? 'on' : ''}`} onClick={() => setTourId(x.id)}>
                <Thumb src={x.images[0]?.src} cls="thumb s48" />
                <span>
                  <b>{x.name}</b>
                  <span>
                    {priceLabel(x)} · {duration(x.durationMinutes)}
                    {x.source === 'resale' ? ' · resold' : ''}
                  </span>
                </span>
              </button>
            ))}
            {!list.length && (
              <p className="muted" style={{ padding: '10px 12px' }}>
                No tours match.
              </p>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <Thumb src={t.images[0]?.src} cls="thumb s48" />
            <h2>
              {t.name}
              <span className="sub muted" style={{ display: 'block', font: '500 13px var(--font)', marginTop: 2 }}>
                {[t.location.name, duration(t.durationMinutes)].filter(Boolean).join(' · ')}
              </span>
            </h2>
            {t.source === 'resale' && <Pill tone="info">Live from {t.resale.supplier}</Pill>}
          </div>
          <div className="card-b stack">
            <div>
              <div className="lbl" style={{ marginBottom: 8 }}>
                Date
              </div>
              <div className="datestrip">
                {strip.map((s) => (
                  <button key={s.i} type="button" className={s.i === day ? 'on' : ''} onClick={() => setDay(s.i)}>
                    <small>{s.label}</small>
                    <b>{s.n}</b>
                    <i>{avail.data ? s.note : '…'}</i>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="lbl" style={{ marginBottom: 8 }}>
                Departure{date ? ` · ${fmtDay(date)}` : ''}
              </div>
              {!avail.data ? (
                <p className="muted">Loading times…</p>
              ) : deps.length ? (
                <div className="timechips">
                  {deps.map((d) => {
                    const f = free(d);
                    return (
                      <button key={d.time} type="button" className={`${d.time === tm ? 'on' : ''} ${f <= 5 && f > 0 && !unit ? 'low' : ''}`.trim()} disabled={f <= 0} onClick={() => setTm(d.time)}>
                        <b>{time12(d.time)}</b>
                        <span>{unit ? (f > 0 ? 'Available' : 'Booked') : f <= 0 ? 'Sold out' : `${f} of ${d.cap} left`}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">No departures this day. {t.source === 'resale' ? `${t.resale.supplier} doesn’t run on ${DOWS_LONG[dowOf(date)]}s.` : 'The session is closed or not scheduled.'}</p>
              )}
            </div>
            {(!unit || room > 0) && (
              <div>
                <div className="lbl" style={{ marginBottom: 8 }}>
                  {unit ? `Guests · ${t.groupSize} included, up to ${t.groupSize + room}` : 'Tickets'}
                </div>
                <div className="tix">
                  {tickets.filter((x) => x.id !== 'unit').map((x) => (
                    <span key={x.id} style={{ display: 'contents' }}>
                      <span>
                        {x.name}
                        {x.idCheck ? ' · ID at check-in' : ''}
                        {!x.seat && x.id !== 'extra' ? ' · lap' : ''}
                      </span>
                      <span className="p">{x.price ? usd(x.price) : 'Free'}</span>
                      <Stepper label={x.name} value={qty[x.id] ?? 0} max={x.id === 'extra' ? room : 20} onChange={(v) => setQty({ ...qty, [x.id]: v })} />
                    </span>
                  ))}
                </div>
              </div>
            )}
            {tourAddons.length > 0 && (
              <div>
                <div className="lbl" style={{ marginBottom: 6 }}>
                  Add-ons
                </div>
                {tourAddons.map((x) => (
                  <label className="toggle-row" key={x.id}>
                    <span className="tx">
                      <b>{x.name}</b>
                      <span>
                        {usd(x.price)} per {x.per === 'guest' ? 'guest' : x.per === 'item' ? 'item' : 'booking'}
                        {x.desc ? ` · ${x.desc}` : ''}
                      </span>
                    </span>
                    <input type="checkbox" className="cb" checked={!!adds[x.id]} onChange={(e) => setAdds({ ...adds, [x.id]: e.target.checked ? 1 : 0 })} />
                  </label>
                ))}
              </div>
            )}
            {bookingQs.length > 0 && (
              <Field label="Checkout questions for this tour">
                <div className="fgrid">
                  {bookingQs.slice(0, 4).map((q) => (
                    <div className="field" key={q.id}>
                      <label style={{ fontWeight: 500, fontSize: 12.5 }}>
                        {q.label}
                        {q.req ? ' *' : ''}
                      </label>
                      {q.type === 'consent' || q.type === 'checkbox' ? (
                        <Check label="Guest agreed" on={answers[q.id] === 'Yes'} onChange={(v) => setAnswers({ ...answers, [q.id]: v ? 'Yes' : '' })} />
                      ) : q.options.length ? (
                        <Sel value={answers[q.id] ?? ''} options={[['', 'Choose…'] as [string, string], ...q.options.map((o) => [o, o] as [string, string])]} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} />
                      ) : (
                        <input className="in" placeholder={q.help} value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
                      )}
                    </div>
                  ))}
                </div>
                {guestQ && (
                  <p className="notice" style={{ marginTop: 6 }}>
                    Per-guest questions (like {guestQ.label.toLowerCase()}) are sent to the guest with the payment link.
                  </p>
                )}
              </Field>
            )}
          </div>
        </section>
        <section className="card" style={{ position: 'sticky', top: 'calc(var(--top-h) + 16px)' }}>
          <div className="card-h">
            <h2>Order</h2>
            {tm && pay === 'link' && !byGift && <Pill tone="warn">Seats held {setup.holdMinutes}:00</Pill>}
          </div>
          <div className="card-b stack">
            <div className="field">
              <label>Customer</label>
              {cust ? (
                <div className="row" style={{ flexWrap: 'nowrap', padding: 10, border: '1px solid var(--line)', borderRadius: 10 }}>
                  <Avatar name={cust.name} cls="sm" />
                  <span className="grow" style={{ lineHeight: 1.3 }}>
                    <b style={{ fontWeight: 600 }}>{cust.name}</b>
                    <span className="sub muted" style={{ display: 'block', fontSize: 12.5 }}>
                      {[cust.email, cust.phone].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <Btn size="sm" kind="ghost" icon="x" title="Change customer" onClick={() => setCust(null)} />
                </div>
              ) : (
                <CustomerPicker onPick={setCust} onNew={() => shared.customer('new', setCust)} />
              )}
            </div>
            <div className="sum">
              <div>
                <span>
                  <b style={{ fontWeight: 600 }}>{t.name}</b>
                  <br />
                  <span className="muted">
                    {date ? fmtDay(date) : ''} · {tm ? time12(tm) : 'no time picked'}
                  </span>
                </span>
              </div>
              {(quote?.lines[0]?.tickets ?? tickets.filter((x) => qty[x.id]).map((x) => ({ ...x, qty: qty[x.id]! }))).map((x) => (
                <div key={x.id}>
                  <span>
                    {x.qty} × {x.name}
                  </span>
                  <span>{usd(x.price * x.qty)}</span>
                </div>
              ))}
              {quote?.lines[0]?.addons.map((x) => (
                <div key={x.id}>
                  <span>
                    {x.name}
                    {x.qty > 1 ? ` × ${x.qty}` : ''}
                  </span>
                  <span>{usd(x.price * x.qty)}</span>
                </div>
              ))}
              {quote?.lines[0]?.rules.map((x) => (
                <div key={x.name} className="muted">
                  <span>{x.name}</span>
                  <span>
                    {x.amount < 0 ? '−' : ''}
                    {usd2(Math.abs(x.amount))}
                  </span>
                </div>
              ))}
              {quote?.lines[0]?.fees.map((x) => (
                <div key={x.name} className="muted">
                  <span>{x.name}</span>
                  <span>{usd2(x.amount)}</span>
                </div>
              ))}
              {quote?.discounts.map((x) => (
                <div key={`${x.kind}-${x.id}`}>
                  <span>{x.name}</span>
                  <span>−{usd2(x.amount)}</span>
                </div>
              ))}
              {quote && (
                <div className="muted">
                  <span>{quote.taxes.map((x) => `${x.name} ${+(x.rate * 100).toFixed(3)}%`).join(' + ') || 'Tax'}</span>
                  <span>{usd2(quote.totals.tax)}</span>
                </div>
              )}
              <div className="tot">
                <span>Total</span>
                <span>{quote ? usd2(total) : '—'}</span>
              </div>
              {quote && quote.giftcards.length > 0 && (
                <>
                  {quote.giftcards.map((g) => (
                    <div key={g.code} className="muted">
                      <span>Gift card {g.masked}</span>
                      <span>−{usd2(g.amount)}</span>
                    </div>
                  ))}
                  <div style={{ fontWeight: 600 }}>
                    <span>Due now</span>
                    <span>{usd2(due)}</span>
                  </div>
                </>
              )}
            </div>
            <CodeField
              label="Promo code"
              icon="tag"
              max={1}
              placeholder="MAHALO10"
              codes={promo ? [[promo, promo]] : []}
              error={quote?.promoError ?? ''}
              note={quote?.promoNote ?? ''}
              onAdd={(c) => setPromo(c.toUpperCase())}
              onRemove={() => setPromo('')}
            />
            <CodeField
              label="Gift card"
              icon="gift"
              max={5}
              placeholder="XXXX-XXXX"
              codes={gifts.map((c) => {
                const g = quote?.giftcards.find((x) => x.code === c);
                return [c, g ? `${g.masked} · ${usd2(g.amount)} of ${usd2(g.balance)}` : c] as [string, string];
              })}
              error={quote?.giftError ?? ''}
              note=""
              onAdd={(c) => {
                // Same shape as the server's codes: "7kq2 m4xd" → "7KQ2-M4XD".
                const k = c.toUpperCase().replace(/[^A-Z0-9]/g, '');
                setGifts([...new Set([...gifts, k.length === 8 ? `${k.slice(0, 4)}-${k.slice(4)}` : k])]);
              }}
              onRemove={(c) => setGifts(gifts.filter((x) => x !== c))}
            />
            {!byGift && (
              <div className="stack sm">
                {(
                  [
                    ['link', 'Send payment link', `Text + email · seats held for ${setup.holdMinutes} min, then released`],
                    ['card', 'Charge card now', 'Card read back by phone through Stripe (MOTO)'],
                    ['cash', 'Cash or check at the desk', 'Marks the order paid'],
                    ...(setup.payLater ? [['later', 'Reserve, pay on arrival', 'Needs manager approval']] : [])
                  ] as [Pay, string, string][]
                ).map(([k, l, s]) => (
                  <Opt key={k} name="pay" on={pay === k} onPick={() => setPay(k)} title={l} sub={s} />
                ))}
              </div>
            )}
            <Btn kind="primary" size="lg" cls="block" disabled={!ready} onClick={() => (byGift ? payByGift() : pay === 'link' ? sendLink() : setDialog(pay))}>
              {byGift ? 'Pay with gift card' : pay === 'link' ? `Send link · ${usd2(due)}` : pay === 'card' ? `Charge ${usd2(due)}` : pay === 'cash' ? `Take cash · ${usd2(due)}` : 'Reserve seats'}
            </Btn>
            {setup.payments.status !== 'enabled' && (pay === 'card' || pay === 'link') && <p className="notice">Card payments need Stripe connected in Settings → Payments.</p>}
          </div>
        </section>
      </div>
      {dialog === 'card' && cust && <ChargeModal cust={cust} total={due} setup={setup} onClose={() => setDialog(null)} onCharge={async (pm) => finish(await order(pm), 'card')} />}
      {dialog === 'cash' && <CashModal total={due} onClose={() => setDialog(null)} onPaid={async (kind, received) => finish(await order({ cash: { kind, received } }), 'cash')} />}
      {dialog === 'later' && <ReserveModal approvers={setup.approvers} onClose={() => setDialog(null)} onReserve={async (ask, reason) => finish(await order({ approval: { ask, reason } }), 'later')} />}
      {dialog === 'links' && <PayLinksModal onClose={() => setDialog(null)} />}
      {done?.kind === 'link' && <LinkSentModal order={done.order} onClose={reset} onView={() => go(`${base}/orders/${done.order.id}`)} />}
      {done && (done.kind === 'card' || done.kind === 'cash') && (
        <Modal
          title="Booking confirmed"
          onClose={reset}
          foot={
            <>
              <Btn onClick={reset}>New booking</Btn>
              <Btn kind="primary" onClick={() => go(`${base}/orders/${done.order.id}`)}>
                View order
              </Btn>
            </>
          }
        >
          <div style={{ display: 'grid', justifyItems: 'center', gap: 8, textAlign: 'center' }}>
            <span className="ico-tile t-ok" style={{ width: 52, height: 52 }}>
              <Icon n="okc" cls="lg" />
            </span>
            <h3>Order #{done.order.id} is paid</h3>
            <p className="muted">
              {done.order.customer.name} · {done.order.lines[0]?.tourName} · {fmtDay(done.order.lines[0]!.date)} {time12(done.order.lines[0]!.time)}
            </p>
            <p className="muted">Tickets and the receipt were emailed and texted.</p>
          </div>
        </Modal>
      )}
      {done?.kind === 'later' && (
        <Modal title="Seats reserved" onClose={reset} foot={<><Btn onClick={reset}>New booking</Btn><Btn kind="primary" onClick={() => go(`${base}/orders/${done.order.id}`)}>View order</Btn></>}>
          <Callout tone="warn" icon="clock">
            Seats on #{done.order.id} are reserved. {done.order.approval?.ask} was asked to approve. Unpaid reservations are released 24 hours before departure.
          </Callout>
        </Modal>
      )}
    </>
  );
}

/** A code box (promo code, gift card) with the codes already added as chips. */
function CodeField({ label, icon, placeholder, max, codes, error, note, onAdd, onRemove }: { label: string; icon: string; placeholder: string; max: number; codes: [string, string][]; error: string; note: string; onAdd: (code: string) => void; onRemove: (code: string) => void }) {
  const [v, setV] = useState('');
  const add = () => {
    if (!v.trim()) return;
    onAdd(v.trim());
    setV('');
  };
  return (
    <div className="field">
      <label>{label}</label>
      {codes.length < max && (
        <div className="row tight" style={{ flexWrap: 'nowrap' }}>
          <input className="in" style={{ flex: 1, minWidth: 0 }} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <Btn disabled={!v.trim()} onClick={add}>
            Apply
          </Btn>
        </div>
      )}
      {codes.length > 0 && (
        <div className="chips-x">
          {codes.map(([k, l]) => (
            <span className="chip" key={k}>
              <Icon n={icon} cls="sm" />
              {l}
              <button type="button" aria-label={`Remove ${k}`} onClick={() => onRemove(k)}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {error ? (
        <p className="notice" role="alert" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : note ? (
        <p className="notice">{note}</p>
      ) : null}
    </div>
  );
}

function CustomerPicker({ onPick, onNew }: { onPick: (c: Customer) => void; onNew: () => void }) {
  const { a } = useAcct();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Customer[]>([]);
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => get<{ rows: Customer[] }>(`${a('/customers')}?q=${encodeURIComponent(q)}&limit=${q ? 6 : 3}`, ctl.signal).then((r) => setRows(r.rows), () => {}), q ? 150 : 0);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="search" style={{ maxWidth: 'none' }}>
        <Icon n="search" cls="sm" />
        <input className="in" placeholder="Name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="row tight">
        {rows.map((x) => (
          <button key={x.id} type="button" className="chip" onClick={() => onPick(x)} title={[x.email, x.phone].filter(Boolean).join(' · ')}>
            {x.name}
          </button>
        ))}
        <Btn size="sm" icon="plus" onClick={onNew}>
          New
        </Btn>
      </div>
    </>
  );
}

/* ---------- card entry: test fields locally, Stripe Elements in production ---------- */

declare global {
  interface Window {
    Stripe?: (pk: string) => {
      elements: () => { create: (k: string, o?: object) => { mount: (el: HTMLElement) => void; destroy: () => void } };
      createPaymentMethod: (o: object) => Promise<{ paymentMethod?: { id: string }; error?: { message: string } }>;
      confirmCardSetup: (clientSecret: string) => Promise<{ setupIntent?: { id: string; status: string }; error?: { message: string } }>;
    };
  }
}
let stripeJs: Promise<void> | null = null;
const loadStripe = () =>
  (stripeJs ??= new Promise<void>((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://js.stripe.com/v3/', onload: () => ok(), onerror: () => fail(new Error('Stripe didn’t load')) });
    document.head.appendChild(s);
  }));
export interface CardHandle {
  read: () => Promise<{ card?: { number: string; exp: string; cvc: string; zip?: string }; paymentMethod?: string }>;
  /** Runs the bank's 3D Secure check for a saved card (a SetupIntent) and returns its id. */
  confirmSetup: (clientSecret: string) => Promise<string>;
}
export function CardFields({ setup, handle, zip = '' }: { setup: Pick<PosSetup, 'payments'>; handle: React.RefObject<CardHandle | null>; zip?: string }) {
  const [f, setF] = useState({ number: '', exp: '', cvc: '', zip });
  const box = useRef<HTMLDivElement>(null);
  const stripe = useRef<ReturnType<NonNullable<Window['Stripe']>> | null>(null);
  const el = useRef<{ mount: (el: HTMLElement) => void; destroy: () => void } | null>(null);
  const [err, setErr] = useState('');
  const live = setup.payments.kind === 'stripe';
  useEffect(() => {
    if (!live) return;
    let gone = false;
    loadStripe().then(() => {
      if (gone || !box.current || !window.Stripe) return;
      stripe.current = window.Stripe(setup.payments.publishableKey);
      el.current = stripe.current.elements().create('card', { hidePostalCode: false });
      el.current.mount(box.current);
    }, (e) => setErr((e as Error).message));
    return () => {
      gone = true;
      el.current?.destroy();
    };
  }, [live, setup.payments.publishableKey]);
  handle.current = {
    read: async () => {
      if (!live) return { card: { number: f.number.replace(/\s/g, ''), exp: f.exp, cvc: f.cvc, zip: f.zip || undefined } };
      if (!stripe.current || !el.current) throw new Error('The card field is still loading');
      const r = await stripe.current.createPaymentMethod({ type: 'card', card: el.current });
      if (r.error || !r.paymentMethod) throw new Error(r.error?.message ?? 'Check the card details');
      return { paymentMethod: r.paymentMethod.id };
    },
    confirmSetup: async (secret) => {
      // Locally the fake treats the client secret's SetupIntent as confirmed.
      if (!live || !stripe.current) return secret.split('_secret_')[0]!;
      const r = await stripe.current.confirmCardSetup(secret);
      if (r.error || !r.setupIntent) throw new Error(r.error?.message ?? 'Your bank didn’t confirm the card');
      return r.setupIntent.id;
    }
  };
  return (
    <div className="stack sm" style={{ border: '1px solid var(--line-2)', borderRadius: 12, padding: 14 }}>
      <div className="row between">
        <span className="lbl">Card details</span>
        <span className="muted" style={{ fontSize: 12 }}>
          <Icon n="lock" cls="sm" /> Secured by Stripe
        </span>
      </div>
      {live ? (
        <>
          <div ref={box} className="in" style={{ display: 'flex', alignItems: 'center' }} />
          {err && <p className="notice">{err}</p>}
        </>
      ) : (
        <>
          <input className="in" placeholder="1234 1234 1234 1234" inputMode="numeric" autoComplete="off" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} autoFocus />
          <div className="fgrid">
            <input className="in" placeholder="MM / YY" value={f.exp} onChange={(e) => setF({ ...f, exp: e.target.value })} />
            <input className="in" placeholder="CVC" value={f.cvc} onChange={(e) => setF({ ...f, cvc: e.target.value })} />
          </div>
          <input className="in" placeholder="Billing ZIP" value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value })} />
          <p className="notice">Test mode: use 4242 4242 4242 4242, any future date and any CVC. Card numbers never touch Makana’s servers in live mode.</p>
        </>
      )}
    </div>
  );
}

function ChargeModal({ cust, total, setup, onClose, onCharge }: { cust: Customer; total: number; setup: PosSetup; onClose: () => void; onCharge: (p: Record<string, unknown>) => Promise<void> }) {
  const card = useRef<CardHandle | null>(null);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const toast = useToast();
  const go = async () => {
    setBusy(true);
    setProg(30);
    const t = setInterval(() => setProg((p) => Math.min(90, p + 20)), 250);
    try {
      const pm = await card.current!.read();
      await onCharge(pm);
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
    clearInterval(t);
    setBusy(false);
    setProg(0);
  };
  return (
    <Modal
      title="Charge card"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="card" busy={busy} onClick={go}>
            Charge {usd2(total)}
          </Btn>
        </>
      }
    >
      <div className="row between">
        <span>
          <Avatar name={cust.name} cls="sm" /> <b style={{ fontWeight: 600, marginLeft: 6 }}>{cust.name}</b>
        </span>
        <b className="num" style={{ font: '700 22px var(--display)' }}>
          {usd2(total)}
        </b>
      </div>
      <CardFields setup={setup} handle={card} />
      {prog > 0 && (
        <div className="prog">
          <i style={{ width: `${prog}%` }} />
        </div>
      )}
    </Modal>
  );
}

function CashModal({ total, onClose, onPaid }: { total: number; onClose: () => void; onPaid: (kind: 'Cash' | 'Check' | 'Traveler’s check', received: number) => Promise<void> }) {
  const [recv, setRecv] = useState(String(Math.ceil(total / 2000) * 20));
  const [kind, setKind] = useState<'Cash' | 'Check' | 'Traveler’s check'>('Cash');
  const [busy, setBusy] = useState(false);
  const run = useAction();
  const cents = Math.round((parseFloat(recv) || 0) * 100);
  return (
    <Modal
      title="Take cash or check"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="check"
            busy={busy}
            disabled={kind === 'Cash' && cents < total}
            onClick={async () => {
              setBusy(true);
              await run(() => onPaid(kind, cents));
              setBusy(false);
            }}
          >
            Mark paid
          </Btn>
        </>
      }
    >
      <div className="sumbox">
        <span className="notice">Amount due</span>
        <span className="big num">{usd2(total)}</span>
      </div>
      <div className="fgrid">
        <Field label="Cash received">
          <div className="affix">
            <span>$</span>
            <input className="in" inputMode="decimal" value={recv} onChange={(e) => setRecv(e.target.value)} autoFocus />
          </div>
        </Field>
        <Field label="Change due">
          <div className="in" style={{ display: 'flex', alignItems: 'center', fontWeight: 700 }}>
            {usd2(Math.max(0, cents - total))}
          </div>
        </Field>
        <Field label="Paid with" cls="full">
          <Sel value={kind} options={['Cash', 'Check', 'Traveler’s check']} onChange={setKind} />
        </Field>
      </div>
    </Modal>
  );
}

function ReserveModal({ approvers, onClose, onReserve }: { approvers: PosSetup['approvers']; onClose: () => void; onReserve: (ask: string, reason: string) => Promise<void> }) {
  const label = (x: PosSetup['approvers'][number]) => `${x.name} (${x.role === 'owner' ? 'Owner' : 'Admin'})`;
  const [ask, setAsk] = useState(approvers[0] ? label(approvers[0]) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const run = useAction();
  return (
    <Modal
      title="Reserve without payment"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!ask || !reason.trim()}
            onClick={async () => {
              setBusy(true);
              await run(() => onReserve(ask, reason));
              setBusy(false);
            }}
          >
            Request approval
          </Btn>
        </>
      }
    >
      <Callout tone="warn" icon="clock">
        Seats are held until a manager approves. Unpaid reservations are released 24 hours before departure.
      </Callout>
      <Field label="Ask">
        <Sel value={ask} options={approvers.map(label)} onChange={setAsk} />
      </Field>
      <Field label="Reason">
        <textarea className="ta" style={{ minHeight: 70 }} placeholder="Repeat guest, paying at the dock in cash." value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

function LinkSentModal({ order, onClose, onView }: { order: Order; onClose: () => void; onView: () => void }) {
  const { a } = useAcct();
  const toast = useToast();
  const run = useAction();
  const [o, setO] = useState(order);
  useEffect(() => {
    const t = setInterval(() => get<{ order: Order }>(a(`/orders/${order.id}`)).then((r) => setO(r.order), () => {}), 3000);
    return () => clearInterval(t);
  }, [order.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const opened = o.payLink?.openedAt;
  const paid = o.status === 'paid';
  const at = paid ? 4 : opened ? 3 : 2;
  const prevPaid = useRef(false);
  useEffect(() => {
    if (paid && !prevPaid.current) toast(`${o.customer.name} paid ${usd2(o.totals.total)}`);
    prevPaid.current = paid;
  }, [paid]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = o.payLink?.url ?? '';
  const steps: [ReactNode, ReactNode][] = [
    ['Link created', `Order #${o.id} · ${o.lines[0]?.tourName}`],
    ['Sent by text and email', [o.customer.phone && 'Text', o.customer.email && 'email'].filter(Boolean).join(' and ') || 'Sent'],
    ['Opened by guest', opened ? `Opened${o.payLink?.device ? ` on ${o.payLink.device}` : ''} · ${rel(opened)}` : 'Waiting…'],
    ['Paid', 'Booking confirmed and tickets emailed']
  ];
  return (
    <Modal
      title="Payment link sent"
      onClose={onClose}
      foot={
        <>
          <Btn icon="refresh" onClick={() => run(() => api('POST', a(`/orders/${o.id}/resend`), { link: true }), 'Link resent by text and email')}>
            Resend
          </Btn>
          <Btn onClick={onView}>View order</Btn>
          <Btn kind="primary" onClick={onClose}>
            Done
          </Btn>
        </>
      }
    >
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <Avatar name={o.customer.name} />
        <div className="grow">
          <b style={{ fontWeight: 600 }}>{o.customer.name}</b>
          <div className="muted" style={{ fontSize: 13 }}>
            {[o.customer.phone, o.customer.email].filter(Boolean).join(' · ')}
          </div>
        </div>
        <b className="num" style={{ font: '700 20px var(--display)' }}>
          {usd2(o.totals.total)}
        </b>
      </div>
      <div className="copy-box row" style={{ flexWrap: 'nowrap', border: '1px solid var(--line)', borderRadius: 10, padding: '8px 8px 8px 12px' }}>
        <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{url.replace(/^https?:\/\//, '')}</code>
        <Btn size="sm" icon="copy" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Copied to clipboard'), () => toast('Select the text to copy it', 'info'))}>
          Copy
        </Btn>
      </div>
      <Steps steps={steps} at={at} />
      <p className="muted" style={{ fontSize: 13 }}>
        Seats stay held for {o.payLink ? Math.round((Date.parse(o.payLink.holdUntil) - Date.parse(o.payLink.sentAt)) / 6e4) : 15} minutes. If the guest doesn’t pay, they’re released and the link expires after 24 hours.
      </p>
    </Modal>
  );
}

function PayLinksModal({ onClose }: { onClose: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const d = useLoad((signal) => get<{ rows: Order[] }>(`${a('/orders')}?tab=attn&limit=50`, signal), []);
  const now = Date.now();
  const rows = (d.data?.rows ?? []).filter((o) => o.payLink);
  return (
    <Modal title="Payment links" onClose={onClose} wide foot={<Btn onClick={onClose}>Close</Btn>}>
      <p className="muted">Links sent from point of sale. Seats stay held for a few minutes, then go back on sale; the link itself works for 24 hours if seats are still free.</p>
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!d.data ? (
        <Loading />
      ) : (
        <div className="card">
          {rows.length ? (
            rows.map((o) => {
              const held = o.payLink && Date.parse(o.payLink.holdUntil) > now;
              const expired = o.payLink && Date.parse(o.payLink.expiresAt) < now;
              return (
                <div className="item-row" key={o.id} style={expired ? { opacity: 0.6 } : undefined}>
                  <Avatar name={o.customer.name} cls="sm" />
                  <span className="grow">
                    <b>
                      #{o.id} · {o.customer.name}
                    </b>
                    <span className="sub">
                      {o.lines[0]?.tourName} · sent {rel(o.payLink!.sentAt)}
                      {o.rep ? ` by ${o.rep}` : ''} · {expired ? 'expired' : held ? 'seats held' : o.payLink!.openedAt ? 'opened, seats released' : 'not opened, seats released'}
                    </span>
                  </span>
                  <b className="num">{usd2(o.totals.total)}</b>
                  {expired ? (
                    <Pill>Expired</Pill>
                  ) : (
                    <Btn size="sm" onClick={() => run(() => api('POST', a(`/orders/${o.id}/resend`), { link: true }), `Link resent to ${o.customer.phone || o.customer.email}`)}>
                      Resend
                    </Btn>
                  )}
                </div>
              );
            })
          ) : (
            <p className="muted" style={{ padding: '14px 16px' }}>
              No open payment links.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
