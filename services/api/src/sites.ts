/** Site logic shared by routes: creating sites, the data themes render with, publishing, rollbacks and auto-publish. */
import { isReservedHandle, newId, nowIso, slugify, sortCategories, type Account, type Category, type Deploy, type Menu, type MenuItem, type Page, type Redirect, type Site, type Theme, type Tour } from '@makana/core';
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
    // Catalog edits republish the site on their own (#20), as the mockup's Deploys tab shows it.
    autoPublish: true,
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
  // The main menu lists categories in the account's order (#22).
  const cats = sortCategories(await p.db.list<Category>(P.categories(account.id), { where: [['status', '==', 'published']] }));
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
    // Only categories that have a tour on this site, in the account's order (#22).
    categories: sortCategories(categories).filter((c) => tours.some((t) => t.categoryIds.includes(c.id)) || !tourIds.size),
    pages: pages.sort((x, y) => (x.path === '/' ? -1 : y.path === '/' ? 1 : x.path.localeCompare(y.path))),
    menus
  };
}

/** Who publishes: a teammate, or `auto` for an automatic publish of catalog changes (#20). */
export type Publisher = { email: string; name?: string } | { auto: 'tour' | 'category' };

/** Versions whose built files are kept for rolling back; older ones are deleted after each publish. */
export const KEPT_VERSIONS = 10;
/** Labels stored on a deploy for its Changes column; `changeCount` has the full number. */
const MAX_CHANGE_LABELS = 20;

/**
 * Builds the site with its live theme (or `themeId`, when a theme is being published) and uploads it as a new version.
 * The deploy record notes what it changed (`pendingList`), who made it, each step while it builds (the publish
 * dialog polls them) and how long it took.
 */
export async function publishSite(p: Platform, store: ThemeStore, account: Account, site: Site, who: Publisher, themeId = site.mainThemeId): Promise<Deploy> {
  const started = Date.now();
  const theme = await p.db.get<Theme>(P.theme(account.id, site.id, themeId));
  if (!theme) throw badRequest('This site has no live theme');
  const { files, paths } = await store.load(account.id, theme);
  const errors = checkTheme(files, paths).filter((i) => i.severity === 'error');
  if (errors.length) throw new HttpError(422, `The theme has ${errors.length} error${errors.length > 1 ? 's' : ''} to fix before publishing`, { issues: errors });

  // What the build changes on the live site, worked out before anything is built.
  const pending = await pendingList(p, account, site).catch(() => undefined);
  if (pending && theme.id !== site.mainThemeId && !pending.some((x) => x.kind === 'theme')) pending.unshift({ kind: 'theme', label: `New theme: ${theme.name}`, at: nowIso() });
  const version = await p.db.transaction(async (tx) => {
    const s = await tx.get<Site & { nextVersion?: number }>(P.site(account.id, site.id));
    const v = Math.max(s?.nextVersion ?? 1, (s?.liveVersion ?? 0) + 1);
    tx.update(P.site(account.id, site.id), { nextVersion: v + 1 });
    return v;
  });
  const deploy: Deploy = {
    id: `v${version}`,
    version,
    themeId: theme.id,
    themeName: theme.name,
    status: 'building',
    step: 'render',
    files: 0,
    bytes: 0,
    by: 'auto' in who ? 'auto' : who.email,
    ...('auto' in who ? { auto: who.auto } : who.name ? { byName: who.name } : {}),
    changes: pending === undefined ? undefined : pending === null ? null : pending.slice(0, MAX_CHANGE_LABELS).map((x) => x.label),
    ...(pending ? { changeCount: pending.length } : {}),
    createdAt: nowIso()
  };
  await p.db.set(P.deploy(account.id, site.id, deploy.id), deploy);
  let at: Deploy['step'] = 'render';
  const step = (s: Deploy['step'], more: Partial<Deploy> = {}) => ((at = s), p.db.update(P.deploy(account.id, site.id, deploy.id), { step: s, ...more }).catch(() => undefined));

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
    await step('upload', { pages: built.pages.length, files: built.files.length });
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
    await step('switch', { bytes });

    const { step: _, ...rest } = deploy;
    const live: Deploy = { ...rest, status: 'live', files: built.files.length, bytes, pages: built.pages.length, durationMs: Date.now() - started };
    await p.db.transaction(async (tx) => {
      const s = await tx.get<Site>(P.site(account.id, site.id));
      if (!s) throw new HttpError(404, 'Site not found');
      tx.update(P.site(account.id, site.id), { liveVersion: version, status: 'live', publishedAt: nowIso(), updatedAt: nowIso() });
      tx.set(P.deploy(account.id, site.id, deploy.id), live);
      // Read inside the transaction: a rollback may have moved the live version while this was building.
      if (s.liveVersion != null && s.liveVersion !== version) tx.update(P.deploy(account.id, site.id, `v${s.liveVersion}`), { status: 'superseded' });
    });
    // The edge serves the new version on the free address and every live domain.
    await syncHosts(p, account.id, site.id);
    // After going live, so a slow delete never holds the site back; a failed one is retried after the next publish.
    await pruneVersions(p, account.id, site.id, version).catch((e) => console.error(`publish: pruning ${site.id}:`, (e as Error).message));
    return live;
  } catch (e) {
    // A failed deploy keeps the step it stopped at, for the publish dialog.
    await p.db.set(P.deploy(account.id, site.id, deploy.id), { ...deploy, step: at, status: 'failed', error: (e as Error).message, durationMs: Date.now() - started });
    await notify(p, account.id, { ic: 'globe', tone: 'danger', kind: 'Websites', title: `${site.name}: publish failed`, body: (e as Error).message.slice(0, 200), href: `/websites/${site.id}`, events: ['deploy'] }).catch(() => undefined);
    throw e;
  }
}

/**
 * Deletes the built files of versions older than the newest `KEPT_VERSIONS` and marks their deploys `pruned`, so the
 * Deploys tab stops offering them. Failed builds may have uploaded some files, so they're cleared too.
 */
export async function pruneVersions(p: Platform, a: string, siteId: string, newest: number): Promise<void> {
  const old = await p.db.list<Deploy>(P.deploys(a, siteId), { where: [['version', '<=', newest - KEPT_VERSIONS]] });
  for (const d of old) {
    if (d.pruned || d.status === 'live' || d.status === 'building') continue;
    // The slash matters: on Cloud Storage a bare `<site>/v1` prefix would also match v10–v19 and v100 on.
    await p.sites.deletePrefix(`${siteId}/v${d.version}/`);
    await p.db.update(P.deploy(a, siteId, d.id), { pruned: true });
  }
}

/**
 * Rolls the site back (or forward) to an earlier build (#20): the version's files are still in Cloud Storage, so the
 * edge just starts serving them. Nothing is rebuilt; live prices and availability come from the API either way.
 * The deploys after it stay in the list as superseded, so the site can be rolled forward again.
 */
export async function restoreVersion(p: Platform, account: Account, siteId: string, deployId: string, by: string): Promise<Deploy> {
  const a = account.id;
  const target = await p.db.get<Deploy>(P.deploy(a, siteId, deployId));
  if (!target) throw new HttpError(404, 'That version doesn’t exist');
  if (target.status === 'live') throw badRequest(`Version ${target.version} is already live`);
  if (target.status !== 'superseded') throw badRequest(`Version ${target.version} ${target.status === 'failed' ? 'failed to build' : 'is still building'}, so there’s nothing to go back to`);
  const kept = !target.pruned && (await p.sites.get(`${siteId}/v${target.version}/_makana/site.json`).catch(() => null));
  if (!kept) throw conflict(`Version ${target.version} is too old: only the newest ${KEPT_VERSIONS} versions are kept`);
  const restored = { by, at: nowIso() };
  await p.db.transaction(async (tx) => {
    const s = await tx.get<Site>(P.site(a, siteId));
    if (!s) throw new HttpError(404, 'Site not found');
    tx.update(P.site(a, siteId), { liveVersion: target.version, status: 'live', publishedAt: restored.at, updatedAt: restored.at });
    tx.update(P.deploy(a, siteId, target.id), { status: 'live', restored });
    if (s.liveVersion != null && s.liveVersion !== target.version) tx.update(P.deploy(a, siteId, `v${s.liveVersion}`), { status: 'superseded' });
  });
  await syncHosts(p, a, siteId);
  return { ...target, status: 'live', restored };
}

/**
 * Keeps an old address working after a tour or category moves (a new slug, or a new URL prefix on the site): a
 * redirect from the old path to the new one, replacing any redirect already from that path, and redirects that pointed
 * at the old path now point straight at the new one.
 */
export async function keepOldAddress(p: Platform, a: string, siteId: string, from: string, to: string): Promise<void> {
  if (from === to) return;
  for (const e of await p.db.list<Redirect>(P.redirects(a, siteId), { where: [['from', '==', from]] })) await p.db.delete(P.redirect(a, siteId, e.id));
  for (const e of await p.db.list<Redirect>(P.redirects(a, siteId), { where: [['to', '==', from]] })) await p.db.update(P.redirect(a, siteId, e.id), { to });
  // Nothing should redirect away from the new address, or the page would be unreachable.
  for (const e of await p.db.list<Redirect>(P.redirects(a, siteId), { where: [['from', '==', to]] })) await p.db.delete(P.redirect(a, siteId, e.id));
  const r: Redirect = { id: newId(10), from, to, createdAt: nowIso() };
  await p.db.set(P.redirect(a, siteId, r.id), r);
}

/**
 * A site's tour or category URL prefix changed (#22): every tour or category page's old address redirects to its new
 * one, and menu links to the old addresses point at the new ones.
 */
export async function movePrefix(p: Platform, a: string, siteId: string, kind: 'tour' | 'category', from: string, to: string): Promise<void> {
  if (from === to) return;
  const items = await p.db.list<{ slug: string }>(kind === 'tour' ? P.tours(a) : P.categories(a));
  const menus = await p.db.list<Menu>(P.menus(a, siteId));
  const touched = new Set<Menu>();
  for (const { slug } of items) {
    const [old, next] = [`/${from}/${slug}`, `/${to}/${slug}`];
    await keepOldAddress(p, a, siteId, old, next);
    for (const m of menus) {
      const [list, changed] = repointMenu(m.items, old, next);
      if (changed) (m.items = list), touched.add(m);
    }
  }
  for (const m of touched) await p.db.update(P.menu(a, siteId, m.handle), { items: m.items });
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

/** One edit the next publish would put live (#20), with a label for the Deploys tab. */
export type PendingChange = { kind: 'page' | 'theme' | 'file' | 'redirect' | 'tour' | 'category' | 'settings' | 'menu' | 'deleted'; label: string; at: string };

/**
 * What the next publish would change on the live site (#18's "Publish N changes", #20's Changes column and
 * auto-publish), from timestamps after the live version was built: each page (with the template file made for it; a
 * draft only when the live site has it, since it's being taken off), main-theme file, redirect, tour and category on
 * the site; a different main theme; a theme file reverted since; and each entry in `site.edits` (settings, menus,
 * deletions). Tour prices and availability come from the API live, but names, photos and descriptions are built into
 * the pages, so tour edits count. null when the site has never been published.
 */
export async function pendingList(p: Platform, account: Account, site: Site): Promise<PendingChange[] | null> {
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
  const after = (at: string | undefined): at is string => !!at && at > since;
  const out: PendingChange[] = [];
  // A draft page changes the live site only when it's on it now (it was unpublished since).
  const edited = data.pages.filter((x) => after(x.updatedAt));
  for (const x of edited.filter((x) => x.status === 'published' || !built || built.has(x.path))) out.push({ kind: 'page', label: x.path === '/' ? 'Home page' : `${x.title} page`, at: x.updatedAt });
  // A new page's own template file is part of that page's change (and of nothing, for a new draft).
  const pageFiles = new Set(edited.map((x) => `templates/${x.template}.json`));
  if (theme && theme.id !== live.themeId) out.push({ kind: 'theme', label: `New theme: ${theme.name}`, at: theme.updatedAt });
  else if (theme) {
    const files = Object.entries(theme.files).filter(([path, f]) => after(f.updatedAt) && !pageFiles.has(path));
    for (const [path, f] of files) out.push({ kind: 'file', label: `Theme file ${path.split('/').pop()}`, at: f.updatedAt });
    // A revert removes the file's entry, so only the theme's own time shows it.
    if (!files.length && after(theme.updatedAt) && !edited.length) out.push({ kind: 'file', label: 'Theme file reverted', at: theme.updatedAt });
  }
  for (const x of redirects.filter((x) => after(x.createdAt))) out.push({ kind: 'redirect', label: `Redirect ${x.from}`, at: x.createdAt });
  for (const x of data.tours.filter((x) => after(x.updatedAt))) out.push({ kind: 'tour', label: x.name, at: x.updatedAt });
  for (const x of data.categories.filter((x) => after(x.updatedAt))) out.push({ kind: 'category', label: `${x.name} category`, at: x.updatedAt });
  for (const [key, at] of Object.entries(site.edits ?? {})) {
    if (!after(at)) continue;
    if (key === 'settings') out.push({ kind: 'settings', label: 'Site settings', at });
    else if (key.startsWith('menu:')) out.push({ kind: 'menu', label: data.menus.find((m) => m.handle === key.slice(5))?.title ?? 'A menu', at });
    else out.push({ kind: 'deleted', label: key.startsWith('page-') ? 'A deleted page' : 'A removed redirect', at });
  }
  return out;
}

/** How many edits the next publish would put live (`pendingList`); null when the site has never been published. */
export async function pendingChanges(p: Platform, account: Account, site: Site): Promise<number | null> {
  return (await pendingList(p, account, site))?.length ?? null;
}

/** Quiet time after the last catalog edit before an automatic publish, so a burst of edits makes one deploy. */
export const AUTO_PUBLISH_QUIET_MS = 2 * 6e4;

/**
 * Publish catalog changes automatically (#20), run by the job runner for each account. A live site with the toggle
 * on is republished when tours or categories it shows have changed since its live version and nothing else is
 * waiting (pages, theme, menus and settings stay the owner's to publish), the last edit is 2 minutes old, the live
 * version is the newest build (a rollback pauses it until the next publish by hand), and the last automatic try
 * didn't fail on the same edits. Returns how many sites were published.
 */
export async function autoPublish(p: Platform, store: ThemeStore, account: Account, now = Date.now()): Promise<number> {
  let n = 0;
  for (const site of await p.db.list<Site>(P.sites(account.id))) {
    if (!site.autoPublish || site.liveVersion == null) continue;
    const recent = await p.db.list<Deploy>(P.deploys(account.id, site.id), { orderBy: ['version', 'desc'], limit: 30 });
    const latest = recent[0];
    if (latest?.status === 'building') continue;
    const pending = await pendingList(p, account, site);
    if (!pending?.length || pending.some((x) => x.kind !== 'tour' && x.kind !== 'category')) continue;
    const newest = pending.reduce((m, x) => (x.at > m ? x.at : m), '');
    if (Date.parse(newest) > now - AUTO_PUBLISH_QUIET_MS) continue;
    // Rolled back: an older build is live. Failed: the last automatic try already had these edits.
    const lastGood = recent.find((d) => d.status === 'live' || d.status === 'superseded');
    if (lastGood && lastGood.version !== site.liveVersion) continue;
    if (latest?.status === 'failed' && latest.by === 'auto' && latest.createdAt > newest) continue;
    try {
      await publishSite(p, store, account, site, { auto: pending.some((x) => x.kind === 'tour') ? 'tour' : 'category' });
      n++;
    } catch (e) {
      console.error(`jobs: auto-publish ${site.id}:`, (e as Error).message);
    }
  }
  return n;
}
