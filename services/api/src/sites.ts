/** Site logic shared by routes: creating sites, the data themes render with, and publishing. */
import { isReservedHandle, newId, nowIso, slugify, type Account, type Category, type Deploy, type Menu, type MenuItem, type Page, type Redirect, type Site, type Theme, type Tour } from '@makana/core';
import type { Platform } from '@makana/platform';
import { buildSite, checkTheme, type SiteData } from '@makana/themes';
import { P, HttpError, badRequest, conflict } from './lib.ts';
import { primaryOf, syncHosts } from './domains.ts';
import type { ThemeStore } from './theme-store.ts';
import { notify } from './booking.ts';

export function primaryHost(site: Site, p: Platform): string {
  return primaryOf(site, p.config.siteDomain);
}

/** The site's public address. Locally, sites are served at http://<handle>.localhost:<port>. */
export function siteUrl(site: Site, p: Platform): string {
  if (p.config.env !== 'prod' && p.config.devSitePort) return `http://${site.handle}.localhost:${p.config.devSitePort}`;
  return `https://${primaryHost(site, p)}`;
}

const page = (title: string, path: string, template: string, system = false, status: Page['status'] = 'published'): Page => ({
  id: newId(10),
  title,
  path,
  template,
  status,
  system,
  seo: { title: '', description: '', noindex: path === '/cart' },
  createdAt: nowIso(),
  updatedAt: nowIso()
});

export async function uniqueHandle(p: Platform, wanted: string): Promise<string> {
  const base = slugify(wanted).slice(0, 30) || 'site';
  for (let i = 0; i < 50; i++) {
    const h = i ? `${base}-${i + 1}` : base;
    if (h.length >= 2 && !isReservedHandle(h) && !(await p.db.get(P.siteHandle(h)))) return h;
  }
  return `${base}-${newId(5)}`;
}

/** The booking components script for a site's pages. Previews show availability but don't take bookings. */
export function componentsUrl(p: Platform, accountId: string, siteId: string, preview = false): string {
  return `${p.config.apiUrl}/v1/embed.js?account=${encodeURIComponent(accountId)}&site=${encodeURIComponent(siteId)}${preview ? '&preview=1' : ''}`;
}

/** Creates a site with the system pages, two menus and Harbor as its live theme. */
export async function createSite(p: Platform, store: ThemeStore, account: Account, input: { name: string; handle?: string }, by: string): Promise<Site> {
  const handle = input.handle ? slugify(input.handle) : await uniqueHandle(p, input.name);
  if (isReservedHandle(handle)) throw badRequest(`${handle}.${p.config.siteDomain} is kept for Makana. Choose another address.`);
  const id = newId(12);
  const now = nowIso();
  const site: Site = {
    id,
    name: input.name,
    handle,
    status: 'draft',
    domains: [{ host: `${handle}.${p.config.siteDomain}`, primary: true, status: 'active', managed: true }],
    security: { forceHttps: true, hsts: true },
    analytics: { ga4: '', metaPixel: '' },
    mainThemeId: '',
    liveVersion: null,
    publishedAt: null,
    tours: 'all',
    tourPrefix: 'tours',
    categoryPrefix: 'activities',
    locale: account.locale.split('-')[0] || 'en',
    edits: {},
    createdAt: now,
    updatedAt: now
  };
  try {
    await p.db.create(P.siteHandle(handle), { accountId: account.id, siteId: id });
  } catch {
    throw conflict(`${handle}.${p.config.siteDomain} is taken. Try another address.`);
  }
  const base = await store.ensureLibrary('harbor');
  const theme: Theme = { id: newId(12), name: 'Harbor', role: 'main', base, files: {}, rev: 0, createdAt: now, updatedAt: now, updatedBy: by };
  site.mainThemeId = theme.id;
  const cats = await p.db.list<Category>(P.categories(account.id), { where: [['status', '==', 'published']] });
  const menus: Menu[] = [
    {
      handle: 'main-menu',
      title: 'Main menu',
      items: [
        { title: 'Tours', url: `/${site.tourPrefix}`, items: cats.slice(0, 8).map((c) => ({ title: c.name, url: `/${site.categoryPrefix}/${c.slug}` })) },
        { title: 'About', url: '/about' }
      ]
    },
    { handle: 'footer', title: 'Footer menu', items: [{ title: 'Company', url: '/about', items: [{ title: 'About us', url: '/about' }, { title: 'All tours', url: `/${site.tourPrefix}` }] }] }
  ];
  const pages = [page('Home', '/', 'index', true), page('All tours', `/${site.tourPrefix}`, 'tours', true), page('Cart', '/cart', 'cart', true), page('Page not found', '/404', '404', true), page('About us', '/about', 'page')];
  await p.db.set(P.site(account.id, id), site);
  await p.db.set(P.theme(account.id, id, theme.id), theme);
  await Promise.all([...pages.map((pg) => p.db.set(P.page(account.id, id, pg.id), pg)), ...menus.map((m) => p.db.set(P.menu(account.id, id, m.handle), m))]);
  return site;
}

export async function siteTours(p: Platform, a: string, site: Site): Promise<Tour[]> {
  const all = await p.db.list<Tour>(P.tours(a), { where: [['status', '==', 'active']] });
  return site.tours === 'all' ? all : all.filter((t) => (site.tours as string[]).includes(t.id));
}

export async function siteData(p: Platform, account: Account, site: Site): Promise<SiteData> {
  const [tours, categories, pages, menus] = await Promise.all([
    siteTours(p, account.id, site),
    p.db.list<Category>(P.categories(account.id), { where: [['status', '==', 'published']] }),
    p.db.list<Page>(P.pages(account.id, site.id)),
    p.db.list<Menu>(P.menus(account.id, site.id))
  ]);
  const tourIds = new Set(tours.map((t) => t.id));
  return {
    site: {
      id: site.id,
      name: site.name,
      handle: site.handle,
      url: siteUrl(site, p),
      locale: account.locale || 'en-US',
      currency: account.currency,
      tourPrefix: site.tourPrefix,
      categoryPrefix: site.categoryPrefix,
      email: account.contactEmail,
      phone: account.phone
    },
    tours,
    // Only categories that have a tour on this site.
    categories: categories.filter((c) => tours.some((t) => t.categoryIds.includes(c.id)) || !tourIds.size),
    pages: pages.sort((x, y) => (x.path === '/' ? -1 : y.path === '/' ? 1 : x.path.localeCompare(y.path))),
    menus
  };
}

/** Builds the site with its live theme and uploads it as a new version. */
export async function publishSite(p: Platform, store: ThemeStore, account: Account, site: Site, by: string, themeId = site.mainThemeId): Promise<Deploy> {
  const theme = await p.db.get<Theme>(P.theme(account.id, site.id, themeId));
  if (!theme) throw badRequest('This site has no live theme');
  const { files, paths } = await store.load(account.id, theme);
  const errors = checkTheme(files, paths).filter((i) => i.severity === 'error');
  if (errors.length) throw new HttpError(422, `The theme has ${errors.length} error${errors.length > 1 ? 's' : ''} to fix before publishing`, { issues: errors });

  const version = await p.db.transaction(async (tx) => {
    const s = await tx.get<Site & { nextVersion?: number }>(P.site(account.id, site.id));
    const v = Math.max(s?.nextVersion ?? 1, (s?.liveVersion ?? 0) + 1);
    tx.update(P.site(account.id, site.id), { nextVersion: v + 1 });
    return v;
  });
  const deploy: Deploy = { id: `v${version}`, version, themeId: theme.id, themeName: theme.name, status: 'building', files: 0, bytes: 0, by, createdAt: nowIso() };
  await p.db.set(P.deploy(account.id, site.id, deploy.id), deploy);

  try {
    const [data, redirects] = await Promise.all([siteData(p, account, site), p.db.list<Redirect>(P.redirects(account.id, site.id))]);
    const built = await buildSite({
      files,
      paths,
      data,
      redirects,
      version,
      readAsset: (path) => store.readRaw(account.id, theme, path),
      formAction: `${p.config.apiUrl}/v1/forms/${account.id}/${site.id}`,
      componentsUrl: componentsUrl(p, account.id, site.id),
      visitUrl: `${p.config.apiUrl}/v1/visit/${account.id}/${site.id}`,
      // GA4 and Meta pixel tags (#17). Sites made before #17 have no analytics field.
      analytics: site.analytics
    });
    if (built.issues.length) {
      throw new HttpError(422, `${built.issues.length} part${built.issues.length > 1 ? 's' : ''} of the site didn't render`, { issues: built.issues.slice(0, 50) });
    }
    const prefix = `${site.id}/v${version}`;
    const queue = [...built.files];
    let bytes = 0;
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const buf = typeof f.body === 'string' ? Buffer.from(f.body) : f.body;
        bytes += buf.length;
        await p.sites.put(`${prefix}/${f.path}`, buf, { contentType: f.contentType, cacheControl: f.cacheControl });
      }
    };
    await Promise.all(Array.from({ length: 16 }, worker));

    const live: Deploy = { ...deploy, status: 'live', files: built.files.length, bytes, pages: built.pages.length };
    const prevLive = site.liveVersion;
    await p.db.transaction(async (tx) => {
      const s = await tx.get<Site>(P.site(account.id, site.id));
      if (!s) throw new HttpError(404, 'Site not found');
      tx.update(P.site(account.id, site.id), { liveVersion: version, status: 'live', publishedAt: nowIso(), updatedAt: nowIso() });
      tx.set(P.deploy(account.id, site.id, deploy.id), live);
      if (prevLive) tx.update(P.deploy(account.id, site.id, `v${prevLive}`), { status: 'superseded' });
    });
    // The edge serves the new version on the free address and every live domain.
    await syncHosts(p, account.id, site.id);
    // Keep the last 10 versions for rollbacks.
    if (version > 10) void p.sites.deletePrefix(`${site.id}/v${version - 10}`).catch(() => undefined);
    return live;
  } catch (e) {
    await p.db.set(P.deploy(account.id, site.id, deploy.id), { ...deploy, status: 'failed', error: (e as Error).message });
    await notify(p, account.id, { ic: 'globe', tone: 'danger', kind: 'Websites', title: `${site.name}: publish failed`, body: (e as Error).message.slice(0, 200), href: `/websites/${site.id}`, events: ['deploy'] }).catch(() => undefined);
    throw e;
  }
}

/** Menu items pointing at an old path now point at the new one. */
export function repointMenu(items: MenuItem[], from: string, to: string): [MenuItem[], boolean] {
  let changed = false;
  const walk = (list: MenuItem[]): MenuItem[] =>
    list.map((i) => {
      const url = i.url === from ? ((changed = true), to) : i.url;
      return { ...i, url, ...(i.items ? { items: walk(i.items) } : {}) };
    });
  return [walk(items), changed];
}

/**
 * Notes an edit that changes the built pages but leaves no timestamp of its own (site settings, menus, deleted pages
 * and redirects) in `site.edits`, so `pendingChanges` can count it. Entries from before the live version are dropped.
 */
export async function noteEdit(p: Platform, a: string, siteId: string, key: string): Promise<void> {
  await p.db.transaction(async (tx) => {
    const site = await tx.get<Site>(P.site(a, siteId));
    if (!site) return;
    const live = site.liveVersion != null ? await tx.get<Deploy>(P.deploy(a, siteId, `v${site.liveVersion}`)) : null;
    const edits = Object.fromEntries(Object.entries(site.edits ?? {}).filter(([, at]) => !live || at > live.createdAt));
    tx.update(P.site(a, siteId), { edits: { ...edits, [key]: nowIso() } });
  });
}

/**
 * What the next publish would change on the live site (#18, the site page's "Publish N changes"), counted from
 * timestamps after the live version was built: one for each page (with the template file made for it; a draft only
 * when the live site has it, since it's being taken off), main-theme file, redirect, tour and category on the site;
 * one for a different main theme; one for a theme file reverted since; and one for each entry in `site.edits`
 * (settings, menus, deletions). Tour prices and availability come from the API live, but names, photos and
 * descriptions are built into the pages, so tour edits count. null when the site has never been published.
 */
export async function pendingChanges(p: Platform, account: Account, site: Site): Promise<number | null> {
  if (site.liveVersion == null) return null;
  const live = await p.db.get<Deploy>(P.deploy(account.id, site.id, `v${site.liveVersion}`));
  if (!live) return null;
  const since = live.createdAt;
  const [data, redirects, theme, built] = await Promise.all([
    siteData(p, account, site),
    p.db.list<Redirect>(P.redirects(account.id, site.id)),
    site.mainThemeId ? p.db.get<Theme>(P.theme(account.id, site.id, site.mainThemeId)) : null,
    p.sites
      .get(`${site.id}/v${site.liveVersion}/_makana/site.json`)
      .then((b) => (b ? new Set(JSON.parse(b.toString('utf8')).pages as string[]) : null))
      .catch(() => null)
  ]);
  const after = (at: string | undefined) => !!at && at > since;
  // A draft page changes the live site only when it's on it now (it was unpublished since).
  const edited = data.pages.filter((x) => after(x.updatedAt));
  const pages = edited.filter((x) => x.status === 'published' || !built || built.has(x.path));
  // A new page's own template file is part of that page's change (and of nothing, for a new draft).
  const pageFiles = new Set(edited.map((x) => `templates/${x.template}.json`));
  let n = pages.length;
  if (theme && theme.id !== live.themeId) n++;
  else if (theme) {
    const files = Object.entries(theme.files).filter(([path, f]) => after(f.updatedAt) && !pageFiles.has(path)).length;
    // A revert removes the file's entry, so only the theme's own time shows it.
    n += files || (after(theme.updatedAt) && !edited.length ? 1 : 0);
  }
  n += redirects.filter((x) => after(x.createdAt)).length;
  n += data.tours.filter((x) => after(x.updatedAt)).length;
  n += data.categories.filter((x) => after(x.updatedAt)).length;
  n += Object.values(site.edits ?? {}).filter(after).length;
  return n;
}
