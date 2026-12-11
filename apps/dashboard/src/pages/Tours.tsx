/** The tours list: a port of the mockup's tour grid and table, plus the "Create a tour" dialog. */
import { useEffect, useState } from 'react';
import type { Category, Tour } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Btn, ErrorBox, Field, Icon, Link, Loading, Modal, PageHead, Pill, Seg, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct } from '../shared.tsx';
import { Meter, Opt, Table, num, usd, useBusy } from '../kit.tsx';
import { STATUS_LABEL, STATUS_TONE, Scene, cover, dur, money, priceUnitLabel, readiness, timesOf } from './tourKit.tsx';

export { TourEditor } from './TourEditor.tsx';
export { RichText } from './tourKit.tsx';

type Stats = Record<string, { guests30: number; revenue30: number | null; full7: number; sessions7: number }>;

export function Tours({ create }: { create?: boolean }) {
  const { a, base, can } = useAcct();
  const { go } = useRoute();
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const cats = useLoad((s) => get<Category[]>(a('/categories'), s), []);
  const stats = useLoad((s) => get<Stats>(a('/tour-stats'), s), []);
  const [f, setF] = useState<'all' | 'own' | 'resale' | 'draft'>('all');
  const [v, setV] = useState<'grid' | 'list'>(() => (localStorage.getItem('makana.tours.view') === 'list' ? 'list' : 'grid'));
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(!!create);
  useEffect(() => setNewOpen(!!create), [create]);
  useEffect(() => localStorage.setItem('makana.tours.view', v), [v]);

  const all = tours.data ?? [];
  const catName = (t: Tour) => cats.data?.find((c) => c.id === t.categoryIds[0])?.name ?? 'No category';
  const st = (t: Tour) => stats.data?.[t.id];
  const list = all
    .filter((t) => (f === 'all' ? true : f === 'own' ? t.source === 'own' : f === 'resale' ? t.source === 'resale' : t.status === 'draft'))
    .filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0));
  const closeNew = () => {
    setNewOpen(false);
    if (create) go(`${base}/tours`);
  };

  return (
    <>
      <Crumbs items={[[null, 'Tours']]} />
      <PageHead title="Tours" sub="Your own tours and the ones you resell from partners. Publishing a tour builds its page on every website you choose.">
        <Btn icon="share" onClick={() => go(`${base}/partners`)}>Find tours to resell</Btn>
        {can('catalog', 'full') && <Btn kind="primary" icon="plus" onClick={() => setNewOpen(true)}>New tour</Btn>}
      </PageHead>
      {tours.error && <ErrorBox error={tours.error} retry={tours.reload} />}
      {!tours.data && !tours.error && <Loading />}
      {tours.data && (
        <>
          <div className="row" style={{ marginBottom: 16 }}>
            <Seg value={f} onChange={setF} options={[['all', `All · ${all.length}`], ['own', 'Own'], ['resale', 'Resold'], ['draft', 'Drafts']]} />
            <div className="search">
              <Icon n="search" cls="sm" />
              <input className="in" placeholder="Search tours" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tours" />
            </div>
            <span className="spacer" />
            <Seg value={v} onChange={setV} options={[['grid', <Icon key="g" n="grid" cls="sm" />], ['list', <Icon key="l" n="list" cls="sm" />]]} />
          </div>
          {v === 'grid' ? (
            <div className="tour-grid">
              {list.map((t) => {
                const s = st(t);
                const r = t.status === 'active' ? null : readiness(t, cats.data ?? []);
                return (
                  <Link key={t.id} to={`${base}/tours/${t.id}`} cls="tcard">
                    <div className="img">
                      <Scene src={cover(t)} />
                      <Pill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Pill>
                      {t.source === 'resale' && (
                        <span className="src pill t-info" style={{ background: 'var(--panel)' }}>
                          Resold
                        </span>
                      )}
                    </div>
                    <div className="bd3">
                      <h3>{t.name}</h3>
                      <div className="meta">
                        <span>
                          <Icon n="clock" cls="sm" />
                          {dur(t.durationMinutes)}
                        </span>
                        <span>
                          <Icon n="layers" cls="sm" />
                          {catName(t)}
                        </span>
                        {t.source === 'resale' ? (
                          <span>
                            <Icon n="share" cls="sm" />
                            {t.resale.supplier}
                          </span>
                        ) : (
                          <span>
                            <Icon n="calendar" cls="sm" />
                            {timesOf(t).length}× daily
                          </span>
                        )}
                      </div>
                      {t.status === 'active' ? (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr max-content', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
                          <span>
                            <Meter v={s?.full7 ?? 0} />
                          </span>
                          <span className="muted num">{Math.round((s?.full7 ?? 0) * 100)}% full next 7 days</span>
                        </div>
                      ) : (
                        <p className="muted" style={{ fontSize: 12.5 }}>
                          Not on sale · {r!.done} of {r!.checks.length} sections complete
                        </p>
                      )}
                      <div className="ft">
                        <span className="price">
                          {money(t.priceFrom)}
                          <small> {priceUnitLabel(t)}</small>
                        </span>
                        <span className="spacer" />
                        <span className="muted" style={{ fontSize: 12.5 }}>
                          {s?.guests30 ? `${num(s.guests30)} guests · 30 d` : '—'}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
              {can('catalog', 'full') && (
                <a
                  className="tcard"
                  href={`${base}/tours/new`}
                  onClick={(e) => {
                    e.preventDefault();
                    setNewOpen(true);
                  }}
                  style={{ borderStyle: 'dashed', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 8, minHeight: 280, color: 'var(--muted)' }}
                >
                  <Icon n="plus" cls="lg" />
                  <b style={{ color: 'var(--ink)' }}>Create a tour</b>
                  <span style={{ fontSize: 13 }}>Or duplicate an existing one</span>
                </a>
              )}
            </div>
          ) : (
            <section className="card">
              <Table
                id="tours"
                rows={list}
                sort={[5, 'desc']}
                href={(t) => `${base}/tours/${t.id}`}
                cols={[
                  {
                    l: 'Tour',
                    s: (t) => t.name,
                    f: (t) => (
                      <span className="who-cell">
                        <span className="thumb s40">
                          <Scene src={cover(t)} />
                        </span>
                        <span>
                          <b>{t.name}</b>
                          <span>
                            {catName(t)} · {dur(t.durationMinutes)}
                          </span>
                        </span>
                      </span>
                    )
                  },
                  { l: 'Status', s: (t) => t.status, f: (t) => <Pill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Pill> },
                  { l: 'Source', s: (t) => t.source, f: (t) => (t.source === 'resale' ? `Resold · ${t.resale.supplier}` : 'Own') },
                  { l: 'Price from', r: true, s: (t) => t.priceFrom, f: (t) => money(t.priceFrom) },
                  { l: 'Guests, 30 d', r: true, s: (t) => st(t)?.guests30 ?? 0, f: (t) => num(st(t)?.guests30 ?? 0) },
                  { l: 'Revenue, 30 d', r: true, s: (t) => st(t)?.revenue30 ?? 0, f: (t) => <b>{st(t)?.revenue30 == null ? '—' : usd(st(t)!.revenue30!)}</b> }
                ]}
              />
            </section>
          )}
          {!list.length && (
            <p className="muted" style={{ padding: '24px 0', textAlign: 'center' }}>
              No tours match.
            </p>
          )}
        </>
      )}
      {newOpen && <NewTourModal tours={all} cats={cats.data ?? []} onClose={closeNew} />}
    </>
  );
}

/** "Create a tour": shared seats, private, or resell a partner's tour; blank or a copy. */
function NewTourModal({ tours, cats, onClose }: { tours: Tour[]; cats: Category[]; onClose: () => void }) {
  const { a, base } = useAcct();
  const { go } = useRoute();
  const toast = useToast();
  const { busy, run } = useBusy();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'shared' | 'private' | 'resale'>('shared');
  const [cat, setCat] = useState(cats.find((c) => c.slug === 'snorkel-tours')?.id ?? cats[0]?.id ?? '');
  const [from, setFrom] = useState('');
  const own = tours.filter((t) => t.source === 'own');
  const create = () =>
    run(async () => {
      if (kind === 'resale') {
        onClose();
        go(`${base}/partners`);
        toast('Pick a supplier, then choose the tours you want to resell', 'share');
        return;
      }
      let body: Record<string, unknown>;
      if (from) {
        const src = await get<Tour>(a(`/tours/${from}`));
        const { id: _i, createdAt: _c, updatedAt: _u, slug: _s, rating: _r, ...rest } = src;
        body = { ...rest, name: name.trim() || `${src.name} (copy)`, status: 'draft', categoryIds: cat ? [cat, ...src.categoryIds.filter((x) => x !== cat)] : src.categoryIds };
      } else {
        const unit = kind === 'private';
        body = {
          name: name.trim() || 'New tour',
          status: 'draft',
          categoryIds: cat ? [cat] : [],
          priceUnit: unit ? 'group' : 'person',
          capacity: unit ? 1 : 20,
          bookingRules: { maxGuests: unit ? 1 : 15 },
          tickets: unit
            ? []
            : [
                { id: 'adult', name: 'Adult', desc: 'Age 13+', price: 0, ageFrom: 13 },
                { id: 'child', name: 'Child', desc: 'Age 3–12', price: 0, ageFrom: 3, ageTo: 12, needsAdult: true }
              ]
        };
      }
      const t = await api<Tour>('POST', a('/tours'), body);
      go(`${base}/tours/${t.id}?tab=content`);
      toast('Draft created · fill in each tab, then publish');
    });
  return (
    <Modal
      title="Create a tour"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={create}>
            Create draft
          </Btn>
        </>
      }
    >
      <Field label="Tour name">
        <input className="in" autoFocus value={name} placeholder="e.g. Mokulua Islands Kayak Tour" onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="field">
        <label>How it’s sold</label>
        <div className="stack sm">
          <Opt name="tn" on={kind === 'shared'} onPick={() => setKind('shared')} title="Shared seats" sub="Guests buy tickets on a departure with a set number of seats" />
          <Opt name="tn" on={kind === 'private'} onPick={() => setKind('private')} title="Private" sub="One booking takes the whole boat, van or guide" />
          <Opt name="tn" on={kind === 'resale'} onPick={() => setKind('resale')} title="Resell a partner’s tour" sub="Live availability from another operator on Makana" />
        </div>
      </div>
      <div className="fgrid">
        <Field label="Category">
          <select className="sel" value={cat} onChange={(e) => setCat(e.target.value)}>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Start from">
          <select className="sel" value={from} onChange={(e) => setFrom(e.target.value)} disabled={kind === 'resale'}>
            <option value="">Blank tour</option>
            {own.map((t) => (
              <option key={t.id} value={t.id}>
                Copy of {t.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Modal>
  );
}
