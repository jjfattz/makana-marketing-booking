/**
 * Dashboard building blocks that mirror the mockup's helpers one to one: sortable tables, KPI tiles
 * with sparklines, the column chart, meters, departure rows, ticket codes and small form controls.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { money as moneyC, time12 } from '@makana/core/calc';
import { Btn, Icon, Modal, PopMenu, Thumb, useAction, useRoute } from './ui.tsx';
export { CHANNELS, channelSource, channelLabel } from '@makana/core/calc';

/* ---------- numbers ---------- */

/** Cents to dollars text: $1,234 or $1,234.50. Negative amounts use a real minus sign. */
export const usd = (cents: number, withCents = false) => moneyC(cents, withCents);
export const usd2 = (cents: number) => moneyC(cents, true);
/** $1.2K, $4.82M (dollars from cents), for chart axes. */
export const compact = (cents: number) => {
  const n = cents / 100;
  return n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M` : n >= 1e4 ? `$${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : `$${Math.round(n).toLocaleString('en-US')}`;
};
export const num = (n: number) => Number(n).toLocaleString('en-US');
export const pct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;
export const signedPct = (n: number | null | undefined, d = 0) => (n == null ? '' : `${n >= 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(d)}%`);
/** "4 min ago", "2 hr ago", "3 d ago". */
export const rel = (iso: string | number | null | undefined) => {
  if (iso == null || iso === '') return '';
  const mins = (Date.now() - (typeof iso === 'number' ? iso : Date.parse(iso))) / 6e4;
  return mins < 1 ? 'just now' : mins < 60 ? `${Math.round(mins)} min ago` : mins < 1440 ? `${Math.round(mins / 60)} hr ago` : `${Math.round(mins / 1440)} d ago`;
};
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/* ---------- table ---------- */

export interface Col<T> {
  /** Header label. */
  l: string;
  /** A field to show and sort by. */
  k?: keyof T;
  /** Custom cell. */
  f?: (r: T, i: number) => ReactNode;
  /** Sort value. Without k or s the column can't be sorted. */
  s?: (r: T) => string | number;
  /** Right-aligned (numbers). Sorts high to low first. */
  r?: boolean;
  /** Sort high to low first. */
  d?: boolean;
  /** Dates: newest first. */
  dt?: boolean;
  /** Not sortable. */
  ns?: boolean;
}
const sortState = new Map<string, [number, 'asc' | 'desc']>();
const cmp = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true }));

/** The mockup's table: sortable headers, a "Sort by" menu on phones, rows that stack into cards. */
export function Table<T>({ cols, rows, id, sort, href, onRow, stack = true, sortable = true, limit, empty, rowCls }: { cols: Col<T>[]; rows: T[]; id: string; sort?: [number, 'asc' | 'desc']; href?: (r: T) => string | null; onRow?: (r: T) => void; stack?: boolean; sortable?: boolean; limit?: number; empty?: ReactNode; rowCls?: (r: T) => string }) {
  const { go } = useRoute();
  const [st, setSt] = useState<[number, 'asc' | 'desc'] | null>(() => sortState.get(id) ?? sort ?? null);
  const can = (c: Col<T>) => sortable && !!c.l && !c.ns && (c.s != null || c.k != null);
  const set = (v: [number, 'asc' | 'desc'] | null) => {
    if (v) sortState.set(id, v);
    else sortState.delete(id);
    setSt(v);
  };
  const list = useMemo(() => {
    let out = rows.map((r, i) => ({ r, i }));
    const c = st ? cols[st[0]] : null;
    if (st && c && can(c)) {
      const key = (r: T) => {
        const v = c.s ? c.s(r) : (r[c.k as keyof T] as unknown);
        return typeof v === 'number' ? v : String(v ?? '').toLowerCase();
      };
      out = out.map((x) => ({ ...x, key: key(x.r) })).sort((a, b) => (st[1] === 'desc' ? -1 : 1) * cmp(a.key, b.key) || a.i - b.i);
    }
    return limit ? out.slice(0, limit) : out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, st, limit]);
  const first = (c: Col<T>): 'asc' | 'desc' => (c.d || c.dt || c.r ? 'desc' : 'asc');
  const words = (c: Col<T>) => (c.dt ? ['newest first', 'oldest first'] : c.d || c.r ? ['high to low', 'low to high'] : ['Z to A', 'A to Z']);
  const click = (r: T) => (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button, input, label, select')) return;
    const h = href?.(r);
    if (h) go(h);
    else onRow?.(r);
  };
  return (
    <>
      {stack && sortable && rows.length > 4 && (
        <label className="msort">
          Sort by
          <select className="sel" value={st ? `${st[0]}:${st[1]}` : ''} onChange={(e) => (e.target.value ? set([Number(e.target.value.split(':')[0]), e.target.value.split(':')[1] as 'asc' | 'desc']) : set(null))}>
            {!st && <option value="">Default</option>}
            {cols.map((c, j) =>
              can(c)
                ? (['desc', 'asc'] as const).map((d, k) => (
                    <option key={`${j}${d}`} value={`${j}:${d}`}>
                      {c.l}, {words(c)[k]}
                    </option>
                  ))
                : null
            )}
          </select>
        </label>
      )}
      <div className="tw">
        <table className={`tbl ${stack ? 'stk' : ''}`}>
          <thead>
            <tr>
              {cols.map((c, j) => {
                const on = st && st[0] === j;
                return (
                  <th key={j} className={c.r ? 'r' : ''} aria-sort={on ? (st![1] === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {can(c) ? (
                      <button type="button" className="th-b" onClick={() => set([j, on ? (st![1] === 'asc' ? 'desc' : 'asc') : first(c)])}>
                        {c.l}
                        <Icon n={on ? (st![1] === 'asc' ? 'arrowup' : 'arrowdown') : 'updown'} />
                      </button>
                    ) : (
                      c.l
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {list.map(({ r, i }) => {
              const link = !!(href?.(r) || onRow);
              return (
                <tr key={i} className={`${link ? 'link' : ''} ${rowCls?.(r) ?? ''}`.trim() || undefined} onClick={link ? click(r) : undefined}>
                  {cols.map((c, j) => (
                    <td key={j} className={`${c.r ? 'r' : ''} ${j === 0 && stack ? 'lead' : ''}`.trim() || undefined} data-l={c.l}>
                      <div className="cv">{c.f ? c.f(r, i) : String(r[c.k as keyof T] ?? '')}</div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && empty}
    </>
  );
}
/** Bold line plus a grey second line, the mockup's `<b>…</b><span class="sub">…</span>` cell. */
export const Two = ({ a, b, bold = true }: { a: ReactNode; b?: ReactNode; bold?: boolean }) => (
  <>
    {bold ? <b>{a}</b> : a}
    {b != null && b !== '' && <span className="sub">{b}</span>}
  </>
);

/* ---------- KPIs and charts ---------- */

export function Spark({ vals, tone = 'var(--accent)' }: { vals: number[]; tone?: string }) {
  const W = 160;
  const H = 26;
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1)) * W},${H - 2 - ((v - min) / (max - min || 1)) * (H - 4)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={tone} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
export const Kpi = ({ l, v, d, up, spark }: { l: ReactNode; v: ReactNode; d?: ReactNode; up?: boolean; spark?: number[] }) => (
  <div className="kpi">
    <span className="l">{l}</span>
    <span className="v">{v}</span>
    {d ? <span className={`d ${up ? 'up' : 'down'}`}>{d}</span> : null}
    {spark && spark.length > 1 && <Spark vals={spark} />}
  </div>
);

const nice = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
export interface Bar {
  label: string;
  short?: string;
  v: number;
  partial?: boolean;
}
/** The mockup's column chart: rounded bars, four grid lines, a hover tooltip. Values in cents unless money is false. */
export function Columns({ data, label, money = true, height }: { data: Bar[]; label: string; money?: boolean; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<{ i: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Axis labels drop the dollar sign, as in the mockup: the chart title says it's revenue.
  const fmt = (v: number) => (money ? compact(v).replace('$', '') : num(v));
  const { w: W, h: H } = size;
  const m = { l: 48, r: 6, t: 12, b: 26 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const step = nice(Math.max(1, ...data.map((d) => d.v)) / 4);
  const max = step * 4;
  const bw = data.length ? iw / data.length : 0;
  const bwid = Math.max(3, Math.min(24, bw * 0.64));
  const y0 = m.t + ih;
  const every = Math.max(1, Math.ceil(56 / (bw || 1)));
  return (
    <div className="chart" ref={ref} style={height ? { height } : undefined}>
      {W > 0 && (
        <svg role="img" aria-label={label} onPointerLeave={() => setTip(null)}>
          {[0, 1, 2, 3, 4].map((i) => {
            const y = y0 - (ih * i) / 4;
            return (
              <g key={i}>
                <line x1={m.l} x2={W - m.r} y1={y} y2={y} stroke={i ? 'var(--grid)' : 'var(--line-2)'} strokeWidth="1" />
                <text x={m.l - 8} y={y + 4} textAnchor="end">
                  {fmt(step * i)}
                </text>
              </g>
            );
          })}
          {data.map((d, i) => {
            const x = m.l + bw * i + (bw - bwid) / 2;
            const h = (ih * d.v) / max;
            const r = Math.min(4, h, bwid / 2);
            const y = y0 - h;
            return (
              <g key={i}>
                {h > 0 && <path d={`M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + bwid - r}Q${x + bwid},${y} ${x + bwid},${y + r}V${y0}Z`} fill="var(--chart)" opacity={d.partial ? 0.45 : 1} />}
                {(data.length - 1 - i) % every === 0 && (
                  <text x={x + bwid / 2} y={H - 6} textAnchor="middle">
                    {d.short || d.label}
                  </text>
                )}
                <rect x={m.l + bw * i} y={m.t} width={bw} height={ih} fill="transparent" onPointerMove={() => setTip({ i })} />
              </g>
            );
          })}
        </svg>
      )}
      {tip && data[tip.i] && (
        <div className="tip" style={{ left: Math.min(W - 60, Math.max(60, m.l + bw * tip.i + bw / 2)), top: y0 - (ih * data[tip.i]!.v) / max }}>
          <b>{money ? usd(data[tip.i]!.v) : num(data[tip.i]!.v)}</b>
          {data[tip.i]!.label}
          {data[tip.i]!.partial ? ' · so far' : ''}
        </div>
      )}
    </div>
  );
}
export const Meter = ({ v, cls = '' }: { v: number; cls?: string }) => (
  <div className={`meter ${cls}${v >= 1 ? ' full' : ''}`}>
    <i style={{ width: `${Math.max(0, Math.min(100, Math.round(v * 100)))}%` }} />
  </div>
);
export const HBar = ({ name, v, max, label, cls = '', href }: { name: ReactNode; v: number; max: number; label: ReactNode; cls?: string; href?: string }) => {
  const { go } = useRoute();
  return (
    <div className="hbar">
      {href ? (
        <a
          className="nm"
          href={href}
          onClick={(e) => {
            e.preventDefault();
            go(href);
          }}
        >
          {name}
        </a>
      ) : (
        <span className="nm">{name}</span>
      )}
      <div className={`bar ${cls}`} style={{ width: `${max ? Math.max(2, (v / max) * 100) : 0}%` }} />
      <span className="num">{label}</span>
    </div>
  );
};

/* ---------- ticket code ---------- */

const hash = (s: string) => {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
};
const rng = (seed: number) => {
  let s = (Math.abs(seed) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
/** Ticket code art. Check-in scans the booking number printed under it. */
export function Qr({ seed }: { seed: string }) {
  const path = useMemo(() => {
    const n = 25;
    const r = rng(hash(seed));
    let p = '';
    const inF = (x: number, y: number) => (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inF(x, y) && r() > 0.52) p += `M${x} ${y}h1v1h-1z`;
    return p;
  }, [seed]);
  const f = (x: number, y: number) => (
    <g key={`${x}${y}`}>
      <rect x={x} y={y} width="7" height="7" fill="#18181b" />
      <rect x={x + 1} y={y + 1} width="5" height="5" fill="#fff" />
      <rect x={x + 2} y={y + 2} width="3" height="3" fill="#18181b" />
    </g>
  );
  return (
    <svg viewBox="0 0 25 25" shapeRendering="crispEdges" role="img" aria-label="Ticket code">
      <path d={path} fill="#18181b" />
      {f(0, 0)}
      {f(18, 0)}
      {f(0, 18)}
    </svg>
  );
}

/* ---------- form controls ---------- */

export const Check = ({ label, on, onChange, disabled }: { label: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="row tight" style={{ fontWeight: 500, flexWrap: 'nowrap', cursor: disabled ? 'default' : 'pointer' }}>
    <input type="checkbox" className="cb" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);
export const ToggleRow = ({ title, sub, on, onChange, disabled, style }: { title: ReactNode; sub?: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; style?: React.CSSProperties }) => (
  <div className="toggle-row" style={style}>
    <div className="tx">
      <b>{title}</b>
      {sub && <span>{sub}</span>}
    </div>
    <input type="checkbox" role="switch" className="sw" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={typeof title === 'string' ? title : undefined} />
  </div>
);
export function Sel<T extends string>({ value, options, onChange, id, style, disabled }: { value: T; options: (T | [T, string])[]; onChange: (v: T) => void; id?: string; style?: React.CSSProperties; disabled?: boolean }) {
  return (
    <select className="sel" id={id} value={value} onChange={(e) => onChange(e.target.value as T)} style={style} disabled={disabled}>
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}
/** A radio card. */
export const Opt = ({ name, on, onPick, title, sub, children, style }: { name: string; on: boolean; onPick: () => void; title: ReactNode; sub?: ReactNode; children?: ReactNode; style?: React.CSSProperties }) => (
  <label className={`opt ${on ? 'on' : ''}`} style={style}>
    <input type="radio" name={name} checked={on} onChange={onPick} />
    <span>
      <b>{title}</b>
      {sub && <span>{sub}</span>}
      {children}
    </span>
  </label>
);
export const Steps = ({ steps, at }: { steps: [ReactNode, ReactNode][]; at: number }) => (
  <div className="steps">
    {steps.map(([a, b], i) => (
      <div key={i} className={`step ${i < at ? 'done' : i === at ? 'doing' : ''}`}>
        <span className="b">{i < at ? <Icon n="check" cls="sm" /> : i + 1}</span>
        <span className="x">
          <b>{a}</b>
          <span>{b}</span>
        </span>
      </div>
    ))}
  </div>
);
export const Stepper = ({ value, onChange, min = 0, max = 999, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) => (
  <span className="stepper">
    <button type="button" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
      <Icon n="minus" cls="sm" />
    </button>
    <b>{value}</b>
    <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
      <Icon n="plus" cls="sm" />
    </button>
  </span>
);
export const Dl = ({ items }: { items: [ReactNode, ReactNode][] }) => (
  <dl className="dl">
    {items.map(([k, v], i) => (
      <span key={i} style={{ display: 'contents' }}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </span>
    ))}
  </dl>
);
export const Live = () => <span className="live">Live</span>;
export const Kbd = ({ children }: { children: ReactNode }) => <span className="kbd-chip">{children}</span>;

/* ---------- date ranges ---------- */

export const RANGES: [string, string][] = [
  ['today', 'Today'],
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['month', 'This month'],
  ['lastmonth', 'Last month'],
  ['year', 'This year']
];
export const rangeLabel = (v: string) => RANGES.find((r) => r[0] === v)?.[1] ?? (/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(v) ? v.replace('..', ' – ') : v === 'all' ? 'All time' : v);
/** The calendar chip with preset ranges and a custom range dialog. */
export function RangeChip({ value, onChange, allTime }: { value: string; onChange: (v: string) => void; allTime?: boolean }) {
  const [custom, setCustom] = useState<null | { a: string; b: string }>(null);
  return (
    <>
      <PopMenu
        items={[
          ...(allTime ? [{ label: 'All time', icon: 'calendar', on: value === 'all', onClick: () => onChange('all') }] : []),
          ...RANGES.map(([k, l]) => ({ label: l, icon: 'calendar', on: value === k, onClick: () => onChange(k) })),
          'sep' as const,
          { label: 'Custom range…', icon: 'edit', onClick: () => setCustom({ a: '', b: '' }) }
        ]}
        trigger={({ toggle, ref, open }) => (
          <button className="chip" type="button" onClick={toggle} ref={ref} aria-expanded={open || undefined}>
            <Icon n="calendar" cls="sm" />
            {rangeLabel(value)}
          </button>
        )}
      />
      {custom && (
        <Modal
          title="Custom date range"
          onClose={() => setCustom(null)}
          foot={
            <>
              <Btn onClick={() => setCustom(null)}>Cancel</Btn>
              <Btn
                kind="primary"
                disabled={!custom.a || !custom.b}
                onClick={() => {
                  onChange(custom.a <= custom.b ? `${custom.a}..${custom.b}` : `${custom.b}..${custom.a}`);
                  setCustom(null);
                }}
              >
                Apply
              </Btn>
            </>
          }
        >
          <div className="fgrid">
            <div className="field">
              <label>From</label>
              <input className="in" type="date" value={custom.a} onChange={(e) => setCustom({ ...custom, a: e.target.value })} />
            </div>
            <div className="field">
              <label>To</label>
              <input className="in" type="date" value={custom.b} onChange={(e) => setCustom({ ...custom, b: e.target.value })} />
            </div>
          </div>
          <p className="notice">Dates are when orders were placed, in your account’s time zone.</p>
        </Modal>
      )}
    </>
  );
}

/* ---------- departures ---------- */

export interface Departure {
  key: string;
  tourId: string;
  tour: { id: string; name: string; slug: string; source: 'own' | 'resale'; supplier: string; resource: string; image: string; unit: boolean; groupSize: number; minRun?: { guests: number; hours: number } | null };
  date: string;
  time: string;
  cap: number;
  booked: number;
  held: number;
  guests: number;
  checkedIn: number;
  bookings: number;
  guide: string;
  resource: string;
  extra: boolean;
  closed: boolean;
  note: string;
  prices?: Record<string, number>;
}
/** One departure in a schedule list (Overview and Bookings). */
export function DepRow({ dep, today, nowMin, expand, open, onToggle, children }: { dep: Departure; today: string; nowMin: number; expand?: boolean; open?: boolean; onToggle?: () => void; children?: ReactNode }) {
  const [h, m] = dep.time.split(':').map(Number) as [number, number];
  const at = h * 60 + m;
  const isToday = dep.date === today;
  const past = (isToday && nowMin - at > 60) || dep.date < today;
  const nowish = isToday && Math.abs(nowMin - at) <= 60;
  const unit = dep.tour.unit;
  const full = dep.booked >= dep.cap;
  const guests = dep.guests;
  const inn = dep.checkedIn;
  const [time, ampm] = time12(dep.time).split(' ');
  return (
    <div className={`dep ${past ? 'past' : ''} ${nowish ? 'now' : ''}`}>
      <div className="tm">
        {time}
        <small>{ampm}</small>
        {nowish && <small className="now-l">Boarding</small>}
      </div>
      <div className="bd2">
        <div className="hd">
          <Thumb src={dep.tour.image} cls="thumb s40" />
          <span className="nm">
            <b>{dep.tour.name}</b>
            <span>
              {dep.tour.source === 'resale' ? `Resold · ${dep.tour.supplier}` : [dep.resource, dep.guide].filter(Boolean).join(' · ') || 'No guide assigned'}
              {dep.tour.minRun && !past && dep.booked < dep.tour.minRun.guests && (
                <>
                  {' · '}
                  <span className="pill t-warn plain" title={`Decide ${dep.tour.minRun.hours} hours before departure`}>
                    Under minimum of {dep.tour.minRun.guests}
                  </span>
                </>
              )}
            </span>
          </span>
          <span className="cap">
            <span>
              <Meter v={unit ? (dep.booked ? 1 : 0) : dep.cap ? dep.booked / dep.cap : 0} />
            </span>
            <span className="num">
              <b>{unit ? (dep.booked ? 'Private' : 'Open') : `${dep.booked}/${dep.cap}`}</b>
              {!unit && full ? ' · full' : ''}
              {dep.held ? ` · ${dep.held} held` : ''}
            </span>
          </span>
          {expand ? (
            <Btn size="sm" icon="usercheck" onClick={onToggle}>
              {open ? 'Hide guests' : `Guests · ${inn}/${guests} in`}
            </Btn>
          ) : (
            <span className={`pill ${guests && inn === guests ? 't-ok' : 't-mute'}`}>
              {inn}/{guests} checked in
            </span>
          )}
        </div>
        {open && children}
      </div>
    </div>
  );
}

/** Minutes past midnight in a time zone, refreshed every 30 seconds. */
export function useNowMinutes(tz: string) {
  const calc = () => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    return Number(p.find((x) => x.type === 'hour')?.value ?? 0) * 60 + Number(p.find((x) => x.type === 'minute')?.value ?? 0);
  };
  const [n, setN] = useState(calc);
  useEffect(() => {
    const t = setInterval(() => setN(calc()), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tz]);
  return n;
}
/** Calls fn every ms while the tab is visible. */
export function useTick(fn: () => void, ms: number) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    const t = setInterval(() => !document.hidden && f.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

/* ---------- dates in the account's time zone ---------- */

const stampFmt = new Map<string, Intl.DateTimeFormat>();
/** "Dec 9, 4:12 PM" in a time zone. */
export const stampIn = (iso: string, tz: string) => {
  let f = stampFmt.get(tz);
  if (!f) stampFmt.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })));
  return f.format(new Date(iso));
};
const clockFmt = new Map<string, Intl.DateTimeFormat>();
/** "4:12 PM" in a time zone. */
export const clockIn = (iso: string, tz: string) => {
  let f = clockFmt.get(tz);
  if (!f) clockFmt.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })));
  return f.format(new Date(iso));
};
const dayFmt = new Map<string, Intl.DateTimeFormat>();
/** The local day ("2026-12-10") of a timestamp in a time zone. */
export const dayOf = (iso: string, tz: string) => {
  let f = dayFmt.get(tz);
  if (!f) dayFmt.set(tz, (f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })));
  return f.format(new Date(iso));
};
/** Query string helpers bound to the current URL. */
export function useQuery() {
  const { path, go } = useRoute();
  const [p, qs] = path.split('?') as [string, string | undefined];
  const params = new URLSearchParams(qs ?? '');
  const set = (patch: Record<string, string | null | undefined>, push = false) => {
    const next = new URLSearchParams(qs ?? '');
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const s = next.toString();
    go(`${p}${s ? `?${s}` : ''}`, !push);
  };
  return [params, set] as const;
}
/** Copies text and says so. */
export const copyText = (text: string, toast: (m: string, i?: string) => void, ok = 'Copied to clipboard') =>
  navigator.clipboard.writeText(text).then(
    () => toast(ok),
    () => toast(text, 'link')
  );

/** An action with a busy flag: errors are toasted, the result returned (undefined on error). */
export function useBusy() {
  const act = useAction();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await act(fn, ok);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
