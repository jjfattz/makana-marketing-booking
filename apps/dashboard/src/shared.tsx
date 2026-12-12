/** Dialogs many pages open: the customer drawer, messaging guests, and exports. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ORDER_STATUS, channelSource, dayOfIso, fmtDate, MONTHS_LONG, type OrderStatus } from '@makana/core/calc';
import type { Booking, Customer, Order } from '@makana/core';
import { api, download, get, type AccountInfo, type Level, type Me, type Role } from './api.ts';
import { Avatar, Btn, Drawer, Field, Icon, Modal, Pill, Thumb, useAction, useLoad, useRoute, useToast, ErrorBox, Loading } from './ui.tsx';
import { Check, Kpi, ToggleRow, Dl, usd, usd2, num, firstName, Sel } from './kit.tsx';

/* ---------- account context (set by the shell) ---------- */

export interface AcctCtx {
  me: Me;
  reloadMe: () => void;
  acct: AccountInfo;
  id: string;
  name: string;
  /** "/a/<id>", the dashboard path prefix. */
  base: string;
  tz: string;
  role: Role;
  can: (area: string, need?: Level) => boolean;
  /** "/accounts/<id>" + path, for API calls. */
  a: (path: string) => string;
  counts: { attention: number; unread: number };
  /** The account's first tour photo, for the workspace switcher. */
  image: string | null;
  /** Reloads the sidebar counts. */
  refreshCounts: () => void;
}
export const AcctContext = createContext<AcctCtx | null>(null);
export const MeContext = createContext<{ me: Me; reload: () => void } | null>(null);
export const useMe = () => useContext(MeContext)!;
export const useAcct = () => useContext(AcctContext)!;

/* ---------- shared dialogs ---------- */

type MsgTarget = { name: string; email?: string; phone?: string } | { sessions: string[]; label: string; count: number } | { date: string; label: string; count: number };
interface Shared {
  customer: (id: string | 'new', onSaved?: (c: Customer) => void) => void;
  message: (to: MsgTarget) => void;
  exportData: (what: 'orders' | 'bookings' | 'customers', range?: string) => void;
}
const SharedCtx = createContext<Shared>({ customer: () => {}, message: () => {}, exportData: () => {} });
export const useShared = () => useContext(SharedCtx);

export function SharedDialogs({ children }: { children: ReactNode }) {
  const [cust, setCust] = useState<{ id: string; onSaved?: (c: Customer) => void } | null>(null);
  const [msg, setMsg] = useState<MsgTarget | null>(null);
  const [exp, setExp] = useState<{ what: 'orders' | 'bookings' | 'customers'; range: string } | null>(null);
  const value: Shared = {
    customer: useCallback((id, onSaved) => setCust({ id, onSaved }), []),
    message: useCallback((to) => setMsg(to), []),
    exportData: useCallback((what, range = '30') => setExp({ what, range }), [])
  };
  return (
    <SharedCtx.Provider value={value}>
      {children}
      {cust && (cust.id === 'new' ? <NewCustomer onClose={() => setCust(null)} onSaved={cust.onSaved} /> : <CustomerDrawer id={cust.id} onClose={() => setCust(null)} />)}
      {msg && <MessageModal to={msg} onClose={() => setMsg(null)} />}
      {exp && <ExportModal what={exp.what} range={exp.range} onClose={() => setExp(null)} />}
    </SharedCtx.Provider>
  );
}

export const orderPill = (s: string) => {
  const [l, t] = ORDER_STATUS[s as OrderStatus] ?? [s, 'mute'];
  return <Pill tone={t}>{l}</Pill>;
};

/* ---------- customers ---------- */

function NewCustomer({ onClose, onSaved }: { onClose: () => void; onSaved?: (c: Customer) => void }) {
  const { a, refreshCounts } = useAcct();
  const run = useAction();
  const [f, setF] = useState({ first: '', last: '', email: '', phone: '', tags: '', marketing: false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const c = await run(() => api<Customer>('POST', a('/customers'), { name: `${f.first} ${f.last}`.trim(), email: f.email, phone: f.phone, marketing: f.marketing, tags: f.tags.split(',').map((x) => x.trim()).filter(Boolean) }), 'Customer saved');
    setBusy(false);
    if (c) {
      refreshCounts();
      onSaved?.(c);
      onClose();
    }
  };
  return (
    <Drawer
      title="New customer"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!f.first.trim()} onClick={save}>
            Save customer
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="First name">
          <input className="in" value={f.first} placeholder="Maya" onChange={(e) => setF({ ...f, first: e.target.value })} autoFocus />
        </Field>
        <Field label="Last name">
          <input className="in" value={f.last} placeholder="Thompson" onChange={(e) => setF({ ...f, last: e.target.value })} />
        </Field>
        <Field label="Email" cls="full">
          <input className="in" type="email" value={f.email} placeholder="name@example.com" onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Mobile" hint="Used for payment links and day-of texts" cls="full">
          <input className="in" type="tel" value={f.phone} placeholder="(808) 555-0100" onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Tags" cls="full">
          <input className="in" value={f.tags} placeholder="Kamaʻāina, VIP" onChange={(e) => setF({ ...f, tags: e.target.value })} />
        </Field>
      </div>
      <ToggleRow title="Email marketing consent" sub="Customer agreed to receive offers" on={f.marketing} onChange={(v) => setF({ ...f, marketing: v })} />
    </Drawer>
  );
}

function CustomerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { a, can, base, tz } = useAcct();
  const { go } = useRoute();
  const { message } = useShared();
  const run = useAction();
  const d = useLoad(() => get<{ customer: Customer; orders: Order[]; bookings: Booking[] }>(a(`/customers/${id}`)), [id]);
  const [note, setNote] = useState<string | null>(null);
  const [tags, setTags] = useState<string | null>(null);
  useEffect(() => {
    if (d.data) {
      setNote(d.data.customer.note);
      setTags(d.data.customer.tags.join(', '));
    }
  }, [d.data]);
  const c = d.data?.customer;
  const since = c ? `${MONTHS_LONG[Number(c.createdAt.slice(5, 7)) - 1]} ${c.createdAt.slice(0, 4)}` : '';
  const live = d.data?.bookings.filter((b) => b.status !== 'cancelled') ?? [];
  const avgParty = live.length ? (live.reduce((s, b) => s + b.party, 0) / live.length).toFixed(1) : '—';
  const saveField = async (patch: Partial<Customer>) => {
    if (!can('customers', 'full')) return;
    await run(() => api('PATCH', a(`/customers/${id}`), patch));
  };
  return (
    <Drawer
      title={c?.name ?? 'Customer'}
      onClose={onClose}
      foot={
        c && (
          <>
            <Btn icon="sms" onClick={() => message({ name: c.name, phone: c.phone, email: c.email })}>
              Message
            </Btn>
            {can('pos', 'full') && (
              <Btn
                icon="headset"
                kind="primary"
                onClick={() => {
                  onClose();
                  go(`${base}/pos?customer=${c.id}`);
                }}
              >
                New order for customer
              </Btn>
            )}
          </>
        )
      }
    >
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!c && !d.error && <Loading />}
      {c && (
        <>
          <div className="row">
            <Avatar name={c.name} cls="lg" />
            <div className="grow">
              <div className="row tight">{c.tags.length ? c.tags.map((t) => <span className="tag" key={t}>{t}</span>) : <span className="muted">No tags</span>}</div>
              <p className="muted" style={{ marginTop: 6 }}>
                Customer since {since}
                {c.source ? ` · first came from ${c.source}` : ''}
              </p>
            </div>
          </div>
          <div className="kpis">
            <Kpi l="Lifetime value" v={usd(c.ltv)} />
            <Kpi l="Orders" v={num(c.orders)} />
            <Kpi l="Avg party" v={avgParty} />
          </div>
          <Dl
            items={[
              ['Email', c.email || '—'],
              ['Mobile', <span className="nowrap">{c.phone || '—'}</span>],
              ['Marketing', c.marketing ? 'Subscribed' : 'Not subscribed'],
              ['Last booking', c.lastBooking ? fmtDate(dayOfIso(c.lastBooking, tz)) : '—']
            ]}
          />
          {can('orders') && (
            <div>
              <h3 style={{ marginBottom: 8 }}>Orders</h3>
              <div className="card">
                {d.data!.orders.length ? (
                  d.data!.orders.slice(0, 20).map((o) => (
                    <a
                      key={o.id}
                      className="list-row"
                      href={`${base}/orders/${o.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onClose();
                        go(`${base}/orders/${o.id}`);
                      }}
                    >
                      <Thumb cls="thumb s40" src={null} />
                      <span className="grow">
                        <b>#{o.id}</b>
                        <span className="sub" style={{ display: 'block' }}>
                          {o.lines[0]?.tourName}
                          {o.lines.length > 1 ? ` + ${o.lines.length - 1} more` : ''} · {channelSource(o)}
                        </span>
                      </span>
                      <span className="num">{usd2(o.totals.total)}</span>
                      {orderPill(o.status)}
                    </a>
                  ))
                ) : (
                  <p className="muted" style={{ padding: '14px 16px' }}>
                    No orders yet.
                  </p>
                )}
              </div>
            </div>
          )}
          {can('customers', 'full') && (
            <Field label="Tags" hint="Separate with commas">
              <input className="in" value={tags ?? ''} onChange={(e) => setTags(e.target.value)} onBlur={() => tags != null && tags !== c.tags.join(', ') && saveField({ tags: tags.split(',').map((x) => x.trim()).filter(Boolean) })} />
            </Field>
          )}
          <Field label="Internal note">
            <textarea className="ta" placeholder="Only your team sees this" value={note ?? ''} readOnly={!can('customers', 'full')} onChange={(e) => setNote(e.target.value)} onBlur={() => note != null && note !== c.note && saveField({ note })} />
          </Field>
        </>
      )}
    </Drawer>
  );
}

/* ---------- messages ---------- */

function MessageModal({ to, onClose }: { to: MsgTarget; onClose: () => void }) {
  const { a, name: acctName } = useAcct();
  const toast = useToast();
  const run = useAction();
  const single = 'name' in to;
  const first = single ? firstName(to.name) : 'there';
  const sign = `– ${acctName}`;
  const [ch, setCh] = useState<'sms' | 'email' | 'both'>(single && !to.phone ? 'email' : 'sms');
  const [tpl, setTpl] = useState('Write your own');
  const [body, setBody] = useState(`Aloha ${first}! `);
  const [subject, setSubject] = useState(`A message from ${acctName}`);
  const [busy, setBusy] = useState(false);
  const TPLS: Record<string, string> = {
    'Pickup time change': `Aloha ${first}! Your pickup time has changed. We'll see you at the same stop. ${sign}`,
    'Meeting point change': `Aloha ${first}! Today we board at a different pier, same time. Look for our flag. ${sign}`,
    'Weather update': `Aloha ${first}, ocean conditions look good for today. Bring a light jacket for the ride back. ${sign}`,
    'Running late? We can wait 10 minutes': `Aloha ${first}, we noticed you haven’t checked in yet. We can hold for 10 minutes. ${sign}`
  };
  const send = async () => {
    setBusy(true);
    const payload = single ? { to: [{ name: to.name, email: to.email ?? '', phone: to.phone ?? '' }] } : 'sessions' in to ? { sessions: to.sessions } : { date: to.date };
    const r = await run(() => api<{ sent: number; failed: number; recipients: number }>('POST', a('/messages'), { ...payload, channel: ch, subject, body }));
    setBusy(false);
    if (r) {
      toast(single ? `Message sent to ${first}` : `Message sent to ${num(r.recipients)} guests`);
      onClose();
    }
  };
  return (
    <Modal
      title={single ? `Message ${to.name}` : `Message ${to.label}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="send" busy={busy} disabled={!body.trim()} onClick={send}>
            Send
          </Btn>
        </>
      }
    >
      <div className="row tight">
        {single ? (
          <>
            {to.phone && (
              <span className="chip">
                <Icon n="sms" cls="sm" />
                {to.phone}
              </span>
            )}
            {to.email && (
              <span className="chip">
                <Icon n="mail" cls="sm" />
                {to.email}
              </span>
            )}
          </>
        ) : (
          <span className="chip">
            <Icon n="users" cls="sm" />
            {num(to.count)} bookings
          </span>
        )}
      </div>
      <Field label="Send as">
        <div className="seg">
          {(
            [
              ['sms', 'Text'],
              ['email', 'Email'],
              ['both', 'Both']
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" className={ch === k ? 'on' : ''} onClick={() => setCh(k)}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Start from">
        <Sel
          value={tpl}
          options={['Write your own', ...Object.keys(TPLS)]}
          onChange={(v) => {
            setTpl(v);
            if (TPLS[v]) setBody(TPLS[v]!);
          }}
        />
      </Field>
      {ch !== 'sms' && (
        <Field label="Email subject">
          <input className="in" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
      )}
      <Field label="Message" hint={`${body.length} characters · texts over 160 characters send as 2 messages`}>
        <textarea className="ta" style={{ minHeight: 110 }} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
    </Modal>
  );
}

/* ---------- export ---------- */

const EXPORT_COLS: Record<string, string[]> = {
  orders: ['Order', 'Created', 'Customer', 'Email', 'Phone', 'Tours', 'Booking date', 'Channel', 'Source', 'Status', 'Payment method', 'Guests', 'Subtotal', 'Tax', 'Total', 'Paid', 'Refunded'],
  bookings: ['Booking', 'Tour', 'Date', 'Time', 'Guest', 'Phone', 'Email', 'Guests', 'Tickets', 'Channel', 'Status', 'Checked in', 'Note'],
  customers: ['Name', 'Email', 'Phone', 'Tags', 'First came from', 'Orders', 'Lifetime value', 'Last booking', 'Marketing']
};
function ExportModal({ what, range: r0, onClose }: { what: 'orders' | 'bookings' | 'customers'; range: string; onClose: () => void }) {
  const { a } = useAcct();
  const toast = useToast();
  const [range, setRange] = useState(r0);
  const [cols, setCols] = useState<string[]>(EXPORT_COLS[what]!);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const name = `${what}-${new Date().toISOString().slice(0, 10)}.csv`;
      await download(`${a(`/export/${what}`)}?range=${encodeURIComponent(range)}&cols=${encodeURIComponent(cols.join(','))}`, name);
      toast(`${name} is ready`, 'download');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
    setBusy(false);
  };
  return (
    <Modal
      title={`Export ${what}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="download" busy={busy} disabled={!cols.length} onClick={go}>
            Export
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label={what === 'bookings' ? 'Trip dates' : what === 'customers' ? 'Customers added' : 'Orders placed'}>
          <Sel
            value={range}
            onChange={setRange}
            options={[
              ['7', 'Last 7 days'],
              ['30', 'Last 30 days'],
              ['month', 'This month'],
              ['lastmonth', 'Last month'],
              ['year', 'This year'],
              ['all', 'All time']
            ]}
          />
        </Field>
        <Field label="Format">
          <Sel value="csv" onChange={() => {}} options={[['csv', 'CSV (opens in Excel and Google Sheets)']]} />
        </Field>
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Columns
        </div>
        <div className="grid g2" style={{ gap: 8 }}>
          {EXPORT_COLS[what]!.map((c) => (
            <Check key={c} label={c} on={cols.includes(c)} onChange={(v) => setCols(v ? EXPORT_COLS[what]!.filter((x) => x === c || cols.includes(x)) : cols.filter((x) => x !== c))} />
          ))}
        </div>
      </div>
      {busy && (
        <div className="prog">
          <i style={{ width: '70%' }} />
        </div>
      )}
    </Modal>
  );
}
