/**
 * Categories (`/categories`), ported from the mockup's `R.categories` in `mockup/assets/pages-catalog.js` (#22).
 *
 * - The table: a drag handle, the category (main image, tour count, gallery photo count), its page address and its
 *   status. Dragging a row (or focusing its handle and pressing ↑ / ↓) saves the new order with
 *   `POST /categories/order`; that order is the one websites list categories in (tiles, filters, the main menu made for
 *   a new site).
 * - The URL pattern card: each website's category prefix (`site.categoryPrefix`, `/activities` by default), read from
 *   `GET /categories/prefixes` so teammates without Websites access still see the addresses. Teammates who can edit
 *   websites change it here (`PATCH /sites/:s`), and the API redirects the old addresses (`movePrefix` in
 *   `services/api/src/sites.ts`).
 * - The drawer: name, address, intro text, main image, gallery, sort, visibility, the tours' manual order and SEO.
 */
import { useEffect, useState, type DragEvent } from 'react';
import { Crumbs, useAccount } from '../App.tsx';
import { api, get, type Category, type ImageRef, type Tour } from '../api.ts';
import { Btn, Callout, Card, Drawer, Empty, ErrorBox, Field, Icon, IconBtn, Loading, PageHead, Pill, Seg, Thumb, slugify, useAction, useConfirm, useLoad } from '../ui.tsx';
import { MediaPicker } from './Media.tsx';
import { Scene } from './tourKit.tsx';

type Draft = Omit<Category, 'id' | 'position'>;
type Prefix = { id: string; name: string; categoryPrefix: string; tourPrefix: string };
const blank = (): Draft => ({ name: '', slug: '', status: 'published', description: '', image: null, gallery: [], sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false } });
/** New websites start with this prefix (`createSite` in services/api/src/sites.ts). */
const DEFAULT_PREFIX = 'activities';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Categories() {
  const { acct, can } = useAccount();
  const a = acct.account.id;
  const cats = useLoad((s) => get<Category[]>(`/accounts/${a}/categories`, s), [a]);
  const tours = useLoad((s) => get<Tour[]>(`/accounts/${a}/tours`, s), [a]);
  const prefixes = useLoad((s) => get<Prefix[]>(`/accounts/${a}/categories/prefixes`, s), [a]);
  const [edit, setEdit] = useState<Category | 'new' | null>(null);
  const [order, setOrder] = useState<Category[] | null>(null);
  const run = useAction();
  const full = can('catalog', 'full');
  useEffect(() => setOrder(cats.data), [cats.data]);
  const count = (id: string) => tours.data?.filter((t) => t.categoryIds.includes(id)).length ?? 0;
  // The address shown in the table is the first website's; the URL pattern card lists every website's.
  const prefix = prefixes.data?.[0]?.categoryPrefix ?? DEFAULT_PREFIX;

  const move = async (from: number, to: number) => {
    if (!order || from === to || to < 0 || to >= order.length) return;
    const next = [...order];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setOrder(next);
    const ok = await run(() => api('POST', `/accounts/${a}/categories/order`, { ids: next.map((c) => c.id) }), 'Order saved');
    if (!ok) setOrder(order);
  };
  const drag = (i: number) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
      e.dataTransfer.setData('text/x-category', String(i));
      e.dataTransfer.effectAllowed = 'move';
      e.currentTarget.classList.add('dragging');
    },
    onDragEnd: (e: DragEvent<HTMLTableRowElement>) => e.currentTarget.classList.remove('dragging'),
    onDragOver: (e: DragEvent<HTMLTableRowElement>) => {
      if (!e.dataTransfer.types.includes('text/x-category')) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      const below = e.clientY >= r.top + r.height / 2;
      e.currentTarget.classList.toggle('drop-b', !below);
      e.currentTarget.classList.toggle('drop-a', below);
    },
    onDragLeave: (e: DragEvent<HTMLTableRowElement>) => e.currentTarget.classList.remove('drop-a', 'drop-b'),
    onDrop: (e: DragEvent<HTMLTableRowElement>) => {
      e.preventDefault();
      const after = e.currentTarget.classList.contains('drop-a');
      e.currentTarget.classList.remove('drop-a', 'drop-b');
      const from = Number(e.dataTransfer.getData('text/x-category'));
      if (Number.isNaN(from) || from === i) return;
      // Index in the list once the dragged row is taken out.
      const to = i + (after ? 1 : 0) - (from < i ? 1 : 0);
      void move(from, to);
    }
  });

  return (
    <>
      <Crumbs items={[[null, 'Categories']]} />
      <PageHead title="Categories" sub="Group tours into pages like “Snorkel & dive”. Each category gets its own page and URL on your websites.">
        {full && <Btn kind="primary" icon="plus" onClick={() => setEdit('new')}>New category</Btn>}
      </PageHead>
      {cats.error && <ErrorBox error={cats.error} retry={cats.reload} />}
      {!cats.data && !cats.error && <Loading />}
      {order && (
        <div className="grid g-main">
          {/* The mockup's card holds the table directly, without the padded card body. */}
          <section className="card">
            {order.length ? (
              <div className="tw">
                <table className="tbl cat-tbl">
                  <thead>
                    <tr>
                      {full && <th aria-label="Order" />}
                      <th>Category</th>
                      <th>Page address</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.map((c, i) => {
                      const n = count(c.id);
                      const g = c.gallery?.length ?? 0;
                      return (
                        <tr key={c.id} className="link" onClick={() => setEdit(c)} {...(full ? drag(i) : {})}>
                          {full && (
                            <td className="grip-cell" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="grip-btn muted"
                                title="Drag to reorder, or press ↑ and ↓"
                                aria-label={`Move ${c.name}. Position ${i + 1} of ${order.length}. Use the up and down arrow keys.`}
                                onKeyDown={(e) => {
                                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                  e.preventDefault();
                                  void move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                                }}
                              >
                                <Icon n="grip" cls="sm" />
                              </button>
                            </td>
                          )}
                          <td className="lead">
                            <span className="who-cell">
                              {c.image?.src ? <Thumb src={c.image.src} alt="" cls="thumb s40" /> : <span className="ico-tile"><Icon n="image" /></span>}
                              <span>
                                <b>{c.name}</b>
                                <span>
                                  {plural(n, 'tour')} · {g ? plural(g, 'gallery photo') : 'no gallery'}
                                </span>
                              </span>
                            </span>
                          </td>
                          <td>
                            <code>/{prefix}/{c.slug}</code>
                          </td>
                          <td>{c.status === 'published' ? <Pill tone="ok">Published</Pill> : <Pill tone="mute">Hidden</Pill>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon="layers" title="No categories yet">Create one, then tick it on each tour that belongs in it.</Empty>
            )}
          </section>
          <div className="stack">
            <UrlPattern sites={prefixes.data} error={prefixes.error} onSaved={prefixes.reload} />
            <Callout tone="info" icon="grip">
              {full ? 'Drag rows to set the order categories appear on your websites.' : 'Categories appear on your websites in this order.'} The main image and gallery are optional; without a
              main image, category tiles use the first tour’s cover photo.
            </Callout>
          </div>
        </div>
      )}
      {edit && (
        <CategoryDrawer
          cat={edit === 'new' ? null : edit}
          prefix={prefix}
          tours={tours.data ?? []}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            cats.reload();
            tours.reload();
          }}
        />
      )}
    </>
  );
}

/**
 * The mockup's "URL pattern" card. When every website uses the same prefix (the usual case) it's one field, and saving
 * changes `site.categoryPrefix` on all of them; when they differ, there's a field per website. The API adds a redirect
 * from every category's old address and repoints menu links (#22).
 */
function UrlPattern({ sites, error, onSaved }: { sites: Prefix[] | null; error: string | null; onSaved: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const editable = can('websites', 'full');
  if (error) return <Card title="URL pattern"><p className="muted">Couldn’t load your websites’ addresses.</p></Card>;
  if (!sites) return null;
  const shared = new Set(sites.map((s) => s.categoryPrefix)).size <= 1;
  // A row is one field: every website at once (key "all") or a single website.
  const rows: { key: string; label: string; sites: Prefix[]; value: string }[] = shared
    ? [{ key: 'all', label: 'Category pages', sites, value: sites[0]?.categoryPrefix ?? DEFAULT_PREFIX }]
    : sites.map((s) => ({ key: s.id, label: `Category pages on ${s.name}`, sites: [s], value: s.categoryPrefix }));
  const forget = (key: string) => setDraft(({ [key]: _, ...rest }) => rest);
  const save = async (row: (typeof rows)[number]) => {
    const v = slugify(draft[row.key] ?? '');
    if (!v || v === row.value) return forget(row.key);
    setBusy(row.key);
    const ok = await run(async () => {
      for (const s of row.sites) await api('PATCH', `/accounts/${acct.account.id}/sites/${s.id}`, { categoryPrefix: v });
      return true;
    }, `Category pages are now at /${v}/…`);
    setBusy(null);
    forget(row.key);
    if (ok || row.sites.length > 1) onSaved();
  };
  const hint = !sites.length
    ? 'New websites start with this. Old addresses redirect automatically when it changes.'
    : `${shared && sites.length > 1 ? `Used by all ${sites.length} websites. ` : ''}${editable ? 'Old addresses redirect automatically.' : 'Teammates who can edit websites change it here.'}`;
  return (
    <Card title="URL pattern">
      <div className="stack sm">
        {rows.map((row, i) => {
          const changed = draft[row.key] != null && slugify(draft[row.key]) !== row.value;
          return (
            <Field key={row.key} label={row.label} hint={i === rows.length - 1 ? hint : undefined}>
              <div className="row tight" style={{ alignItems: 'stretch', flexWrap: 'nowrap' }}>
                <div className="affix" style={{ flex: 1, minWidth: 0 }}>
                  <span>/</span>
                  <input
                    className="in"
                    value={draft[row.key] ?? row.value}
                    disabled={!editable || !row.sites.length}
                    aria-label={row.label}
                    onChange={(e) => setDraft({ ...draft, [row.key]: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && save(row)}
                  />
                  <span className="after">/{'{slug}'}</span>
                </div>
                {changed && (
                  <Btn kind="primary" busy={busy === row.key} onClick={() => save(row)}>
                    Save
                  </Btn>
                )}
              </div>
            </Field>
          );
        })}
      </div>
    </Card>
  );
}

function CategoryDrawer({ cat, prefix, tours, onClose, onSaved }: { cat: Category | null; prefix: string; tours: Tour[]; onClose: () => void; onSaved: () => void }) {
  const { acct, can } = useAccount();
  const a = acct.account.id;
  const run = useAction();
  const confirm = useConfirm();
  const [d, setD] = useState<Draft>(() => (cat ? (({ id: _id, position: _p, ...rest }) => ({ ...blank(), ...rest, gallery: rest.gallery ?? [] }))(cat) : blank()));
  const [pick, setPick] = useState<'image' | 'gallery' | null>(null);
  const [busy, setBusy] = useState(false);
  const ro = !can('catalog', 'full');
  const inCat = cat ? tours.filter((t) => t.categoryIds.includes(cat.id)) : [];
  const ordered = [...inCat].sort((x, y) => {
    const i = d.tourOrder.indexOf(x.id);
    const j = d.tourOrder.indexOf(y.id);
    return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j);
  });
  const cover = ordered[0];
  const moveTour = (i: number, to: number) => {
    const ids = ordered.map((t) => t.id);
    const [x] = ids.splice(i, 1);
    ids.splice(to, 0, x);
    setD({ ...d, tourOrder: ids });
  };
  const save = async () => {
    setBusy(true);
    const body = { ...d, slug: d.slug || slugify(d.name), image: d.image ?? undefined };
    const ok = await run(() => (cat ? api('PATCH', `/accounts/${a}/categories/${cat.id}`, body) : api('POST', `/accounts/${a}/categories`, body)), cat ? 'Category saved' : 'Category created');
    setBusy(false);
    if (ok) onSaved();
  };
  const toRef = (m: { url: string; alt?: string; width?: number; height?: number; id?: string }): ImageRef => ({ mediaId: m.id, src: m.url, alt: m.alt || '', width: m.width, height: m.height });
  const missingAlt = d.gallery.filter((g) => !g.alt).length;
  return (
    <Drawer
      title={cat ? cat.name : 'New category'}
      onClose={onClose}
      foot={
        !ro && (
          <>
            {cat && (
              <Btn
                kind="ghost danger"
                icon="trash"
                onClick={async () => {
                  if (!(await confirm({ title: `Delete ${cat.name}?`, body: 'Tours stay, they just leave this category. Its page comes off your websites the next time you publish.', ok: 'Delete category', danger: true }))) return;
                  if (await run(() => api('DELETE', `/accounts/${a}/categories/${cat.id}`), 'Category deleted')) onSaved();
                }}
              >
                Delete
              </Btn>
            )}
            <span className="spacer" />
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn kind="primary" busy={busy} onClick={save} disabled={!d.name.trim()}>
              {cat ? 'Save' : 'Create category'}
            </Btn>
          </>
        )
      }
    >
      <fieldset disabled={ro} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="field">
          <label>
            Main image <span className="muted" style={{ fontWeight: 400 }}>· optional</span>
          </label>
          {d.image ? (
            <>
              <div className="cat-img">
                <Scene src={d.image.src} alt={d.image.alt} />
                {!ro && (
                  <div className="row tight">
                    <Btn size="sm" icon="image" onClick={() => setPick('image')}>Replace</Btn>
                    <Btn size="sm" icon="trash" onClick={() => setD({ ...d, image: null })}>Remove</Btn>
                  </div>
                )}
              </div>
              <span className="hint">Shown on category tiles, and as the banner on the category page when its Category section shows the image</span>
            </>
          ) : (
            <button type="button" className="drop" style={{ width: '100%' }} onClick={() => setPick('image')}>
              <Icon n="image" cls="lg" />
              <b>Add a main image</b>
              <span>Without one, category tiles use {cover ? `the cover of ${cover.name}` : 'the first tour’s cover photo'}</span>
            </button>
          )}
        </div>
        <div className="field">
          <label>
            Gallery <span className="muted" style={{ fontWeight: 400 }}>· optional · {plural(d.gallery.length, 'photo')}</span>
          </label>
          <div className="gallery">
            {d.gallery.map((g, i) => (
              <div className="tile" key={g.src + i}>
                <Scene src={g.src} alt={g.alt} />
                {!g.alt && <span className="pill t-warn alt" style={{ right: 'auto', left: 6 }}>No alt</span>}
                {!ro && (
                  <button
                    type="button"
                    className="x-btn"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => setD({ ...d, gallery: d.gallery.filter((_, j) => j !== i) })}
                    style={{ position: 'absolute', right: 4, top: 4, background: 'var(--panel)', width: 26, height: 26 }}
                  >
                    <Icon n="x" cls="sm" />
                  </button>
                )}
              </div>
            ))}
            {!ro && (
              <button className="add" type="button" onClick={() => setPick('gallery')}>
                <Icon n="plus" />
                Add photos
              </button>
            )}
          </div>
          <span className="hint">
            A strip of photos on the category page. Each needs alt text, like tour photos; set it on the photo in Media.
            {missingAlt > 0 && ` ${plural(missingAlt, 'photo')} ${missingAlt === 1 ? 'has' : 'have'} none yet.`}
          </span>
        </div>
        <Field label="Name">
          <input className="in" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value, slug: cat ? d.slug : slugify(e.target.value) })} placeholder="Snorkel & dive" />
        </Field>
        <Field label="Page address" hint={cat ? 'Changing it redirects the old address to the new one.' : undefined}>
          <div className="affix">
            <span>/{prefix}/</span>
            <input className="in" value={d.slug} onChange={(e) => setD({ ...d, slug: slugify(e.target.value) })} />
          </div>
        </Field>
        <Field label="Intro text">
          <textarea className="ta" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} style={{ minHeight: 80 }} />
        </Field>
        <Field label="Visibility">
          <Seg value={d.status} onChange={(v) => setD({ ...d, status: v })} options={[['published', 'Published'], ['hidden', 'Hidden']]} cls="ed-seg" />
        </Field>
        <Field label="Sort tours by">
          <select className="sel" value={d.sort} onChange={(e) => setD({ ...d, sort: e.target.value })}>
            <option value="manual">My order (below)</option>
            <option value="name">Name</option>
            <option value="price-asc">Price, low to high</option>
            <option value="price-desc">Price, high to low</option>
            <option value="newest">Newest first</option>
          </select>
        </Field>
        {cat && d.sort === 'manual' && (
          <Field label={`Tours in this category (${ordered.length})`} hint={ordered.length ? undefined : 'Tick this category on a tour to add it here.'}>
            <div className="stack sm">
              {ordered.map((t, i) => (
                <div className="menu-r" key={t.id}>
                  <Icon n="compass" cls="sm" />
                  <span style={{ flex: 1 }}>{t.name}</span>
                  {i > 0 && <IconBtn cls="tb" n="arrowup" title="Move up" onClick={() => moveTour(i, i - 1)} />}
                  {i < ordered.length - 1 && <IconBtn cls="tb" n="arrowdown" title="Move down" onClick={() => moveTour(i, i + 1)} />}
                </div>
              ))}
            </div>
          </Field>
        )}
        <Field label="SEO title">
          <input className="in" value={d.seo.title} placeholder={d.name} onChange={(e) => setD({ ...d, seo: { ...d.seo, title: e.target.value } })} />
        </Field>
        <Field label="Meta description">
          <textarea className="ta" value={d.seo.description} onChange={(e) => setD({ ...d, seo: { ...d.seo, description: e.target.value } })} style={{ minHeight: 70 }} />
        </Field>
      </fieldset>
      {pick && (
        <MediaPicker
          multiple={pick === 'gallery'}
          onClose={() => setPick(null)}
          onPick={(list) => {
            if (pick === 'image') {
              const m = list[0];
              setD({ ...d, image: { ...toRef(m), alt: m.alt || d.name } });
            } else {
              setD({ ...d, gallery: [...d.gallery, ...list.map(toRef)].slice(0, 24) });
            }
            setPick(null);
          }}
        />
      )}
    </Drawer>
  );
}
