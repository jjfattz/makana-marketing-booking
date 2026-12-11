/** Dialogs shared by the order and booking pages: reschedule, guests, tickets, cancel, refund, receipts and tags. */
import { useEffect, useMemo, useState } from 'react';
import { DOWS, addDays, dowOf, fmtDay, fmtLong, parseKey, time12, BOOKING_STATUS, type BookingStatus } from '@makana/core/calc';
import type { Booking, Order } from '@makana/core';
import { api, get } from '../api.ts';
import { Btn, Callout, ErrorBox, Field, Loading, Modal, Pill, useAction, useLoad, useToast } from '../ui.tsx';
import { useAcct } from '../shared.tsx';
import { Check, Opt, Qr, Sel, ToggleRow, stampIn, usd2, type Departure } from '../kit.tsx';

export type BookingView = Booking & { display: BookingStatus };
export const bookingPill = (s: BookingStatus) => {
  const [l, t] = BOOKING_STATUS[s] ?? [s, 'mute'];
  return <Pill tone={t}>{l}</Pill>;
};
/** "KAI" from the account handle, used on ticket codes. */
export const useTicketPrefix = () => {
  const { acct } = useAcct();
  return (acct.account.handle.replace(/[^a-z]/gi, '').slice(0, 3) || 'MK').toUpperCase();
};

/* ---------- reschedule ---------- */

export function RescheduleModal({ b, onClose, onDone }: { b: Booking; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const d = useLoad((signal) => get<{ today: string; sessions: Departure[] }>(`${a(`/tours/${b.tourId}/availability`)}?days=21`, signal), [b.tourId]);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [waive, setWaive] = useState(true);
  const [busy, setBusy] = useState(false);
  const free = (x: Departure) => x.cap - x.booked - x.held + (x.date === b.date && x.time === b.time ? b.seats : 0);
  const days = useMemo(() => {
    if (!d.data) return [];
    return Array.from({ length: 14 }, (_, i) => {
      const day = addDays(d.data!.today, i);
      const ds = d.data!.sessions.filter((x) => x.date === day && !x.closed);
      return { day, left: ds.reduce((s, x) => s + Math.max(0, free(x)), 0), ok: ds.some((x) => free(x) >= b.seats && !(x.date === b.date && x.time === b.time)) };
    });
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (d.data && !date) setDate(days.find((x) => x.ok)?.day ?? null);
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const times = (d.data?.sessions ?? []).filter((x) => x.date === date && !x.closed);
  useEffect(() => {
    setTime(times.find((x) => free(x) >= b.seats && !(x.date === b.date && x.time === b.time))?.time ?? null);
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    setBusy(true);
    const r = await run(() => api('POST', a(`/bookings/${b.id}/reschedule`), { date, time, notify, waiveFee: waive }), `#${b.id} moved to ${date ? fmtDay(date) : ''}${notify ? ' · new tickets sent' : ''}`);
    setBusy(false);
    if (r) onDone();
  };
  return (
    <Modal
      title={`Reschedule #${b.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!date || !time} onClick={go}>
            Move booking
          </Btn>
        </>
      }
    >
      <p className="muted">
        {b.tourName} · now {fmtDay(b.date)} at {time12(b.time)} · {b.party} {b.party === 1 ? 'guest' : 'guests'}
      </p>
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!d.data ? (
        <Loading />
      ) : (
        <>
          <div>
            <div className="lbl" style={{ marginBottom: 8 }}>
              New date
            </div>
            <div className="datestrip">
              {days.map((x) => (
                <button key={x.day} type="button" className={x.day === date ? 'on' : ''} disabled={!x.ok} style={!x.ok ? { opacity: 0.4 } : undefined} onClick={() => setDate(x.day)}>
                  <small>{DOWS[dowOf(x.day)]}</small>
                  <b>{parseKey(x.day)[2]}</b>
                  <i>{x.left} left</i>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="lbl" style={{ marginBottom: 8 }}>
              Time
            </div>
            {times.length ? (
              <div className="timechips">
                {times.map((x) => {
                  const same = x.date === b.date && x.time === b.time;
                  const ok = free(x) >= b.seats && !same;
                  return (
                    <button key={x.time} type="button" className={x.time === time ? 'on' : ''} disabled={!ok} onClick={() => setTime(x.time)}>
                      <b>{time12(x.time)}</b>
                      <span>{same ? 'Current' : ok ? `${free(x)} left` : 'Full'}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="muted">No departures that day.</p>
            )}
          </div>
          <Callout tone="ok" icon="okc">
            <b>Price stays the same.</b> If the new date is priced differently, adjust it with a refund or a new payment link from the order.
          </Callout>
          <ToggleRow title="Email new tickets" sub="Old tickets stop working" on={notify} onChange={setNotify} />
          <ToggleRow title="Waive the change fee" sub="Counts against the free changes the policy allows" on={waive} onChange={setWaive} />
        </>
      )}
    </Modal>
  );
}

/* ---------- guests and answers ---------- */

interface Q {
  id: string;
  label: string;
  type: string;
  per: string;
  options: string[];
}
export function GuestsModal({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const d = useLoad((signal) => get<{ booking: Booking; tour: { questions: Q[]; tickets: { name: string; on: boolean }[] } | null }>(a(`/bookings/${id}`), signal), [id]);
  const [guests, setGuests] = useState<Booking['guests']>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!d.data) return;
    setGuests(d.data.booking.guests);
    setAnswers(d.data.booking.answers);
  }, [d.data]);
  const qs = d.data?.tour?.questions ?? [];
  const types = [...new Set([...(d.data?.tour?.tickets.filter((t) => t.on).map((t) => t.name) ?? []), ...guests.map((g) => g.type)])];
  const control = (q: Q, v: string, set: (v: string) => void) =>
    q.options.length ? <Sel value={v} options={[['', '—'] as [string, string], ...q.options.map((o) => [o, o] as [string, string])]} onChange={set} /> : <input className="in" value={v} onChange={(e) => set(e.target.value)} />;
  const save = async () => {
    setBusy(true);
    const r = await run(() => api('PATCH', a(`/bookings/${id}`), { guests, answers }), 'Guest details saved · manifest updated');
    setBusy(false);
    if (r) onDone();
  };
  return (
    <Modal
      title={`Guests on #${id}`}
      wide
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={save} disabled={!d.data}>
            Save guests
          </Btn>
        </>
      }
    >
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!d.data ? (
        <Loading />
      ) : (
        <div className="stack">
          {guests.map((g, i) => {
            const set = (patch: Partial<typeof g>) => setGuests(guests.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div className="card pad stack sm" key={i}>
                <div className="row between">
                  <b>
                    Guest {i + 1}
                    {i === 0 ? ' · lead' : ''}
                  </b>
                  <Sel value={g.type} options={types} onChange={(v) => set({ type: v })} style={{ width: 'auto', height: 34 }} />
                </div>
                <div className="fgrid">
                  <Field label="Name">
                    <input className="in" value={g.name} onChange={(e) => set({ name: e.target.value })} />
                  </Field>
                  {qs
                    .filter((q) => q.per === 'guest')
                    .map((q) => (
                      <Field key={q.id} label={q.label}>
                        {control(q, g.answers[q.id] ?? '', (v) => set({ answers: { ...g.answers, [q.id]: v } }))}
                      </Field>
                    ))}
                </div>
              </div>
            );
          })}
          {qs.some((q) => q.per === 'booking') && (
            <div className="card pad stack sm">
              <b>For the whole booking</b>
              <div className="fgrid">
                {qs
                  .filter((q) => q.per === 'booking')
                  .map((q) => (
                    <Field key={q.id} label={q.label}>
                      {control(q, answers[q.id] ?? '', (v) => setAnswers({ ...answers, [q.id]: v }))}
                    </Field>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/* ---------- tickets ---------- */

export function TicketsModal({ b, onClose }: { b: Booking; onClose: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const prefix = useTicketPrefix();
  const code = `${prefix}-${b.id}`;
  return (
    <Modal
      title={`Tickets · #${b.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Close</Btn>
          <Btn icon="printer" onClick={() => printTickets(b, code)}>
            Print
          </Btn>
          <Btn kind="primary" icon="send" onClick={() => run(() => api('POST', a(`/orders/${b.orderId}/resend`), { email: true, sms: true }), 'Tickets sent by email and text').then((r) => r && onClose())}>
            Send to guest
          </Btn>
        </>
      }
    >
      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <div className="qr">
          <Qr seed={b.id} />
        </div>
        <div className="stack sm grow">
          <b style={{ font: '700 18px var(--display)' }}>{b.tourName}</b>
          <span className="muted">
            {fmtDay(b.date)} · {time12(b.time)}
          </span>
          <code>{code}</code>
          <span className="notice">One code for the whole party. Crew scan it at check-in, or check guests in by name.</span>
        </div>
      </div>
      <div className="card">
        {b.guests.map((g, i) => (
          <div className="list-row" key={i}>
            <span className="grow">
              {g.name || `Guest ${i + 1}`}
              <span className="sub" style={{ display: 'block' }}>
                {g.type}
              </span>
            </span>
            <code className="muted">
              {code}-{i + 1}
            </code>
          </div>
        ))}
      </div>
    </Modal>
  );
}
function printTickets(b: Booking, code: string) {
  const w = window.open('', '_blank', 'width=640,height=800');
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  w.document.write(`<!doctype html><title>${esc(code)}</title><style>body{font:14px system-ui;margin:32px}h1{font-size:20px;margin:0 0 4px}.g{display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding:8px 0}code{font-family:ui-monospace,monospace}</style><h1>${esc(b.tourName)}</h1><p>${esc(fmtLong(b.date, true))} · ${esc(time12(b.time))}</p><p>Booking <code>${esc(code)}</code> · ${b.party} guests</p>${b.guests.map((g, i) => `<div class="g"><span>${esc(g.name || `Guest ${i + 1}`)} · ${esc(g.type)}</span><code>${esc(code)}-${i + 1}</code></div>`).join('')}<script>print()</script>`);
  w.document.close();
}

/* ---------- cancel and refund ---------- */

interface Preview {
  bookings: number;
  hours: number;
  pct: number;
  policy: number;
  full: number;
  paid: number;
  summary: string;
}
type RefundKind = 'policy' | 'full' | 'credit' | 'none';
export function CancelModal({ order, booking, onClose, onDone }: { order: Pick<Order, 'id' | 'lines'>; booking?: Booking; onClose: () => void; onDone: () => void }) {
  const { a, can } = useAcct();
  const run = useAction();
  const p = useLoad((signal) => get<Preview>(`${a(`/orders/${order.id}/cancel-preview`)}${booking ? `?ids=${booking.id}` : ''}`, signal), [order.id, booking?.id]);
  const canRefund = can('refunds', 'full');
  const [kind, setKind] = useState<RefundKind>(canRefund ? 'policy' : 'none');
  const [reason, setReason] = useState('Customer request');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const x = p.data;
  const go = async () => {
    setBusy(true);
    const path = booking ? `/bookings/${booking.id}/cancel` : `/orders/${order.id}/cancel`;
    const r = await run(() => api<{ amount: number }>('POST', a(path), { refund: kind, reason, notify }));
    setBusy(false);
    if (r) {
      onDone();
    }
  };
  const title = booking ? `Cancel booking #${booking.id}` : `Cancel order #${order.id}`;
  return (
    <Modal
      title={title}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>{booking ? 'Keep booking' : 'Keep order'}</Btn>
          <Btn kind="danger" busy={busy} disabled={!x} onClick={go}>
            {booking ? 'Cancel booking' : 'Cancel order'}
          </Btn>
        </>
      }
    >
      {p.error && <ErrorBox error={p.error} retry={p.reload} />}
      {!x ? (
        <Loading />
      ) : (
        <>
          {booking ? (
            <Callout tone={x.pct === 100 ? 'ok' : 'warn'} icon="clock">
              <b>{x.hours > 0 ? `${x.hours} hours before departure.` : 'This departure has already left.'}</b> Policy refund: {x.pct}% · {usd2(x.policy)}.
            </Callout>
          ) : (
            <Callout tone="warn" icon="alert">
              All {x.bookings} {x.bookings === 1 ? 'booking' : 'bookings'} in this order will be cancelled and the seats go back on sale on every channel.
            </Callout>
          )}
          <div className="stack sm">
            {canRefund && (
              <>
                <Opt name="cx" on={kind === 'policy'} onPick={() => setKind('policy')} title={`Refund per policy · ${usd2(x.policy)}`} sub={x.summary || 'Follows the tour’s refund rules'} />
                <Opt name="cx" on={kind === 'full'} onPick={() => setKind('full')} title={`Full refund · ${usd2(x.full)}`} sub="Overrides the policy and is noted in the audit log" />
                <Opt name="cx" on={kind === 'credit'} onPick={() => setKind('credit')} title={`Gift card credit · ${usd2(x.full)}`} sub="Guest keeps the value to use later" />
              </>
            )}
            <Opt name="cx" on={kind === 'none'} onPick={() => setKind('none')} title="No refund" sub={canRefund ? 'Keeps the payment' : 'Your role can’t give refunds; ask an admin for one'} />
          </div>
          <Field label="Reason">
            <Sel value={reason} options={['Customer request', 'Weather', 'Illness', 'Operational issue', 'Duplicate order', 'Fraud', 'Other']} onChange={setReason} />
          </Field>
          <ToggleRow title="Notify the guest" sub="Email and text, using the Cancellation template" on={notify} onChange={setNotify} />
        </>
      )}
    </Modal>
  );
}

export function RefundModal({ order, bookings, onClose, onDone }: { order: Order; bookings: Booking[]; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const left = order.paid - order.refunded;
  const live = bookings.filter((b) => b.status !== 'cancelled');
  const [ids, setIds] = useState<string[]>(live.map((b) => b.id));
  const [amt, setAmt] = useState((left / 100).toFixed(2));
  const [reason, setReason] = useState('Customer request');
  const [release, setRelease] = useState(true);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const cents = Math.round((parseFloat(amt) || 0) * 100);
  const go = async () => {
    setBusy(true);
    const r = await run(() => api('POST', a(`/orders/${order.id}/refund`), { amount: cents, bookingIds: release ? ids : [], reason, release, notify }), `Refund of ${usd2(cents)} sent${release && ids.length ? ' · seats released' : ''}`);
    setBusy(false);
    if (r) onDone();
  };
  return (
    <Modal
      title={`Refund #${order.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={cents <= 0 || cents > left} onClick={go}>
            Refund {usd2(cents)}
          </Btn>
        </>
      }
    >
      <Callout>Refunds go back to the original payment method. Releasing seats cancels the selected bookings and puts the seats back on sale.</Callout>
      {live.length > 0 && (
        <div className="stack sm">
          {live.map((b) => (
            <label className="toggle-row" key={b.id}>
              <span className="tx">
                <b>{b.tourName}</b>
                <span>
                  {b.party} {b.party === 1 ? 'guest' : 'guests'} · {fmtDay(b.date)}
                </span>
              </span>
              <input type="checkbox" className="cb" checked={ids.includes(b.id)} onChange={(e) => setIds(e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id))} />
            </label>
          ))}
        </div>
      )}
      <div className="fgrid">
        <Field label="Amount" hint={`Up to ${usd2(left)}`}>
          <div className="affix">
            <span>$</span>
            <input className="in" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} />
          </div>
        </Field>
        <Field label="Reason">
          <Sel value={reason} options={['Weather', 'Customer request', 'Duplicate', 'Operational issue', 'Other']} onChange={setReason} />
        </Field>
      </div>
      <ToggleRow title="Release the seats" sub="Cancels the ticked bookings and puts the seats back on sale" on={release} onChange={setRelease} />
      <ToggleRow title="Email the customer" sub="Uses the “Refund issued” template" on={notify} onChange={setNotify} />
    </Modal>
  );
}

/* ---------- order messages, receipts and tags ---------- */

export function ResendModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const [email, setEmail] = useState(!!order.customer.email);
  const [sms, setSms] = useState(!!order.customer.phone);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Resend tickets"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="send"
            busy={busy}
            disabled={!email && !sms}
            onClick={async () => {
              setBusy(true);
              const r = await run(() => api('POST', a(`/orders/${order.id}/resend`), { email, sms }), 'Tickets resent');
              setBusy(false);
              if (r) onClose();
            }}
          >
            Send
          </Btn>
        </>
      }
    >
      <p className="muted">Sends the confirmation with ticket codes for every booking in #{order.id}.</p>
      <Check label={`Email to ${order.customer.email || 'no email on file'}`} on={email} disabled={!order.customer.email} onChange={setEmail} />
      <Check label={`Text a link to ${order.customer.phone || 'no mobile on file'}`} on={sms} disabled={!order.customer.phone} onChange={setSms} />
    </Modal>
  );
}

export function ReceiptModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const { acct, tz } = useAcct();
  const tax = order.lines.some((l) => l.taxRate !== undefined) ? 'Tax' : `Tax ${+(order.taxRate * 100).toFixed(3)}%`;
  const html = () => document.getElementById('receipt-body')?.outerHTML ?? '';
  const print = () => {
    const w = window.open('', '_blank', 'width=520,height=760');
    if (!w) return;
    w.document.write(`<!doctype html><title>Receipt #${order.id}</title><style>body{font:13px ui-monospace,monospace;margin:24px;color:#18181b}.r-row{display:flex;justify-content:space-between;gap:12px;margin:3px 0}hr{border:0;border-top:1px dashed #bbb;margin:10px 0}</style>${html()}<script>print()</script>`);
    w.document.close();
  };
  const save = () => {
    const blob = new Blob([`<!doctype html><meta charset="utf-8"><title>Receipt #${order.id}</title><style>body{font:13px ui-monospace,monospace;margin:24px}.r-row{display:flex;justify-content:space-between;gap:12px;margin:3px 0}hr{border:0;border-top:1px dashed #bbb;margin:10px 0}</style>${html()}`], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: `receipt-${order.id}.html` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <Modal
      title={`Receipt #${order.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Close</Btn>
          <Btn icon="download" onClick={save}>
            Download
          </Btn>
          <Btn kind="primary" icon="printer" onClick={print}>
            Print
          </Btn>
        </>
      }
    >
      <div className="receipt" id="receipt-body">
        <div style={{ textAlign: 'center', marginBottom: 10 }}>
          <b style={{ font: '800 16px var(--display)' }}>{acct.account.name}</b>
          {acct.account.contactEmail && <div style={{ color: '#6b6b74' }}>{acct.account.contactEmail}</div>}
        </div>
        <div className="r-row">
          <span>Order #{order.id}</span>
          <span>{stampIn(order.createdAt, tz)}</span>
        </div>
        <div className="r-row">
          <span>{order.customer.name}</span>
          <span>{order.method}</span>
        </div>
        <hr />
        {order.lines.map((l) => (
          <div key={l.booking}>
            <div className="r-row">
              <b>{l.tourName}</b>
            </div>
            <div className="r-row" style={{ color: '#6b6b74' }}>
              <span>
                {fmtDay(l.date)} · {time12(l.time)}
              </span>
              <span>{l.guests} guests</span>
            </div>
          </div>
        ))}
        <hr />
        <div className="r-row">
          <span>Tickets</span>
          <span>{usd2(order.totals.sub)}</span>
        </div>
        {order.totals.add > 0 && (
          <div className="r-row">
            <span>Add-ons</span>
            <span>{usd2(order.totals.add)}</span>
          </div>
        )}
        {order.totals.fees > 0 && (
          <div className="r-row">
            <span>Fees</span>
            <span>{usd2(order.totals.fees)}</span>
          </div>
        )}
        {order.totals.adjust + -order.totals.discount !== 0 && (
          <div className="r-row">
            <span>Discounts</span>
            <span>{usd2(order.totals.adjust - order.totals.discount)}</span>
          </div>
        )}
        <div className="r-row">
          <span>{tax}</span>
          <span>{usd2(order.totals.tax)}</span>
        </div>
        <hr />
        <div className="r-row" style={{ fontWeight: 700, fontSize: 15 }}>
          <span>Total</span>
          <span>{usd2(order.totals.total)}</span>
        </div>
        <div className="r-row">
          <span>Paid</span>
          <span>{usd2(order.paid)}</span>
        </div>
        {order.refunded > 0 && (
          <div className="r-row">
            <span>Refunded</span>
            <span>{usd2(order.refunded)}</span>
          </div>
        )}
        <p style={{ textAlign: 'center', color: '#6b6b74', marginTop: 14 }}>Mahalo!</p>
      </div>
    </Modal>
  );
}

export function EmailReceiptModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const { a } = useAcct();
  const run = useAction();
  const [to, setTo] = useState(order.customer.email);
  const [cc, setCc] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Email receipt #${order.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="send"
            busy={busy}
            disabled={!to.trim()}
            onClick={async () => {
              setBusy(true);
              const r = await run(() => api('POST', a(`/orders/${order.id}/receipt`), { to: to.trim(), cc: cc.trim(), note }), `Receipt emailed to ${to}`);
              setBusy(false);
              if (r) onClose();
            }}
          >
            Send receipt
          </Btn>
        </>
      }
    >
      <Field label="To">
        <input className="in" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <Field label="Copy to">
        <input className="in" type="email" placeholder="Optional, e.g. an assistant or accountant" value={cc} onChange={(e) => setCc(e.target.value)} />
      </Field>
      <Field label="Note">
        <textarea className="ta" style={{ minHeight: 70 }} placeholder="Added above the receipt" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

export function TagsModal({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (o: Order) => void }) {
  const { a } = useAcct();
  const run = useAction();
  const toast = useToast();
  const [tags, setTags] = useState(order.tags);
  const [v, setV] = useState('');
  const add = (t: string) => {
    const x = t.trim();
    if (x && !tags.includes(x)) setTags([...tags, x]);
    setV('');
  };
  return (
    <Modal
      title={`Tags on #${order.id}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            onClick={async () => {
              const r = await run(() => api<Order>('PATCH', a(`/orders/${order.id}`), { tags }));
              if (r) {
                toast('Tags saved');
                onDone(r);
              }
            }}
          >
            Save tags
          </Btn>
        </>
      }
    >
      <div className="chips-x">
        {tags.length ? (
          tags.map((x) => (
            <span className="chip" key={x}>
              {x}
              <button type="button" aria-label={`Remove ${x}`} onClick={() => setTags(tags.filter((y) => y !== x))}>
                ×
              </button>
            </span>
          ))
        ) : (
          <span className="muted">No tags yet.</span>
        )}
      </div>
      <Field label="Add tag">
        <input
          className="in"
          placeholder="Type and press Enter"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(v);
            }
          }}
        />
      </Field>
      <div className="row tight">
        <span className="notice">Suggestions:</span>
        {['Repeat', 'Kamaʻāina', 'Group', 'Media', 'Needs follow-up']
          .filter((x) => !tags.includes(x))
          .map((x) => (
            <button key={x} type="button" className="chip" onClick={() => add(x)}>
              {x}
            </button>
          ))}
      </div>
    </Modal>
  );
}
