/** Customers list and CSV import. Port of the mockup's customers page; the profile drawer lives in shared.tsx. */
import { useEffect, useRef, useState } from 'react';
import type { Customer } from '@makana/core';
import { dayOfIso } from '@makana/core/calc';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Avatar, Btn, Callout, Empty, ErrorBox, Icon, Loading, Modal, PageHead, PopMenu, useLoad, useToast } from '../ui.tsx';
import { useAcct, useShared } from '../shared.tsx';
import { Kpi, Table, num, pct, usd2, useBusy, useQuery } from '../kit.tsx';
import { daysBetween, todayIn } from './tourKit.tsx';

interface Stats {
  total: number;
  newThisMonth: number;
  repeat: number;
  kamaaina: number;
  subscribers: number;
}
const PAGE = 50;

export function Customers() {
  const { a, tz, can } = useAcct();
  const { customer, exportData } = useShared();
  const [qp, setQp] = useQuery();
  const tag = qp.get('tag') ?? '';
  const [q, setQ] = useState(qp.get('q') ?? '');
  const [dq, setDq] = useState(q);
  const [limit, setLimit] = useState(PAGE);
  const [imp, setImp] = useState(() => qp.get('import') === '1');
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (dq !== (qp.get('q') ?? '')) setQp({ q: dq || null });
    setLimit(PAGE);
  }, [dq, tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useLoad((s) => get<Stats>(a('/customers/stats'), s), []);
  const d = useLoad((s) => get<{ rows: Customer[]; total: number; matching: number; tags: string[] }>(`${a('/customers')}?q=${encodeURIComponent(dq)}&tag=${encodeURIComponent(tag)}&limit=${limit}`, s), [dq, tag, limit]);
  const today = todayIn(tz);
  const st = stats.data;
  const edit = can('customers', 'full');
  const reload = () => {
    d.reload();
    stats.reload();
  };
  return (
    <>
      <Crumbs items={[[null, 'Customers']]} />
      <PageHead title="Customers" sub="Everyone who has booked through any channel. Profiles merge automatically by email and phone.">
        <Btn icon="download" onClick={() => exportData('customers', 'all')}>
          Export
        </Btn>
        {edit && (
          <Btn icon="upload" onClick={() => setImp(true)}>
            Import
          </Btn>
        )}
        {edit && (
          <Btn icon="plus" kind="primary" onClick={() => customer('new', reload)}>
            Add customer
          </Btn>
        )}
      </PageHead>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi l="Customers" v={st ? num(st.total) : '…'} d={st ? `+${num(st.newThisMonth)} this month` : undefined} up />
        <Kpi l="Repeat rate" v={st ? pct(st.repeat) : '…'} d={st ? 'booked more than once' : undefined} up />
        <Kpi l="Kamaʻāina" v={st ? num(st.kamaaina) : '…'} d={st ? `${Math.round((st.kamaaina / Math.max(1, st.total)) * 100)}% of customers` : undefined} up />
        <Kpi l="Email subscribers" v={st ? num(st.subscribers) : '…'} d={st ? `${Math.round((st.subscribers / Math.max(1, st.total)) * 100)}% opt-in` : undefined} up />
      </div>
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" placeholder="Name, email, phone or tag" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <PopMenu
            items={[{ label: 'Any tag', icon: 'tag', on: !tag, onClick: () => setQp({ tag: null }) }, 'sep', ...(d.data?.tags ?? []).map((t) => ({ label: t, icon: 'tag', on: tag === t, onClick: () => setQp({ tag: t }) }))]}
            trigger={({ toggle, ref, open }) => (
              <button ref={ref} type="button" className="chip" aria-expanded={open || undefined} onClick={toggle}>
                <Icon n="tag" cls="sm" />
                {tag || 'Any tag'}
              </button>
            )}
          />
          <span className="spacer" />
          <span className="muted" style={{ fontSize: 13 }}>
            {d.data ? `Showing ${num(d.data.rows.length)} of ${num(d.data.matching)}` : ''}
          </span>
        </div>
        {d.error && (
          <div className="card-b">
            <ErrorBox error={d.error} retry={d.reload} />
          </div>
        )}
        {!d.data && !d.error ? (
          <Loading />
        ) : (
          <Table<Customer>
            id="customers"
            rows={d.data?.rows ?? []}
            onRow={(c) => customer(c.id, reload)}
            empty={
              <Empty icon="users" title="No customers match">
                Try another name, email or tag.
              </Empty>
            }
            cols={[
              {
                l: 'Customer',
                f: (c) => (
                  <span className="who-cell">
                    <Avatar name={c.name} cls="sm" />
                    <span>
                      <b>{c.name}</b>
                      <span>{c.email}</span>
                    </span>
                  </span>
                ),
                s: (c) => c.name
              },
              { l: 'Phone', f: (c) => <span className="nowrap">{c.phone}</span>, s: (c) => c.phone },
              {
                l: 'Tags',
                f: (c) => (
                  <span className="row tight">
                    {c.tags.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </span>
                ),
                s: (c) => c.tags.join(' ') || 'zzz'
              },
              { l: 'First came from', f: (c) => c.source, s: (c) => c.source },
              { l: 'Orders', r: true, f: (c) => num(c.orders), s: (c) => c.orders },
              { l: 'Lifetime value', r: true, f: (c) => <b>{usd2(c.ltv)}</b>, s: (c) => c.ltv },
              {
                l: 'Last booking',
                r: true,
                dt: true,
                f: (c) => {
                  if (!c.lastBooking) return <span className="muted">Never</span>;
                  const n = daysBetween(dayOfIso(c.lastBooking, tz), today);
                  return n <= 0 ? 'Today' : `${n} d ago`;
                },
                s: (c) => c.lastBooking || '0'
              }
            ]}
          />
        )}
        {d.data && d.data.matching > d.data.rows.length && (
          <div className="card-f">
            <span className="spacer" />
            <Btn size="sm" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, d.data.matching - d.data.rows.length)} more
            </Btn>
          </div>
        )}
      </section>
      {imp && <ImportModal onClose={() => setImp(false)} onDone={reload} />}
    </>
  );
}

/* ---------- CSV import ---------- */

type Target = 'name' | 'email' | 'phone' | 'tags' | 'marketing' | 'note' | 'skip';
const TARGETS: [Target, string][] = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['tags', 'Tags'],
  ['marketing', 'Marketing consent'],
  ['note', 'Internal note'],
  ['skip', 'Don’t import']
];
/** Small CSV parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}
const guess = (h: string): Target => {
  const x = h.toLowerCase();
  if (/mail/.test(x)) return 'email';
  if (/phone|mobile|cell/.test(x)) return 'phone';
  if (/tag/.test(x)) return 'tags';
  if (/market|consent|subscri|accepts/.test(x)) return 'marketing';
  if (/note|comment/.test(x)) return 'note';
  if (/name/.test(x)) return 'name';
  return 'skip';
};

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const file = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<{ name: string; head: string[]; rows: Record<string, string>[] } | null>(null);
  const [map, setMap] = useState<Record<string, Target>>({});
  const [err, setErr] = useState('');
  const { busy, run } = useBusy();
  const toast = useToast();
  const load = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    const all = parseCsv(await f.text());
    const [head, ...body] = all;
    if (!head || !body.length) return setErr('That file has no rows under the header.');
    if (body.length > 20000) return setErr('Import up to 20,000 rows at a time.');
    setData({ name: f.name, head, rows: body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) });
    setMap(Object.fromEntries(head.map((h) => [h, guess(h)])));
  };
  const go = () =>
    run(async () => {
      const r = await api<{ created: number; merged: number; skipped: number }>('POST', a('/customers/import'), { rows: data!.rows, map });
      toast(`Imported · ${num(r.created)} new, ${num(r.merged)} merged${r.skipped ? `, ${num(r.skipped)} skipped (no name or email)` : ''}`);
      onDone();
      onClose();
    });
  const hasKey = Object.values(map).some((v) => v === 'name' || v === 'email');
  return (
    <Modal
      wide
      title="Import customers"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!data || !hasKey} onClick={go}>
            {data ? `Import ${num(data.rows.length)} customers` : 'Import'}
          </Btn>
        </>
      }
    >
      <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={(e) => load(e.target.files?.[0])} />
      {!data ? (
        <div
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            load(e.dataTransfer.files[0]);
          }}
        >
          <Icon n="upload" cls="lg" />
          <b>Drop a CSV file here</b>
          <span>
            or{' '}
            <Btn size="sm" onClick={() => file.current?.click()}>
              choose a file
            </Btn>
          </span>
          <span>From another booking system, Shopify, Mailchimp or a spreadsheet</span>
        </div>
      ) : (
        <div>
          <div className="lbl" style={{ margin: '4px 0 8px' }}>
            {data.name} · {num(data.rows.length)} rows
          </div>
          <div className="card">
            {data.head.map((h) => (
              <div className="item-row" key={h}>
                <code className="grow">{h}</code>
                <Icon n="chevr" cls="sm" />
                <select className="sel" style={{ width: 190, height: 34 }} value={map[h]} onChange={(e) => setMap({ ...map, [h]: e.target.value as Target })}>
                  {TARGETS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
      {err && <Callout tone="danger" icon="alert">{err}</Callout>}
      {data && (
        <Callout tone="info" icon="users">
          Rows that match an existing customer by email or phone are <b>merged</b>. Nothing is overwritten unless the existing field is empty.
        </Callout>
      )}
      {data && !hasKey && (
        <Callout tone="warn" icon="alert">
          Map at least one column to Name or Email.
        </Callout>
      )}
    </Modal>
  );
}
