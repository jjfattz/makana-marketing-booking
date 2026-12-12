/** Orders and the order page. Ports of the mockup's orders list and order detail. */
import { useEffect, useState } from 'react';
import { CHANNELS, channelLabel, channelSource, fmtDay, fmtLong, taxLabel, time12 } from '@makana/core/calc';
import type { Booking, Customer, Order } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get, type Tour } from '../api.ts';
import { Avatar, Btn, Callout, Card, Empty, ErrorBox, Icon, Link, Loading, PageHead, Pill, PopMenu, Tabs, Thumb, useAction, useConfirm, useLoad, useRoute, useToast, type MenuEntry } from '../ui.tsx';
import { orderPill, useAcct, useShared } from '../shared.tsx';
import { Dl, RangeChip, Table, Two, clockIn, copyText, dayOf, num, rel, stampIn, usd, usd2, useQuery } from '../kit.tsx';
import { CancelModal, EmailReceiptModal, GuestsModal, ReceiptModal, RefundModal, RescheduleModal, ResendModal, TagsModal, TicketsModal, bookingPill, type BookingView } from './BookingDialogs.tsx';

/* ---------- channel filter, shared with bookings ---------- */

export function useChannels() {
  const { a } = useAcct();
  const d = useLoad((signal) => get<{ sites: { id: string; name: string; domain: string }[] }>(a('/channels'), signal), []);
  return [['all', 'All channels'], ['web', 'All websites'], ...(d.data?.sites ?? []).map((s) => [s.id, `Website · ${s.domain}`]), ['phone', 'Phone (POS)'], ['res', 'Resellers'], ['embed', 'Partner embeds']] as [string, string][];
}
export function ChannelSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opts = useChannels();
  return (
    <select className="sel" aria-label="Channel" style={{ width: 'auto', height: 36 }} value={value} onChange={(e) => onChange(e.target.value)}>
      {opts.map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
    </select>
  );
}
export const ChannelCell = ({ o }: { o: { channel: keyof typeof CHANNELS; siteDomain?: string; rep?: string; partner?: string } }) => <Two bold={false} a={CHANNELS[o.channel]} b={channelSource(o)} />;

/* ---------- orders list ---------- */

const PAGE = 50;
export function Orders() {
  const { a, base, tz, can } = useAcct();
  const { go } = useRoute();
  const { exportData } = useShared();
  const [qp, setQp] = useQuery();
  const tab = qp.get('tab') ?? 'all';
  const ch = qp.get('channel') ?? 'all';
  const range = qp.get('range') ?? '30';
  const page = Number(qp.get('page') ?? 0);
  const [q, setQ] = useState(qp.get('q') ?? '');
  const [dq, setDq] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (dq !== (qp.get('q') ?? '')) setQp({ q: dq, page: null });
  }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = useLoad((signal) => get<{ rows: Order[]; total: number; counts: Record<string, number>; allTime: number }>(`${a('/orders')}?tab=${tab}&channel=${ch}&range=${encodeURIComponent(range)}&q=${encodeURIComponent(dq)}&limit=${PAGE}&offset=${page * PAGE}`, signal), [tab, ch, range, dq, page]);
  const rows = d.data?.rows ?? [];
  const counts = d.data?.counts;
  const first = (o: Order) => o.lines.reduce((m, l) => (`${l.date} ${l.time}` < m ? `${l.date} ${l.time}` : m), '9999');
  return (
    <>
      <Crumbs items={[[null, 'Orders']]} />
      <PageHead title="Orders" sub="Every sale from your websites, embeds, resellers and phone. An order holds one or more bookings plus the payment.">
        <Btn icon="download" onClick={() => exportData('orders', range)}>
          Export
        </Btn>
        {can('pos', 'full') && (
          <Btn icon="plus" kind="primary" onClick={() => go(`${base}/pos`)}>
            New order
          </Btn>
        )}
      </PageHead>
      <section className="card">
        {/* The mockup's tabs sit flush on the toolbar: no .tabs bottom margin inside the card. */}
        <Tabs
          value={tab}
          style={{ padding: '0 8px', margin: 0 }}
          onChange={(v) => setQp({ tab: v === 'all' ? null : v, page: null })}
          options={[
            ['all', 'All', counts?.all],
            ['attn', 'Needs attention', counts?.attn],
            ['paid', 'Paid', counts?.paid],
            ['ref', 'Refunded or cancelled', counts?.ref]
          ]}
        />
        <div className="toolbar">
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" placeholder="Order number, customer, tour or website" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <ChannelSelect value={ch} onChange={(v) => setQp({ channel: v === 'all' ? null : v, page: null })} />
          <RangeChip value={range} allTime onChange={(v) => setQp({ range: v === '30' ? null : v, page: null })} />
        </div>
        {d.error && (
          <div className="card-b">
            <ErrorBox error={d.error} retry={d.reload} />
          </div>
        )}
        {!d.data && !d.error ? (
          <Loading />
        ) : (
          <Table<Order>
            id="orders"
            rows={rows}
            sort={[1, 'desc']}
            href={(o) => `${base}/orders/${o.id}`}
            empty={<Empty icon="receipt" title="No orders match">Try another channel, tab or date range.</Empty>}
            cols={[
              { l: 'Order', f: (o) => <Two a={`#${o.id}`} b={`${o.lines.length} booking${o.lines.length > 1 ? 's' : ''}`} />, s: (o) => o.number, d: true },
              { l: 'Created', dt: true, f: (o) => <Two bold={false} a={<span className="nowrap">{stampIn(o.createdAt, tz)}</span>} b={rel(o.createdAt)} />, s: (o) => o.createdAt },
              {
                l: 'Customer',
                f: (o) => (
                  <span className="who-cell">
                    <Avatar name={o.customer.name} cls="sm" />
                    <span>
                      <b>{o.customer.name}</b>
                    </span>
                  </span>
                ),
                s: (o) => o.customer.name
              },
              {
                l: 'Booking date',
                dt: true,
                f: (o) => {
                  const l = o.lines[0];
                  return l ? (
                    <>
                      {l.tourName}
                      {o.lines.length > 1 && <span className="muted"> +{o.lines.length - 1}</span>}
                      <span className="sub">
                        {fmtDay(l.date)} · {time12(l.time)}
                      </span>
                    </>
                  ) : null;
                },
                s: first
              },
              { l: 'Channel', f: (o) => <ChannelCell o={o} />, s: (o) => channelLabel(o) },
              {
                l: 'Payment',
                f: (o) => (
                  <>
                    {orderPill(o.status)}
                    <span className="sub">{o.method}</span>
                  </>
                ),
                s: (o) => o.status
              },
              { l: 'Total', r: true, f: (o) => <b>{usd2(o.totals.total)}</b>, s: (o) => o.totals.total }
            ]}
          />
        )}
        <div className="card-f">
          <span className="muted" style={{ fontSize: 13 }}>
            {d.data ? `Showing ${d.data.total ? page * PAGE + 1 : 0}–${page * PAGE + rows.length} of ${num(d.data.total)} orders · ${num(d.data.allTime)} all time · numbers count up from #1001` : ''}
          </span>
          <span className="spacer" />
          <Btn size="sm" icon="chevl" title="Previous page" disabled={page === 0} onClick={() => setQp({ page: page > 1 ? String(page - 1) : null })} />
          <Btn size="sm" icon="chevr" title="Next page" disabled={!d.data || (page + 1) * PAGE >= d.data.total} onClick={() => setQp({ page: String(page + 1) })} />
        </div>
      </section>
    </>
  );
}

/* ---------- order page ---------- */

type Dialog = null | { k: 'resend' | 'refund' | 'cancel' | 'receipt' | 'email' | 'tags' } | { k: 'reschedule' | 'guests' | 'tickets' | 'cancel-booking'; b: Booking };

export function OrderPage({ id }: { id: string }) {
  const { a, base, tz, can, role, acct } = useAcct();
  const { go } = useRoute();
  const { customer: openCustomer, message } = useShared();
  const toast = useToast();
  const confirm = useConfirm();
  const run = useAction();
  const d = useLoad((signal) => get<{ order: Order; bookings: BookingView[]; customer: Customer | null; today: string }>(a(`/orders/${id}`), signal), [id]);
  const tours = useLoad((signal) => (can('catalog') ? get<Tour[]>(a('/tours'), signal) : Promise.resolve([] as Tour[])), []);
  const [dlg, setDlg] = useState<Dialog>(null);
  const [note, setNote] = useState('');
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  if (!d.data) return <Loading />;
  const { order: o, bookings, customer: c } = d.data;
  const done = () => {
    setDlg(null);
    d.reload();
  };
  const tourOf = (tid: string) => tours.data?.find((t) => t.id === tid);
  const t = o.totals;
  const left = o.paid - o.refunded;
  const due = Math.max(0, t.total - o.paid);
  const refundedish = /refunded|partial|cancelled/.test(o.status);
  const full = can('orders', 'full');
  const feeNames = [...new Set(o.lines.flatMap((l) => l.fees.map((f) => f.name)))];
  const more: MenuEntry[] = [
    { label: 'Print receipt', icon: 'printer', onClick: () => setDlg({ k: 'receipt' }) },
    { label: 'Email receipt', icon: 'mail', onClick: () => setDlg({ k: 'email' }) },
    'sep',
    ...(can('pos', 'full') && !refundedish
      ? ([
          { label: 'Add a booking to this order', icon: 'plus', onClick: () => go(`${base}/pos?customer=${o.customerId}&into=${o.id}`) },
          { label: 'Duplicate as a new phone order', icon: 'copy', onClick: () => go(`${base}/pos?customer=${o.customerId}&tour=${o.lines[0]?.tourId ?? ''}`) }
        ] as MenuEntry[])
      : []),
    ...(full ? [{ label: 'Edit tags', icon: 'tag', onClick: () => setDlg({ k: 'tags' }) }] : []),
    // Businesses have Stripe Express accounts, so this opens their Express dashboard rather than Stripe's full one.
    ...(o.paymentId.startsWith('pi_') && can('payments', 'full') ? [{ label: 'Open Stripe dashboard', icon: 'out', onClick: () => api<{ url: string }>('POST', a('/payments/dashboard')).then((r) => void window.open(r.url, '_blank', 'noopener'), (e: Error) => toast(e.message, 'alert')) }] : []),
    { label: 'Copy link to this order', icon: 'link', onClick: () => copyText(`${location.origin}${base}/orders/${o.id}`, toast, 'Link copied') },
    ...(full
      ? ([
          'sep',
          {
            label: o.archived ? 'Unarchive order' : 'Archive order',
            icon: 'archive',
            onClick: async () => {
              if (!o.archived && !(await confirm({ title: `Archive order #${o.id}?`, body: <p>Archived orders leave the main list but stay in reports and search. You can unarchive any time.</p>, ok: 'Archive' }))) return;
              const r = await run(() => api('PATCH', a(`/orders/${o.id}`), { archived: !o.archived }), o.archived ? `Order #${o.id} unarchived` : `Order #${o.id} archived`);
              if (r) d.reload();
            }
          },
          ...(refundedish && o.status !== 'partial' ? [] : [{ label: 'Cancel order…', icon: 'ban', danger: true, onClick: () => setDlg({ k: 'cancel' }) }])
        ] as MenuEntry[])
      : [])
  ];
  const created = o.createdAt;
  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    const r = await run(() => api('POST', a(`/orders/${o.id}/notes`), { text: note.trim() }), 'Note added');
    if (r) {
      setNote('');
      d.reload();
    }
  };
  const sel = (o.payLink?.holdUntil && Date.parse(o.payLink.holdUntil) > Date.now()) || false;
  return (
    <>
      <Crumbs items={[[`${base}/orders`, 'Orders'], [null, `#${o.id}`]]} />
      <div className="ph">
        <div className="t">
          <div className="row tight" style={{ marginBottom: 6 }}>
            {orderPill(o.status)}
            <span className="pill t-mute plain">{channelLabel(o)}</span>
            {o.archived && <Pill>Archived</Pill>}
            {o.tags.map((x) => (
              <span className="tag" key={x}>
                {x}
              </span>
            ))}
          </div>
          <h1>Order #{o.id}</h1>
          <p>
            {fmtLong(dayOf(created, tz))} at {clockIn(created, tz)} · {t.guests} {t.guests === 1 ? 'guest' : 'guests'}
            {o.method ? ` · ${o.method}` : ''}
          </p>
        </div>
        <div className="row">
          {full && (
            <Btn icon="send" onClick={() => setDlg({ k: 'resend' })}>
              Resend tickets
            </Btn>
          )}
          {o.status === 'awaiting' && full && o.payLink ? (
            <Btn icon="link" kind="primary" onClick={() => run(() => api('POST', a(`/orders/${o.id}/resend`), { link: true }), `Payment link resent to ${o.customer.phone || o.customer.email}`).then(() => d.reload())}>
              Resend payment link
            </Btn>
          ) : (
            can('refunds', 'full') &&
            left > 0 && (
              <Btn icon="undo" onClick={() => setDlg({ k: 'refund' })}>
                Refund
              </Btn>
            )
          )}
          <PopMenu
            align="right"
            items={more}
            trigger={({ toggle, ref, open }) => (
              <button className="btn" type="button" onClick={toggle} ref={ref} title="More actions" aria-label="More actions" aria-expanded={open || undefined}>
                <Icon n="more" />
              </button>
            )}
          />
        </div>
      </div>
      {o.approval?.status === 'waiting' && (
        <div style={{ marginBottom: 16 }}>
          <Callout tone="warn" icon="clock">
            <b>Reserved without payment.</b> {o.approval.ask ? `Waiting for ${o.approval.ask} to approve.` : ''} Reason: {o.approval.reason}{' '}
            {(role === 'owner' || role === 'admin') && (
              <Btn size="sm" onClick={() => run(() => api('POST', a(`/orders/${o.id}/approve`)), 'Reservation approved').then(() => d.reload())}>
                Approve
              </Btn>
            )}
          </Callout>
        </div>
      )}
      <div className="grid g-main">
        <div className="stack">
          {o.lines.map((l) => {
            const b = bookings.find((x) => x.id === l.booking);
            const tour = tourOf(l.tourId);
            const live = b && b.status !== 'cancelled';
            return (
              <section className="card" key={l.booking}>
                <div className="card-b">
                  <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <Thumb src={tour?.images[0]?.src} cls="thumb s64" />
                    <div className="grow">
                      <div className="row between">
                        <Link to={`${base}/bookings/${l.booking}`}>
                          <h3>{l.tourName}</h3>
                        </Link>
                        {b && bookingPill(b.display)}
                      </div>
                      <p className="muted" style={{ marginTop: 2 }}>
                        <Link to={`${base}/bookings/${l.booking}`}>
                          <span style={{ textDecoration: 'underline' }}>Booking #{l.booking}</span>
                        </Link>{' '}
                        · {fmtLong(l.date)} · {time12(l.time)}
                        {tour?.location.name ? ` · ${tour.location.name}` : ''}
                      </p>
                      <div className="row tight" style={{ marginTop: 10 }}>
                        {l.tickets.map((x) => (
                          <span className="tag" key={x.id}>
                            {x.qty} × {x.name}
                          </span>
                        ))}
                        {l.addons.map((x) => (
                          <span className="tag" key={x.id}>
                            {x.qty} × {x.name}
                          </span>
                        ))}
                        {tour?.source === 'resale' && <span className="tag">Supplier ref {o.id} · confirmed</span>}
                      </div>
                    </div>
                  </div>
                </div>
                {b && (
                  <div className="card-f">
                    <Btn size="sm" icon="ticket" onClick={() => go(`${base}/bookings/${b.id}`)}>
                      View booking
                    </Btn>
                    {live && can('bookings', 'full') && (
                      <>
                        <Btn size="sm" icon="calendar" onClick={() => setDlg({ k: 'reschedule', b })}>
                          Reschedule
                        </Btn>
                        <Btn size="sm" icon="users" onClick={() => setDlg({ k: 'guests', b })}>
                          Edit guests
                        </Btn>
                      </>
                    )}
                    <Btn size="sm" icon="qr" onClick={() => setDlg({ k: 'tickets', b })}>
                      Tickets
                    </Btn>
                    <span className="spacer" />
                    {live && can('bookings', 'full') && o.lines.length > 1 && (
                      <Btn size="sm" kind="ghost danger" onClick={() => setDlg({ k: 'cancel-booking', b })}>
                        Cancel booking
                      </Btn>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          <Card title="Payment">
            <div className="sum">
              <div>
                <span>Tickets</span>
                <span>{usd2(t.sub)}</span>
              </div>
              {t.add > 0 && (
                <div>
                  <span>Add-ons</span>
                  <span>{usd2(t.add)}</span>
                </div>
              )}
              {t.fees > 0 && (
                <div>
                  <span>{feeNames.join(', ') || 'Fees'}</span>
                  <span>{usd2(t.fees)}</span>
                </div>
              )}
              {t.adjust !== 0 && (
                <div>
                  <span>Price adjustments</span>
                  <span>{usd2(t.adjust)}</span>
                </div>
              )}
              {o.discounts?.length
                ? o.discounts.map((d) => (
                    <div key={`${d.kind}-${d.id}`}>
                      <span>{d.name}</span>
                      <span>−{usd2(d.amount)}</span>
                    </div>
                  ))
                : t.discount > 0 && (
                    <div>
                      <span>Discount{o.promo ? ` · ${o.promo}` : ''}</span>
                      <span>−{usd2(t.discount)}</span>
                    </div>
                  )}
              <div>
                <span>{taxLabel(o)}</span>
                <span>{usd2(t.tax)}</span>
              </div>
              <div className="tot">
                <span>Total</span>
                <span>{usd2(t.total)}</span>
              </div>
              <div>
                <span>Paid</span>
                <span>{usd2(o.paid)}</span>
              </div>
              {(o.giftcards ?? []).map((g) => (
                <div key={g.id} className="muted">
                  <span>Gift card •••• {g.code.slice(-4)}{g.returned ? ` · ${usd2(g.returned)} returned` : ''}</span>
                  <span>{usd2(g.amount)}</span>
                </div>
              ))}
              {o.refunded > 0 && (
                <div>
                  <span>Refunded</span>
                  <span>−{usd2(o.refunded)}</span>
                </div>
              )}
              <div style={{ fontWeight: 600 }}>
                <span>{due > 0 && !refundedish ? 'Balance due' : 'Net received'}</span>
                <span>{usd2(due > 0 && !refundedish ? due : left)}</span>
              </div>
            </div>
            {o.status === 'deposit' && (
              <div style={{ marginTop: 12 }}>
                <Callout>
                  <b>{Math.round(o.depositPct * 100)}% deposit taken.</b> The balance of {usd2(due)} is due before the trip.
                </Callout>
              </div>
            )}
            {o.status === 'awaiting' && o.payLink && (
              <p className="notice" style={{ marginTop: 12 }}>
                Payment link sent {rel(o.payLink.sentAt)}
                {o.payLink.openedAt ? ` · opened ${rel(o.payLink.openedAt)}${o.payLink.device ? ` on ${o.payLink.device}` : ''}` : ' · not opened yet'} · {sel ? 'seats held' : 'seats released'} · link works until {stampIn(o.payLink.expiresAt, tz)}
              </p>
            )}
            <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
              {o.paymentId ? `Payment ${o.paymentId}` : o.status === 'awaiting' ? 'Payment pending' : `Paid by ${o.method || 'cash'}`} · Makana and Stripe fees are shown in payouts.
            </p>
          </Card>
          <Card title="Timeline">
            <div className="steps">
              {[...o.timeline].reverse().map((x, i) => (
                <div className="step done" key={i}>
                  <span className="b" style={{ background: 'var(--panel-2)', borderColor: 'var(--line-2)', color: 'var(--ink-2)' }}>
                    <Icon n={x.ic} cls="sm" />
                  </span>
                  <span className="x">
                    <b style={{ fontWeight: 500 }}>{x.text}</b>
                    <span>
                      {stampIn(x.at, tz)}
                      {x.by && !x.text.startsWith(x.by) ? ` · ${x.by}` : ''}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            {full && (
              <form className="row" style={{ marginTop: 14, flexWrap: 'nowrap' }} onSubmit={addNote}>
                <input className="in" placeholder="Add a note for your team" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className="btn" type="submit">
                  Add
                </button>
              </form>
            )}
          </Card>
        </div>
        <div className="stack">
          <Card
            title="Customer"
            actions={
              <Btn size="sm" kind="ghost" icon="sms" title="Message customer" onClick={() => message({ name: o.customer.name, phone: o.customer.phone, email: o.customer.email })} />
            }
          >
            <button type="button" className="who-cell" onClick={() => can('customers') && openCustomer(o.customerId)} style={{ border: 0, background: 'none', padding: 0, textAlign: 'left' }}>
              <Avatar name={o.customer.name} />
              <span>
                <b>{o.customer.name}</b>
                <span>{c ? `${c.orders} order${c.orders === 1 ? '' : 's'} · ${usd(c.ltv)} lifetime` : ''}</span>
              </span>
            </button>
            <div style={{ marginTop: 14 }}>
              <Dl
                items={[
                  ['Email', o.customer.email || '—'],
                  ['Mobile', <span className="nowrap">{o.customer.phone || '—'}</span>]
                ]}
              />
            </div>
          </Card>
          <Card title="Channel">
            <Dl
              items={[
                ['Channel', CHANNELS[o.channel]],
                ...(o.channel === 'website'
                  ? ([
                      ['Website', o.siteId ? <Link to={`${base}/websites/${o.siteId}`}><span style={{ textDecoration: 'underline' }}>{o.siteDomain}</span></Link> : o.siteDomain],
                      ['Landing page', <code>{o.landing || '/'}</code>],
                      ['Source', o.utm || 'Direct'],
                      ['Device', o.device || '—']
                    ] as [string, React.ReactNode][])
                  : []),
                // Makana knows one business number (Settings → Business), so a phone sale came in on it. Which of
                // several lines a call came in on would need call tracking, which isn't built.
                ...(o.channel === 'phone' ? ([['Sold by', o.rep || '—'], ...(acct.account.phone ? [['Line', <span className="nowrap">Main line · {acct.account.phone}</span>]] : [])] as [string, React.ReactNode][]) : []),
                ...(o.channel === 'reseller' || o.channel === 'embed' ? ([[o.channel === 'reseller' ? 'Reseller' : 'Partner', o.partner || '—'], ['Commission', o.commission ? usd2(o.commission) : '—']] as [string, React.ReactNode][]) : [])
              ]}
            />
          </Card>
          {o.reason && (
            <Callout tone="warn" icon="info">
              <b>Reason:</b> {o.reason}
            </Callout>
          )}
          {o.notes.length > 0 && (
            <Card title="Notes">
              <div className="stack sm">
                {o.notes.map((n, i) => (
                  <div key={i}>
                    <b style={{ fontWeight: 600 }}>{n.by}</b> <span className="muted">· {stampIn(n.at, tz)}</span>
                    <div>{n.text}</div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
      {dlg?.k === 'resend' && <ResendModal order={o} onClose={() => setDlg(null)} />}
      {dlg?.k === 'refund' && <RefundModal order={o} bookings={bookings} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'cancel' && <CancelModal order={o} onClose={() => setDlg(null)} onDone={() => (toast(`Order #${o.id} cancelled`), done())} />}
      {dlg?.k === 'receipt' && <ReceiptModal order={o} onClose={() => setDlg(null)} />}
      {dlg?.k === 'email' && <EmailReceiptModal order={o} onClose={() => setDlg(null)} />}
      {dlg?.k === 'tags' && <TagsModal order={o} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'reschedule' && <RescheduleModal b={dlg.b} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'guests' && <GuestsModal id={dlg.b.id} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === 'tickets' && <TicketsModal b={dlg.b} onClose={() => setDlg(null)} />}
      {dlg?.k === 'cancel-booking' && <CancelModal order={o} booking={dlg.b} onClose={() => setDlg(null)} onDone={() => (toast(`Booking #${dlg.b.id} cancelled · seats released`), done())} />}
    </>
  );
}
