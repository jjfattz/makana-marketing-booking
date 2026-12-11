import { useState } from 'react';
import { Crumbs, useAccount } from '../App.tsx';
import { api, get, type Category, type Tour } from '../api.ts';
import { Btn, Card, Drawer, Empty, ErrorBox, Field, Icon, IconBtn, Loading, PageHead, Pill, Seg, Thumb, slugify, useAction, useConfirm, useLoad } from '../ui.tsx';
import { MediaPicker } from './Media.tsx';

type Draft = Omit<Category, 'id'>;
const blank = (): Draft => ({ name: '', slug: '', status: 'published', description: '', image: null, sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false } });

export function Categories() {
  const { acct, can } = useAccount();
  const a = acct.account.id;
  const cats = useLoad((s) => get<Category[]>(`/accounts/${a}/categories`, s), [a]);
  const tours = useLoad((s) => get<Tour[]>(`/accounts/${a}/tours`, s), [a]);
  const [edit, setEdit] = useState<Category | 'new' | null>(null);
  const count = (id: string) => tours.data?.filter((t) => t.categoryIds.includes(id)).length ?? 0;
  return (
    <>
      <Crumbs items={[[null, 'Categories']]} />
      <PageHead title="Categories" sub="Group tours so guests can browse, like Snorkel & dive or Sunset sails. Each category gets its own page.">
        {can('catalog', 'full') && <Btn kind="primary" icon="plus" onClick={() => setEdit('new')}>New category</Btn>}
      </PageHead>
      {cats.error && <ErrorBox error={cats.error} retry={cats.reload} />}
      {!cats.data && !cats.error && <Loading />}
      {cats.data && (
        <Card flush>
          {cats.data.length ? (
            <div className="tw">
              <table className="tbl stk">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Status</th>
                    <th className="r">Tours</th>
                  </tr>
                </thead>
                <tbody>
                  {cats.data.map((c) => (
                    <tr key={c.id} className="link" onClick={() => setEdit(c)}>
                      <td className="lead">
                        <div className="who-cell">
                          <Thumb src={c.image?.src} cls="thumb tour-thumb" />
                          <span>
                            <b>{c.name}</b>
                            <span>/activities/{c.slug}</span>
                          </span>
                        </div>
                      </td>
                      <td data-l="Status">{c.status === 'published' ? <Pill tone="ok">Shown</Pill> : <Pill tone="mute">Hidden</Pill>}</td>
                      <td data-l="Tours" className="r">{count(c.id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="layers" title="No categories yet">Create one, then tick it on each tour that belongs in it.</Empty>
          )}
        </Card>
      )}
      {edit && (
        <CategoryDrawer
          cat={edit === 'new' ? null : edit}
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

function CategoryDrawer({ cat, tours, onClose, onSaved }: { cat: Category | null; tours: Tour[]; onClose: () => void; onSaved: () => void }) {
  const { acct, can } = useAccount();
  const a = acct.account.id;
  const run = useAction();
  const confirm = useConfirm();
  const [d, setD] = useState<Draft>(() => (cat ? (({ id: _id, ...rest }) => ({ ...blank(), ...rest }))(cat) : blank()));
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const ro = !can('catalog', 'full');
  const inCat = cat ? tours.filter((t) => t.categoryIds.includes(cat.id)) : [];
  const ordered = [...inCat].sort((x, y) => {
    const i = d.tourOrder.indexOf(x.id);
    const j = d.tourOrder.indexOf(y.id);
    return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j);
  });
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
  return (
    <Drawer
      wide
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
        <Field label="Name">
          <input className="in" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value, slug: cat ? d.slug : slugify(e.target.value) })} placeholder="Snorkel & dive" />
        </Field>
        <Field label="Address">
          <div className="affix">
            <span>/activities/</span>
            <input className="in" value={d.slug} onChange={(e) => setD({ ...d, slug: slugify(e.target.value) })} />
          </div>
        </Field>
        <Field label="Description">
          <textarea className="ta" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} style={{ minHeight: 80 }} />
        </Field>
        <Field label="Photo">
          <div className="ins-img">
            <Thumb src={d.image?.src} />
            <span>
              <b>{d.image ? d.image.src.split('/').pop() : 'No photo'}</b>
              <small>Shown on category tiles and at the top of the page</small>
            </span>
            {d.image && <IconBtn cls="tb" n="x" title="Remove photo" onClick={() => setD({ ...d, image: null })} />}
            <Btn size="sm" onClick={() => setPick(true)}>{d.image ? 'Change' : 'Choose'}</Btn>
          </div>
        </Field>
        <Field label="Visibility">
          <Seg value={d.status} onChange={(v) => setD({ ...d, status: v })} options={[['published', 'Shown'], ['hidden', 'Hidden']]} cls="ed-seg" />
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
          onClose={() => setPick(false)}
          onPick={([m]) => {
            setD({ ...d, image: { src: m.url, alt: m.alt || d.name, width: m.width, height: m.height } });
            setPick(false);
          }}
        />
      )}
    </Drawer>
  );
}
