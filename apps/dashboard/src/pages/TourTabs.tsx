/** The tour editor's other tabs and header dialogs: pricing, add-ons, questions, rules, policies, pages & SEO, resale; preview, duplicate, publish. */
import { useState, type ReactNode } from 'react';
import type { AccountSettings, Addon, Partner, Question, Redirect, Site, Ticket, Tour } from '@makana/core';
import { API_URL, api, get } from '../api.ts';
import { Btn, Callout, Card, Empty, Field, Icon, Modal, Pill, Seg, Switch, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct } from '../shared.tsx';
import { Check, Dl, Opt, Stepper, Table, ToggleRow, copyText, useBusy } from '../kit.tsx';
import { MediaPicker } from './Media.tsx';
import type { Ed } from './TourEditor.tsx';
import { DOW, RichText, Scene, XBtn, cover, dur, fmtClosure, money, readiness, signed } from './tourKit.tsx';

const useSettings = () => {
  const { a } = useAcct();
  return useLoad((s) => get<{ settings: AccountSettings }>(a('/settings'), s), []);
};
const dollars = (cents: number) => (cents ? String(cents / 100) : '');
const toCents = (v: string) => Math.round(Number(v || 0) * 100);

/* ================= Pricing ================= */

const RULE_KINDS: [Tour['rules'][number]['kind'], string, string][] = [
  ['dates', 'Date range', 'calendar'],
  ['lead', 'Booked ahead', 'clock'],
  ['fill', 'Last minute / how full', 'zap'],
  ['group', 'Group size', 'users'],
  ['dow', 'Day of week', 'repeat']
];
const ruleIcon = (k: string) => RULE_KINDS.find((x) => x[0] === k)?.[2] ?? 'calendar';
function ruleWhen(r: Tour['rules'][number]) {
  if (r.kind === 'dates') return `${r.from ? fmtClosure(r.from) : '?'} – ${r.to ? fmtClosure(r.to) : '?'} · all tickets`;
  if (r.kind === 'lead') return `Booked ${r.n ?? 30}+ days ahead`;
  if (r.kind === 'group') return `${r.n ?? 8}+ guests in one booking`;
  if (r.kind === 'fill') return `Under ${r.n ?? 50}% full, 24 h before`;
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => r.dows?.includes(d)).map((d) => DOW[d]).join(', ') || 'No days picked';
}
/** Lowest adult-type price, shown as "from" on cards. */
const priceFrom = (tickets: Ticket[]) => tickets.find((k) => k.on && k.id === 'adult')?.price ?? Math.min(...tickets.filter((k) => k.on && k.price > 0).map((k) => k.price), Infinity);

export function PricingTab({ ed }: { ed: Ed }) {
  const { t, save } = ed;
  const [tk, setTk] = useState<number | null>(null);
  const [rule, setRule] = useState<number | null>(null);
  const comm = t.resale.commission;
  if (t.priceUnit === 'group')
    return (
      <div className="grid g-main-wide">
        <Card title="Charter price">
          <div className="fgrid">
            <Field label="Price per boat">
              <div className="affix">
                <span>$</span>
                <input className="in" value={dollars(t.priceFrom)} inputMode="decimal" onChange={(e) => ed.set({ priceFrom: toCents(e.target.value) })} />
              </div>
            </Field>
            <Field label="Included guests">
              <input className="in" type="number" min={1} value={t.groupSize} onChange={(e) => ed.set({ groupSize: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
            <Field label="Extra guest" hint={`Up to ${t.groupMax} guests`}>
              <div className="affix">
                <span>$</span>
                <input className="in" value={dollars(t.extraGuest)} inputMode="decimal" placeholder="Not allowed" onChange={(e) => ed.set({ extraGuest: toCents(e.target.value) })} />
              </div>
            </Field>
            <Field label="Deposit">
              <select className="sel" value={t.bookingRules.payment} onChange={(e) => ed.set({ bookingRules: { ...t.bookingRules, payment: e.target.value as 'full' | 'deposit', deposit: e.target.value === 'deposit' ? 25 : 0 } })}>
                <option value="deposit">25% at booking, rest 7 days before</option>
                <option value="full">Full payment at booking</option>
              </select>
            </Field>
          </div>
        </Card>
        <FeesCard ed={ed} />
      </div>
    );
  return (
    <div className="grid g-main-wide">
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Ticket types</h2>
            <Btn size="sm" icon="plus" onClick={() => setTk(-1)}>Add ticket type</Btn>
          </div>
          <div className="card-b flush">
            <Table
              id="tour-tickets"
              sortable={false}
              rows={t.tickets}
              cols={[
                { l: 'Ticket', f: (r) => <><b>{r.name}</b><span className="sub">{r.desc}{r.idCheck ? ' · ID checked' : ''}</span></> },
                { l: 'Price', r: true, f: (r) => <b>{r.price ? money(r.price) : 'Free'}</b> },
                { l: 'Reseller net', r: true, f: (r) => (r.price ? money(Math.round(r.price * (1 - comm / 100)), true) : '—') },
                { l: 'On sale', r: true, f: (r) => <Pill tone={r.on ? 'ok' : 'mute'}>{r.on ? 'On sale' : 'Off'}</Pill> },
                { l: '', r: true, f: (r) => <Btn size="sm" onClick={() => setTk(t.tickets.indexOf(r))}>Edit</Btn> }
              ]}
            />
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Price rules</h2>
            <Btn size="sm" icon="plus" onClick={() => setRule(-1)}>Add rule</Btn>
          </div>
          <div className="card-b flush">
            {t.rules.map((r, i) => (
              <div className="item-row" key={r.id}>
                <span className="ico-tile">
                  <Icon n={ruleIcon(r.kind)} />
                </span>
                <span className="grow">
                  <b>{r.name}</b>
                  <span className="sub">{ruleWhen(r)}</span>
                </span>
                <b className="num">{signed(r.pct)}</b>
                <Switch on={r.on} label={r.name} onChange={(v) => save({ rules: t.rules.map((x, j) => (j === i ? { ...x, on: v } : x)) }, `${r.name} ${v ? 'on' : 'off'}`)} />
                <Btn size="sm" onClick={() => setRule(i)}>Edit</Btn>
              </div>
            ))}
            {!t.rules.length && <p className="muted" style={{ padding: 16 }}>No price rules. Add one for holidays, early bookings or groups.</p>}
          </div>
          <div className="card-f">
            <span className="notice">Rules stack in this order. Promotions and automatic discounts apply after rules.</span>
          </div>
        </section>
      </div>
      <div className="stack">
        <FeesCard ed={ed} />
        <Card title="Payment at booking">
          <div className="stack sm">
            {(
              [
                ['full', 'Full payment'],
                ['deposit', 'Deposit of 25%'],
                ['later', 'Reserve now, pay on arrival']
              ] as const
            ).map(([k, l]) => (
              <Opt key={k} name="dep" on={t.bookingRules.payment === k} onPick={() => save({ bookingRules: { ...t.bookingRules, payment: k, deposit: k === 'deposit' ? 25 : 0 } }, `Guests pay: ${l.toLowerCase()}`)} title={l} />
            ))}
          </div>
        </Card>
        <section className="card tint">
          <div className="card-b">
            <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <span className="ico-tile t-accent">
                <Icon n="sparkle" />
              </span>
              <div>
                <b>
                  Demand pricing <span className="pill t-accent plain">Planned</span>
                </b>
                <p className="muted" style={{ marginTop: 4, fontSize: 13.5 }}>
                  A future AI assistant will suggest prices like “+$10 on Saturdays” for departures that keep selling out, and show the expected change in revenue before you apply it.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
      {tk != null && <TicketModal ed={ed} i={tk} onClose={() => setTk(null)} />}
      {rule != null && <RuleModal ed={ed} i={rule} onClose={() => setRule(null)} />}
    </div>
  );
}

function FeesCard({ ed }: { ed: Ed }) {
  const { t } = ed;
  const { a, base, can } = useAcct();
  const { go } = useRoute();
  const toast = useToast();
  const st = useSettings();
  const s = st.data?.settings;
  const edit = can('account', 'full');
  const fees = (s?.fees ?? []).filter((f) => f.per !== 'pct');
  const onFor = (f: AccountSettings['fees'][number]) => f.on && (f.scope === 'all' || f.tourIds.includes(t.id));
  const toggle = async (f: AccountSettings['fees'][number], v: boolean) => {
    const all = ed.tours.map((x) => x.id);
    const ids = f.scope === 'all' ? all : f.tourIds;
    const next = { ...f, on: true, scope: 'tours' as const, tourIds: v ? [...new Set([...ids, t.id])] : ids.filter((x) => x !== t.id) };
    try {
      const r = await api<AccountSettings>('PATCH', a('/settings'), { fees: s!.fees.map((x) => (x.id === f.id ? next : x)) });
      st.set((d) => ({ ...d, settings: r }));
      toast(`${f.name} ${v ? 'added to' : 'removed from'} this tour`);
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  return (
    <Card title="Fees and tax">
      {fees.map((f) => (
        <div className="toggle-row" key={f.id}>
          <div className="tx">
            <b>{f.name}</b>
            <span>
              {money(f.amount, true)} per {f.per === 'order' ? 'booking' : 'guest'} · shown as a separate line
            </span>
          </div>
          <input type="checkbox" role="switch" className="sw" checked={onFor(f)} disabled={!edit} aria-label={f.name} onChange={(e) => toggle(f, e.target.checked)} />
        </div>
      ))}
      {(() => {
        // A rate that names this tour replaces the all-tours rates for it.
        const on = (s?.taxes.rates ?? []).filter((r) => r.on);
        const own = on.filter((r) => r.tourIds?.includes(t.id));
        return own.length ? own : on.filter((r) => !r.tourIds?.length);
      })().map((r) => (
        <div className="toggle-row" key={r.id}>
          <div className="tx">
            <b>
              {r.name} {Math.round(r.rate * 100000) / 1000}%
            </b>
            <span>{r.tourIds?.length ? 'Tax category: this tour’s own rate' : 'Tax category: Tours & activities'}</span>
          </div>
          <input type="checkbox" role="switch" className="sw" checked={r.on} disabled aria-label={r.name} />
        </div>
      ))}
      {!s && <p className="muted">Loading…</p>}
      <a
        href={`${base}/settings/taxes`}
        className="muted"
        style={{ fontSize: 13, textDecoration: 'underline' }}
        onClick={(e) => {
          e.preventDefault();
          go(`${base}/settings/taxes`);
        }}
      >
        Manage tax rates
      </a>
    </Card>
  );
}

function TicketModal({ ed, i, onClose }: { ed: Ed; i: number; onClose: () => void }) {
  const { t, save } = ed;
  const confirm = useConfirm();
  const cur: Ticket = t.tickets[i] ?? { id: `t${Date.now().toString(36)}`, name: '', desc: '', price: 0, on: true, seat: true, idCheck: false, min: null, max: null, ageFrom: null, ageTo: null, needsAdult: false, channels: { web: true, pos: true, resale: true } };
  const [k, setK] = useState({ ...cur, priceText: dollars(cur.price) });
  const comm = t.resale.commission;
  const num = (v: string) => (v === '' ? null : Math.max(0, Math.round(Number(v)) || 0));
  const done = (tickets: Ticket[], ok: string) => save({ tickets, priceFrom: Number.isFinite(priceFrom(tickets)) ? priceFrom(tickets) : t.priceFrom }, ok).then((r) => r && onClose());
  const go = () => {
    const { priceText, ...rest } = k;
    const v: Ticket = { ...rest, name: rest.name.trim() || 'New ticket', price: toCents(priceText) };
    return done(i < 0 ? [...t.tickets, v] : t.tickets.map((x, j) => (j === i ? v : x)), i < 0 ? 'Ticket type added' : 'Ticket type saved');
  };
  return (
    <Modal
      title={i < 0 ? 'Add ticket type' : `Edit ${cur.name} ticket`}
      onClose={onClose}
      foot={
        <>
          {i >= 0 && (
            <Btn kind="ghost danger" onClick={async () => (await confirm({ title: 'Delete this ticket type?', body: <p>Existing bookings keep it. It stops being sold on every channel.</p>, ok: 'Delete', danger: true })) && done(t.tickets.filter((_, j) => j !== i), 'Ticket type deleted')}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" onClick={go}>{i < 0 ? 'Add ticket type' : 'Save'}</Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name">
          <input className="in" value={k.name} placeholder="e.g. Senior" onChange={(e) => setK({ ...k, name: e.target.value })} />
        </Field>
        <Field
          label="Price"
          hint={
            <>
              Reseller net at {comm}%: <b>{money(Math.round(toCents(k.priceText) * (1 - comm / 100)), true)}</b>
            </>
          }
        >
          <div className="affix">
            <span>$</span>
            <input className="in" value={k.priceText} placeholder="0" inputMode="decimal" onChange={(e) => setK({ ...k, priceText: e.target.value })} />
          </div>
        </Field>
        <Field label="Description" cls="full" hint="Shown under the name at checkout">
          <input className="in" value={k.desc} placeholder="e.g. Age 65+" onChange={(e) => setK({ ...k, desc: e.target.value })} />
        </Field>
        <Field label="Age from">
          <input className="in" type="number" value={k.ageFrom ?? ''} onChange={(e) => setK({ ...k, ageFrom: num(e.target.value) })} />
        </Field>
        <Field label="Age to">
          <input className="in" type="number" value={k.ageTo ?? ''} placeholder="No limit" onChange={(e) => setK({ ...k, ageTo: num(e.target.value) })} />
        </Field>
        <Field label="Min per booking">
          <input className="in" type="number" value={k.min ?? ''} placeholder="None" onChange={(e) => setK({ ...k, min: num(e.target.value) })} />
        </Field>
        <Field label="Max per booking">
          <input className="in" type="number" value={k.max ?? ''} placeholder="None" onChange={(e) => setK({ ...k, max: num(e.target.value) })} />
        </Field>
      </div>
      <ToggleRow title="On sale" sub="Off hides it on every channel" on={k.on} onChange={(v) => setK({ ...k, on: v })} />
      <ToggleRow title="Uses a seat" sub="Off for lap infants" on={k.seat} onChange={(v) => setK({ ...k, seat: v })} />
      <ToggleRow title="Check ID at check-in" sub="Adds a reminder on the manifest" on={k.idCheck} onChange={(v) => setK({ ...k, idCheck: v })} />
      <ToggleRow title="Needs an adult in the same booking" on={k.needsAdult} onChange={(v) => setK({ ...k, needsAdult: v })} />
      <div className="field">
        <label>Sell on</label>
        <div className="row">
          <Check label="Websites and embeds" on={k.channels.web} onChange={(v) => setK({ ...k, channels: { ...k.channels, web: v } })} />
          <Check label="Point of sale" on={k.channels.pos} onChange={(v) => setK({ ...k, channels: { ...k.channels, pos: v } })} />
          <Check label="Resellers" on={k.channels.resale} onChange={(v) => setK({ ...k, channels: { ...k.channels, resale: v } })} />
        </div>
      </div>
    </Modal>
  );
}

function RuleModal({ ed, i, onClose }: { ed: Ed; i: number; onClose: () => void }) {
  const { t, save } = ed;
  const y = new Date().getFullYear();
  const cur = t.rules[i] ?? { id: `r${Date.now().toString(36)}`, name: '', on: true, kind: 'dates' as const, pct: 10, from: '12-20', to: '01-03' };
  const yearly = (cur.from ?? '').length === 5;
  const [r, setR] = useState({ ...cur, up: cur.pct >= 0, val: String(Math.abs(cur.pct)), yearly, fromD: cur.from ? (cur.from.length === 5 ? `${y}-${cur.from}` : cur.from) : `${y}-12-20`, toD: cur.to ? (cur.to.length === 5 ? `${cur.to < (cur.from ?? '') ? y + 1 : y}-${cur.to}` : cur.to) : `${y + 1}-01-03` });
  const adult = t.tickets.find((k) => k.id === 'adult' && k.on)?.price ?? t.priceFrom;
  const pct = (r.up ? 1 : -1) * (Number(r.val) || 0);
  const go = () => {
    const v: Tour['rules'][number] = { id: r.id, name: r.name.trim() || 'New rule', on: r.on, kind: r.kind, pct };
    if (r.kind === 'dates') Object.assign(v, r.yearly ? { from: r.fromD.slice(5), to: r.toD.slice(5) } : { from: r.fromD, to: r.toD });
    if (r.kind === 'lead' || r.kind === 'group' || r.kind === 'fill') v.n = r.n ?? (r.kind === 'lead' ? 30 : r.kind === 'group' ? 8 : 50);
    if (r.kind === 'dow') v.dows = r.dows ?? [6, 0];
    const rules = i < 0 ? [...t.rules, v] : t.rules.map((x, j) => (j === i ? v : x));
    return save({ rules }, 'Price rule saved').then((x) => x && onClose());
  };
  return (
    <Modal
      wide
      title={i < 0 ? 'Add price rule' : `Edit ${cur.name}`}
      onClose={onClose}
      foot={
        <>
          {i >= 0 && (
            <Btn kind="ghost danger" onClick={() => save({ rules: t.rules.filter((_, j) => j !== i) }, 'Rule deleted').then((x) => x && onClose())}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" onClick={go}>Save rule</Btn>
        </>
      }
    >
      <Field label="Name">
        <input className="in" value={r.name} placeholder="e.g. Weekend premium" onChange={(e) => setR({ ...r, name: e.target.value })} />
      </Field>
      <div className="field">
        <label>When it applies</label>
        <div className="types">
          {RULE_KINDS.map(([k, l, ic]) => (
            <button key={k} type="button" className={r.kind === k ? 'on' : ''} onClick={() => setR({ ...r, kind: k })}>
              <Icon n={ic} cls="sm" />
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="fgrid">
        {r.kind === 'dates' && (
          <>
            <Field label="From">
              <input className="in" type="date" value={r.fromD} onChange={(e) => setR({ ...r, fromD: e.target.value })} />
            </Field>
            <Field label="To">
              <input className="in" type="date" value={r.toD} onChange={(e) => setR({ ...r, toD: e.target.value })} />
            </Field>
          </>
        )}
        {r.kind === 'lead' && (
          <Field label="Booked at least" hint="days before departure">
            <input className="in" type="number" value={r.n ?? 30} onChange={(e) => setR({ ...r, n: Number(e.target.value) || 0 })} />
          </Field>
        )}
        {r.kind === 'group' && (
          <Field label="Guests in one booking" hint="or more">
            <input className="in" type="number" value={r.n ?? 8} onChange={(e) => setR({ ...r, n: Number(e.target.value) || 0 })} />
          </Field>
        )}
        {r.kind === 'fill' && (
          <Field label="Departure under" hint="% full, 24 hours before">
            <input className="in" type="number" value={r.n ?? 50} onChange={(e) => setR({ ...r, n: Number(e.target.value) || 0 })} />
          </Field>
        )}
        {r.kind === 'dow' && (
          <div className="field full">
            <label>Days</label>
            <div className="dow-pick">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const on = (r.dows ?? [6, 0]).includes(d);
                return (
                  <button key={d} type="button" className={on ? 'on' : ''} onClick={() => setR({ ...r, dows: on ? (r.dows ?? [6, 0]).filter((x) => x !== d) : [...(r.dows ?? [6, 0]), d] })}>
                    {DOW[d]!.slice(0, 2)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <Field label="Adjustment" cls="full">
          <div className="row tight" style={{ flexWrap: 'nowrap' }}>
            <select className="sel" style={{ width: 'auto' }} value={r.up ? 'up' : 'down'} onChange={(e) => setR({ ...r, up: e.target.value === 'up' })}>
              <option value="up">Increase</option>
              <option value="down">Decrease</option>
            </select>
            <input className="in" style={{ width: 80 }} value={r.val} inputMode="numeric" onChange={(e) => setR({ ...r, val: e.target.value.replace(/[^\d.]/g, '') })} />
            <span className="muted">%</span>
          </div>
        </Field>
      </div>
      {r.kind === 'dates' && <ToggleRow title="Every year" sub="Repeats on the same dates each year" on={r.yearly} onChange={(v) => setR({ ...r, yearly: v })} />}
      <div className="sumbox">
        <span className="notice">Adult ticket becomes</span>
        <span className="big num">{money(Math.round(adult * (1 + pct / 100)))}</span>
        <span className="notice">Shown to guests as the regular price, not as a surcharge</span>
      </div>
    </Modal>
  );
}

/* ================= Add-ons ================= */

type AddonRow = Addon & { tours: { id: string; name: string }[] };
const PER: Record<Addon['per'], string> = { guest: 'per guest', booking: 'per booking', item: 'each' };
const chLabel = (c: Addon['channels']) => [c.web && 'Websites', c.pos && 'Point of sale', c.resale && 'Resellers'].filter(Boolean).join(' · ') || 'Not sold anywhere';

export function AddonsTab({ ed }: { ed: Ed }) {
  const { t, save } = ed;
  const { a } = useAcct();
  const lib = useLoad((s) => get<AddonRow[]>(a('/addons'), s), []);
  const [libOpen, setLibOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const rows = t.addons.map((x) => ({ ...x, a: lib.data?.find((y) => y.id === x.id) })).filter((x): x is { id: string; on: boolean; a: AddonRow } => !!x.a);
  return (
    <div className="grid g-main-wide">
      <section className="card">
        <div className="card-h">
          <h2>Add-ons for this tour</h2>
          <Btn size="sm" icon="layers" onClick={() => setLibOpen(true)}>Add from library</Btn>
          <Btn size="sm" icon="plus" kind="primary" onClick={() => setEditId('')}>Create add-on</Btn>
        </div>
        <div className="card-b flush">
          {!lib.data ? (
            <p className="muted" style={{ padding: 16 }}>Loading…</p>
          ) : rows.length ? (
            rows.map(({ a: x, on }) => (
              <div className="item-row" key={x.id}>
                <Icon n="grip" cls="sm" />
                <span className="thumb s48">
                  <Scene src={x.image} />
                </span>
                <span className="grow">
                  <b>{x.name}</b>
                  <span className="sub">
                    {money(x.price)} {PER[x.per]}
                    {x.max ? ` · max ${x.max}` : ''}
                    {x.stock ? ` · ${x.stock} in stock per session` : ''}
                    {x.question ? ` · asks “${x.question}”` : ''}
                  </span>
                  <span className="sub">{chLabel(x.channels)}</span>
                </span>
                <Switch on={on} label={x.name} onChange={(v) => save({ addons: t.addons.map((y) => (y.id === x.id ? { ...y, on: v } : y)) }, `${x.name} ${v ? 'on' : 'off'} for this tour`)} />
                <Btn size="sm" onClick={() => setEditId(x.id)}>Edit</Btn>
                <XBtn onClick={() => save({ addons: t.addons.filter((y) => y.id !== x.id) }, 'Removed from this tour · still in your library')} />
              </div>
            ))
          ) : (
            <Empty icon="cart" title="No add-ons yet" action={<Btn kind="primary" icon="plus" onClick={() => setEditId('')}>Create add-on</Btn>}>
              Sell extras like hotel pickup, photos or rentals at checkout.
            </Empty>
          )}
        </div>
      </section>
      <div className="stack">
        <Callout tone="info" icon="layers">
          <b>Add-ons are shared.</b> Editing one changes it on every tour that offers it. Turn it off here to hide it from this tour only.
        </Callout>
        <Card title="At checkout">
          <div className="co-prev">
            {rows.filter((x) => x.on).slice(0, 3).map(({ a: x }) => (
              <div className="g" key={x.id}>
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <span className="thumb s40">
                    <Scene src={x.image} />
                  </span>
                  <span className="grow">
                    <b style={{ fontSize: 13.5 }}>{x.name}</b>
                    <span className="sub muted" style={{ display: 'block', fontSize: 12 }}>
                      {money(x.price)} {PER[x.per]}
                    </span>
                  </span>
                  {x.per === 'booking' ? <input type="checkbox" className="cb" aria-label="Add" /> : <Stepper value={0} onChange={() => {}} label={x.name} />}
                </div>
              </div>
            ))}
            {!rows.some((x) => x.on) && <span className="notice">Nothing to offer</span>}
          </div>
        </Card>
      </div>
      {libOpen && lib.data && <AddonLibrary ed={ed} lib={lib.data} onClose={() => setLibOpen(false)} />}
      {editId != null && lib.data && <AddonModal ed={ed} addon={lib.data.find((x) => x.id === editId) ?? null} onClose={() => setEditId(null)} onSaved={() => lib.reload()} />}
    </div>
  );
}

function AddonLibrary({ ed, lib, onClose }: { ed: Ed; lib: AddonRow[]; onClose: () => void }) {
  const { t, save } = ed;
  return (
    <Modal wide title="Add-on library" onClose={onClose} foot={<Btn kind="primary" onClick={onClose}>Done</Btn>}>
      <p className="muted">Add-ons you’ve created for any tour.</p>
      <div className="card">
        {lib.map((x) => (
          <div className="item-row" key={x.id}>
            <span className="thumb s48">
              <Scene src={x.image} />
            </span>
            <span className="grow">
              <b>{x.name}</b>
              <span className="sub">
                {money(x.price)} {PER[x.per]} · used on {x.tours.length} tour{x.tours.length === 1 ? '' : 's'}
              </span>
            </span>
            {t.addons.some((y) => y.id === x.id) ? (
              <Pill tone="ok">Added</Pill>
            ) : (
              <Btn size="sm" icon="plus" onClick={() => save({ addons: [...t.addons, { id: x.id, on: true }] }, `${x.name} added`)}>
                Add
              </Btn>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function AddonModal({ ed, addon, onClose, onSaved }: { ed: Ed; addon: AddonRow | null; onClose: () => void; onSaved: () => void }) {
  const { t, save } = ed;
  const { a } = useAcct();
  const toast = useToast();
  const confirm = useConfirm();
  const [v, setV] = useState({
    name: addon?.name ?? '',
    desc: addon?.desc ?? '',
    price: dollars(addon?.price ?? 0),
    per: addon?.per ?? ('guest' as Addon['per']),
    max: addon?.max != null ? String(addon.max) : '',
    stock: addon?.stock != null ? String(addon.stock) : '',
    question: addon?.question ?? '',
    image: addon?.image ?? '',
    channels: addon?.channels ?? { web: true, pos: true, resale: false }
  });
  const [pick, setPick] = useState(false);
  const { busy, run } = useBusy();
  const body = { name: v.name.trim() || 'New add-on', desc: v.desc, price: toCents(v.price), per: v.per, max: v.max ? Number(v.max) : null, stock: v.stock ? Number(v.stock) : null, question: v.question, image: v.image, channels: v.channels };
  const go = () =>
    run(async () => {
      if (addon) await api('PATCH', a(`/addons/${addon.id}`), body);
      else {
        const x = await api<Addon>('POST', a('/addons'), body);
        await save({ addons: [...t.addons, { id: x.id, on: true }] });
      }
      onSaved();
      toast(addon ? 'Add-on saved on every tour that uses it' : 'Add-on created and added to this tour');
      onClose();
    });
  const del = async () => {
    if (!addon || !(await confirm({ title: 'Delete this add-on everywhere?', body: <p>It’s removed from every tour. Bookings that already include it keep it.</p>, ok: 'Delete add-on', danger: true }))) return;
    await run(async () => {
      await api('DELETE', a(`/addons/${addon.id}`));
      ed.set({ addons: t.addons.filter((y) => y.id !== addon.id) });
      onSaved();
      ed.reload();
      onClose();
    }, 'Add-on deleted');
  };
  return (
    <Modal
      wide
      title={addon ? `Edit add-on · ${addon.name}` : 'Create add-on'}
      onClose={onClose}
      foot={
        <>
          {addon && <Btn kind="ghost danger" onClick={del}>Delete</Btn>}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={go}>{addon ? 'Save add-on' : 'Create and add to tour'}</Btn>
        </>
      }
    >
      <div className="split2">
        <div className="stack">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <span className="thumb s64">
              <Scene src={v.image} />
            </span>
            <Btn size="sm" icon="image" onClick={() => setPick(true)}>Change photo</Btn>
          </div>
          <div className="fgrid">
            <Field label="Name" cls="full">
              <input className="in" value={v.name} placeholder="e.g. GoPro rental" onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
            <Field label="Description" cls="full">
              <textarea className="ta" style={{ minHeight: 64 }} value={v.desc} placeholder="What the guest gets" onChange={(e) => setV({ ...v, desc: e.target.value })} />
            </Field>
            <Field label="Price">
              <div className="affix">
                <span>$</span>
                <input className="in" value={v.price} placeholder="0" inputMode="decimal" onChange={(e) => setV({ ...v, price: e.target.value })} />
              </div>
            </Field>
            <Field label="Charged">
              <select className="sel" value={v.per} onChange={(e) => setV({ ...v, per: e.target.value as Addon['per'] })}>
                <option value="guest">Per guest</option>
                <option value="booking">Per booking</option>
                <option value="item">Each</option>
              </select>
            </Field>
            <Field label="Max per booking">
              <input className="in" type="number" value={v.max} placeholder="No limit" onChange={(e) => setV({ ...v, max: e.target.value })} />
            </Field>
            <Field label="Inventory per session" hint="Sells out when gone">
              <input className="in" type="number" value={v.stock} placeholder="Unlimited" onChange={(e) => setV({ ...v, stock: e.target.value })} />
            </Field>
            <Field label="Ask the guest" cls="full" hint="Shown when they add it">
              <input className="in" value={v.question} placeholder="Optional, e.g. Wetsuit size" onChange={(e) => setV({ ...v, question: e.target.value })} />
            </Field>
          </div>
          <div className="field">
            <label>Sell on</label>
            <div className="row">
              <Check label="Websites and embeds" on={v.channels.web} onChange={(x) => setV({ ...v, channels: { ...v.channels, web: x } })} />
              <Check label="Point of sale" on={v.channels.pos} onChange={(x) => setV({ ...v, channels: { ...v.channels, pos: x } })} />
              <Check label="Resellers" on={v.channels.resale} onChange={(x) => setV({ ...v, channels: { ...v.channels, resale: x } })} />
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="lbl">Preview at checkout</div>
          <div className="co-prev">
            <div className="g">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <span className="thumb s48">
                  <Scene src={v.image} />
                </span>
                <span className="grow">
                  <b style={{ fontSize: 14 }}>{v.name || 'Add-on name'}</b>
                  <span className="sub muted" style={{ display: 'block', fontSize: 12.5 }}>
                    {money(toCents(v.price))} {PER[v.per]}
                  </span>
                </span>
                <Stepper value={1} onChange={() => {}} label={v.name || 'add-on'} />
              </div>
              <span className="notice">{v.desc}</span>
            </div>
          </div>
          {addon && addon.tours.length > 0 && <p className="notice">Used on {addon.tours.map((x) => x.name).join(', ')}.</p>}
        </div>
      </div>
      {pick && (
        <MediaPicker
          onClose={() => setPick(false)}
          onPick={([m]) => {
            if (m) setV({ ...v, image: m.url });
            setPick(false);
          }}
        />
      )}
    </Modal>
  );
}

/* ================= Checkout questions ================= */

const QTYPES: [Question['type'], string, string][] = [
  ['short', 'Short answer', 'text'],
  ['long', 'Paragraph', 'para'],
  ['number', 'Number', 'hash'],
  ['weight', 'Weight', 'weight'],
  ['height', 'Height', 'ruler'],
  ['select', 'Dropdown', 'chevd'],
  ['radio', 'Multiple choice', 'radio'],
  ['checks', 'Checkboxes', 'listcheck'],
  ['yesno', 'Yes / no', 'toggle'],
  ['date', 'Date', 'calendar'],
  ['email', 'Email', 'at'],
  ['phone', 'Phone', 'phone'],
  ['file', 'File upload', 'paperclip'],
  ['consent', 'Agreement', 'shield']
];
const qtype = (k: string) => QTYPES.find((q) => q[0] === k) ?? QTYPES[0]!;
const qSub = (q: Question) =>
  [
    q.per === 'guest' ? (q.tickets && q.tickets !== 'all' ? `Each ${q.tickets.toLowerCase()} guest` : 'Each guest') : 'Once per booking',
    q.req ? 'Required' : 'Optional',
    q.type === 'weight' || q.type === 'number' ? [q.min && `min ${q.min}`, q.max && `max ${q.max}`, q.unit].filter(Boolean).join(' ') : '',
    q.options.length ? `${q.options.length} options` : '',
    q.manifest ? 'On manifest' : ''
  ]
    .filter(Boolean)
    .join(' · ');
const PRESETS: Record<string, Partial<Question> & { label: string }> = {
  weight: { label: 'Weight', type: 'weight', per: 'guest', req: true, unit: 'lb', min: '40', max: '275', help: 'Needed to balance the boat and size the gear. Kept private.' },
  height: { label: 'Height', type: 'height', per: 'guest', req: true, help: 'Guests must be at least 4 ft 6 in' },
  diet: { label: 'Dietary needs', type: 'checks', per: 'guest', req: false, options: ['Vegetarian', 'Vegan', 'Gluten-free', 'Nut allergy', 'Shellfish allergy'] },
  emerg: { label: 'Emergency contact (name and phone)', type: 'short', per: 'booking', req: true, help: 'Someone not on the trip' },
  shoe: { label: 'Shoe size (US)', type: 'select', per: 'guest', req: false, options: ['Kids 1–3', '5–6', '7–8', '9–10', '11–12', '13+'] },
  consent: { label: 'I confirm every guest is in good health and can swim', type: 'consent', per: 'booking', req: true, manifest: false }
};
const PRESET_LABELS: [string, string][] = [
  ['weight', 'Weight per guest'],
  ['height', 'Height per guest'],
  ['diet', 'Dietary needs'],
  ['emerg', 'Emergency contact'],
  ['shoe', 'Shoe size'],
  ['consent', 'Agreement']
];
const blankQ = (): Question => ({ id: `q${Date.now().toString(36)}`, label: '', type: 'short', per: 'booking', req: false, help: '', options: [], unit: '', min: '', max: '', manifest: true, tickets: 'all' });

function QInput({ q }: { q: Question }) {
  const o = q.options;
  switch (q.type) {
    case 'long':
      return <textarea className="ta" style={{ minHeight: 56 }} disabled />;
    case 'select':
      return (
        <select className="sel" disabled>
          <option>Choose…</option>
        </select>
      );
    case 'radio':
      return (
        <div className="opts">
          {o.map((v, i) => (
            <label key={v + i}>
              <input type="radio" disabled defaultChecked={i === 0} />
              {v}
            </label>
          ))}
        </div>
      );
    case 'checks':
      return (
        <div className="opts">
          {o.map((v, i) => (
            <label key={v + i}>
              <input type="checkbox" className="cb" disabled />
              {v}
            </label>
          ))}
        </div>
      );
    case 'yesno':
      return (
        <div className="opts">
          <label>
            <input type="radio" disabled defaultChecked />
            Yes
          </label>
          <label>
            <input type="radio" disabled />
            No
          </label>
        </div>
      );
    case 'weight':
    case 'height':
    case 'number':
      return (
        <div className="wt">
          <input className="in" disabled placeholder={q.min && q.max ? `${q.min}–${q.max}` : ''} />
          <span className="notice">{q.type === 'height' ? 'ft / in' : q.unit}</span>
        </div>
      );
    case 'date':
      return <input className="in" type="date" disabled />;
    case 'file':
      return (
        <button type="button" className="btn sm" disabled>
          <Icon n="paperclip" cls="sm" />
          Attach file
        </button>
      );
    case 'consent':
      return (
        <label className="row tight" style={{ fontWeight: 500, flexWrap: 'nowrap' }}>
          <input type="checkbox" className="cb" disabled />I agree
        </label>
      );
    default:
      return <input className="in" disabled placeholder={q.help} />;
  }
}
function QPreview({ qs }: { qs: Question[] }) {
  const bq = qs.filter((q) => q.per === 'booking');
  const gq = qs.filter((q) => q.per === 'guest');
  const one = (q: Question) => (
    <div className="q" key={q.id}>
      <label>
        {q.label}
        {q.type === 'weight' && q.unit ? ` (${q.unit})` : ''}
        {q.req && <span className="req"> *</span>}
      </label>
      <QInput q={q} />
      {q.help && q.type !== 'short' && <span className="notice">{q.help}</span>}
    </div>
  );
  return (
    <div className="co-prev">
      {gq.length > 0 &&
        (
          [
            ['Guest 1', 'Adult'],
            ['Guest 2', 'Adult'],
            ['Guest 3', 'Child']
          ] as const
        ).map(([n, k]) => {
          const mine = gq.filter((q) => !q.tickets || q.tickets === 'all' || q.tickets === k);
          return mine.length ? (
            <div className="g" key={n}>
              <b>
                {n} · {k}
              </b>
              {mine.map(one)}
            </div>
          ) : null;
        })}
      {bq.length > 0 && (
        <div className="g">
          <b>About your booking</b>
          {bq.map(one)}
        </div>
      )}
      {!qs.length && <span className="notice">No questions yet</span>}
    </div>
  );
}

export function QuestionsTab({ ed }: { ed: Ed }) {
  const { t, save } = ed;
  const [edit, setEdit] = useState<number | null>(null);
  return (
    <div className="grid g-main-wide">
      <section className="card">
        <div className="card-h">
          <h2>Questions at checkout</h2>
          <Btn size="sm" icon="plus" kind="primary" onClick={() => setEdit(-1)}>Add question</Btn>
        </div>
        <div className="card-b" style={{ paddingBottom: 6 }}>
          <div className="row tight">
            <span className="notice">Quick add:</span>
            {PRESET_LABELS.map(([k, l]) => (
              <button key={k} type="button" className="chip" onClick={() => save({ questions: [...t.questions, { ...blankQ(), ...PRESETS[k]! }] }, `“${PRESETS[k]!.label}” added`)}>
                <Icon n="plus" cls="sm" />
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="card-b flush">
          {t.questions.length ? (
            t.questions.map((q, i) => {
              const [, tl, ic] = qtype(q.type);
              return (
                <div className="q-row" key={q.id}>
                  <Icon n="grip" cls="sm" />
                  <span className="ico-tile">
                    <Icon n={ic} />
                  </span>
                  <span className="grow">
                    <b>{q.label}</b>
                    <span className="sub">
                      {tl} · {qSub(q)}
                    </span>
                  </span>
                  <Btn size="sm" onClick={() => setEdit(i)}>Edit</Btn>
                  <XBtn onClick={() => save({ questions: t.questions.filter((_, j) => j !== i) }, 'Question removed')} />
                </div>
              );
            })
          ) : (
            <Empty icon="help" title="No questions">Ask guests for what you need to run the trip safely.</Empty>
          )}
        </div>
        <div className="card-f">
          <span className="notice">Questions are asked on your websites, embeds and reseller checkouts. At point of sale, reps can fill them in or send them to the guest with the payment link.</span>
        </div>
      </section>
      <div className="stack">
        <div className="card pad stack sm">
          <div className="row between">
            <b>Checkout preview</b>
            <span className="notice">2 adults, 1 child</span>
          </div>
          <QPreview qs={t.questions} />
        </div>
      </div>
      {edit != null && <QuestionModal ed={ed} i={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function QuestionModal({ ed, i, onClose }: { ed: Ed; i: number; onClose: () => void }) {
  const { t, save } = ed;
  const [q, setQ] = useState<Question>(() => structuredClone(t.questions[i] ?? blankQ()));
  const pickType = (k: Question['type']) => {
    const next = { ...q, type: k };
    if (['select', 'radio', 'checks'].includes(k) && !next.options.length) next.options = ['Option 1', 'Option 2'];
    if (k === 'weight' && !next.unit) Object.assign(next, { unit: 'lb', min: '40', max: '275' });
    setQ(next);
  };
  const go = () => {
    const v = { ...q, label: q.label.trim() || 'Untitled question', options: q.options.filter((o) => o.trim()) };
    return save({ questions: i < 0 ? [...t.questions, v] : t.questions.map((x, j) => (j === i ? v : x)) }, i < 0 ? 'Question added' : 'Question saved').then((r) => r && onClose());
  };
  return (
    <Modal
      wide
      title={i < 0 ? 'Add checkout question' : 'Edit question'}
      onClose={onClose}
      foot={
        <>
          {i >= 0 && (
            <Btn kind="ghost danger" onClick={() => save({ questions: t.questions.filter((_, j) => j !== i) }, 'Question removed').then((r) => r && onClose())}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" onClick={go}>{i < 0 ? 'Add question' : 'Save question'}</Btn>
        </>
      }
    >
      <div className="split2">
        <div className="stack">
          <div className="field">
            <label>Type</label>
            <div className="types">
              {QTYPES.map(([k, l, ic]) => (
                <button key={k} type="button" className={q.type === k ? 'on' : ''} onClick={() => pickType(k)}>
                  <Icon n={ic} cls="sm" />
                  {l}
                </button>
              ))}
            </div>
          </div>
          <Field label="Question">
            <input className="in" value={q.label} placeholder="e.g. Weight" onChange={(e) => setQ({ ...q, label: e.target.value })} />
          </Field>
          <Field label="Help text">
            <input className="in" value={q.help} placeholder="Optional, shown under the question" onChange={(e) => setQ({ ...q, help: e.target.value })} />
          </Field>
          <div className="field">
            <label>Ask</label>
            <Seg
              value={q.per}
              onChange={(v) => setQ({ ...q, per: v, tickets: v === 'guest' ? q.tickets : 'all' })}
              options={[
                ['booking', 'Once per booking'],
                ['guest', 'For each guest']
              ]}
            />
            {q.per === 'guest' && (
              <div style={{ marginTop: 8 }}>
                <select className="sel" value={q.tickets} onChange={(e) => setQ({ ...q, tickets: e.target.value })}>
                  <option value="all">All ticket types</option>
                  {t.tickets.map((k) => (
                    <option key={k.id} value={k.name}>
                      {k.name}
                    </option>
                  ))}
                </select>
                <span className="hint">e.g. ask “21 or older?” only for adults</span>
              </div>
            )}
          </div>
          {['select', 'radio', 'checks'].includes(q.type) && (
            <div className="field">
              <label>Options</label>
              <div className="ed-list">
                {q.options.map((o, j) => (
                  <div className="ed-row" key={j}>
                    <Icon n="grip" cls="sm" />
                    <input className="in" value={o} placeholder={`Option ${j + 1}`} onChange={(e) => setQ({ ...q, options: q.options.map((x, k) => (k === j ? e.target.value : x)) })} />
                    <XBtn onClick={() => setQ({ ...q, options: q.options.filter((_, k) => k !== j) })} />
                  </div>
                ))}
                <Btn size="sm" kind="ghost" icon="plus" onClick={() => setQ({ ...q, options: [...q.options, ''] })}>Add option</Btn>
              </div>
            </div>
          )}
          {(q.type === 'weight' || q.type === 'number') && (
            <div className="fgrid">
              {q.type === 'weight' && (
                <>
                  <Field label="Unit">
                    <select className="sel" value={q.unit || 'lb'} onChange={(e) => setQ({ ...q, unit: e.target.value })}>
                      <option>lb</option>
                      <option>kg</option>
                    </select>
                  </Field>
                  <div />
                </>
              )}
              <Field label="Minimum">
                <input className="in" type="number" value={q.min} onChange={(e) => setQ({ ...q, min: e.target.value })} />
              </Field>
              <Field label="Maximum">
                <input className="in" type="number" value={q.max} onChange={(e) => setQ({ ...q, max: e.target.value })} />
              </Field>
            </div>
          )}
          <ToggleRow title="Required" sub="Guests can’t pay until it’s answered" on={q.req} onChange={(v) => setQ({ ...q, req: v })} />
          <ToggleRow title="Show on the manifest" sub="Crew see the answers at check-in" on={q.manifest} onChange={(v) => setQ({ ...q, manifest: v })} />
        </div>
        <div className="stack" style={{ position: 'sticky', top: 0, alignSelf: 'start' }}>
          <div className="lbl">Preview · 2 adults, 1 child</div>
          <QPreview qs={[{ ...q, label: q.label || 'Your question' }]} />
          <p className="notice">Answers are attached to each guest on the booking, exported with reports and available through the API.</p>
        </div>
      </div>
    </Modal>
  );
}

/* ================= Booking rules ================= */

/** "full refund 24 h+, 50% 12–24 h, none after" */
function tierText(tiers: { hours: number; pct: number }[]) {
  const ts = [...tiers].sort((x, y) => y.hours - x.hours);
  return ts
    .map((x, i) => {
      const what = x.pct >= 100 ? 'full refund' : x.pct <= 0 ? 'none' : `${x.pct}%`;
      const prev = ts[i - 1];
      return `${what} ${x.hours === 0 ? 'after' : prev ? `${x.hours}–${prev.hours} h` : `${x.hours} h+`}`;
    })
    .join(', ');
}

export function RulesTab({ ed }: { ed: Ed }) {
  const { t, set } = ed;
  const { base } = useAcct();
  const { go } = useRoute();
  const st = useSettings();
  const s = st.data?.settings;
  const br = t.bookingRules;
  const rb = (p: Partial<Tour['bookingRules']>) => set({ bookingRules: { ...br, ...p } });
  const waiver = s?.policies.waivers.find((w) => w.id === t.policies.waiver);
  const link = (to: string, label: string) => (
    <a
      href={to}
      style={{ textDecoration: 'underline' }}
      onClick={(e) => {
        e.preventDefault();
        go(to);
      }}
    >
      {label}
    </a>
  );
  return (
    <div className="grid g2">
      <Card title="Booking window">
        <div className="fgrid">
          <Field label="Book up to">
            <select className="sel" value={br.horizonDays} onChange={(e) => rb({ horizonDays: Number(e.target.value) })}>
              {[...new Set([90, 180, 365, 730, br.horizonDays])].sort((x, y) => x - y).map((d) => (
                <option key={d} value={d}>
                  {d === 730 ? '2 years' : `${d} days`} ahead
                </option>
              ))}
            </select>
          </Field>
          <Field label="Stop selling">
            <select className="sel" value={br.cutoffMinutes} onChange={(e) => rb({ cutoffMinutes: Number(e.target.value) })}>
              {[...new Set([0, 60, 120, 720, 1440, br.cutoffMinutes])].sort((x, y) => x - y).map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? 'At departure' : m < 60 ? `${m} minutes before` : `${m / 60} hour${m === 60 ? '' : 's'} before`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Minimum per booking">
            <input className="in" type="number" min={1} value={br.minGuests} onChange={(e) => rb({ minGuests: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
          <Field label="Maximum per booking" hint="Larger groups go to a request form">
            <input className="in" type="number" min={1} value={br.maxGuests} onChange={(e) => rb({ maxGuests: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
        </div>
        <ToggleRow title="Waitlist when sold out" sub="Guests get a text if seats open up" on={br.waitlist} onChange={(v) => rb({ waitlist: v })} />
        <ToggleRow title="Hold seats during checkout" sub={`${s?.checkout.holdMinutes ?? 15} minutes, released if unpaid`} on={br.hold} onChange={(v) => rb({ hold: v })} />
      </Card>
      <Card title="Minimum to run">
        <ToggleRow title="Cancel if too few guests" sub="Departures under the minimum are flagged on the manifest" on={br.minRun.on} onChange={(v) => rb({ minRun: { ...br.minRun, on: v } })} />
        <div className="fgrid" style={{ marginTop: 10 }}>
          <Field label="At least" hint="guests">
            <input className="in" type="number" min={1} value={br.minRun.guests} onChange={(e) => rb({ minRun: { ...br.minRun, guests: Math.max(1, Number(e.target.value) || 1) } })} />
          </Field>
          <Field label="Decide">
            <select className="sel" value={br.minRun.hours} onChange={(e) => rb({ minRun: { ...br.minRun, hours: Number(e.target.value) } })}>
              {[12, 24, 48].map((h) => (
                <option key={h} value={h}>
                  {h} hours before
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p className="notice" style={{ marginTop: 8 }}>Guests are offered another date or a full refund.</p>
      </Card>
      <Card title="Cancellation and changes">
        <Field label="Refund rules" hint="The wording guests see is on the Disclaimers & policies tab">
          <select className="sel" value={t.policies.cancelPolicy === s?.policies.defaultCancel ? '' : t.policies.cancelPolicy} onChange={(e) => set({ policies: { ...t.policies, cancelPolicy: e.target.value } })}>
            {(s?.policies.cancel ?? []).map((p) => (
              <option key={p.id} value={p.id === s?.policies.defaultCancel ? '' : p.id}>
                {p.name}: {tierText(p.tiers)}
              </option>
            ))}
            {!s && <option value="">Account default</option>}
          </select>
        </Field>
        <ToggleRow title="Weather guarantee" sub="Full refund or free reschedule when you cancel for weather" on={br.weatherGuarantee} onChange={(v) => rb({ weatherGuarantee: v })} />
        <ToggleRow title="Let guests reschedule online" sub="Free up to 24 h before, from the confirmation email" on={br.freeChanges > 0} onChange={(v) => rb({ freeChanges: v ? 1 : 0 })} />
      </Card>
      <Card title="Waivers and restrictions">
        <ToggleRow title="Require a signed waiver" sub="Each adult signs online before check-in; minors are signed by a guardian" on={!!t.policies.waiver} onChange={(v) => set({ policies: { ...t.policies, waiver: v ? (s?.policies.waivers[0]?.id ?? 'ocean') : '' } })} />
        <div className="fgrid" style={{ marginTop: 10 }}>
          <Field label="Minimum age">
            <input className="in" type="number" min={0} value={br.minAge} onChange={(e) => rb({ minAge: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
          <Field label="Children under 13">
            <select className="sel" value={br.children} onChange={(e) => rb({ children: e.target.value as 'adult' | 'none' })}>
              <option value="adult">Must be with an adult</option>
              <option value="none">Not allowed</option>
            </select>
          </Field>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
          {t.policies.waiver && waiver ? (
            <>
              Waiver document: “{waiver.name}, v{waiver.version}” ·{' '}
            </>
          ) : null}
          {link(`${base}/settings/policies`, 'manage waivers')} · Checkout questions are on their{' '}
          <a
            href="#questions"
            style={{ textDecoration: 'underline' }}
            onClick={(e) => {
              e.preventDefault();
              ed.goTab('questions');
            }}
          >
            own tab
          </a>
        </p>
      </Card>
    </div>
  );
}

/* ================= Disclaimers & policies ================= */

type PolicyKey = 'disclaimer' | 'cancel' | 'privacy';
const SHOW: Record<PolicyKey, [string, string, boolean][]> = {
  disclaimer: [
    ['page', 'On the tour page', true],
    ['checkout', 'At checkout, guest must tick to agree', true],
    ['email', 'In the confirmation email', false],
    ['ticket', 'On the printed ticket', false]
  ],
  cancel: [
    ['page', 'On the tour page', true],
    ['checkout', 'At checkout, next to the price', true],
    ['email', 'In the confirmation email', true],
    ['voucher', 'On reseller vouchers', true]
  ],
  privacy: [
    ['checkout', 'Linked at checkout', true],
    ['footer', 'In the confirmation email footer', true],
    ['page', 'On the tour page', false],
    ['consent', 'Ask marketing consent separately', true]
  ]
};

export function PoliciesTab({ ed }: { ed: Ed }) {
  const { t, set } = ed;
  const toast = useToast();
  const st = useSettings();
  const s = st.data?.settings;
  const acctText: Record<PolicyKey, { title: string; html: string } | undefined> = { disclaimer: s?.policies.disclaimer, cancel: s?.policies.cancelText, privacy: s?.policies.privacy };
  const block = (k: PolicyKey, label: string, desc: string) => {
    const p = t.policies[k];
    const def = acctText[k];
    const upd = (x: Partial<typeof p>) => set({ policies: { ...t.policies, [k]: { ...p, ...x } } });
    return (
      <section className="card" key={k}>
        <div className="card-h">
          <h2>{label}</h2>
          {p.useDefault ? <span className="pill t-mute plain">Account default</span> : <span className="pill t-info plain">Custom for this tour</span>}
        </div>
        <div className="card-b stack">
          <p className="muted" style={{ fontSize: 13.5 }}>{desc}</p>
          <ToggleRow
            title="Use the account default"
            sub="Set in Settings → Policies & waivers"
            on={p.useDefault}
            onChange={(v) => {
              upd(v ? { useDefault: true } : { useDefault: false, title: p.title || def?.title || label, html: p.html || def?.html || '' });
              toast(v ? 'Using the account default' : 'Write this tour’s own version below');
            }}
          />
          <Field label="Title">
            <input className="in" value={p.useDefault ? (def?.title ?? label) : p.title} disabled={p.useDefault} onChange={(e) => upd({ title: e.target.value })} />
          </Field>
          <div className="field">
            <label>Content</label>
            {p.useDefault ? (
              <>
                <div className="rte" style={{ opacity: 0.75 }}>
                  <div className="rte-body" dangerouslySetInnerHTML={{ __html: def?.html || '<p class="muted">No account default written yet.</p>' }} />
                </div>
                <span className="hint">Turn off “Use the account default” to write a version for this tour.</span>
              </>
            ) : (
              <RichText value={p.html} onChange={(v) => upd({ html: v })} minHeight={120} label={label} />
            )}
          </div>
          <div className="field">
            <label>Show it</label>
            <div className="grid g2" style={{ gap: 8 }}>
              {SHOW[k].map(([id, l, d]) => (
                <Check key={id} label={l} on={t.policies.show[`${k}.${id}`] ?? d} onChange={(v) => set({ policies: { ...t.policies, show: { ...t.policies.show, [`${k}.${id}`]: v } } })} />
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  };
  return (
    <div className="stack">
      {block('disclaimer', 'Disclaimer', 'Risks guests should know about. Shown on the tour page and at checkout.')}
      {block('cancel', 'Cancellation policy', 'In plain words, matching the refund rules on the Booking rules tab.')}
      {block('privacy', 'Privacy policy', 'How you use guests’ details for this tour. Links to your full privacy policy page.')}
      <Btn icon="plus" onClick={() => toast('Extra policies (like alcohol or drone use) are planned. For now, add them to the disclaimer.')}>Add another policy</Btn>
    </div>
  );
}

/* ================= Pages & SEO ================= */

export function ChannelsTab({ ed }: { ed: Ed }) {
  const { t, set, sites } = ed;
  const { a, can, acct } = useAcct();
  const toast = useToast();
  const site = sites[0];
  const full = useLoad((s) => (can('websites') ? get<Site[]>(a('/sites'), s) : Promise.resolve([] as Site[])), []);
  const redirects = useLoad((s) => (site && can('websites') ? get<Redirect[]>(a(`/sites/${site.id}/redirects`), s) : Promise.resolve([] as Redirect[])), [site?.id, ed.saved.slug]);
  const mine = (redirects.data ?? []).filter((r) => r.to === `/tours/${ed.saved.slug}`);
  const title = t.seo.title || `${t.name} | ${acct.account.name}`;
  const desc = t.seo.description || t.summary;
  const seo = (p: Partial<Tour['seo']>) => set({ seo: { ...t.seo, ...p } });
  const onSite = (s: Site) => s.tours === 'all' || s.tours.includes(t.id);
  const toggleSite = async (s: Site, v: boolean) => {
    const ids = s.tours === 'all' ? ed.tours.filter((x) => x.status === 'active').map((x) => x.id) : s.tours;
    const tours = v ? [...new Set([...ids, t.id])] : ids.filter((x) => x !== t.id);
    try {
      const next = await api<Site>('PATCH', a(`/sites/${s.id}`), { tours });
      full.set((list) => list.map((x) => (x.id === s.id ? next : x)));
      toast(v ? `Shown on ${s.name} after the next publish` : `Hidden from ${s.name} after the next publish`);
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  // The real components script (services/api/src/embed/v1.js); it only loads on sites allowed in Websites → Embeds (#19).
  const embed = `<script src="${API_URL}/v1/embed.js" data-account="${acct.account.handle}" async></script>\n<makana-book tour="${t.slug}"></makana-book>`;
  return (
    <div className="grid g-main-wide">
      <div className="stack">
        <Card title="Page address">
          <Field label="URL slug" hint="Changing it adds a permanent 301 redirect from the old address, so links and search rankings keep working.">
            <div className="affix">
              <span>{site?.domain ?? 'your-site'}/tours/</span>
              <input className="in" value={t.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-') })} />
            </div>
          </Field>
          {mine.length > 0 && (
            <div className="row tight" style={{ marginTop: 10 }}>
              <span className="muted" style={{ fontSize: 13 }}>Redirects:</span>
              {mine.map((r) => (
                <span key={r.id} className="row tight">
                  <span className="kbd-chip">{r.from}</span>
                  <Icon n="chevr" cls="sm" />
                  <span className="kbd-chip">{r.to}</span>
                </span>
              ))}
            </div>
          )}
        </Card>
        <section className="card">
          <div className="card-h">
            <h2>Search and social</h2>
            <Btn size="sm" icon="sparkle" cls="ai-btn" onClick={() => seo({ title: `${t.name} | ${acct.account.name}`.slice(0, 60), description: (t.summary || t.subtitle).slice(0, 155) })}>Suggest with AI</Btn>
          </div>
          <div className="card-b stack">
            <Field label="Page title" hint={`${title.length} of 60 characters`}>
              <input className="in" value={t.seo.title} placeholder={title} onChange={(e) => seo({ title: e.target.value })} />
            </Field>
            <Field label="Meta description" hint={`${desc.length} of 155 characters`}>
              <textarea className="ta" style={{ minHeight: 70 }} value={t.seo.description} placeholder={t.summary} onChange={(e) => seo({ description: e.target.value })} />
            </Field>
            <div className="serp">
              <div className="u">
                {site?.domain ?? 'your-site'} › tours › {t.slug}
              </div>
              <div className="t2">{title}</div>
              <div className="d">{desc}</div>
            </div>
            <ToggleRow title="Structured data" sub="Adds Product, Event and FAQ markup so price, dates and questions can show in search results" on={t.structured} onChange={(v) => set({ structured: v })} />
          </div>
        </section>
      </div>
      <div className="stack">
        <Card title="Show on websites">
          {(full.data?.length ? full.data : []).map((s) => (
            <div className="toggle-row" key={s.id}>
              <div className="tx">
                <b>{s.domains.find((d) => !d.managed)?.host ?? s.domains.find((d) => d.primary)?.host ?? s.name}</b>
                <span>{s.status === 'live' ? 'Tour page + category pages' : 'Site not live yet'}</span>
              </div>
              <input type="checkbox" role="switch" className="sw" checked={onSite(s)} disabled={!can('websites', 'full')} aria-label={s.name} onChange={(e) => toggleSite(s, e.target.checked)} />
            </div>
          ))}
          {!full.data?.length && sites.map((s) => <Dl key={s.id} items={[[s.name, s.domain]]} />)}
        </Card>
        <Card title="Booking button for other sites">
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 10 }}>Paste on any site, like a hotel’s or a WordPress blog. Opens the calendar in place.</p>
          <div className="code">
            <button className="copy" type="button" onClick={() => copyText(embed, toast, 'Embed code copied')}>
              Copy
            </button>
            &lt;<span className="k">script</span> src=<span className="s">"{API_URL}/v1/embed.js"</span> data-account=<span className="s">"{acct.account.handle}"</span> async&gt;&lt;/<span className="k">script</span>&gt;
            {'\n'}&lt;<span className="k">makana-book</span> tour=<span className="s">"{t.slug}"</span>&gt;&lt;/<span className="k">makana-book</span>&gt;
          </div>
        </Card>
      </div>
    </div>
  );
}

/* ================= Resale ================= */

type PartnerRow = Partner & { sales30: number; tourSales30?: number; stripe?: boolean };

export function ResaleTab({ ed }: { ed: Ed }) {
  const { t, set, cats } = ed;
  const { a, base } = useAcct();
  const { go } = useRoute();
  const partners = useLoad((s) => get<PartnerRow[]>(a(`/partners?tourId=${t.id}`), s), [t.id]);
  const rs = t.resale;
  const upd = (p: Partial<Tour['resale']>) => set({ resale: { ...rs, ...p } });
  const adult = t.tickets.find((k) => k.id === 'adult')?.price ?? t.priceFrom;
  const child = t.tickets.find((k) => k.id === 'child')?.price;
  if (t.source === 'resale') {
    const sup = partners.data?.find((p) => p.kind === 'supplier' && p.name === rs.supplier);
    const net = Math.round(adult * (1 - rs.earn / 100));
    const cat = cats.find((c) => c.id === t.categoryIds[0]);
    return (
      <div className="grid g-main-wide">
        <div className="stack">
          <Card title="Supplier">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <span className="ico-tile t-info">
                <Icon n="building" />
              </span>
              <div className="grow">
                <b style={{ fontWeight: 600 }}>{rs.supplier}</b>
                <div className="muted" style={{ fontSize: 13 }}>
                  {sup ? `On Makana since ${new Date(sup.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} · ` : ''}runs from {t.location.name}
                </div>
              </div>
              <Pill tone={sup?.status === 'active' ? 'ok' : 'warn'}>{sup?.status === 'active' ? 'Live sync' : (sup?.status ?? 'Not connected')}</Pill>
            </div>
            <div style={{ marginTop: 14 }}>
              <Dl
                items={[
                  ['Retail price', `${money(adult)} adult${child != null ? ` · ${money(child)} child` : ''}`],
                  ['Your commission', `${rs.earn}% · you keep ${money(adult - net, true)} per adult`],
                  ['Paid to supplier', `${money(net, true)} per adult, ${sup?.stripe ? 'by Stripe transfer when the guest pays' : 'settled with them directly'}`],
                  ['Cancellation', 'Supplier’s policy, shown at checkout'],
                  ['Confirmation', t.bookingRules.instant ? 'Instant' : 'On request']
                ]}
              />
            </div>
          </Card>
          <Card title="Your listing">
            <ToggleRow title="Use the supplier’s content" sub="Photos and description update when they change theirs" on={rs.useSupplierContent} onChange={(v) => upd({ useSupplierContent: v })} />
            <ToggleRow title={`Show on ${ed.sites[0]?.domain ?? 'your websites'}`} sub={cat ? `Listed under ${cat.name}` : 'Pick a category on the Content tab'} on={t.status === 'active'} disabled onChange={() => {}} />
            <ToggleRow title="Sell at point of sale" on={rs.pos} onChange={(v) => upd({ pos: v })} />
          </Card>
        </div>
        <Callout tone="info" icon="share">
          {sup?.stripe ? (
            <>
              <b>How resale works.</b> The guest pays you. Makana’s Stripe Connect transfer sends {rs.supplier} their net amount automatically when the booking is paid, and reverses it if the booking is refunded.
            </>
          ) : (
            <>
              <b>How resale works.</b> The guest pays you. You owe {rs.supplier} their net amount for each confirmed booking, and a refund cancels it. {rs.supplier} isn’t taking payments on Makana yet, so settle with them directly.
            </>
          )}
        </Callout>
      </div>
    );
  }
  const resellers = (partners.data ?? []).filter((p) => p.kind === 'reseller');
  return (
    <div className="grid g-main-wide">
      <div className="stack">
        <Card title="Offer to resellers">
          <ToggleRow title="List this tour on the Makana network" sub="Approved resellers can sell it with live availability" on={rs.offered} onChange={(v) => upd({ offered: v })} />
          <div className="fgrid" style={{ marginTop: 10 }}>
            <Field label="Default commission">
              <div className="affix">
                <input className="in" type="number" min={0} max={80} value={rs.commission} onChange={(e) => upd({ commission: Math.min(80, Math.max(0, Number(e.target.value) || 0)) })} />
                <span className="after">%</span>
              </div>
            </Field>
            <Field label="Minimum advertised price">
              <select className="sel" value={rs.pricing} onChange={(e) => upd({ pricing: e.target.value as Tour['resale']['pricing'] })}>
                <option value="retail">Must sell at retail</option>
                <option value="below10">Up to 10% below retail</option>
                <option value="reseller">Reseller sets price</option>
              </select>
            </Field>
          </div>
        </Card>
        <section className="card">
          <div className="card-h">
            <h2>Resellers selling this tour</h2>
            <Btn size="sm" icon="userplus" onClick={() => go(`${base}/partners?invite=reseller`)}>Invite reseller</Btn>
          </div>
          <div className="card-b flush">
            <Table
              id="tour-resellers"
              rows={resellers}
              empty={<p className="muted" style={{ padding: 16 }}>{partners.data ? 'No resellers yet.' : 'Loading…'}</p>}
              cols={[
                { l: 'Reseller', s: (r) => r.name, f: (r) => <><b>{r.name}</b><span className="sub">{r.detail}</span></> },
                { l: 'Commission', r: true, s: (r) => r.commission, f: (r) => `${r.commission}%` },
                { l: 'Sales, 30 d', r: true, s: (r) => r.tourSales30 ?? 0, f: (r) => money(Math.round((r.tourSales30 ?? 0) / 100) * 100) },
                { l: 'Allowed', r: true, ns: true, f: (r) => <Switch on={!rs.blocked.includes(r.id) && r.status === 'active'} label={r.name} onChange={(v) => upd({ blocked: v ? rs.blocked.filter((x) => x !== r.id) : [...rs.blocked, r.id] })} /> }
              ]}
            />
          </div>
        </section>
      </div>
      <Card title="Allotments">
        <p className="muted" style={{ fontSize: 13.5 }}>Optionally cap how many seats each reseller can sell per departure, so your own channels always keep inventory.</p>
        <div className="fgrid" style={{ marginTop: 12 }}>
          {resellers
            .filter((r) => r.status === 'active')
            .map((r) => (
              <Field key={r.id} label={r.name} hint="seats per departure">
                <input
                  className="in"
                  type="number"
                  min={0}
                  value={rs.allotments[r.id] ?? ''}
                  placeholder="No cap"
                  onChange={(e) => {
                    const next = { ...rs.allotments };
                    if (e.target.value === '') delete next[r.id];
                    else next[r.id] = Math.max(0, Number(e.target.value) || 0);
                    upd({ allotments: next });
                  }}
                />
              </Field>
            ))}
        </div>
      </Card>
    </div>
  );
}

/* ================= header dialogs ================= */

export function PreviewModal({ ed, onClose }: { ed: Ed; onClose: () => void }) {
  const { t, sites } = ed;
  const toast = useToast();
  const st = useSettings();
  const [v, setV] = useState<'d' | 'm'>('d');
  const cancelText = t.policies.cancel.useDefault ? st.data?.settings.policies.cancelText : t.policies.cancel;
  const site = sites[0];
  return (
    <Modal
      wide
      title={`Preview · ${t.name}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Close</Btn>
          <Btn icon="out" onClick={() => (site && t.status === 'active' ? open(`https://${site.domain}/tours/${t.slug}`, '_blank', 'noopener') : toast('Publish the tour to see it on your website'))}>Open in new tab</Btn>
        </>
      }
    >
      <div className="row tight" style={{ justifyContent: 'center' }}>
        <Seg
          value={v}
          onChange={setV}
          options={[
            ['d', <span key="d" className="row tight"><Icon n="desktop" cls="sm" />Desktop</span>],
            ['m', <span key="m" className="row tight"><Icon n="mobile" cls="sm" />Phone</span>]
          ]}
        />
      </div>
      <div style={{ border: '1px solid var(--line)', borderRadius: 12, overflow: 'hidden', background: '#fff', color: '#18181b', margin: '0 auto', width: '100%', maxWidth: v === 'm' ? 390 : '100%', transition: 'max-width .2s' }}>
        <div className="thumb" style={{ width: '100%', aspectRatio: '3 / 1', borderRadius: 0 }}>
          <Scene src={cover(t)} />
        </div>
        <div style={{ padding: 18, display: 'grid', gap: 12 }}>
          <div>
            <b style={{ font: '800 24px/1.15 var(--display)' }}>{t.name}</b>
            <p style={{ color: '#52525b', marginTop: 4 }}>{t.subtitle}</p>
          </div>
          <div className="row tight">
            <span className="tag">
              <Icon n="clock" cls="sm" />
              {dur(t.durationMinutes)}
            </span>
            <span className="tag">
              <Icon n="pin" cls="sm" />
              {t.location.name}
            </span>
            <span className="tag">From {money(t.priceFrom)}</span>
          </div>
          {t.knowBefore.length > 0 && (
            <div style={{ background: '#f4f4f5', borderRadius: 10, padding: 12 }}>
              <b>Know before you book</b>
              <ul style={{ margin: '6px 0 0 18px', display: 'grid', gap: 3, fontSize: 13.5 }}>
                {t.knowBefore.map((k, i) => (
                  <li key={i}>{k}</li>
                ))}
              </ul>
            </div>
          )}
          {t.special && (
            <div style={{ borderLeft: '3px solid #f59e0b', padding: '6px 10px', fontSize: 13.5 }}>
              <b>Special notes.</b> {t.special}
            </div>
          )}
          {t.offerPickup && t.pickups.length > 0 && (
            <div>
              <b>Pickup locations</b>
              <div style={{ fontSize: 13.5, color: '#52525b', marginTop: 4 }}>{t.pickups.map((p) => p.name).join(' · ')}</div>
            </div>
          )}
          {t.faq.length > 0 && (
            <div>
              <b>FAQ</b>
              {t.faq.map((f, i) => (
                <details key={i} style={{ borderBottom: '1px solid #e4e4e7', padding: '8px 0' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{f.q}</summary>
                  <p style={{ color: '#52525b', marginTop: 4 }}>{f.a}</p>
                </details>
              ))}
            </div>
          )}
          {cancelText?.html && (
            <div style={{ fontSize: 12.5, color: '#71717a' }}>
              <b>{cancelText.title || 'Cancellation policy'}.</b> {cancelText.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}
            </div>
          )}
          <button className="btn primary lg" type="button" style={{ justifySelf: 'start' }}>
            Check availability
          </button>
        </div>
      </div>
    </Modal>
  );
}

const DUP_PARTS: [string, string, boolean, (keyof Tour)[]][] = [
  ['content', 'Content and photos', true, ['subtitle', 'summary', 'description', 'highlights', 'knowBefore', 'included', 'excluded', 'bring', 'faq', 'images', 'location', 'special', 'offerPickup', 'pickups', 'custom', 'languages', 'durationMinutes', 'categoryIds']],
  ['tickets', 'Ticket types and prices', true, ['tickets', 'priceFrom', 'priceUnit', 'groupSize', 'capacity']],
  ['rules', 'Price rules', true, ['rules']],
  ['addons', 'Add-ons', true, ['addons']],
  ['questions', 'Checkout questions', true, ['questions']],
  ['policies', 'Disclaimers & policies', true, ['policies', 'bookingRules']],
  ['schedules', 'Schedules (as drafts)', false, ['schedules', 'closures', 'resource', 'times']],
  ['resale', 'Reseller settings', false, ['resale']]
];
export function DuplicateModal({ ed, onClose }: { ed: Ed; onClose: () => void }) {
  const { t } = ed;
  const { a, base } = useAcct();
  const { go } = useRoute();
  const [name, setName] = useState(`${t.name} (copy)`);
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(DUP_PARTS.map(([k, , d]) => [k, d])));
  const { busy, run } = useBusy();
  const dup = () =>
    run(async () => {
      const body: Record<string, unknown> = { name: name.trim() || `${t.name} (copy)`, status: 'draft', source: t.source };
      for (const [k, , , keys] of DUP_PARTS) if (on[k]) for (const key of keys) body[key] = t[key];
      const x = await api<Tour>('POST', a('/tours'), body);
      onClose();
      go(`${base}/tours/${x.id}?tab=content`);
      ed.reload();
    }, `Draft created · “${name.trim() || `${t.name} (copy)`}”`);
  return (
    <Modal
      title="Duplicate tour"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="copy" busy={busy} onClick={dup}>Duplicate</Btn>
        </>
      }
    >
      <Field label="New tour name">
        <input className="in" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="field">
        <label>Copy</label>
        <div className="grid g2" style={{ gap: 8 }}>
          {DUP_PARTS.map(([k, l]) => (
            <Check key={k} label={l} on={!!on[k]} onChange={(v) => setOn({ ...on, [k]: v })} />
          ))}
        </div>
      </div>
      <Callout tone="info">
        The copy starts as a <b>draft</b>, so nothing goes on sale until you publish it.
      </Callout>
    </Modal>
  );
}

export function PublishModal({ ed, pending, onClose }: { ed: Ed; pending: (keyof Tour)[]; onClose: () => void }) {
  const { t, cats, sites, save } = ed;
  const { a } = useAcct();
  const toast = useToast();
  const { busy, run } = useBusy();
  const r = readiness(t, cats);
  const cat = cats.find((c) => c.id === t.categoryIds[0]);
  const hiddenCat = cat && cat.status === 'hidden';
  const blocking = r.checks.filter((c) => !c.ok && c.key !== 'category' && c.key !== 'photos');
  const steps: [string, ReactNode, boolean][] = [
    ['Content', r.checks[0]!.detail, r.checks[0]!.ok],
    ['Photos', r.checks[1]!.detail, r.checks[1]!.ok],
    ['Availability', r.checks[2]!.detail, r.checks[2]!.ok],
    ['Pricing', r.checks[3]!.detail, r.checks[3]!.ok],
    ['Checkout questions', t.questions.length ? t.questions.slice(0, 3).map((q) => q.label).join(', ') : 'None', true],
    ['Booking rules', `${t.policies.waiver ? 'Waiver required · ' : ''}book up to ${t.bookingRules.horizonDays} days ahead`, true],
    ['Pages', `${sites[0]?.domain ?? 'your site'}/tours/${t.slug}${cat ? ` + “${cat.name}” category page` : ''}`, r.checks[5]!.ok]
  ];
  const go = () =>
    run(async () => {
      if (hiddenCat) await api('PATCH', a(`/categories/${cat.id}`), { status: 'published' });
      const p = Object.fromEntries(pending.map((k) => [k, t[k]])) as Partial<Tour>;
      const x = await save({ ...p, status: 'active' });
      if (!x) return;
      toast(`Published · pages build on ${sites.length} website${sites.length === 1 ? '' : 's'} at the next publish`);
      onClose();
    });
  return (
    <Modal
      title={`Publish ${t.name}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Not yet</Btn>
          <Btn kind="primary" busy={busy} disabled={blocking.length > 0} onClick={go}>Publish now</Btn>
        </>
      }
    >
      <div className="steps">
        {steps.map(([l, d, ok]) => (
          <div key={l} className={`step ${ok ? 'done' : 'doing'}`}>
            <span className="b">{ok ? <Icon n="check" cls="sm" /> : '!'}</span>
            <span className="x">
              <b>{l}</b>
              <span>{d}</span>
            </span>
          </div>
        ))}
      </div>
      {blocking.length > 0 && (
        <Callout tone="warn" icon="alert">
          Finish {blocking.map((c) => c.label.toLowerCase()).join(' and ')} first.
        </Callout>
      )}
      {hiddenCat && (
        <Callout tone="info">
          The <b>{cat.name}</b> category is hidden. Publishing will also show it in your site navigation.
        </Callout>
      )}
    </Modal>
  );
}
