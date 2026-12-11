/**
 * The tour editor, a port of the mockup's tour page: content, availability, pricing, add-ons,
 * checkout questions, booking rules, policies, pages & SEO and resale. Typed fields collect in a
 * draft that "Save changes" writes; dialogs save straight away.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Category, CustomField, Tour } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Btn, Callout, Card, ErrorBox, Field, Icon, Loading, Modal, Pill, PopMenu, Tabs, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct, useShared } from '../shared.tsx';
import { Check, Dl, Live, Meter, Opt, ToggleRow, useBusy, useQuery, useTick, type Departure } from '../kit.tsx';
import { MediaPicker } from './Media.tsx';
import { DOW, LANGS, STATUS_LABEL, STATUS_TONE, RichText, Scene, XBtn, addDays, cover, daysBetween, dowOf, dur, fmtClosure, fmtK, money, monthStart, parseDur, signed, time12, todayIn } from './tourKit.tsx';
import { AddonsTab, ChannelsTab, DuplicateModal, PoliciesTab, PreviewModal, PricingTab, PublishModal, QuestionsTab, ResaleTab, RulesTab } from './TourTabs.tsx';

export interface SiteRef {
  id: string;
  name: string;
  domain: string;
}
/** What every tab gets: the draft, the saved copy and ways to change them. */
export interface Ed {
  t: Tour;
  saved: Tour;
  set: (p: Partial<Tour>) => void;
  save: (p: Partial<Tour>, ok?: string) => Promise<Tour | undefined>;
  cats: Category[];
  sites: SiteRef[];
  tours: Tour[];
  guides: string[];
  resources: string[];
  goTab: (k: string) => void;
  reload: () => void;
}

export function TourEditor({ id }: { id: string }) {
  const { a, base } = useAcct();
  const tq = useLoad((s) => get<Tour>(a(`/tours/${id}`), s), [id]);
  const cats = useLoad((s) => get<Category[]>(a('/categories'), s), []);
  const all = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const ch = useLoad((s) => get<{ sites: SiteRef[] }>(a('/channels'), s), []);
  if (tq.error)
    return (
      <>
        <Crumbs items={[[`${base}/tours`, 'Tours'], [null, 'Tour']]} />
        <ErrorBox error={tq.error} retry={tq.reload} />
      </>
    );
  if (!tq.data || !cats.data || !all.data || !ch.data) return <Loading />;
  return <Editor initial={tq.data} cats={cats.data} tours={all.data} sites={ch.data.sites} reload={() => (tq.reload(), all.reload())} />;
}

const TAB_KEYS = ['content', 'availability', 'pricing', 'addons', 'questions', 'rules', 'policies', 'channels', 'resale'] as const;
type TabKey = (typeof TAB_KEYS)[number];

function Editor({ initial, cats, tours, sites, reload }: { initial: Tour; cats: Category[]; tours: Tour[]; sites: SiteRef[]; reload: () => void }) {
  const { a, base, can } = useAcct();
  const { go } = useRoute();
  const toast = useToast();
  const [qp, setQp] = useQuery();
  const [saved, setSaved] = useState(initial);
  const [t, setT] = useState(initial);
  const [dlg, setDlg] = useState<null | 'preview' | 'dup' | 'publish'>(null);
  const { busy, run } = useBusy();
  const confirm = useConfirm();
  const tab = (TAB_KEYS as readonly string[]).includes(qp.get('tab') ?? '') ? (qp.get('tab') as TabKey) : 'availability';
  const edit = can('catalog', 'full');

  const dirtyKeys = (Object.keys(t) as (keyof Tour)[]).filter((k) => k !== 'updatedAt' && JSON.stringify(t[k]) !== JSON.stringify(saved[k]));
  const set = (p: Partial<Tour>) => setT((d) => ({ ...d, ...p }));
  const save = async (p: Partial<Tour>, ok?: string) =>
    run(async () => {
      const next = await api<Tour>('PATCH', a(`/tours/${t.id}`), p);
      setSaved(next);
      setT((d) => ({ ...d, ...p, updatedAt: next.updatedAt }));
      return next;
    }, ok);
  const saveAll = () => {
    if (!dirtyKeys.length) return toast('Everything is saved');
    const p = Object.fromEntries(dirtyKeys.map((k) => [k, t[k]])) as Partial<Tour>;
    const live = sites.length;
    return save(p, t.status === 'active' ? `Saved · live on ${live} website${live === 1 ? '' : 's'} within a minute` : 'Saved');
  };
  // Leaving with unsaved typing asks first.
  useEffect(() => {
    if (!dirtyKeys.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirtyKeys.length]);

  const guides = useMemo(() => [...new Set(tours.flatMap((x) => x.schedules.map((s) => s.guide)).filter(Boolean))].sort(), [tours]);
  const resources = useMemo(() => [...new Set([t.resource, ...tours.flatMap((x) => [x.resource, ...x.schedules.map((s) => s.resource)])].filter(Boolean))], [tours, t.resource]);
  const ed: Ed = { t, saved, set, save, cats, sites, tours, guides, resources, goTab: (k) => setQp({ tab: k }), reload };
  const site = sites[0];
  const resale = t.source === 'resale';
  const tabs: [TabKey, string, number?][] = [
    ['content', 'Content'],
    ['availability', 'Availability'],
    ['pricing', 'Pricing'],
    ['addons', 'Add-ons', t.addons.length],
    ['questions', 'Checkout questions', t.questions.length],
    ['rules', 'Booking rules'],
    ['policies', 'Disclaimers & policies'],
    ['channels', 'Pages & SEO'],
    ['resale', resale ? 'Supplier' : 'Resale']
  ];
  const archive = async () => {
    if (!(await confirm({ title: `Archive ${t.name}?`, body: <p>It stops selling on every channel and its page is taken off your websites. Existing bookings are kept and still run. You can restore it any time.</p>, ok: 'Archive tour' }))) return;
    await save({ status: 'archived' }, 'Tour archived · off sale everywhere');
  };
  const more = [
    ...(site ? [{ label: 'View on website', icon: 'out', onClick: () => open(`https://${site.domain}/tours/${t.slug}`, '_blank', 'noopener') }] : []),
    { label: 'Get embed code', icon: 'code', onClick: () => setQp({ tab: 'channels' }) },
    { label: 'Checkout questions', icon: 'help', onClick: () => setQp({ tab: 'questions' }) },
    { label: 'Tour report', icon: 'bars', onClick: () => go(`${base}/reports?tour=${t.id}`) },
    'sep' as const,
    t.status === 'archived'
      ? { label: 'Restore as draft', icon: 'refresh', onClick: () => save({ status: 'draft' }, 'Restored as a draft') }
      : { label: 'Archive tour', icon: 'archive', onClick: archive }
  ];

  return (
    <>
      <Crumbs items={[[`${base}/tours`, 'Tours'], [null, t.name || 'Tour']]} />
      <div className="th-hero">
        <span className="thumb">
          <Scene src={cover(t)} />
        </span>
        <div style={{ flex: '1 1 300px' }}>
          <div className="row tight" style={{ marginBottom: 6 }}>
            <Pill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Pill>
            {resale && <Pill tone="info">Resold from {t.resale.supplier}</Pill>}
            {t.season && <span className="pill t-mute plain">Season {t.season}</span>}
          </div>
          <h1>{t.name}</h1>
          {t.subtitle && <p style={{ marginTop: 4, color: 'var(--ink-2)' }}>{t.subtitle}</p>}
          {site && (
            <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
              <a
                href={`${base}/websites/${site.id}`}
                className="nowrap"
                style={{ textDecoration: 'underline' }}
                onClick={(e) => {
                  e.preventDefault();
                  go(`${base}/websites/${site.id}`);
                }}
              >
                {site.domain}/tours/{t.slug}
              </a>
            </p>
          )}
        </div>
        <div className="row">
          {dirtyKeys.length > 0 && <span className="notice">Unsaved changes</span>}
          <Btn icon="eye" onClick={() => setDlg('preview')}>Preview</Btn>
          {edit && <Btn icon="copy" title="Duplicate tour" onClick={() => setDlg('dup')} />}
          <PopMenu align="right" items={more} trigger={({ toggle, ref, open }) => <button ref={ref} type="button" className="btn" title="More" aria-label="More" aria-expanded={open || undefined} onClick={toggle}><Icon n="more" /></button>} />
          {edit &&
            (t.status === 'draft' ? (
              <Btn icon="rocket" kind="primary" onClick={() => setDlg('publish')}>Publish</Btn>
            ) : (
              <Btn kind="primary" busy={busy} onClick={saveAll}>Save changes</Btn>
            ))}
        </div>
      </div>
      <div style={{ overflowX: 'auto', margin: '0 -4px', padding: '0 4px' }}>
        <Tabs value={tab} onChange={(k) => setQp({ tab: k })} options={tabs} />
      </div>
      {tab === 'content' && <ContentTab ed={ed} />}
      {tab === 'availability' && <AvailabilityTab ed={ed} />}
      {tab === 'pricing' && <PricingTab ed={ed} />}
      {tab === 'addons' && <AddonsTab ed={ed} />}
      {tab === 'questions' && <QuestionsTab ed={ed} />}
      {tab === 'rules' && <RulesTab ed={ed} />}
      {tab === 'policies' && <PoliciesTab ed={ed} />}
      {tab === 'channels' && <ChannelsTab ed={ed} />}
      {tab === 'resale' && <ResaleTab ed={ed} />}
      {dlg === 'preview' && <PreviewModal ed={ed} onClose={() => setDlg(null)} />}
      {dlg === 'dup' && <DuplicateModal ed={ed} onClose={() => setDlg(null)} />}
      {dlg === 'publish' && <PublishModal ed={ed} pending={dirtyKeys} onClose={() => setDlg(null)} />}
    </>
  );
}

/* ================= Content ================= */

const KBB_SUGGEST = ['Not wheelchair accessible', 'Minimum age 8', 'Hotel pickup included'];

function ContentTab({ ed }: { ed: Ed }) {
  const { t, set, save, cats } = ed;
  const [durText, setDurText] = useState(dur(t.durationMinutes));
  const toast = useToast();
  const [pick, setPick] = useState(false);
  const [photo, setPhoto] = useState<number | null>(null);
  const [pickup, setPickup] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [cfAdd, setCfAdd] = useState(false);
  const { a } = useAcct();
  const fields = useLoad((s) => get<CustomField[]>(a('/custom-fields'), s), []);
  const missingAlt = t.images.filter((i) => !i.alt).length;
  const list = <K extends 'highlights' | 'knowBefore' | 'included' | 'excluded'>(k: K) => ({
    upd: (i: number, v: string) => set({ [k]: t[k].map((x, j) => (j === i ? v : x)) } as Partial<Tour>),
    del: (i: number) => set({ [k]: t[k].filter((_, j) => j !== i) } as Partial<Tour>),
    add: (v = '') => set({ [k]: [...t[k], v] } as Partial<Tour>)
  });
  const hl = list('highlights');
  const kb = list('knowBefore');
  const loc = (p: Partial<Tour['location']>) => set({ location: { ...t.location, ...p } });

  return (
    <div className="grid g-main-wide">
      <div className="stack">
        <Card title="Basics">
          <div className="fgrid">
            <Field label="Tour name" cls="full">
              <input className="in" value={t.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Subtitle" cls="full" hint="Shows under the title on the tour page and on tour cards">
              <input className="in" value={t.subtitle} placeholder="One line under the tour name" onChange={(e) => set({ subtitle: e.target.value })} />
            </Field>
            <Field label="Category">
              <select className="sel" value={t.categoryIds[0] ?? ''} onChange={(e) => set({ categoryIds: [e.target.value, ...t.categoryIds.filter((x) => x !== e.target.value)] })}>
                {!t.categoryIds[0] && <option value="">Pick a category</option>}
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Duration">
              <input
                className="in"
                value={durText}
                onChange={(e) => setDurText(e.target.value)}
                onBlur={() => {
                  const m = parseDur(durText);
                  if (m == null || m < 5) {
                    toast('Write the duration like “2 hr”, “2.5 hr” or “45 min”', 'alert');
                    setDurText(dur(t.durationMinutes));
                  } else {
                    set({ durationMinutes: m });
                    setDurText(dur(m));
                  }
                }}
              />
            </Field>
            <Field label="Short description" cls="full" hint={`Shows on category pages and in search results · ${t.summary.length} of 160 characters`}>
              <textarea className="ta" style={{ minHeight: 70 }} maxLength={200} value={t.summary} onChange={(e) => set({ summary: e.target.value })} />
            </Field>
          </div>
        </Card>
        <section className="card">
          <div className="card-h">
            <h2>Description</h2>
            <Btn size="sm" icon="sparkle" cls="ai-btn" onClick={() => dispatchEvent(new Event('makana:ai'))}>Write with AI</Btn>
          </div>
          <div className="card-b">
            <RichText value={t.description} onChange={(v) => set({ description: v })} label="Description" />
          </div>
        </section>
        <div className="grid g2">
          <Card title="Highlights">
            <div className="ed-list">
              {t.highlights.map((h, i) => (
                <div className="ed-row" key={i}>
                  <Icon n="grip" cls="sm" />
                  <input className="in" value={h} aria-label={`Highlight ${i + 1}`} onChange={(e) => hl.upd(i, e.target.value)} />
                  <XBtn onClick={() => hl.del(i)} />
                </div>
              ))}
              <Btn size="sm" kind="ghost" icon="plus" onClick={() => hl.add()}>Add highlight</Btn>
            </div>
          </Card>
          <Card title="Included and not">
            <div className="stack sm">
              <div className="lbl">Included</div>
              <ChipList icon="check" items={t.included} onChange={(v) => set({ included: v })} />
              <div className="lbl" style={{ marginTop: 6 }}>Not included</div>
              <ChipList icon="x" items={t.excluded} onChange={(v) => set({ excluded: v })} />
            </div>
          </Card>
        </div>
        <section className="card">
          <div className="card-h">
            <h2>Know before you book</h2>
            <span className="muted" style={{ fontSize: 13 }}>Bulleted list on the tour page, above the booking button</span>
          </div>
          <div className="card-b">
            <div className="ed-list">
              {t.knowBefore.map((v, i) => (
                <div className="ed-row" key={i}>
                  <Icon n="grip" cls="sm" />
                  <input className="in" value={v} aria-label={`Item ${i + 1}`} onChange={(e) => kb.upd(i, e.target.value)} />
                  <XBtn onClick={() => kb.del(i)} />
                </div>
              ))}
              <div className="row tight">
                <Btn size="sm" kind="ghost" icon="plus" onClick={() => kb.add()}>Add item</Btn>
                {KBB_SUGGEST.some((s) => !t.knowBefore.includes(s)) && <span className="notice">Suggestions:</span>}
                {KBB_SUGGEST.filter((s) => !t.knowBefore.includes(s)).map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => kb.add(s)}>
                    <Icon n="plus" cls="sm" />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Frequently asked questions</h2>
            <span className="muted" style={{ fontSize: 13 }}>{t.faq.length} questions · added as FAQ markup for search</span>
          </div>
          <div className="card-b">
            <div className="ed-list">
              {t.faq.map((f, i) => (
                <div className="faq-item" key={i}>
                  <div className="ed-row">
                    <Icon n="grip" cls="sm" />
                    <input className="in" value={f.q} placeholder="Question" style={{ fontWeight: 600 }} onChange={(e) => set({ faq: t.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
                    <XBtn onClick={() => set({ faq: t.faq.filter((_, j) => j !== i) })} />
                  </div>
                  <textarea className="ta" value={f.a} placeholder="Answer" onChange={(e) => set({ faq: t.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
                </div>
              ))}
              <div className="row tight">
                <Btn size="sm" kind="ghost" icon="plus" onClick={() => set({ faq: [...t.faq, { q: '', a: '' }] })}>Add question</Btn>
                <Btn size="sm" kind="ghost" icon="sparkle" cls="ai-btn" onClick={() => toast('AI suggestions from real guest questions are planned')}>Suggest with AI</Btn>
              </div>
            </div>
          </div>
        </section>
        <Card title="Meeting point">
          <div className="fgrid">
            <Field label="Meeting point">
              <input className="in" value={t.location.name} onChange={(e) => loc({ name: e.target.value })} />
            </Field>
            <Field label="Address">
              <input className="in" value={t.location.address} onChange={(e) => loc({ address: e.target.value })} />
            </Field>
            <Field label="Check-in time">
              <select className="sel" value={t.bookingRules.checkinMinutes} onChange={(e) => set({ bookingRules: { ...t.bookingRules, checkinMinutes: Number(e.target.value) } })}>
                {[15, 30, 45, 60].map((m) => (
                  <option key={m} value={m}>
                    {m} min before
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Map pin">
              <input className="in" value={t.location.pin} placeholder="21.2931, −157.8577" onChange={(e) => loc({ pin: e.target.value })} />
            </Field>
            <Field label="Directions for guests" cls="full">
              <textarea className="ta" style={{ minHeight: 70 }} value={t.location.notes} onChange={(e) => loc({ notes: e.target.value })} />
            </Field>
            <Field label="Special notes" cls="full" hint="Highlighted on the tour page, in the confirmation email and on tickets">
              <textarea className="ta" style={{ minHeight: 70 }} value={t.special} placeholder="Late arrivals, what to look for, accessibility…" onChange={(e) => set({ special: e.target.value })} />
            </Field>
          </div>
          <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            <ToggleRow title="Offer pickup locations" sub="Guests choose a stop at checkout instead of meeting you" on={t.offerPickup} onChange={(v) => save({ offerPickup: v }, v ? 'Pickup locations on' : 'Pickup locations off')} />
            {t.offerPickup && (
              <>
                <div className="lbl" style={{ margin: '10px 0 8px' }}>Pickup locations · {t.pickups.length}</div>
                <div className="card">
                  {t.pickups.length ? (
                    t.pickups.map((p, i) => (
                      <div className="item-row" key={i}>
                        <Icon n="grip" cls="sm" />
                        <span className="ico-tile">
                          <Icon n="bus" />
                        </span>
                        <span className="grow">
                          <b>{p.name}</b>
                          <span className="sub">
                            {p.addr} · −{p.minutes} min before departure{p.fee ? ` · +${money(p.fee)}` : ''}
                          </span>
                        </span>
                        <Btn size="sm" onClick={() => setPickup(i)}>Edit</Btn>
                        <XBtn onClick={() => save({ pickups: t.pickups.filter((_, j) => j !== i) }, 'Pickup location removed')} />
                      </div>
                    ))
                  ) : (
                    <p className="muted" style={{ padding: '14px 16px' }}>No stops yet.</p>
                  )}
                </div>
                <div className="row tight" style={{ marginTop: 10 }}>
                  <Btn size="sm" icon="plus" onClick={() => setPickup(-1)}>Add pickup location</Btn>
                  <Btn size="sm" kind="ghost" onClick={() => setImportOpen(true)}>Import from another tour</Btn>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Photos</h2>
            {missingAlt ? <Pill tone="warn">{missingAlt} missing alt text</Pill> : <Pill tone="ok">All have alt text</Pill>}
          </div>
          <div className="card-b">
            <div className="gallery">
              {t.images.map((im, i) => (
                <button key={im.src + i} type="button" className="tile" aria-label={`Edit photo ${i + 1}`} onClick={() => setPhoto(i)}>
                  <Scene src={im.src} alt={im.alt} />
                  {i === 0 && <span className="pill t-ok badge">Cover</span>}
                  {!im.alt && <span className="pill t-warn alt">No alt</span>}
                </button>
              ))}
              <button className="add" type="button" onClick={() => setPick(true)}>
                <Icon n="upload" />
                Upload
              </button>
            </div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
              Click a photo to set its title, alt text and cover. The first photo is the cover on cards and at the top of the tour page.
            </p>
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Custom fields</h2>
            <Btn size="sm" icon="plus" onClick={() => setCfAdd(true)}>Add field</Btn>
          </div>
          <div className="card-b stack sm">
            {(fields.data ?? []).map((f) => (
              <Field
                key={f.key}
                label={
                  <>
                    {f.label}{' '}
                    {!f.show && (
                      <span className="tag" style={{ marginLeft: 4 }}>
                        Internal
                      </span>
                    )}
                  </>
                }
              >
                {f.type === 'select' || f.type === 'yesno' ? (
                  <select className="sel" value={t.custom[f.key] ?? ''} onChange={(e) => set({ custom: { ...t.custom, [f.key]: e.target.value } })}>
                    <option value="">—</option>
                    {(f.type === 'yesno' ? ['Yes', 'No'] : f.options).map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <input className="in" type={f.type === 'number' ? 'number' : 'text'} value={t.custom[f.key] ?? ''} onChange={(e) => set({ custom: { ...t.custom, [f.key]: e.target.value } })} />
                )}
              </Field>
            ))}
            <p className="notice">
              Fields are shared by all tours. Use them in website templates as <code>{'{{ tour.metafields.custom.difficulty }}'}</code>, or for filtering and reports.
            </p>
          </div>
        </section>
        <Card title="Languages">
          <div className="row tight chips-x">
            {t.languages.map((l) => (
              <span className="chip" key={l}>
                <Icon n="check" cls="sm" />
                {LANGS[l] ?? l}
                {l !== 'en' && (
                  <button type="button" aria-label={`Remove ${LANGS[l] ?? l}`} onClick={() => set({ languages: t.languages.filter((x) => x !== l) })}>
                    <Icon n="x" cls="sm" />
                  </button>
                )}
              </span>
            ))}
            <PopMenu
              items={Object.entries(LANGS)
                .filter(([k]) => !t.languages.includes(k))
                .map(([k, l]) => ({ label: l, onClick: () => set({ languages: [...t.languages, k] }) }))}
              trigger={({ toggle, ref }) => (
                <button ref={ref} type="button" className="chip" style={{ color: 'var(--muted)' }} onClick={toggle}>
                  <Icon n="plus" cls="sm" />
                  Add language
                </button>
              )}
            />
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
            Each language gets its own page, like /{t.languages.find((l) => l !== 'en') ?? 'ja'}/tours/{t.slug}. Translations are written by hand for now.
          </p>
        </Card>
        <Card title="What to bring">
          <textarea className="ta" style={{ minHeight: 80 }} value={t.bring} onChange={(e) => set({ bring: e.target.value })} aria-label="What to bring" />
        </Card>
      </div>
      {pick && (
        <MediaPicker
          multiple
          onClose={() => setPick(false)}
          onPick={(list) => {
            setPick(false);
            save({ images: [...t.images, ...list.map((m) => ({ mediaId: m.id, src: m.url, alt: m.alt, title: '', width: m.width, height: m.height }))] }, `${list.length} photo${list.length === 1 ? '' : 's'} added`);
          }}
        />
      )}
      {photo != null && t.images[photo] && <PhotoModal ed={ed} i={photo} onClose={() => setPhoto(null)} />}
      {pickup != null && <PickupModal ed={ed} i={pickup} onClose={() => setPickup(null)} />}
      {importOpen && <ImportPickupsModal ed={ed} onClose={() => setImportOpen(false)} />}
      {cfAdd && fields.data && <CustomFieldModal fields={fields.data} onClose={() => setCfAdd(false)} onSaved={(list, key, def) => (fields.set(() => list), def && set({ custom: { ...t.custom, [key]: def } }))} />}
    </div>
  );
}

/** Chips with a remove button and an inline "Add" box. */
function ChipList({ icon, items, onChange }: { icon: string; items: string[]; onChange: (v: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState('');
  const add = () => {
    if (v.trim()) onChange([...items, v.trim()]);
    setV('');
    setAdding(false);
  };
  return (
    <div className="chips-x">
      {items.map((x, i) => (
        <span className="chip" key={x + i}>
          <Icon n={icon} cls="sm" />
          {x}
          <button type="button" aria-label={`Remove ${x}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <Icon n="x" cls="sm" />
          </button>
        </span>
      ))}
      {adding ? (
        <input className="in" autoFocus style={{ height: 30, width: 170 }} value={v} placeholder="Type and press Enter" onChange={(e) => setV(e.target.value)} onBlur={add} onKeyDown={(e) => (e.key === 'Enter' ? add() : e.key === 'Escape' && (setV(''), setAdding(false)))} />
      ) : (
        <button type="button" className="chip" style={{ color: 'var(--muted)' }} onClick={() => setAdding(true)}>
          <Icon n="plus" cls="sm" />
          Add
        </button>
      )}
    </div>
  );
}

function PhotoModal({ ed, i, onClose }: { ed: Ed; i: number; onClose: () => void }) {
  const { t, save } = ed;
  const im = t.images[i]!;
  const [title, setTitle] = useState(im.title ?? '');
  const [alt, setAlt] = useState(im.alt);
  const confirm = useConfirm();
  const file = decodeURIComponent(im.src.split('/').pop() ?? '');
  const done = (images: Tour['images'], ok: string) => save({ images }, ok).then((r) => r && onClose());
  return (
    <Modal
      wide
      title={`Photo ${i + 1} of ${t.images.length}`}
      onClose={onClose}
      foot={
        <>
          <Btn
            kind="ghost danger"
            icon="trash"
            onClick={async () => {
              if (await confirm({ title: 'Delete this photo?', body: <p>It’s removed from the tour page and gallery on every website. The file stays in your media library.</p>, ok: 'Delete photo', danger: true })) done(t.images.filter((_, j) => j !== i), 'Photo deleted');
            }}
          >
            Delete
          </Btn>
          <span className="spacer" />
          {i > 0 && <Btn onClick={() => done([{ ...im, title, alt }, ...t.images.filter((_, j) => j !== i)], 'Cover photo changed')}>Make cover</Btn>}
          <Btn kind="primary" onClick={() => done(t.images.map((x, j) => (j === i ? { ...x, title, alt } : x)), 'Photo details saved')}>Save</Btn>
        </>
      }
    >
      <div className="split2">
        <div className="thumb" style={{ width: '100%', aspectRatio: '4 / 3' }}>
          <Scene src={im.src} alt={alt} />
        </div>
        <div className="stack sm">
          <Field label="Title" hint="Shown as the caption in the gallery">
            <input className="in" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Alt text" hint={`${alt.length} of 125 characters · ${alt ? 'Good' : 'Required for accessibility'}`}>
            <textarea className="ta" style={{ minHeight: 80 }} value={alt} placeholder="Describe what’s in the photo for screen readers and search" onChange={(e) => setAlt(e.target.value)} />
          </Field>
          <Btn size="sm" icon="sparkle" cls="ai-btn" onClick={() => setAlt(`${title || t.name}${t.location.name ? `, ${t.location.name}` : ''}`)}>Write alt text with AI</Btn>
        </div>
      </div>
      <Dl
        items={[
          ['File', `${file}${im.width && im.height ? ` · ${im.width} × ${im.height}` : ''}`],
          ['Focal point', 'Center · used when cropping for cards and social']
        ]}
      />
    </Modal>
  );
}

const PICKUP_MINUTES = [60, 50, 45, 40, 35, 30, 20];
function PickupModal({ ed, i, onClose }: { ed: Ed; i: number; onClose: () => void }) {
  const { t, save, tours } = ed;
  const { a } = useAcct();
  const toast = useToast();
  const cur = t.pickups[i] ?? { name: '', addr: '', minutes: 30, fee: 0 };
  const [p, setP] = useState({ ...cur, fee: cur.fee ? String(cur.fee / 100) : '' });
  const [all, setAll] = useState(false);
  const others = tours.filter((x) => x.id !== t.id && x.offerPickup && x.source === 'own');
  const { busy, run } = useBusy();
  const go = () =>
    run(async () => {
      const v = { name: p.name.trim() || 'New stop', addr: p.addr.trim(), minutes: p.minutes, fee: Math.round(Number(p.fee || 0) * 100) };
      const pickups = i < 0 ? [...t.pickups, v] : t.pickups.map((x, j) => (j === i ? v : x));
      const r = await save({ pickups });
      if (!r) return;
      if (all) for (const o of others) if (!o.pickups.some((x) => x.name === v.name)) await api('PATCH', a(`/tours/${o.id}`), { pickups: [...o.pickups, v] });
      toast(i < 0 ? `Pickup location added${all ? ` to ${others.length + 1} tours` : ''}` : 'Pickup location saved');
      onClose();
    });
  return (
    <Modal
      title={i < 0 ? 'Add pickup location' : `Edit ${cur.name}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={go}>
            {i < 0 ? 'Add location' : 'Save'}
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name" cls="full">
          <input className="in" value={p.name} placeholder="e.g. Hilton Hawaiian Village" onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="Where exactly" cls="full" hint="Shown to the guest on their ticket">
          <input className="in" value={p.addr} placeholder="Street address, entrance or landmark" onChange={(e) => setP({ ...p, addr: e.target.value })} />
        </Field>
        <Field label="Pickup time" hint="Before departure">
          <select className="sel" value={p.minutes} onChange={(e) => setP({ ...p, minutes: Number(e.target.value) })}>
            {[...new Set([...PICKUP_MINUTES, p.minutes])].sort((x, y) => y - x).map((m) => (
              <option key={m} value={m}>
                −{m} min
              </option>
            ))}
          </select>
        </Field>
        <Field label="Extra fee" hint="Per guest, on top of the ticket">
          <div className="affix">
            <span>$</span>
            <input className="in" value={p.fee} placeholder="0" inputMode="decimal" onChange={(e) => setP({ ...p, fee: e.target.value })} />
          </div>
        </Field>
      </div>
      {others.length > 0 && <ToggleRow title="Also use for other tours with pickup" sub={others.map((o) => o.name).join(', ')} on={all} onChange={setAll} />}
    </Modal>
  );
}

function ImportPickupsModal({ ed, onClose }: { ed: Ed; onClose: () => void }) {
  const { t, save, tours } = ed;
  const src = tours.filter((x) => x.id !== t.id && x.pickups.length);
  return (
    <Modal title="Import pickup locations" onClose={onClose} foot={<Btn kind="primary" onClick={onClose}>Done</Btn>}>
      <p className="muted">Copy the stops from another tour. Stops this tour already has are skipped.</p>
      <div className="card">
        {src.length ? (
          src.map((x) => {
            const fresh = x.pickups.filter((p) => !t.pickups.some((q) => q.name === p.name));
            return (
              <div className="item-row" key={x.id}>
                <span className="thumb s48">
                  <Scene src={cover(x)} />
                </span>
                <span className="grow">
                  <b>{x.name}</b>
                  <span className="sub">{x.pickups.map((p) => p.name).join(' · ')}</span>
                </span>
                {fresh.length ? (
                  <Btn size="sm" icon="plus" onClick={() => save({ pickups: [...t.pickups, ...fresh] }, `${fresh.length} stop${fresh.length === 1 ? '' : 's'} imported`)}>
                    Import {fresh.length}
                  </Btn>
                ) : (
                  <Pill tone="ok">Added</Pill>
                )}
              </div>
            );
          })
        ) : (
          <p className="muted" style={{ padding: 16 }}>No other tour has pickup locations yet.</p>
        )}
      </div>
    </Modal>
  );
}

function CustomFieldModal({ fields, onClose, onSaved }: { fields: CustomField[]; onClose: () => void; onSaved: (list: CustomField[], key: string, def: string) => void }) {
  const { a } = useAcct();
  const [label, setLabel] = useState('');
  const [key, setKey] = useState('');
  const [touched, setTouched] = useState(false);
  const [type, setType] = useState<CustomField['type']>('select');
  const [def, setDef] = useState('');
  const [opts, setOpts] = useState('Easy, Moderate, Challenging');
  const [show, setShow] = useState(true);
  const { busy, run } = useBusy();
  const k = touched ? key : label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const go = () =>
    run(async () => {
      const f: CustomField = { key: k || `field_${fields.length + 1}`, label: label.trim() || 'New field', type, options: type === 'select' ? opts.split(',').map((s) => s.trim()).filter(Boolean) : [], show };
      const list = [...fields, f];
      await api('PUT', a('/custom-fields'), list);
      onSaved(list, f.key, def);
      onClose();
    }, `“${label.trim() || 'New field'}” added to all tours`);
  return (
    <Modal
      title="Add custom field"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={go}>Add field</Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Label" cls="full">
          <input className="in" value={label} placeholder="e.g. Fitness level" onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="Key" cls="full" hint="Used in website templates and the API">
          <div className="affix">
            <span>tour.custom.</span>
            <input className="in" value={k} placeholder="fitness_level" onChange={(e) => (setTouched(true), setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '')))} />
          </div>
        </Field>
        <Field label="Type">
          <select className="sel" value={type} onChange={(e) => setType(e.target.value as CustomField['type'])}>
            <option value="text">Text</option>
            <option value="number">Number</option>
            <option value="select">Dropdown</option>
            <option value="yesno">Yes / no</option>
          </select>
        </Field>
        <Field label="Value for this tour">
          <input className="in" value={def} onChange={(e) => setDef(e.target.value)} />
        </Field>
        {type === 'select' && (
          <Field label="Options" cls="full" hint="For dropdowns, separated by commas">
            <input className="in" value={opts} onChange={(e) => setOpts(e.target.value)} />
          </Field>
        )}
      </div>
      <ToggleRow title="Show on the website" sub="Off keeps it internal, like an accounting code" on={show} onChange={setShow} />
    </Modal>
  );
}

/* ================= Availability ================= */

interface Avail {
  today: string;
  from: string;
  days: number;
  sessions: Departure[];
}
const HOLIDAYS = ['01-01', '01-19', '02-16', '03-26', '05-25', '06-11', '06-19', '07-04', '08-21', '09-07', '11-11', '11-26', '12-25'];
const ruleOn = (r: Tour['rules'][number], k: string) => {
  if (!r.on || r.kind !== 'dates' || !r.from || !r.to) return false;
  if (r.from.length === 5) {
    const md = k.slice(5);
    return r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to;
  }
  return k >= r.from && k <= r.to;
};
const dowsLabel = (d: number[]) => (d.length === 7 ? 'Every day' : [1, 2, 3, 4, 5, 6, 0].filter((x) => d.includes(x)).map((x) => DOW[x]).join(', '));
const rangeLabel = (a: string, b: string) => (b ? `${fmtK(a)} – ${fmtK(b)}` : `From ${fmtK(a)}, no end date`);

function AvailabilityTab({ ed }: { ed: Ed }) {
  const { t, save } = ed;
  const { a, base, tz, can } = useAcct();
  const { go } = useRoute();
  const toast = useToast();
  const shared = useShared();
  const today = todayIn(tz);
  const [mo, setMo] = useState(0);
  const [sel, setSel] = useState(today);
  const [dlg, setDlg] = useState<null | { k: 'sched'; id?: string } | { k: 'one'; date: string } | { k: 'bulk' } | { k: 'close' } | { k: 'edit' | 'guide' | 'price' | 'shut' | 'weather'; dep: Departure }>(null);
  const resale = t.source === 'resale';
  const active = t.status === 'active';
  const edit = can('availability', 'full');
  const mStart = monthStart(today, mo);
  const gridStart = addDays(mStart, -dowOf(mStart));
  const av = useLoad((s) => get<Avail>(a(`/tours/${t.id}/availability?from=${gridStart}&days=42`), s), [gridStart, t.updatedAt]);
  const prev = useRef<Record<string, number>>({});
  const [flash, setFlash] = useState<Set<string>>(new Set());
  useTick(() => sel >= gridStart && sel === today && av.reload(), 20000);
  useEffect(() => {
    const next: Record<string, number> = {};
    const changed = new Set<string>();
    for (const d of av.data?.sessions ?? []) {
      next[d.key] = d.booked;
      if (prev.current[d.key] != null && prev.current[d.key] !== d.booked) changed.add(d.key);
    }
    prev.current = next;
    if (changed.size) {
      setFlash(changed);
      setTimeout(() => setFlash(new Set()), 1200);
    }
  }, [av.data]);
  const byDay = useMemo(() => {
    const m = new Map<string, Departure[]>();
    for (const d of av.data?.sessions ?? []) m.set(d.date, [...(m.get(d.date) ?? []), d]);
    return m;
  }, [av.data]);
  const changeMonth = (n: number) => {
    const next = mo + n;
    setMo(next);
    setSel(next === 0 ? today : monthStart(today, next));
  };
  const put = (body: Record<string, unknown>, ok: string) =>
    api('PUT', a('/sessions'), { tourId: t.id, ...body }).then(
      () => (toast(ok), av.reload()),
      (e: Error) => toast(e.message, 'alert')
    );

  const cells: ReactNode[] = [];
  for (let i = 0; i < 42; i++) {
    const k = addDays(gridStart, i);
    const out = k.slice(0, 7) !== mStart.slice(0, 7);
    if (i >= 35 && out) break;
    const deps = (byDay.get(k) ?? []).filter((d) => !d.closed);
    const cap = deps.reduce((s, d) => s + d.cap, 0);
    const bk = deps.reduce((s, d) => s + d.booked, 0);
    const closed = !deps.length;
    const rule = !closed && t.rules.find((r) => ruleOn(r, k));
    const unit = t.priceUnit === 'group';
    cells.push(
      <button key={k} type="button" className={['day', out && 'out', k < today && 'past', closed && 'closed', cap && bk >= cap && 'sold', k === sel && 'sel', k === today && 'today'].filter(Boolean).join(' ')} aria-label={fmtK(k, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => setSel(k)}>
        <span className="dn">
          <span>{Number(k.slice(8))}</span>
          {rule && <em>{signed(rule.pct)}</em>}
        </span>
        {closed ? (
          <span className="ss">{active && av.data ? 'Closed' : ''}</span>
        ) : (
          <>
            <span className="ss">
              {deps.length} session{deps.length > 1 ? 's' : ''}
            </span>
            <Meter v={cap ? bk / cap : 0} />
            <span className="ct">{unit ? (bk ? 'Booked' : 'Open') : bk >= cap ? 'Sold out' : `${cap - bk} left`}</span>
          </>
        )}
      </button>
    );
  }
  const sdeps = byDay.get(sel) ?? [];
  const isToday = sel === today;
  const sharedWith = t.resource ? ed.tours.filter((x) => x.id !== t.id && x.status === 'active' && (x.resource === t.resource || x.schedules.some((s) => s.resource === t.resource))) : [];
  const sessionMenu = (d: Departure) => [
    { label: 'Open manifest', icon: 'users', onClick: () => go(`${base}/bookings?date=${d.date}&dep=${encodeURIComponent(d.key)}`) },
    ...(edit
      ? [
          { label: 'Edit session', icon: 'edit', onClick: () => setDlg({ k: 'edit', dep: d }) },
          { label: 'Change guide', icon: 'user', onClick: () => setDlg({ k: 'guide', dep: d }) },
          { label: 'Override price', icon: 'dollar', onClick: () => setDlg({ k: 'price', dep: d }) }
        ]
      : []),
    { label: 'Message booked guests', icon: 'sms', onClick: () => shared.message({ sessions: [d.key], label: `${t.name} · ${fmtK(d.date, { month: 'short', day: 'numeric' })}, ${time12(d.time)}`, count: d.guests }) },
    ...(edit
      ? [
          'sep' as const,
          d.closed ? { label: 'Reopen session', icon: 'refresh', onClick: () => put({ date: d.date, time: d.time, closed: false }, `${time12(d.time)} session reopened`) } : { label: 'Close session…', icon: 'ban', danger: true, onClick: () => setDlg({ k: 'shut', dep: d }) },
          ...(can('refunds', 'full') && !d.closed ? [{ label: 'Cancel for weather…', icon: 'cloud', danger: true, onClick: () => setDlg({ k: 'weather', dep: d }) }] : [])
        ]
      : [])
  ];

  return (
    <>
      {!resale && edit && (
        <div className="row" style={{ marginBottom: 14 }}>
          <Btn icon="calplus" kind="primary" onClick={() => setDlg({ k: 'sched' })}>Add availability</Btn>
          <Btn icon="plus" onClick={() => setDlg({ k: 'one', date: sel })}>Add one-off session</Btn>
          <Btn icon="sliders" onClick={() => setDlg({ k: 'bulk' })}>Bulk edit sessions</Btn>
          <Btn icon="ban" onClick={() => setDlg({ k: 'close' })}>Close dates</Btn>
        </div>
      )}
      <div className="grid g-main-wide">
        <section className="card">
          <div className="card-h">
            <div className="row tight">
              <Btn size="sm" icon="chevl" title="Previous month" onClick={() => changeMonth(-1)} />
              <Btn size="sm" icon="chevr" title="Next month" onClick={() => changeMonth(1)} />
            </div>
            <h2>{fmtK(mStart, { month: 'long', year: 'numeric' })}</h2>
            {active && <Live />}
          </div>
          <div className="card-b">
            {resale && (
              <>
                <Callout tone="info" icon="refresh">
                  <b>Availability comes from {t.resale.supplier}.</b> Their schedule sets the sessions you can sell, and their seat counts are shared with every channel. You can still close dates for your own channels.
                </Callout>
                <div style={{ height: 12 }} />
              </>
            )}
            <div className="cal" style={av.loading && !av.data ? { opacity: 0.5 } : undefined}>
              {DOW.map((d) => (
                <div className="dow" key={d}>
                  {d}
                </div>
              ))}
              {cells}
            </div>
            <div className="legend muted" style={{ marginTop: 12 }}>
              <span>
                <i style={{ background: 'color-mix(in oklab,var(--accent) 16%,var(--panel-2))' }} />
                Open seats
              </span>
              <span>
                <i style={{ background: 'var(--accent)' }} />
                Booked
              </span>
              <span>
                <i style={{ background: 'var(--ink)' }} />
                Sold out
              </span>
              <span>
                <i style={{ background: 'repeating-linear-gradient(135deg,var(--panel),var(--panel) 2px,var(--line-2) 2px,var(--line-2) 4px)' }} />
                Closed
              </span>
              <span>
                <em style={{ fontStyle: 'normal', fontSize: 10.5, fontWeight: 600, color: 'var(--accent-text)', background: 'var(--accent-soft)', borderRadius: 99, padding: '0 6px' }}>+15%</em>
                Price rule
              </span>
            </div>
          </div>
        </section>
        <div className="stack">
          <section className="card">
            <div className="card-h">
              <h2>{fmtK(sel, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
              {!resale && edit && <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'one', date: sel })}>Add session</Btn>}
            </div>
            <div className="card-b flush">
              {sdeps.length ? (
                sdeps.map((d) => (
                  <div key={d.key} className={`slot ${flash.has(d.key) ? 'flash' : ''}`} style={d.closed ? { opacity: 0.6 } : undefined}>
                    <span className="tt">{time12(d.time)}</span>
                    <div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr max-content', gap: 10, alignItems: 'center' }}>
                        {d.closed ? <Pill tone="mute">Closed</Pill> : <Meter v={d.cap ? d.booked / d.cap : 0} />}
                        <b className="num">
                          {d.booked}/{d.cap}
                        </b>
                      </div>
                      <div className="meta">
                        {[d.resource || t.resource, d.guide || 'No guide yet'].filter(Boolean).join(' · ')}
                        {d.held ? ` · ${d.held} seats held in carts` : ''}
                        {d.extra ? ' · One-off' : ''}
                        {d.prices ? ' · Custom prices' : ''}
                      </div>
                    </div>
                    <span className="row tight">
                      {!resale && edit && !d.closed && (
                        <span className="stepper" title="Capacity">
                          <button type="button" aria-label="Lower capacity" disabled={d.cap <= Math.max(1, d.booked + d.held)} onClick={() => put({ date: d.date, time: d.time, cap: d.cap - 1 }, `Capacity lowered to ${d.cap - 1} for this session`)}>
                            <Icon n="minus" cls="sm" />
                          </button>
                          <b>{d.cap}</b>
                          <button type="button" aria-label="Raise capacity" onClick={() => put({ date: d.date, time: d.time, cap: d.cap + 1 }, `Capacity raised to ${d.cap + 1} for this session`)}>
                            <Icon n="plus" cls="sm" />
                          </button>
                        </span>
                      )}
                      <PopMenu align="right" items={sessionMenu(d)} trigger={({ toggle, ref }) => <button ref={ref} type="button" className="btn sm" title="Session options" aria-label="Session options" onClick={toggle}><Icon n="more" /></button>} />
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted" style={{ padding: 16 }}>
                  {!av.data ? 'Loading…' : active ? 'No sessions. This date is closed.' : 'Publish the tour to open sessions.'}
                </p>
              )}
            </div>
            {isToday && sdeps.length > 0 && (
              <div className="card-f">
                <span className="muted" style={{ fontSize: 12.5 }}>Updates as bookings arrive from every channel</span>
              </div>
            )}
          </section>
          {!resale && (
            <>
              <section className="card">
                <div className="card-h">
                  <h2>Schedules</h2>
                  {edit && <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'sched' })}>Add</Btn>}
                </div>
                <div className="card-b flush">
                  {t.schedules.map((s) => (
                    <div className="item-row" key={s.id}>
                      <span className="ico-tile">
                        <Icon n="repeat" />
                      </span>
                      <span className="grow">
                        <b>{s.name}</b>
                        <span className="sub">
                          {dowsLabel(s.dows)} · {s.times.map(time12).join(', ')}
                        </span>
                        <span className="sub">
                          {rangeLabel(s.from, s.to)} · {s.cap === 1 ? 'one booking per slot' : `${s.cap} seats`} · {s.resource || t.resource}
                        </span>
                      </span>
                      {edit && <Btn size="sm" onClick={() => setDlg({ k: 'sched', id: s.id })}>Edit</Btn>}
                    </div>
                  ))}
                  {!t.schedules.length && <p className="muted" style={{ padding: 16 }}>No schedules yet. Add availability to open sessions.</p>}
                  {sharedWith.length > 0 && (
                    <div style={{ padding: '0 16px 14px' }}>
                      <Callout tone="warn" icon="boat">
                        <b>Shared {/boat|catamaran|zodiac/i.test(t.resource) ? 'boat' : 'resource'}.</b> {t.resource} also runs {sharedWith.map((x) => x.name).join(', ')}. Keep start times apart so the two tours don’t need it at the same time.
                      </Callout>
                    </div>
                  )}
                </div>
              </section>
              <section className="card">
                <div className="card-h">
                  <h2>Closed dates</h2>
                  {edit && <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'close' })}>Add</Btn>}
                </div>
                <div className="card-b flush">
                  {t.closures.map((c, i) => (
                    <div className="item-row" key={c.name + c.date + i}>
                      <span className="ico-tile">
                        <Icon n="ban" />
                      </span>
                      <span className="grow">
                        <b>{c.name}</b>
                        <span className="sub">
                          {fmtClosure(c.date)}
                          {c.to && c.to !== c.date ? ` – ${fmtClosure(c.to)}` : ''}
                          {c.date.length === 5 ? ' · every year' : ''}
                        </span>
                      </span>
                      {edit && <XBtn onClick={() => save({ closures: t.closures.filter((_, j) => j !== i) }, 'Dates reopened')} />}
                    </div>
                  ))}
                  {!t.closures.length && <p className="muted" style={{ padding: 16 }}>No closed dates.</p>}
                </div>
              </section>
              <Card title="Booking cutoffs" actions={<Btn size="sm" kind="ghost" onClick={() => ed.goTab('rules')}>Change</Btn>}>
                <Dl
                  items={[
                    ['Book until', `${t.bookingRules.cutoffMinutes >= 60 ? `${t.bookingRules.cutoffMinutes / 60} hour${t.bookingRules.cutoffMinutes === 60 ? '' : 's'}` : `${t.bookingRules.cutoffMinutes} minutes`} before departure`],
                    ['Book up to', `${t.bookingRules.horizonDays} days ahead`],
                    ['Resource', `${t.resource || '—'} · ${t.schedules[0]?.cap ?? t.capacity} seats`]
                  ]}
                />
              </Card>
            </>
          )}
        </div>
      </div>
      {dlg?.k === 'sched' && <ScheduleModal ed={ed} id={dlg.id} today={today} onClose={() => setDlg(null)} />}
      {dlg?.k === 'one' && <OneOffModal ed={ed} date={dlg.date} onClose={() => setDlg(null)} onDone={(k) => (setSel(k), av.reload())} />}
      {dlg?.k === 'bulk' && <BulkModal ed={ed} today={today} onClose={() => setDlg(null)} onDone={() => av.reload()} />}
      {dlg?.k === 'close' && <ClosureModal ed={ed} today={today} onClose={() => setDlg(null)} />}
      {dlg && 'dep' in dlg && dlg.k === 'edit' && <SessionModal ed={ed} dep={dlg.dep} onClose={() => setDlg(null)} onDone={() => av.reload()} />}
      {dlg && 'dep' in dlg && dlg.k === 'guide' && <GuideModal ed={ed} dep={dlg.dep} onClose={() => setDlg(null)} onDone={() => av.reload()} />}
      {dlg && 'dep' in dlg && dlg.k === 'price' && <SessionPriceModal ed={ed} dep={dlg.dep} onClose={() => setDlg(null)} onDone={() => av.reload()} />}
      {dlg && 'dep' in dlg && (dlg.k === 'shut' || dlg.k === 'weather') && <CloseSessionModal ed={ed} dep={dlg.dep} weather={dlg.k === 'weather'} onClose={() => setDlg(null)} onDone={() => av.reload()} />}
    </>
  );
}

/* ---------- "Add availability": one dialog creates sessions across days, months or years ---------- */

function countSessions(o: { from: string; to: string; dows: number[]; times: string[]; closures: Tour['closures']; skip: string[]; hol: boolean }) {
  const end = o.to || addDays(o.from, 364);
  const months: { k: string; n: number }[] = [];
  let n = 0;
  let days = 0;
  const closed = (k: string) => {
    const md = k.slice(5);
    if (o.skip.includes(k)) return true;
    if (o.hol && HOLIDAYS.includes(md)) return true;
    return o.closures.some((c) => (!c.to || c.to === c.date ? c.date === k || c.date === md : c.date.length === 5 ? (c.date <= c.to! ? md >= c.date && md <= c.to! : md >= c.date || md <= c.to!) : k >= c.date && k <= c.to!));
  };
  for (let k = o.from; k <= end && days < 1100; k = addDays(k, 1)) {
    days++;
    const mk = fmtK(k, { month: 'short', year: '2-digit' });
    let m = months[months.length - 1];
    if (!m || m.k !== mk) months.push((m = { k: mk, n: 0 }));
    if (!o.dows.includes(dowOf(k)) || closed(k)) continue;
    m.n += o.times.length;
    n += o.times.length;
  }
  return { n, days, months, open: !o.to };
}
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function ScheduleModal({ ed, id, today, onClose }: { ed: Ed; id?: string; today: string; onClose: () => void }) {
  const { t, save, resources, guides, tours } = ed;
  const toast = useToast();
  const confirm = useConfirm();
  const s = t.schedules.find((x) => x.id === id);
  const [name, setName] = useState(s?.name ?? '');
  const [from, setFrom] = useState(s?.from ?? today);
  const [to, setTo] = useState(s ? s.to : addDays(today, 364));
  const [preset, setPreset] = useState('');
  const [dows, setDows] = useState<number[]>(s?.dows ?? [1, 2, 3, 4, 5, 6, 0]);
  const [times, setTimes] = useState<string[]>(s?.times ?? (t.times.length ? t.times : ['09:00']));
  const [tm, setTm] = useState('14:00');
  const [rep, setRep] = useState({ a: '08:00', b: '16:00', step: 60 });
  const [cap, setCap] = useState(String(s?.cap ?? (t.priceUnit === 'group' ? 1 : t.capacity)));
  const [res, setRes] = useState(s?.resource || t.resource);
  const [guide, setGuide] = useState(s?.guide ?? '');
  const [hol, setHol] = useState(false);
  const [skip, setSkip] = useState<string[]>([]);
  const [sk, setSk] = useState('');
  const { busy, run } = useBusy();
  const c = countSessions({ from, to, dows, times, closures: t.closures, skip, hol });
  const seats = c.n * (Number(cap) || 0);
  const presets: [string, string, () => string][] = [
    ['3m', 'Next 3 months', () => addDays(today, 91)],
    ['eoy', 'Rest of this year', () => `${today.slice(0, 4)}-12-31`],
    ['12m', 'Next 12 months', () => addDays(today, 364)],
    ['2y', 'Next 2 years', () => addDays(today, 729)],
    ['open', 'No end date', () => '']
  ];
  // Other active tours on the same boat or vehicle, and how many of these start times overlap theirs.
  const others = tours.filter((x) => x.id !== t.id && x.status === 'active' && res && (x.resource === res || x.schedules.some((y) => y.resource === res)));
  const clash = times.filter((a) => others.some((x) => x.schedules.flatMap((y) => y.times).some((b) => toMin(a) < toMin(b) + x.durationMinutes && toMin(b) < toMin(a) + t.durationMinutes))).length;
  const go = () =>
    run(async () => {
      const sched = { id: s?.id ?? `s${Date.now().toString(36)}`, name: name.trim() || (dows.length === 7 ? 'Daily' : dows.length === 5 && !dows.includes(0) && !dows.includes(6) ? 'Weekdays' : 'Custom schedule'), from, to, dows: [...dows].sort(), times: [...times].sort(), cap: Math.max(1, Number(cap) || 1), resource: res, guide };
      const schedules = s ? t.schedules.map((x) => (x.id === s.id ? sched : x)) : [...t.schedules, sched];
      const closures = [...t.closures, ...skip.map((k) => ({ name: 'Skipped', date: k })), ...(hol ? HOLIDAYS.filter((h) => !t.closures.some((x) => x.date === h)).map((h) => ({ name: 'Holiday', date: h })) : [])];
      const r = await save({ schedules, closures });
      if (r) {
        toast(s ? `Schedule saved · ${c.n.toLocaleString()} sessions` : `${c.n.toLocaleString()} sessions created · on sale everywhere`, 'calplus');
        onClose();
      }
    });
  const del = async () => {
    if (!s || !(await confirm({ title: 'Delete this schedule?', body: <p>Its future sessions stop selling. Bookings already made on them are kept, so no guest is affected.</p>, ok: 'Delete schedule', danger: true }))) return;
    if (await save({ schedules: t.schedules.filter((x) => x.id !== s.id) }, 'Schedule deleted · existing bookings kept')) onClose();
  };
  const dowBtn = (d: number) => (
    <button key={d} type="button" className={dows.includes(d) ? 'on' : ''} aria-pressed={dows.includes(d)} onClick={() => setDows(dows.includes(d) ? dows.filter((x) => x !== d) : [...dows, d])}>
      {DOW[d]!.slice(0, 2)}
    </button>
  );
  return (
    <Modal
      wide
      title={s ? `Edit schedule · ${s.name}` : `Add availability · ${t.name}`}
      onClose={onClose}
      foot={
        <>
          {s && <Btn kind="ghost danger" onClick={del}>Delete schedule</Btn>}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!c.n} onClick={go}>
            {s ? 'Save schedule' : `Create ${c.n.toLocaleString()} sessions`}
          </Btn>
        </>
      }
    >
      <div className="split2">
        <div className="stack">
          <Field label="Schedule name" hint="Only your team sees this">
            <input className="in" value={name} placeholder="e.g. Winter weekdays" onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="field">
            <label>Dates</label>
            <div className="row tight">
              {presets.map(([k, l, end]) => (
                <button
                  key={k}
                  type="button"
                  className="chip"
                  style={preset === k ? { background: 'var(--primary)', color: 'var(--primary-ink)', borderColor: 'var(--primary)' } : undefined}
                  onClick={() => {
                    setPreset(k);
                    setFrom(today);
                    setTo(end());
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
            <div className="fgrid" style={{ marginTop: 8 }}>
              <input className="in" type="date" value={from} aria-label="From" onChange={(e) => setFrom(e.target.value)} />
              <input className="in" type="date" value={to} aria-label="To" onChange={(e) => setTo(e.target.value)} />
            </div>
            <span className="hint">{c.open ? `No end date: sessions roll forward automatically, ${t.bookingRules.horizonDays} days ahead at a time` : `${c.days.toLocaleString()} days`}</span>
          </div>
          <div className="field">
            <label>Days of the week</label>
            <div className="dow-pick">{[1, 2, 3, 4, 5, 6, 0].map(dowBtn)}</div>
            <div className="row tight" style={{ marginTop: 6 }}>
              <button type="button" className="chip" onClick={() => setDows([1, 2, 3, 4, 5, 6, 0])}>Every day</button>
              <button type="button" className="chip" onClick={() => setDows([1, 2, 3, 4, 5])}>Weekdays</button>
              <button type="button" className="chip" onClick={() => setDows([6, 0])}>Weekends</button>
            </div>
          </div>
          <div className="field">
            <label>Start times</label>
            <div className="chips-x">
              {times.length ? (
                [...times].sort().map((x) => (
                  <span className="chip" key={x}>
                    {time12(x)}
                    <button type="button" aria-label={`Remove ${time12(x)}`} onClick={() => setTimes(times.filter((y) => y !== x))}>
                      <Icon n="x" cls="sm" />
                    </button>
                  </span>
                ))
              ) : (
                <span className="notice">Add at least one start time</span>
              )}
            </div>
            <div className="row tight" style={{ marginTop: 8, flexWrap: 'nowrap' }}>
              <input className="in" type="time" value={tm} style={{ width: 140 }} onChange={(e) => setTm(e.target.value)} />
              <Btn size="sm" icon="plus" onClick={() => tm && !times.includes(tm) && setTimes([...times, tm])}>Add time</Btn>
            </div>
            <details style={{ marginTop: 8 }}>
              <summary className="notice" style={{ cursor: 'pointer' }}>Repeat every few minutes or hours…</summary>
              <div className="row tight" style={{ marginTop: 8, flexWrap: 'nowrap' }}>
                From <input className="in" type="time" value={rep.a} style={{ width: 120 }} onChange={(e) => setRep({ ...rep, a: e.target.value })} /> to <input className="in" type="time" value={rep.b} style={{ width: 120 }} onChange={(e) => setRep({ ...rep, b: e.target.value })} /> every{' '}
                <select className="sel" style={{ width: 'auto' }} value={rep.step} onChange={(e) => setRep({ ...rep, step: Number(e.target.value) })}>
                  <option value={30}>30 min</option>
                  <option value={60}>1 hour</option>
                  <option value={90}>90 min</option>
                  <option value={120}>2 hours</option>
                </select>
                <Btn
                  size="sm"
                  onClick={() => {
                    const out: string[] = [];
                    for (let m = toMin(rep.a); m <= toMin(rep.b) && out.length < 24; m += rep.step) out.push(fromMin(m));
                    setTimes(out);
                  }}
                >
                  Fill
                </Btn>
              </div>
            </details>
          </div>
          <div className="fgrid">
            <Field label="Seats per session" hint={t.priceUnit === 'group' ? 'Private: one booking per session' : ''}>
              <input className="in" type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} />
            </Field>
            <Field label="Boat or vehicle">
              <select className="sel" value={res} onChange={(e) => setRes(e.target.value)}>
                {resources.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
            <Field label="Guide">
              <select className="sel" value={guide} onChange={(e) => setGuide(e.target.value)}>
                <option value="">Assign later</option>
                {guides.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field">
            <label>Skip</label>
            <div className="stack sm">
              <Check label="US federal and Hawaii state holidays" on={hol} onChange={setHol} />
              <Check label={`Closed dates already set on this tour${t.closures.length ? ` (${t.closures.slice(0, 2).map((x) => fmtClosure(x.date)).join(', ')})` : ''}`} on disabled onChange={() => {}} />
            </div>
            <div className="chips-x" style={{ marginTop: 6 }}>
              {skip.map((k) => (
                <span className="chip" key={k}>
                  {fmtK(k)}
                  <button type="button" aria-label="Don’t skip" onClick={() => setSkip(skip.filter((x) => x !== k))}>
                    <Icon n="x" cls="sm" />
                  </button>
                </span>
              ))}
            </div>
            <div className="row tight" style={{ marginTop: 6, flexWrap: 'nowrap' }}>
              <input className="in" type="date" value={sk} style={{ width: 170 }} onChange={(e) => setSk(e.target.value)} />
              <Btn size="sm" onClick={() => sk && !skip.includes(sk) && setSkip([...skip, sk])}>Skip date</Btn>
            </div>
          </div>
        </div>
        <div className="stack" style={{ position: 'sticky', top: 0, alignSelf: 'start' }}>
          <div className="sumbox">
            <span className="notice">This creates</span>
            <span className="big num">
              {c.n.toLocaleString()} session{c.n === 1 ? '' : 's'}
            </span>
            <span className="notice">{c.open ? `Over the first 12 months, then it keeps going · ${seats.toLocaleString()} seats a year` : `Across ${c.days.toLocaleString()} days · ${seats.toLocaleString()} seats in total`}</span>
          </div>
          <div>
            <div className="lbl" style={{ marginBottom: 8 }}>Sessions per month</div>
            <div className="mgrid">
              {c.months.slice(0, 24).map((m) => (
                <div key={m.k} className={m.n ? '' : 'zero'}>
                  <b>{m.n}</b>
                  {m.k}
                </div>
              ))}
              {c.months.length > 24 && (
                <div>
                  <b>+{c.months.length - 24}</b>more months
                </div>
              )}
            </div>
          </div>
          {!times.length || !dows.length ? (
            <Callout tone="warn" icon="alert">Pick at least one day and one start time.</Callout>
          ) : others.length ? (
            <Callout tone={clash ? 'warn' : 'ok'} icon="boat">
              <b>{res} is shared</b> with {others.map((x) => x.name).join(', ')}. {clash ? `${clash} of these start times overlap their departures. Keep them apart so both tours aren’t sold at the same time.` : 'No overlapping start times.'}
            </Callout>
          ) : null}
          <p className="notice">Existing bookings are never moved. Sessions that already exist at the same time are kept, not duplicated. You can close or change single sessions later from the calendar.</p>
        </div>
      </div>
    </Modal>
  );
}

const ChannelChecks = ({ ch, set }: { ch: { web: boolean; pos: boolean; resale: boolean }; set: (v: { web: boolean; pos: boolean; resale: boolean }) => void }) => (
  <div className="field">
    <label>Sell on</label>
    <div className="row">
      <Check label="Websites and embeds" on={ch.web} onChange={(v) => set({ ...ch, web: v })} />
      <Check label="Point of sale" on={ch.pos} onChange={(v) => set({ ...ch, pos: v })} />
      <Check label="Resellers" on={ch.resale} onChange={(v) => set({ ...ch, resale: v })} />
    </div>
  </div>
);

function OneOffModal({ ed, date, onClose, onDone }: { ed: Ed; date: string; onClose: () => void; onDone: (k: string) => void }) {
  const { t, guides } = ed;
  const { a } = useAcct();
  const [d, setD] = useState(date);
  const [tm, setTm] = useState('19:30');
  const [cap, setCap] = useState(String(t.schedules[0]?.cap ?? t.capacity));
  const [guide, setGuide] = useState('');
  const [note, setNote] = useState('');
  const [ch, setCh] = useState({ web: true, pos: true, resale: true });
  const { busy, run } = useBusy();
  const go = () =>
    run(async () => {
      await api('PUT', a('/sessions'), { tourId: t.id, date: d, time: tm, extra: true, closed: false, cap: Number(cap) || 1, guide, note, channels: ch.web && ch.pos && ch.resale ? null : ch });
      onDone(d);
      onClose();
    }, `${time12(tm)} session added on ${fmtK(d)} · on sale now`);
  return (
    <Modal
      title="Add one-off session"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={go}>Add session</Btn>
        </>
      }
    >
      <p className="muted">An extra departure on a single date, outside the regular schedule.</p>
      <div className="fgrid">
        <Field label="Date">
          <input className="in" type="date" value={d} onChange={(e) => setD(e.target.value)} />
        </Field>
        <Field label="Start time">
          <input className="in" type="time" value={tm} onChange={(e) => setTm(e.target.value)} />
        </Field>
        <Field label="Seats">
          <input className="in" type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} />
        </Field>
        <Field label="Guide">
          <select className="sel" value={guide} onChange={(e) => setGuide(e.target.value)}>
            <option value="">Assign later</option>
            {guides.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </Field>
      </div>
      <ChannelChecks ch={ch} set={setCh} />
      <Field label="Note for crew">
        <input className="in" value={note} placeholder="e.g. Private group of 30 booked by phone" onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

function BulkModal({ ed, today, onClose, onDone }: { ed: Ed; today: string; onClose: () => void; onDone: () => void }) {
  const { t, guides } = ed;
  const { a } = useAcct();
  const toast = useToast();
  const allTimes = [...new Set(t.schedules.flatMap((s) => s.times))].sort();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 30));
  const [dows, setDows] = useState([1, 2, 3, 4, 5, 6, 0]);
  const [times, setTimes] = useState(allTimes);
  const [change, setChange] = useState<'cap' | 'guide' | 'close' | 'reopen'>('cap');
  const [value, setValue] = useState(String(Math.max(1, (t.schedules[0]?.cap ?? t.capacity) - 9)));
  const { busy, run } = useBusy();
  let n = 0;
  for (let k = from; k <= to && n < 100000; k = addDays(k, 1)) if (dows.includes(dowOf(k))) for (const s of t.schedules) if (k >= s.from && (!s.to || k <= s.to) && s.dows.includes(dowOf(k))) n += s.times.filter((x) => times.includes(x)).length;
  const go = () =>
    run(async () => {
      const r = await api<{ changed: number; skipped: string[] }>('POST', a('/sessions/bulk'), { tourId: t.id, from, to, dows, times, change, value });
      toast(`${r.changed} session${r.changed === 1 ? '' : 's'} updated${r.skipped.length ? ` · ${r.skipped.length} skipped (more guests than the new capacity)` : ''}`);
      onDone();
      onClose();
    });
  return (
    <Modal
      wide
      title={`Bulk edit sessions · ${t.name}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!n || !times.length || ((change === 'cap' || change === 'guide') && !value)} onClick={go}>Apply changes</Btn>
        </>
      }
    >
      <p className="muted">Change many existing sessions at once, like lowering capacity for a boat in dry dock or assigning a guide for a season.</p>
      <div className="fgrid">
        <Field label="From">
          <input className="in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <input className="in" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <div className="field">
        <label>Days</label>
        <div className="dow-pick">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} type="button" className={dows.includes(d) ? 'on' : ''} aria-pressed={dows.includes(d)} onClick={() => setDows(dows.includes(d) ? dows.filter((x) => x !== d) : [...dows, d])}>
              {DOW[d]!.slice(0, 2)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Start times</label>
        <div className="row">
          {allTimes.map((x) => (
            <Check key={x} label={time12(x)} on={times.includes(x)} onChange={(v) => setTimes(v ? [...times, x] : times.filter((y) => y !== x))} />
          ))}
        </div>
      </div>
      <div className="fgrid">
        <Field label="Change">
          <select className="sel" value={change} onChange={(e) => setChange(e.target.value as typeof change)}>
            <option value="cap">Capacity</option>
            <option value="guide">Guide</option>
            <option value="close">Close sessions</option>
            <option value="reopen">Reopen closed sessions</option>
          </select>
        </Field>
        {change === 'cap' && (
          <Field label="New value">
            <input className="in" type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        {change === 'guide' && (
          <Field label="New value">
            <select className="sel" value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Pick a guide</option>
              {guides.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <div className="sumbox">
        <span className="notice">Affects</span>
        <span className="big num">{n.toLocaleString()} sessions</span>
        <span className="notice">Nobody is bumped: if a session has more guests than the new capacity, it’s skipped and listed for you.</span>
      </div>
    </Modal>
  );
}

function ClosureModal({ ed, today, onClose }: { ed: Ed; today: string; onClose: () => void }) {
  const { t, save, tours } = ed;
  const { a } = useAcct();
  const toast = useToast();
  const [name, setName] = useState('');
  const [from, setFrom] = useState(addDays(today, 14));
  const [to, setTo] = useState(addDays(today, 16));
  const [yearly, setYearly] = useState(false);
  const [boat, setBoat] = useState(false);
  const { busy, run } = useBusy();
  const sameBoat = tours.filter((x) => x.id !== t.id && x.resource && x.resource === t.resource && x.status === 'active');
  const deps = useLoad((s) => (to >= from && daysBetween(from, to) <= 120 ? get<{ departures: Departure[] }>(a(`/departures?date=${from}&to=${to}&tourId=${t.id}`), s) : Promise.resolve({ departures: [] as Departure[] })), [from, to]);
  const guests = (deps.data?.departures ?? []).reduce((s, d) => s + d.guests, 0);
  const go = () =>
    run(async () => {
      const c = yearly ? { name: name.trim() || 'Closed', date: from.slice(5), to: to.slice(5) } : { name: name.trim() || 'Closed', date: from, to };
      const r = await save({ closures: [...t.closures, c] });
      if (!r) return;
      if (boat) for (const o of sameBoat) await api('PATCH', a(`/tours/${o.id}`), { closures: [...o.closures, c] });
      toast(guests ? `Dates closed · ${guests} booked guest${guests === 1 ? '' : 's'} to move or refund from Bookings` : 'Dates closed');
      onClose();
    });
  return (
    <Modal
      title="Close dates"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={to < from} onClick={go}>Close dates</Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name" cls="full">
          <input className="in" value={name} placeholder="e.g. Boat maintenance" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="From">
          <input className="in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <input className="in" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <ToggleRow title="Repeat every year" sub="For holidays" on={yearly} onChange={setYearly} />
      {sameBoat.length > 0 && <ToggleRow title={`Close all tours on ${/boat|catamaran/i.test(t.resource) ? 'this boat' : t.resource}`} sub={`Also closes ${sameBoat.map((x) => x.name).join(', ')}`} on={boat} onChange={setBoat} />}
      {guests > 0 && (
        <Callout tone="warn" icon="users">
          <b>{guests} guests are booked</b> on these dates. Their bookings stay; move them to another date or cancel with a refund from Bookings.
        </Callout>
      )}
    </Modal>
  );
}

/* ---------- one session ---------- */

const sessionTitle = (d: Departure) => `${fmtK(d.date)}, ${time12(d.time)}`;

function SessionModal({ ed, dep, onClose, onDone }: { ed: Ed; dep: Departure; onClose: () => void; onDone: () => void }) {
  const { t, guides } = ed;
  const { a } = useAcct();
  const [cap, setCap] = useState(String(dep.cap));
  const [guide, setGuide] = useState(dep.guide);
  const [note, setNote] = useState(dep.note);
  const [ch, setCh] = useState({ web: true, pos: true, resale: true });
  const { busy, run } = useBusy();
  const go = () =>
    run(async () => {
      await api('PUT', a('/sessions'), { tourId: t.id, date: dep.date, time: dep.time, cap: Number(cap), guide, note, channels: ch.web && ch.pos && ch.resale ? null : ch });
      onDone();
      onClose();
    }, 'Session updated · changes live on every channel');
  return (
    <Modal
      title={`Session · ${sessionTitle(dep)}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={Number(cap) < dep.booked + dep.held} onClick={go}>Save session</Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Seats" hint={`${dep.booked} booked${dep.held ? ` · ${dep.held} held` : ''}`}>
          <input className="in" type="number" min={dep.booked + dep.held} value={cap} onChange={(e) => setCap(e.target.value)} />
        </Field>
        <Field label="Guide">
          <select className="sel" value={guide} onChange={(e) => setGuide(e.target.value)}>
            <option value="">Assign later</option>
            {[...new Set([...guides, dep.guide].filter(Boolean))].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </Field>
      </div>
      <ChannelChecks ch={ch} set={setCh} />
      <Field label="Note for crew">
        <input className="in" value={note} placeholder="Shows on the manifest" onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

function GuideModal({ ed, dep, onClose, onDone }: { ed: Ed; dep: Departure; onClose: () => void; onDone: () => void }) {
  const { t, guides } = ed;
  const { a } = useAcct();
  const [g, setG] = useState(dep.guide);
  const day = useLoad((s) => get<{ departures: Departure[] }>(a(`/departures?date=${dep.date}`), s), [dep.date]);
  const { busy, run } = useBusy();
  const busyWith = (name: string) => (day.data?.departures ?? []).filter((d) => d.guide === name && d.key !== dep.key);
  const go = () =>
    run(async () => {
      await api('PUT', a('/sessions'), { tourId: t.id, date: dep.date, time: dep.time, guide: g });
      onDone();
      onClose();
    }, 'Guide assigned');
  return (
    <Modal
      title="Change guide"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={go}>Assign</Btn>
        </>
      }
    >
      <p className="muted">
        {t.name} · {sessionTitle(dep)}
      </p>
      <div className="stack sm">
        {[...new Set([...guides, dep.guide].filter(Boolean))].map((name) => {
          const other = busyWith(name);
          return <Opt key={name} name="gd" on={g === name} onPick={() => setG(name)} title={name} sub={other.length ? `On ${other.map((d) => `${d.tour.name} at ${time12(d.time)}`).join(', ')}` : 'Free all day'} />;
        })}
      </div>
    </Modal>
  );
}

function SessionPriceModal({ ed, dep, onClose, onDone }: { ed: Ed; dep: Departure; onClose: () => void; onDone: () => void }) {
  const { t } = ed;
  const { a } = useAcct();
  const list = t.priceUnit === 'group' ? [{ id: 'unit', name: 'Private boat', price: t.priceFrom }] : t.tickets.filter((k) => k.on);
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(list.map((k) => [k.id, String((dep.prices?.[k.id] ?? k.price) / 100)])));
  const { busy, run } = useBusy();
  const go = (reset = false) =>
    run(async () => {
      const prices = Object.fromEntries(list.map((k) => [k.id, Math.round(Number(v[k.id] || 0) * 100)]).filter(([id, p]) => p !== list.find((k) => k.id === id)!.price));
      await api('PUT', a('/sessions'), { tourId: t.id, date: dep.date, time: dep.time, prices: reset || !Object.keys(prices).length ? null : prices });
      onDone();
      onClose();
    }, reset ? 'Session back to tour prices' : 'Price override set for this session');
  return (
    <Modal
      title="Override price for this session"
      onClose={onClose}
      foot={
        <>
          {dep.prices && <Btn kind="ghost" onClick={() => go(true)}>Use tour prices</Btn>}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={() => go()}>Set prices</Btn>
        </>
      }
    >
      <p className="muted">{sessionTitle(dep)} only. Price rules like holiday pricing still apply on top.</p>
      <div className="card">
        {list.map((k) => (
          <div className="item-row" key={k.id}>
            <span className="grow">
              <b>{k.name}</b>
              <span className="sub">Normally {money(k.price)}</span>
            </span>
            <div className="affix" style={{ width: 120 }}>
              <span>$</span>
              <input className="in" value={v[k.id]} inputMode="decimal" aria-label={`${k.name} price`} onChange={(e) => setV({ ...v, [k.id]: e.target.value })} />
            </div>
          </div>
        ))}
      </div>
      <p className="notice">Guests who already booked keep the price they paid.</p>
    </Modal>
  );
}

function CloseSessionModal({ ed, dep, weather, onClose, onDone }: { ed: Ed; dep: Departure; weather: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = ed;
  const { a, can } = useAcct();
  const toast = useToast();
  const [how, setHow] = useState<'refund' | 'keep'>(weather || can('refunds', 'full') ? 'refund' : 'keep');
  const [notify, setNotify] = useState(true);
  const { busy, run } = useBusy();
  const go = () =>
    run(async () => {
      if (dep.bookings && how === 'refund') {
        const r = await api<{ bookings: number; refunded: number }>('POST', a('/sessions/cancel'), { tourId: t.id, date: dep.date, time: dep.time, reason: weather ? 'Weather' : 'Session closed', refund: 'full', notify });
        toast(`Session cancelled · ${r.bookings} booking${r.bookings === 1 ? '' : 's'} refunded ${money(r.refunded, true)}${notify ? ' and notified' : ''}`);
      } else {
        await api('PUT', a('/sessions'), { tourId: t.id, date: dep.date, time: dep.time, closed: true });
        toast(`${time12(dep.time)} session closed`);
      }
      onDone();
      onClose();
    });
  return (
    <Modal
      title={weather ? 'Cancel session for weather' : 'Close this session?'}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>{weather ? 'Keep session' : 'Keep open'}</Btn>
          <Btn kind="danger" busy={busy} onClick={go}>{weather ? 'Cancel session and notify' : 'Close session'}</Btn>
        </>
      }
    >
      <p>
        {t.name} · {sessionTitle(dep)}
      </p>
      {dep.bookings ? (
        <>
          <Callout tone="warn" icon={weather ? 'cloud' : 'users'}>
            <b>{dep.guests} guests are booked.</b> {weather ? 'Everyone gets a full refund and a message saying why.' : 'Choose what happens to them.'}
          </Callout>
          {!weather && (
            <div className="stack sm">
              {can('refunds', 'full') && <Opt name="sc" on={how === 'refund'} onPick={() => setHow('refund')} title="Cancel with a full refund" sub="Guests get a message and their money back" />}
              <Opt name="sc" on={how === 'keep'} onPick={() => setHow('keep')} title="Keep their bookings and only stop new sales" />
            </div>
          )}
          {how === 'refund' && <ToggleRow title="Tell the guests" sub="By email and text" on={notify} onChange={setNotify} />}
        </>
      ) : (
        <p className="muted">No one is booked. The session disappears from every channel right away.</p>
      )}
    </Modal>
  );
}
