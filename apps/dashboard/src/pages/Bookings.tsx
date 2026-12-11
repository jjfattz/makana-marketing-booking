/** Bookings: daily manifests, every booking, and the booking page. Ports of the mockup's bookings and booking views. */
import { useEffect, useMemo, useState } from 'react';
import { CHANNELS, addDays, channelLabel, channelSource, fmtDay, time12 } from '@makana/core/calc';
import type { Booking, Customer, Order, Question, Tour } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Avatar, Btn, Card, Empty, ErrorBox, Icon, Link, Loading, Modal, PageHead, Pill, PopMenu, Seg, Thumb, useAction, useLoad, useRoute, useToast, type MenuEntry } from '../ui.tsx';
import { orderPill, useAcct, useShared } from '../shared.tsx';
import { Check, DepRow, Dl, Live, Qr, Sel, Table, Two, copyText, num, rel, stampIn, usd, usd2, useNowMinutes, useQuery, useTick, type Departure } from '../kit.tsx';
import { CancelModal, GuestsModal, RescheduleModal, ResendModal, TicketsModal, bookingPill, useTicketPrefix, type BookingView } from './BookingDialogs.tsx';
import { ChannelCell, ChannelSelect } from './Orders.tsx';
import { fmtK, todayIn } from './tourKit.tsx';

type ManifestRow = BookingView & { in: number };
const longDay = (k: string) => fmtK(k, { weekday: 'long', month: 'long', day: 'numeric' });

export function Bookings() {
  const [qp] = useQuery();
  return qp.get('view') === 'all' ? <AllBookings /> : <Manifests />;
}

function ViewSeg({ v }: { v: 'manifest' | 'all' }) {
  const [, setQp] = useQuery();
  return (
    <Seg
      value={v}
      onChange={(x) => setQp(x === 'all' ? { view: 'all', day: null, date: null, dep: null } : { view: null, q: null })}
      options={[
        [
          'manifest',
          <span key="m" className="row tight" style={{ flexWrap: 'nowrap' }}>
            <Icon n="list" cls="sm" />
            Manifests
          </span>
        ],
        [
          'all',
          <span key="a" className="row tight" style={{ flexWrap: 'nowrap' }}>
            <Icon n="grid" cls="sm" />
            All bookings
          </span>
        ]
      ]}
    />
  );
}

/* ---------- manifests by day ---------- */

function Manifests() {
  const { a, tz } = useAcct();
  const { message } = useShared();
  const [qp, setQp] = useQuery();
  const today = todayIn(tz);
  // ?date= from links (Overview, booking page) wins over the strip offset.
  const date = qp.get('date') ?? addDays(today, Number(qp.get('day') ?? 0));
  const openKey = qp.get('dep');
  const nowMin = useNowMinutes(tz);
  const [print, setPrint] = useState(false);
  const stripFrom = addDays(today, -1);
  const strip = useLoad((s) => get<{ departures: Departure[] }>(`${a('/departures')}?date=${stripFrom}&to=${addDays(today, 8)}`, s), [stripFrom]);
  const day = useLoad((s) => get<{ departures: Departure[] }>(`${a('/departures')}?date=${date}`, s), [date]);
  useTick(() => {
    if (date === today) {
      day.reload();
      strip.reload();
    }
  }, 20_000);
  const deps = day.data?.departures ?? [];
  const guests = deps.reduce((s, d) => s + d.guests, 0);
  const perDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of strip.data?.departures ?? []) m.set(d.date, (m.get(d.date) ?? 0) + d.guests);
    return m;
  }, [strip.data]);
  const pick = (k: string) => {
    const off = Math.round((Date.parse(k) - Date.parse(today)) / 864e5);
    setQp({ day: off ? String(off) : null, date: null, dep: null });
  };
  return (
    <>
      <Crumbs items={[[null, 'Bookings']]} />
      <PageHead title="Bookings" sub={day.data ? `${longDay(date)}: ${num(guests)} guests on ${deps.length} departure${deps.length === 1 ? '' : 's'}. Check guests in from here or from a phone on the dock.` : longDay(date)}>
        <ViewSeg v="manifest" />
        <Btn icon="printer" disabled={!deps.length} onClick={() => setPrint(true)}>
          Print manifests
        </Btn>
      </PageHead>
      <div className="datestrip" style={{ marginBottom: 16 }}>
        {Array.from({ length: 10 }, (_, i) => {
          const k = addDays(today, i - 1);
          return (
            <button key={k} type="button" className={k === date ? 'on' : ''} onClick={() => pick(k)}>
              <small>{i === 1 ? 'Today' : fmtK(k, { weekday: 'short' })}</small>
              <b>{Number(k.slice(8))}</b>
              <i>{strip.data ? `${num(perDay.get(k) ?? 0)} guests` : '…'}</i>
            </button>
          );
        })}
      </div>
      <section className="card">
        <div className="card-h" style={{ paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
          <h2>Departures</h2>
          {date === today && <Live />}
          <Btn size="sm" icon="sms" disabled={!guests} onClick={() => message({ date, label: `Everyone booked on ${longDay(date)}`, count: guests })}>
            Message all guests
          </Btn>
        </div>
        {day.error ? (
          <div className="card-b">
            <ErrorBox error={day.error} retry={day.reload} />
          </div>
        ) : !day.data ? (
          <Loading />
        ) : deps.length ? (
          <div className="sched">
            {deps.map((d) => (
              <DepRow key={d.key} dep={d} today={today} nowMin={nowMin} expand open={openKey === d.key} onToggle={() => setQp({ dep: openKey === d.key ? null : d.key })}>
                <ManifestTable dep={d} onChange={day.reload} />
              </DepRow>
            ))}
          </div>
        ) : (
          <Empty icon="calendar" title="No departures">
            Nothing is scheduled on this day.
          </Empty>
        )}
      </section>
      {print && <PrintModal date={date} deps={deps} onClose={() => setPrint(false)} />}
    </>
  );
}

function ManifestTable({ dep, onChange }: { dep: Departure; onChange: () => void }) {
  const { a, base, can } = useAcct();
  const toast = useToast();
  const m = useLoad((s) => get<ManifestRow[]>(`${a('/manifest')}?tourId=${dep.tourId}&date=${dep.date}&time=${dep.time}`, s), [dep.key, dep.checkedIn, dep.booked]);
  const mayCheck = can('checkin', 'full');
  const toggle = async (r: ManifestRow, v: boolean) => {
    try {
      const next = await api<Booking>('POST', a(`/bookings/${r.id}/checkin`), { all: v });
      m.set((rows) => rows.map((x) => (x.id === r.id ? { ...x, ...next, in: v ? r.party : 0 } : x)));
      toast(v ? `${r.name} checked in` : 'Check-in undone');
      onChange();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  if (m.error) return <ErrorBox error={m.error} retry={m.reload} />;
  if (!m.data) return <Loading />;
  return (
    <div className="manifest">
      <Table<ManifestRow>
        id={`man-${dep.key}`}
        rows={m.data}
        href={(r) => `${base}/bookings/${r.id}`}
        empty={<p className="muted" style={{ padding: 14 }}>No bookings yet.</p>}
        cols={[
          { l: 'Guest', f: (r) => <Two a={r.name} b={r.phone} />, s: (r) => r.name },
          { l: 'Party', r: true, f: (r) => r.party, s: (r) => r.party },
          {
            l: 'Booking',
            f: (r) => (
              <>
                <Link to={`${base}/bookings/${r.id}`} cls="u-link">
                  #{r.id}
                </Link>
                <span className="sub">{channelSource(r)}</span>
              </>
            ),
            s: (r) => r.orderId
          },
          {
            l: 'Notes',
            f: (r) => (
              <span className="row tight">
                {r.display === 'pending' && <Pill tone="warn">Unpaid</Pill>}
                {[r.note, r.guestNote, r.pickup && `Pickup: ${r.pickup}`].filter(Boolean).map((n) => (
                  <span key={n} className="tag">
                    {n}
                  </span>
                ))}
              </span>
            )
          },
          {
            l: 'Check in',
            r: true,
            ns: true,
            f: (r) => <input type="checkbox" role="switch" className="sw" aria-label={`Check in ${r.name}`} checked={r.in > 0} disabled={!mayCheck || r.display === 'pending'} onChange={(e) => toggle(r, e.target.checked)} />
          }
        ]}
      />
    </div>
  );
}

const PRINT_PARTS: [string, string, boolean][] = [
  ['names', 'Guest names', true],
  ['phones', 'Phone numbers', true],
  ['answers', 'Checkout answers', true],
  ['notes', 'Notes and allergies', true],
  ['waiver', 'Waiver status', true],
  ['boxes', 'Check-in boxes', true],
  ['pickup', 'Pickup stops', true]
];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function PrintModal({ date, deps, onClose }: { date: string; deps: Departure[]; onClose: () => void }) {
  const { a, name } = useAcct();
  const [pick, setPick] = useState<Record<string, boolean>>(Object.fromEntries(deps.map((d) => [d.key, true])));
  const [inc, setInc] = useState<Record<string, boolean>>(Object.fromEntries(PRINT_PARTS.map(([k, , v]) => [k, v])));
  const [layout, setLayout] = useState<'page' | 'list' | 'captain'>('page');
  const run = useAction();
  const go = () =>
    run(async () => {
      const chosen = deps.filter((d) => pick[d.key]);
      const tours = new Map<string, Tour>();
      const sheets = await Promise.all(
        chosen.map(async (d) => {
          const rows = await get<ManifestRow[]>(`${a('/manifest')}?tourId=${d.tourId}&date=${d.date}&time=${d.time}`);
          if (!tours.has(d.tourId)) tours.set(d.tourId, await get<Tour>(a(`/tours/${d.tourId}`)));
          return { d, rows };
        })
      );
      const captain = layout === 'captain';
      const show = (k: string) => inc[k] && (!captain || k === 'names' || k === 'notes' || k === 'boxes');
      const sheet = ({ d, rows }: (typeof sheets)[number]) => {
        const qs = (tours.get(d.tourId)?.questions ?? []).filter((q) => q.manifest);
        const ans = (b: ManifestRow) =>
          qs
            .map((q) => {
              const v = q.per === 'booking' ? b.answers[q.id] : b.guests.map((g) => g.answers[q.id]).filter(Boolean).join(', ');
              return v ? `${esc(q.label.replace(/\?$/, ''))}: ${esc(v)}` : '';
            })
            .filter(Boolean)
            .join('<br>');
        const head = ['Guest', 'Party', 'Booking', show('pickup') ? 'Pickup' : '', show('answers') ? 'Answers' : '', show('notes') ? 'Notes' : '', show('waiver') ? 'Waivers' : '', show('boxes') ? 'In' : ''].filter(Boolean);
        const body = rows
          .map((b) => {
            const cells = [
              `<b>${show('names') ? esc(b.name) : '—'}</b>${show('phones') ? `<br><small>${esc(b.phone)}</small>` : ''}`,
              String(b.party),
              `#${b.id}`,
              show('pickup') ? esc(b.pickup || '—') : null,
              show('answers') ? ans(b) : null,
              show('notes') ? esc([b.note, b.guestNote].filter(Boolean).join(' · ')) : null,
              show('waiver') ? `${b.guests.filter((g) => g.waiver).length}/${b.guests.length || b.party}` : null,
              show('boxes') ? (b.in ? '☑' : '☐') : null
            ].filter((x) => x != null);
            return `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
          })
          .join('');
        return `<section${layout === 'page' ? ' style="break-after:page"' : ''}><h2>${time12(d.time)} · ${esc(d.tour.name)}</h2><p>${esc([d.resource, d.guide].filter(Boolean).join(' · '))} · ${d.guests} guests</p><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${head.length}">No bookings</td></tr>`}</tbody></table></section>`;
      };
      const html = `<!doctype html><title>Manifests ${date}</title><style>body{font:13px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:18px}h2{font-size:15px;margin:18px 0 2px}p{margin:0 0 8px;color:#555}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left;vertical-align:top}th{font-size:11px;text-transform:uppercase;color:#666}</style><h1>${esc(name)} · ${esc(longDay(date))}</h1>${sheets.map(sheet).join('')}`;
      const w = open('', '_blank');
      if (!w) throw new Error('Allow pop-ups for this site to print manifests');
      w.document.write(html);
      w.document.close();
      w.focus();
      w.print();
      onClose();
    });
  return (
    <Modal
      title="Print manifests"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="printer" disabled={!Object.values(pick).some(Boolean)} onClick={go}>
            Print
          </Btn>
        </>
      }
    >
      <p className="muted">{longDay(date)} · choose “Save as PDF” in the print dialog to download.</p>
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Departures
        </div>
        <div className="stack sm">
          {deps.map((d) => (
            <Check
              key={d.key}
              on={!!pick[d.key]}
              onChange={(v) => setPick({ ...pick, [d.key]: v })}
              label={
                <>
                  {time12(d.time)} · {d.tour.name} <span className="muted">({d.guests} guests)</span>
                </>
              }
            />
          ))}
        </div>
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Include
        </div>
        <div className="grid g2" style={{ gap: 8 }}>
          {PRINT_PARTS.map(([k, l]) => (
            <Check key={k} label={l} on={!!inc[k]} onChange={(v) => setInc({ ...inc, [k]: v })} />
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="pm-l">Layout</label>
        <Sel
          id="pm-l"
          value={layout}
          onChange={setLayout}
          options={[
            ['page', 'One page per departure'],
            ['list', 'Everything on one list'],
            ['captain', 'Captain’s copy (names and safety notes only)']
          ]}
        />
      </div>
    </Modal>
  );
}

/* ---------- every booking ---------- */

const PAGE = 50;
function AllBookings() {
  const { a, base, tz } = useAcct();
  const { exportData } = useShared();
  const [qp, setQp] = useQuery();
  const when = qp.get('when') ?? 'upcoming';
  const tour = qp.get('tour') ?? 'all';
  const ch = qp.get('channel') ?? 'all';
  const st = qp.get('status') ?? 'all';
  const [limit, setLimit] = useState(PAGE);
  const [q, setQ] = useState(qp.get('q') ?? '');
  const [dq, setDq] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 260);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (dq !== (qp.get('q') ?? '')) setQp({ q: dq || null });
    setLimit(PAGE);
  }, [dq, when, tour, ch, st]); // eslint-disable-line react-hooks/exhaustive-deps
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const d = useLoad(
    (s) => get<{ rows: BookingView[]; total: number; guests: number }>(`${a('/bookings')}?when=${when}&tourId=${tour}&channel=${ch}&status=${st}&q=${encodeURIComponent(dq)}&limit=${limit}`, s),
    [when, tour, ch, st, dq, limit]
  );
  const rows = d.data?.rows ?? [];
  return (
    <>
      <Crumbs items={[[null, 'Bookings']]} />
      <PageHead title="Bookings" sub="Every booking on every date. Sort by any column, or filter by tour, channel and status.">
        <ViewSeg v="all" />
        <Btn icon="download" onClick={() => exportData('bookings')}>
          Export
        </Btn>
      </PageHead>
      <section className="card">
        <div className="toolbar">
          <Seg
            value={when}
            onChange={(v) => setQp({ when: v === 'upcoming' ? null : v })}
            options={[
              ['upcoming', 'Upcoming'],
              ['today', 'Today'],
              ['past', 'Past'],
              ['all', 'All']
            ]}
          />
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" placeholder="Booking #, guest, tour or website" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="sel" aria-label="Tour" style={{ width: 'auto', height: 36 }} value={tour} onChange={(e) => setQp({ tour: e.target.value === 'all' ? null : e.target.value })}>
            <option value="all">All tours</option>
            {(tours.data ?? [])
              .filter((t) => t.status === 'active')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          <ChannelSelect value={ch} onChange={(v) => setQp({ channel: v === 'all' ? null : v })} />
          <select className="sel" aria-label="Status" style={{ width: 'auto', height: 36 }} value={st} onChange={(e) => setQp({ status: e.target.value === 'all' ? null : e.target.value })}>
            <option value="all">Any status</option>
            <option value="confirmed">Confirmed</option>
            <option value="checked-in">Checked in</option>
            <option value="completed">Completed</option>
            <option value="no-show">No-show</option>
            <option value="pending">Pending payment</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        {d.error && (
          <div className="card-b">
            <ErrorBox error={d.error} retry={d.reload} />
          </div>
        )}
        {!d.data && !d.error ? (
          <Loading />
        ) : (
          <Table<BookingView>
            id="all-bookings"
            rows={rows}
            sort={when === 'past' ? [3, 'desc'] : [3, 'asc']}
            href={(b) => `${base}/bookings/${b.id}`}
            empty={
              <Empty icon="calcheck" title="No bookings match">
                Try a different date range or filter.
              </Empty>
            }
            cols={[
              { l: 'Booking', f: (b) => <Two a={`#${b.id}`} b={`${b.party} guest${b.party > 1 ? 's' : ''}`} />, s: (b) => b.orderId.padStart(9, '0') + b.id, d: true },
              {
                l: 'Guest',
                f: (b) => (
                  <span className="who-cell">
                    <Avatar name={b.name} cls="sm" />
                    <span>
                      <b>{b.name}</b>
                    </span>
                  </span>
                ),
                s: (b) => b.name
              },
              { l: 'Tour', f: (b) => b.tourName, s: (b) => b.tourName },
              { l: 'Booking date', dt: true, f: (b) => <Two bold={false} a={<span className="nowrap">{fmtDay(b.date)}</span>} b={time12(b.time)} />, s: (b) => `${b.date} ${b.time}` },
              { l: 'Created', dt: true, f: (b) => <Two bold={false} a={<span className="nowrap">{stampIn(b.createdAt, tz)}</span>} b={rel(b.createdAt)} />, s: (b) => b.createdAt },
              { l: 'Channel', f: (b) => <ChannelCell o={b} />, s: (b) => channelLabel(b) },
              { l: 'Status', f: (b) => bookingPill(b.display), s: (b) => b.display }
            ]}
          />
        )}
        <div className="card-f">
          <span className="muted" style={{ fontSize: 13 }}>
            {d.data ? `Showing ${rows.length} of ${num(d.data.total)} bookings · ${num(d.data.guests)} guests` : ''}
          </span>
          <span className="spacer" />
          {d.data && d.data.total > rows.length && (
            <Btn size="sm" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, d.data.total - rows.length)} more
            </Btn>
          )}
        </div>
      </section>
    </>
  );
}

/* ---------- booking page ---------- */

interface BookingData {
  booking: BookingView;
  order: Order | null;
  customer: Customer | null;
  tour: Tour | null;
  departure: Departure | null;
  today: string;
}
type Dialog = null | 'reschedule' | 'guests' | 'tickets' | 'cancel' | 'resend';

export function BookingPage({ id }: { id: string }) {
  const { a, base, tz, can } = useAcct();
  const { go } = useRoute();
  const toast = useToast();
  const run = useAction();
  const { message, customer: openCustomer } = useShared();
  const prefix = useTicketPrefix();
  const d = useLoad((s) => get<BookingData>(a(`/bookings/${id}`), s), [id]);
  const [dlg, setDlg] = useState<Dialog>(null);
  const [note, setNote] = useState<string | null>(null);
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  if (!d.data) return <Loading />;
  const { booking: b, order: o, customer: c, tour: t, departure: dep, today } = d.data;
  const gs = b.guests.length ? b.guests : Array.from({ length: b.party }, (_, i) => ({ name: i ? '' : b.name, type: 'Guest', waiver: false, checkedIn: b.checkedIn, answers: {} as Record<string, string> }));
  const signed = gs.filter((g) => g.waiver).length;
  const inn = gs.filter((g) => g.checkedIn).length;
  const perGuest = (t?.questions ?? []).filter((q) => q.per === 'guest');
  const perBook = (t?.questions ?? []).filter((q) => q.per === 'booking');
  const canCheck = b.date === today && (b.display === 'confirmed' || b.display === 'checked-in') && can('checkin', 'full');
  const canEdit = can('bookings', 'full');
  const [hh, mm] = b.time.split(':').map(Number) as [number, number];
  const ciMin = hh * 60 + mm - (t?.bookingRules.checkinMinutes ?? 30);
  const checkinBy = time12(`${String(Math.floor(ciMin / 60)).padStart(2, '0')}:${String(ciMin % 60).padStart(2, '0')}`);
  const stop = b.pickup ? t?.pickups.find((p) => p.name === b.pickup) : null;
  const checkAll = (v: boolean) => run(() => api('POST', a(`/bookings/${b.id}/checkin`), { all: v }).then(d.reload), v ? `${b.party} guest${b.party > 1 ? 's' : ''} checked in` : 'Check-in undone');
  const checkGuest = (i: number, v: boolean) => run(() => api('POST', a(`/bookings/${b.id}/checkin`), { guests: gs.map((g, j) => (j === i ? v : g.checkedIn)) }).then(d.reload), v ? 'Guest checked in' : 'Check-in undone');
  const answerOf = (q: Question, v: string | undefined) => (v ? (q.type === 'weight' && q.unit ? `${v} ${q.unit}` : v) : '');
  const activity: [string, string, string][] = [
    ['plus', `Booked · ${channelLabel(b)}`, stampIn(b.createdAt, tz)],
    ...(o?.timeline ?? []).filter((e) => e.ic !== 'plus').map((e) => [e.ic, e.text + (e.by ? ` · ${e.by}` : ''), stampIn(e.at, tz)] as [string, string, string]),
    ['doc', `Waiver signed by ${signed} of ${gs.length} guests`, signed ? '' : 'Waiting'],
    ...(b.checkedInAt ? [['usercheck', `Checked in ${inn} of ${gs.length} guests`, stampIn(b.checkedInAt, tz)] as [string, string, string]] : [])
  ];
  const more: MenuEntry[] = [
    { label: 'Show tickets', icon: 'qr', onClick: () => setDlg('tickets') },
    ...(canEdit ? [{ label: 'Edit guests and answers', icon: 'users', onClick: () => setDlg('guests') }] : []),
    { label: 'Copy link to this booking', icon: 'link', onClick: () => copyText(location.href, toast, 'Link copied') },
    ...(canEdit && o && b.display !== 'cancelled' ? (['sep', { label: 'Cancel booking…', icon: 'ban', danger: true, onClick: () => setDlg('cancel') }] as MenuEntry[]) : [])
  ];
  return (
    <>
      <Crumbs items={[[`${base}/bookings`, 'Bookings'], [null, `#${b.id}`]]} />
      <div className="th-hero">
        <Thumb src={t?.images[0]?.src} cls="thumb" />
        <div style={{ flex: '1 1 300px' }}>
          <div className="row tight" style={{ marginBottom: 6 }}>
            {bookingPill(b.display)}
            <span className="pill t-mute plain">{channelLabel(b)}</span>
          </div>
          <h1>{b.tourName}</h1>
          <p className="muted" style={{ marginTop: 4 }}>
            Booking #{b.id} · {longDay(b.date)} · {time12(b.time)} · {b.party} guest{b.party > 1 ? 's' : ''}
          </p>
        </div>
        <div className="row">
          {canCheck && (
            <Btn icon="usercheck" kind={b.display === 'checked-in' ? '' : 'primary'} onClick={() => checkAll(b.display !== 'checked-in')}>
              {b.display === 'checked-in' ? 'Undo check-in' : 'Check in all'}
            </Btn>
          )}
          <Btn icon="sms" onClick={() => message({ name: b.name, email: b.email, phone: b.phone })}>
            Message
          </Btn>
          {canEdit && b.display !== 'cancelled' && b.date >= today && (
            <Btn icon="calendar" onClick={() => setDlg('reschedule')}>
              Reschedule
            </Btn>
          )}
          <PopMenu align="right" items={more} trigger={({ toggle, ref }) => <button ref={ref} type="button" className="btn" title="More actions" aria-label="More actions" onClick={toggle}><Icon n="more" /></button>} />
        </div>
      </div>
      <div className="grid g-main" style={{ marginTop: 18 }}>
        <div className="stack">
          <Card title="Trip">
            <Dl
              items={[
                ['Tour', t ? <Link to={`${base}/tours/${t.id}`} cls="u-link">{t.name}</Link> : b.tourName],
                ['Date', fmtK(b.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })],
                ['Departs', `${time12(b.time)} · check in by ${checkinBy}`],
                b.pickup ? ['Pickup', stop ? `${stop.name} · ${stop.addr} (${stop.minutes} min before departure)` : b.pickup] : ['Meeting point', t ? [t.location.name, t.location.address].filter(Boolean).join(' · ') : '—'],
                t?.source === 'resale' ? ['Supplier', `${t.resale.supplier} · ref ${b.orderId}`] : ['Boat or vehicle', dep?.resource || t?.resource || '—'],
                ...(dep && t?.source !== 'resale'
                  ? ([
                      ['Guide', dep.guide || 'Not assigned'],
                      [
                        'Session',
                        <>
                          {dep.tour.unit ? 'Private charter' : `${dep.booked} of ${dep.cap} seats booked`} ·{' '}
                          <Link to={`${base}/bookings?date=${b.date}&dep=${encodeURIComponent(dep.key)}`} cls="u-link">
                            open manifest
                          </Link>
                        </>
                      ]
                    ] as [string, React.ReactNode][])
                  : [])
              ]}
            />
          </Card>
          <section className="card">
            <div className="card-h">
              <h2>Guests</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                {signed}/{gs.length} waivers · {inn}/{gs.length} checked in
              </span>
              {canEdit && (
                <Btn size="sm" icon="edit" onClick={() => setDlg('guests')}>
                  Edit guests
                </Btn>
              )}
            </div>
            <div className="card-b flush">
              {gs.map((g, i) => {
                const answers = perGuest.map((q) => [q, answerOf(q, g.answers[q.id])] as const).filter(([, v]) => v);
                return (
                  <div className="guest" key={i}>
                    <Avatar name={g.name || `Guest ${i + 1}`} cls="sm" />
                    <span>
                      <b style={{ fontWeight: 600 }}>{g.name || <span className="muted">Guest {i + 1}, no name yet</span>}</b>
                      {i === 0 && <span className="tag"> Lead</span>}
                      <span className="sub muted" style={{ display: 'block', fontSize: 12.5 }}>
                        {g.type}
                        {i === 0 && b.phone ? ` · ${b.phone}` : ''}
                      </span>
                    </span>
                    <span className="row tight">
                      <Pill tone={g.waiver ? 'ok' : 'warn'}>{g.waiver ? 'Waiver signed' : 'No waiver yet'}</Pill>
                      {canCheck && <input type="checkbox" role="switch" className="sw" aria-label={`Check in guest ${i + 1}`} checked={g.checkedIn} onChange={(e) => checkGuest(i, e.target.checked)} />}
                    </span>
                    {answers.length > 0 && (
                      <div className="ans">
                        {answers.map(([q, v]) => (
                          <span key={q.id} className="tag" title={q.label}>
                            {q.label.replace(/\?$/, '')}: <b style={{ fontWeight: 600, marginLeft: 3 }}>{v}</b>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {signed < gs.length && b.display !== 'cancelled' && (
              <div className="card-f">
                <span className="muted" style={{ fontSize: 12.5 }}>
                  {gs.length - signed} guest{gs.length - signed > 1 ? 's haven’t' : ' hasn’t'} signed the waiver.
                </span>
                <span className="spacer" />
                <Btn size="sm" icon="sms" onClick={() => message({ name: b.name, email: b.email, phone: b.phone })}>
                  Remind the lead guest
                </Btn>
              </div>
            )}
          </section>
          <Card
            title="Checkout answers"
            actions={
              t && (
                <Btn size="sm" kind="ghost" onClick={() => go(`${base}/tours/${t.id}?tab=questions`)}>
                  Edit questions
                </Btn>
              )
            }
          >
            {perBook.length || b.guestNote ? (
              <Dl
                items={[
                  ...perBook.map((q) => [q.label, answerOf(q, b.answers[q.id]) || <span className="muted">No answer</span>] as [string, React.ReactNode]),
                  ...(b.guestNote ? ([['Guest note', b.guestNote]] as [string, string][]) : [])
                ]}
              />
            ) : (
              <p className="muted">This tour has no booking-level questions.</p>
            )}
          </Card>
          <Card title="Tickets and add-ons">
            <div className="sum">
              {b.tickets.map((k) => (
                <div key={k.id}>
                  <span>
                    {k.id === 'unit' ? k.name : `${k.qty} × ${k.name}`}
                  </span>
                  <span>{usd(k.price * k.qty)}</span>
                </div>
              ))}
              {b.addons.map((x) => (
                <div key={x.id}>
                  <span>
                    {x.qty} × {x.name}
                  </span>
                  <span>{usd(x.price * x.qty)}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Activity">
            <div className="steps">
              {activity.map(([ic, l, w], i) => (
                <div className="step done" key={i}>
                  <span className="b" style={{ background: 'var(--panel-2)', borderColor: 'var(--line-2)', color: 'var(--ink-2)' }}>
                    <Icon n={ic} cls="sm" />
                  </span>
                  <span className="x">
                    <b style={{ fontWeight: 500 }}>{l}</b>
                    {w && <span>{w}</span>}
                  </span>
                </div>
              ))}
            </div>
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="b-note">Internal note</label>
              <textarea
                id="b-note"
                className="ta"
                style={{ minHeight: 70 }}
                placeholder="Only your team sees this. Shows on the manifest."
                value={note ?? b.note}
                disabled={!canEdit}
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => note != null && note !== b.note && run(() => api('PATCH', a(`/bookings/${b.id}`), { note }).then(d.reload), 'Note saved')}
              />
            </div>
          </Card>
        </div>
        <div className="stack">
          <Card
            title="Ticket"
            foot={
              <>
                <Btn size="sm" onClick={() => setDlg('tickets')}>
                  Show all tickets
                </Btn>
                {o && can('orders', 'full') && (
                  <Btn size="sm" icon="send" onClick={() => setDlg('resend')}>
                    Resend
                  </Btn>
                )}
              </>
            }
          >
            <div style={{ display: 'grid', justifyItems: 'center', gap: 10, textAlign: 'center' }}>
              <div className="qr">
                <Qr seed={b.id} />
              </div>
              <code>
                {prefix}-{b.id}
              </code>
              <span className="notice">Crew scan this at check-in</span>
            </div>
          </Card>
          {c && (
            <Card title="Customer">
              <button type="button" className="who-cell" style={{ border: 0, background: 'none', padding: 0, textAlign: 'left' }} onClick={() => openCustomer(c.id)}>
                <Avatar name={c.name} />
                <span>
                  <b>{c.name}</b>
                  <span>{c.email}</span>
                </span>
              </button>
              <div style={{ marginTop: 12 }}>
                <Dl
                  items={[
                    ['Mobile', <span className="nowrap">{c.phone || '—'}</span>],
                    ['Orders', num(c.orders)]
                  ]}
                />
              </div>
            </Card>
          )}
          {o && (
            <Card
              title={`Order #${o.id}`}
              actions={
                <Btn size="sm" onClick={() => go(`${base}/orders/${o.id}`)}>
                  Open order
                </Btn>
              }
            >
              <Dl
                items={[
                  ['Status', orderPill(o.status)],
                  ['Total', usd2(o.totals.total)],
                  ['Paid', `${usd2(o.paid)}${o.method ? ` · ${o.method}` : ''}`],
                  ['Bookings', o.lines.length === 1 ? 'Just this one' : `${o.lines.length} in this order`]
                ]}
              />
            </Card>
          )}
          <Card title="Channel">
            <Dl
              items={[
                ['Channel', CHANNELS[b.channel]],
                [b.channel === 'website' ? 'Website' : b.channel === 'phone' ? 'Sold by' : 'Partner', b.channel === 'website' && b.siteId ? <Link to={`${base}/websites/${b.siteId}`} cls="u-link">{b.siteDomain}</Link> : channelSource(b) || '—'],
                ...(b.channel === 'website' && t ? ([['Page', <code>/tours/{t.slug}</code>]] as [string, React.ReactNode][]) : []),
                ['Created', stampIn(b.createdAt, tz)]
              ]}
            />
          </Card>
        </div>
      </div>
      {dlg === 'reschedule' && <RescheduleModal b={b} onClose={() => setDlg(null)} onDone={d.reload} />}
      {dlg === 'guests' && <GuestsModal id={b.id} onClose={() => setDlg(null)} onDone={d.reload} />}
      {dlg === 'tickets' && <TicketsModal b={b} onClose={() => setDlg(null)} />}
      {dlg === 'resend' && o && <ResendModal order={o} onClose={() => setDlg(null)} />}
      {dlg === 'cancel' && o && <CancelModal order={o} booking={b} onClose={() => setDlg(null)} onDone={d.reload} />}
    </>
  );
}
