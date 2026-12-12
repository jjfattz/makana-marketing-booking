/** Tours, categories and media. */
import { Hono } from 'hono';
import { CategoryInput, CategoryOrder, CategoryPatch, TourInput, TourPatch, can, newId, nowIso, slugify, sortCategories, z, type Category, type Media, type Site, type Tour } from '@makana/core';
import { contentTypeFor, type Platform } from '@makana/platform';
import { P, body, badRequest, conflict, forbidden, need, notFound, sanitizeHtml, unsafeSvg, withAccount, type Env } from '../lib.ts';
import { keepOldAddress } from '../sites.ts';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml']);
const MAX_MEDIA = 20 * 1024 * 1024;

async function uniqueSlug(p: Platform, coll: string, wanted: string, exceptId?: string): Promise<string> {
  const all = await p.db.list<{ id: string; slug: string }>(coll);
  const taken = new Set(all.filter((x) => x.id !== exceptId).map((x) => x.slug));
  const base = slugify(wanted) || 'item';
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** When a tour or category URL changes, every site keeps the old URL working with a redirect. */
async function redirectAllSites(p: Platform, a: string, kind: 'tour' | 'category', from: string, to: string) {
  const sites = await p.db.list<Site>(P.sites(a));
  for (const s of sites) {
    const prefix = kind === 'tour' ? s.tourPrefix : s.categoryPrefix;
    await keepOldAddress(p, a, s.id, `/${prefix}/${from}`, `/${prefix}/${to}`);
  }
}

export function catalogRoutes(p: Platform) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));

  /* ---------- tours ---------- */
  r.get('/tours', need('catalog'), async (c) => {
    const list = await p.db.list<Tour>(P.tours(c.get('account').id));
    return c.json(list.sort((x, y) => x.name.localeCompare(y.name)));
  });
  r.get('/tours/:id', need('catalog'), async (c) => {
    const t = await p.db.get<Tour>(P.tour(c.get('account').id, c.req.param('id')));
    if (!t) throw notFound('Tour not found');
    return c.json(t);
  });
  r.post('/tours', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, TourInput.partial({ slug: true }));
    const now = nowIso();
    const tour: Tour = TourInput.parse({ ...b, slug: await uniqueSlug(p, P.tours(a), b.slug || b.name) }) as unknown as Tour;
    tour.id = newId(12);
    tour.description = sanitizeHtml(tour.description);
    tour.createdAt = now;
    tour.updatedAt = now;
    await p.db.set(P.tour(a, tour.id), tour);
    return c.json(tour, 201);
  });
  r.patch('/tours/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const cur = await p.db.get<Tour>(P.tour(a, c.req.param('id')));
    if (!cur) throw notFound('Tour not found');
    const b = await body(c, TourPatch);
    if (b.slug && b.slug !== cur.slug) {
      const taken = (await p.db.list<Tour>(P.tours(a), { where: [['slug', '==', b.slug]] })).some((t) => t.id !== cur.id);
      if (taken) throw conflict(`Another tour already uses /${b.slug}`);
    }
    if (b.description != null) b.description = sanitizeHtml(b.description);
    const next: Tour = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.tour(a, cur.id), next);
    if (b.slug && b.slug !== cur.slug) await redirectAllSites(p, a, 'tour', cur.slug, b.slug);
    return c.json(next);
  });
  r.delete('/tours/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const cur = await p.db.get<Tour>(P.tour(a, c.req.param('id')));
    if (!cur) throw notFound('Tour not found');
    if (cur.status === 'active') throw badRequest('Archive the tour or set it to draft before deleting it');
    await p.db.delete(P.tour(a, cur.id));
    return c.json({ ok: true });
  });

  /* ---------- categories ---------- */
  r.get('/categories', need('catalog'), async (c) => {
    const list = await p.db.list<Category>(P.categories(c.get('account').id));
    return c.json(sortCategories(list));
  });
  r.post('/categories', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, CategoryInput.partial({ slug: true }));
    const now = nowIso();
    const all = await p.db.list<Category>(P.categories(a));
    const cat = CategoryInput.parse({ ...b, slug: await uniqueSlug(p, P.categories(a), b.slug || b.name) }) as unknown as Category;
    // A new category goes last; dragging rows on the Categories page moves it.
    cat.position = all.reduce((m, x) => Math.max(m, (x.position ?? 0) + 1), 0);
    cat.id = newId(12);
    cat.createdAt = now;
    cat.updatedAt = now;
    await p.db.set(P.category(a, cat.id), cat);
    return c.json(cat, 201);
  });
  /**
   * Each website's category address prefix (#22), for the Categories page's Page address column and URL pattern card.
   * Readable with catalog access alone, since teammates who can't see Websites still see the addresses.
   */
  r.get('/categories/prefixes', need('catalog'), async (c) => {
    const sites = await p.db.list<Site>(P.sites(c.get('account').id));
    return c.json(sites.sort((x, y) => x.createdAt.localeCompare(y.createdAt)).map((s) => ({ id: s.id, name: s.name, categoryPrefix: s.categoryPrefix, tourPrefix: s.tourPrefix })));
  });
  /**
   * The new order of categories (#22), first to last. Categories missing from `ids` keep their order after the listed
   * ones. Only the categories whose position changed are written (and so count as changes to publish).
   */
  r.post('/categories/order', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const { ids } = await body(c, CategoryOrder);
    const all = sortCategories(await p.db.list<Category>(P.categories(a)));
    const byId = new Map(all.map((x) => [x.id, x]));
    const unknown = ids.find((id) => !byId.has(id));
    if (unknown) throw notFound('Category not found');
    const listed = [...new Set(ids)];
    const order = [...listed.map((id) => byId.get(id)!), ...all.filter((x) => !listed.includes(x.id))];
    const now = nowIso();
    const out: Category[] = [];
    for (const [i, x] of order.entries()) {
      if ((x.position ?? 0) === i && x.position != null) {
        out.push(x);
        continue;
      }
      await p.db.update(P.category(a, x.id), { position: i, updatedAt: now });
      out.push({ ...x, position: i, updatedAt: now });
    }
    return c.json(out);
  });
  r.patch('/categories/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const cur = await p.db.get<Category>(P.category(a, c.req.param('id')));
    if (!cur) throw notFound('Category not found');
    const b = await body(c, CategoryPatch);
    if (b.slug && b.slug !== cur.slug) {
      const taken = (await p.db.list<Category>(P.categories(a), { where: [['slug', '==', b.slug]] })).some((t) => t.id !== cur.id);
      if (taken) throw conflict(`Another category already uses /${b.slug}`);
    }
    const next: Category = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.category(a, cur.id), next);
    if (b.slug && b.slug !== cur.slug) await redirectAllSites(p, a, 'category', cur.slug, b.slug);
    return c.json(next);
  });
  r.delete('/categories/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const id = c.req.param('id');
    if (!(await p.db.get(P.category(a, id)))) throw notFound('Category not found');
    for (const t of await p.db.list<Tour>(P.tours(a), { where: [['categoryIds', 'array-contains', id]] })) {
      await p.db.update(P.tour(a, t.id), { categoryIds: t.categoryIds.filter((x) => x !== id) });
    }
    await p.db.delete(P.category(a, id));
    return c.json({ ok: true });
  });

  /* ---------- media ---------- */
  r.get('/media', need('catalog'), async (c) => {
    const list = await p.db.list<Media>(P.medias(c.get('account').id), { orderBy: ['createdAt', 'desc'], limit: 500 });
    return c.json(list);
  });
  /** Upload: the raw file is the body; the name comes from ?filename= */
  r.post('/media', async (c, next) => {
    const role = c.get('role');
    if (!can(role, 'catalog', 'full') && !can(role, 'websites', 'full')) throw forbidden("Your role can't upload files");
    return next();
  }, async (c) => {
    const a = c.get('account').id;
    const filename = (c.req.query('filename') ?? 'upload').replace(/[^\w.\- ]+/g, '').slice(0, 120) || 'upload';
    const type = (c.req.header('content-type') ?? contentTypeFor(filename)).split(';')[0].trim();
    if (!IMAGE_TYPES.has(type)) throw badRequest('Upload a JPG, PNG, WebP, GIF, AVIF or SVG image');
    const buf = Buffer.from(await c.req.arrayBuffer());
    if (!buf.length) throw badRequest('The file is empty');
    if (buf.length > MAX_MEDIA) throw badRequest('Images can be at most 20 MB');
    if (type === 'image/svg+xml' && unsafeSvg(buf.toString('utf8'))) throw badRequest('This SVG contains scripts or event handlers, which aren’t allowed');
    const id = newId(12);
    const safe = slugify(filename.replace(/\.[^.]+$/, '')) || 'image';
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' }[type];
    const key = `accounts/${a}/media/${id}/${safe}.${ext}`;
    await p.content.put(key, buf, { contentType: type, cacheControl: 'public, max-age=31536000, immutable' });
    const m: Media = { id, filename, contentType: type, size: buf.length, key, url: `${p.config.contentUrl}/${key}`, alt: c.req.query('alt') ?? '', createdAt: nowIso() };
    const dims = imageSize(buf, type);
    if (dims) Object.assign(m, dims);
    await p.db.set(P.media(a, id), m);
    return c.json(m, 201);
  });
  r.patch('/media/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const m = await p.db.get<Media>(P.media(a, c.req.param('id')));
    if (!m) throw notFound('File not found');
    const b = await body(c, z.object({ alt: z.string().trim().max(300).optional() }));
    const next = { ...m, alt: String(b.alt ?? m.alt).slice(0, 300) };
    await p.db.set(P.media(a, m.id), next);
    return c.json(next);
  });
  r.delete('/media/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const m = await p.db.get<Media>(P.media(a, c.req.param('id')));
    if (!m) throw notFound('File not found');
    await p.content.delete(m.key);
    await p.db.delete(P.media(a, m.id));
    return c.json({ ok: true });
  });
  return r;
}

/** Reads width and height from PNG, GIF, JPEG and SVG headers. */
export function imageSize(buf: Buffer, type: string): { width: number; height: number } | null {
  try {
    if (type === 'image/png' && buf.length > 24) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (type === 'image/gif' && buf.length > 10) return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (type === 'image/jpeg') {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        i += 2 + len;
      }
    }
    if (type === 'image/svg+xml') {
      const s = buf.toString('utf8', 0, 2000);
      const w = /\bwidth="(\d+)/.exec(s);
      const h = /\bheight="(\d+)/.exec(s);
      if (w && h) return { width: Number(w[1]), height: Number(h[1]) };
      const vb = /viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/.exec(s);
      if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
    }
  } catch {
    /* unknown */
  }
  return null;
}
