/** Sites, pages, menus, redirects, deploys, publishing, visits and the Embeds tab's allowed sites. */
import { Hono, type Context } from 'hono';
import { AccountSettings, DomainInput, addDays, can, dayIn, embedDomain, hostCovered, type Account, type AllowedSite, type Partner, type Order, Menu, PageInput, apexOf, z, PagePatch, RedirectInput, SiteInput, SitePatch, newId, nowIso, slugify, sortCategories, type Category, type Deploy, type Page, type Redirect, type Site, type Theme } from '@makana/core';
import type { Platform } from '@makana/platform';
import { presetTemplate, PAGE_PRESETS, PREVIEW_DEFAULTS, themePreview } from '@makana/themes';
import { P, body, badRequest, conflict, need, notFound, withAccount, type Env } from '../lib.ts';
import { createSite, movePrefix, noteEdit, pendingChanges, publishSite, repointMenu, restoreVersion, siteTours, siteUrl } from '../sites.ts';
import { checkDomain, connectDomain, makePrimary, recordsText, removeDomain, syncHosts } from '../domains.ts';
import type { ThemeStore } from '../theme-store.ts';
import { siteTraffic, visitDays } from '../visits.ts';
import { audit, primaryDomain, settingsOf } from '../booking.ts';

/** Site settings that are built into the pages, so changing one needs a publish (security goes to the edge at once). */
const BUILT_FIELDS = ['name', 'tours', 'tourPrefix', 'categoryPrefix', 'locale', 'analytics'] as const;

export function siteRoutes(p: Platform, store: ThemeStore) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));

  const loadSite = async (a: string, s: string) => {
    const site = await p.db.get<Site>(P.site(a, s));
    if (!site) throw notFound('Site not found');
    return site;
  };
  const view = (s: Site) => ({ ...s, url: siteUrl(s, p) });
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  };

  /**
   * What the Websites cards show besides the site itself (#16): the main theme's colours and hero art
   * (`themePreview`), and the number of pages in the live build. Builds made before deploys recorded `pages` are
   * counted from the build's `_makana/site.json`. A theme that can't be read falls back to Harbor's look.
   */
  /** The main theme's colours and hero art (themePreview); Harbor's look when the theme can't be read. */
  const lookOf = async (a: string, s: Site) => {
    const theme = s.mainThemeId ? await p.db.get<Theme>(P.theme(a, s.id, s.mainThemeId)) : null;
    return theme ? await store.load(a, theme).then(({ files }) => themePreview(files), () => PREVIEW_DEFAULTS) : PREVIEW_DEFAULTS;
  };
  const card = async (a: string, s: Site) => {
    const [preview, live] = await Promise.all([lookOf(a, s), s.liveVersion != null ? p.db.get<Deploy>(P.deploy(a, s.id, `v${s.liveVersion}`)) : null]);
    let pages: number | null = live?.pages ?? null;
    if (pages == null && s.liveVersion != null) {
      const built = await p.sites.get(`${s.id}/v${s.liveVersion}/_makana/site.json`).catch(() => null);
      try {
        pages = built ? (JSON.parse(built.toString('utf8')).pages as string[]).length : null;
      } catch {
        pages = null;
      }
    }
    return { ...view(s), preview, pages };
  };
  r.get('/sites', need('websites'), async (c) => {
    const a = c.get('account').id;
    const list = await p.db.list<Site>(P.sites(a));
    return c.json(await Promise.all(list.map((s) => card(a, s))));
  });
  /** Visits, orders and booking rate (see visits.ts), for every site or one site with its days and top pages. */
  const traffic = async (c: Context<Env>, only?: string) => {
    const acct = c.get('account');
    const days = [7, 30, 90].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 30;
    const today = dayIn(acct.timezone);
    const from = addDays(today, -(days * 2 - 1));
    const since = new Date(Date.parse(from) - 864e5).toISOString();
    const [sites, orders] = await Promise.all([
      only ? loadSite(acct.id, only).then((x) => [x]) : p.db.list<Site>(P.sites(acct.id)),
      p.db.list<Order>(P.orders(acct.id), { where: [['createdAt', '>=', since]] })
    ]);
    const money = can(c.get('role'), 'orders');
    return Promise.all(sites.map(async (s) => ({ id: s.id, ...siteTraffic(acct, s.id, await visitDays(p, acct.id, s.id, from, today), orders, days, money, today) })));
  };
  r.get('/sites/traffic', need('websites'), async (c) =>
    c.json((await traffic(c)).map(({ id, visits, orders, rate, revenue, prev }) => ({ id, visits, orders, rate, revenue, prevVisits: prev.visits })))
  );
  r.get('/sites/:s/traffic', need('websites'), async (c) => c.json((await traffic(c, c.req.param('s')))[0]));
  r.post('/sites', need('websites', 'full'), async (c) => {
    const b = await body(c, SiteInput);
    const site = await createSite(p, store, c.get('account'), b, c.get('user').email);
    return c.json(view(site), 201);
  });
  r.get('/sites/:s', need('websites'), async (c) => c.json(view(await loadSite(c.get('account').id, c.req.param('s')))));
  /**
   * What the site page's header and Overview tab check (#18): edits since the live version (`pendingChanges`), pages
   * in the live build's sitemap.xml, and one tour the site sells, which the dashboard asks the public availability
   * API about to time the booking widget.
   */
  r.get('/sites/:s/status', need('websites'), async (c) => {
    const acct = c.get('account');
    const site = await loadSite(acct.id, c.req.param('s'));
    const [changes, tours, sitemap] = await Promise.all([
      pendingChanges(p, acct, site),
      siteTours(p, acct.id, site),
      site.liveVersion != null ? p.sites.get(`${site.id}/v${site.liveVersion}/sitemap.xml`).catch(() => null) : null
    ]);
    return c.json({
      changes,
      sitemap: sitemap ? (sitemap.toString('utf8').match(/<url>/g) ?? []).length : null,
      tours: tours.length,
      tour: tours[0]?.slug ?? null
    });
  });
  r.patch('/sites/:s', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const b = await body(c, SitePatch);
    const next = { ...site, ...b, updatedAt: nowIso() };
    if (next.tourPrefix === next.categoryPrefix) throw badRequest('Tour pages and category pages need different addresses');
    const pages = b.tourPrefix !== undefined || b.categoryPrefix !== undefined ? await p.db.list<Page>(P.pages(a, site.id)) : [];
    for (const k of ['tourPrefix', 'categoryPrefix'] as const) {
      const clash = b[k] && b[k] !== site[k] && pages.find((pg) => pg.path.startsWith(`/${b[k]}/`));
      if (clash) throw conflict(`The page “${clash.title}” is at ${clash.path}, so /${b[k]}/ can’t be used for ${k === 'tourPrefix' ? 'tour' : 'category'} pages`);
    }
    await p.db.set(P.site(a, site.id), next);
    // Old tour and category addresses keep working (#22).
    if (b.tourPrefix && b.tourPrefix !== site.tourPrefix) await movePrefix(p, a, site.id, 'tour', site.tourPrefix, b.tourPrefix);
    if (b.categoryPrefix && b.categoryPrefix !== site.categoryPrefix) await movePrefix(p, a, site.id, 'category', site.categoryPrefix, b.categoryPrefix);
    // Force HTTPS and HSTS travel to the edge on the host records; the rest goes into the pages at the next publish.
    if (b.security) await syncHosts(p, a, site.id);
    if (BUILT_FIELDS.some((k) => k in b && JSON.stringify(b[k]) !== JSON.stringify(site[k]))) await noteEdit(p, a, site.id, 'settings');
    return c.json(view((await p.db.get<Site>(P.site(a, site.id))) ?? next));
  });

  /* ---------- domains ---------- */
  r.post('/sites/:s/domains', need('websites', 'full'), async (c) => {
    const site = await loadSite(c.get('account').id, c.req.param('s'));
    const b = await body(c, DomainInput);
    return c.json(view(await connectDomain(p, c.get('account'), site, b)), 201);
  });
  r.post('/sites/:s/domains/:host/check', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const host = c.req.param('host').toLowerCase();
    // Check again covers the domain and its www, which share their records.
    const group = site.domains.filter((d) => !d.managed && (d.host === host || (d.token && d.token === site.domains.find((x) => x.host === host)?.token)));
    if (!group.length) throw notFound('That domain isn’t on this site');
    for (const d of group) await checkDomain(p, a, site.id, d.host, { retry: true });
    return c.json(view(await loadSite(a, site.id)));
  });
  r.post('/sites/:s/domains/:host/primary', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    await loadSite(a, c.req.param('s'));
    return c.json(view(await makePrimary(p, a, c.req.param('s'), c.req.param('host').toLowerCase())));
  });
  r.delete('/sites/:s/domains/:host', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    await loadSite(a, c.req.param('s'));
    return c.json(view(await removeDomain(p, a, c.req.param('s'), c.req.param('host').toLowerCase())));
  });
  r.post('/sites/:s/domains/:host/email', need('websites', 'full'), async (c) => {
    const acct = c.get('account');
    const site = await loadSite(acct.id, c.req.param('s'));
    const b = await body(c, z.object({ to: z.string().trim().email(), note: z.string().max(2000).default('') }));
    const host = c.req.param('host').toLowerCase();
    const d = site.domains.find((x) => x.host === host && !x.managed);
    if (!d) throw notFound('That domain isn’t on this site');
    const group = site.domains.filter((x) => !x.managed && x.token === d.token);
    const who = c.get('user').name || c.get('user').email;
    const text = [
      `${who} at ${acct.name} asked us to send you these DNS records. They connect ${group.map((x) => x.host).join(' and ')} to the ${acct.name} website on Makana.`,
      b.note,
      `Add them at the company where ${apexOf(host)} is registered (or wherever its DNS is managed):`,
      recordsText(site, group),
      'Names are relative to the domain ("@" is the domain itself). If there are other A or AAAA records for the same names, remove them. Makana looks for the records every few minutes; once they’re found it verifies the domain and issues a Google-managed SSL certificate, usually within 30 minutes.',
      'Makana'
    ].filter(Boolean);
    await p.mailer.send({ to: b.to, subject: `DNS records to connect ${host} to Makana`, text: text.join('\n\n'), category: 'domain-records' });
    return c.json({ ok: true });
  });

  r.post('/sites/:s/publish', need('websites', 'full'), async (c) => {
    const site = await loadSite(c.get('account').id, c.req.param('s'));
    const d = await publishSite(p, store, c.get('account'), site, { email: c.get('user').email, name: c.get('user').name });
    return c.json(d);
  });
  /** The Deploys tab (#20), newest first; `?limit=1` is what the publish dialog polls for its steps. */
  r.get('/sites/:s/deploys', need('websites'), async (c) => {
    const limit = Math.min(30, Math.max(1, Number(c.req.query('limit')) || 30));
    const list = await p.db.list<Deploy>(P.deploys(c.get('account').id, c.req.param('s')), { orderBy: ['version', 'desc'], limit });
    return c.json(list);
  });
  /** Roll back or forward to an earlier build that's still kept (#20); nothing is rebuilt. */
  r.post('/sites/:s/deploys/:d/restore', need('websites', 'full'), async (c) => {
    const site = await loadSite(c.get('account').id, c.req.param('s'));
    const u = c.get('user');
    return c.json(await restoreVersion(p, c.get('account'), site.id, c.req.param('d'), u.name || u.email));
  });

  /* ---------- pages ---------- */
  r.get('/sites/:s/pages', need('websites'), async (c) => {
    const a = c.get('account').id;
    await loadSite(a, c.req.param('s'));
    const list = await p.db.list<Page>(P.pages(a, c.req.param('s')));
    return c.json(list.sort((x, y) => (x.path === '/' ? -1 : y.path === '/' ? 1 : x.path.localeCompare(y.path))));
  });
  r.get('/page-presets', (c) => c.json(Object.entries(PAGE_PRESETS).map(([id, x]) => ({ id, name: x.name, description: x.description }))));

  r.post('/sites/:s/pages', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const b = await body(c, PageInput);
    const path = b.path || `/${slugify(b.title) || 'page'}`;
    const pages = await p.db.list<Page>(P.pages(a, site.id));
    if (pages.some((x) => x.path === path)) throw conflict(`There's already a page at ${path}`);
    if (path.startsWith(`/${site.tourPrefix}/`) || path.startsWith(`/${site.categoryPrefix}/`)) throw badRequest(`Addresses under /${site.tourPrefix}/ and /${site.categoryPrefix}/ are for tour and category pages`);
    let template = b.template ?? '';
    if (!template) {
      // Each new page gets its own template file, built from the preset.
      const handle = slugify(path.replace(/\//g, '-')) || 'page';
      template = `page.${handle}`;
      const theme = await p.db.get<Theme>(P.theme(a, site.id, site.mainThemeId));
      if (theme) {
        const { files } = await store.load(a, theme);
        let name = template;
        for (let i = 2; files.has(`templates/${name}.json`); i++) name = `${template}-${i}`;
        template = name;
        const tpl = presetTemplate(files, b.preset, b.title);
        await store.save(a, site.id, theme.id, `templates/${template}.json`, JSON.stringify(tpl, null, 2) + '\n', c.get('user').email);
      }
    }
    const now = nowIso();
    const pg: Page = { id: newId(10), title: b.title, path, template, status: b.status ?? 'draft', system: false, seo: { title: '', description: '', noindex: false, ...b.seo }, createdAt: now, updatedAt: now };
    await p.db.set(P.page(a, site.id, pg.id), pg);
    return c.json(pg, 201);
  });

  r.patch('/sites/:s/pages/:id', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const pg = await p.db.get<Page>(P.page(a, site.id, c.req.param('id')));
    if (!pg) throw notFound('Page not found');
    const b = await body(c, PagePatch);
    if (pg.system && b.path && b.path !== pg.path) throw badRequest(`The address of “${pg.title}” can’t change`);
    if (pg.system && b.status === 'draft') throw badRequest(`“${pg.title}” is always published`);
    if (b.path && b.path !== pg.path) {
      const clash = (await p.db.list<Page>(P.pages(a, site.id), { where: [['path', '==', b.path]] })).length;
      if (clash) throw conflict(`There's already a page at ${b.path}`);
    }
    const next: Page = { ...pg, ...b, seo: { ...pg.seo, ...(b.seo ?? {}) }, updatedAt: nowIso() };
    await p.db.set(P.page(a, site.id, pg.id), next);
    if (b.path && b.path !== pg.path) {
      // Keep the old address working, and point menus at the new one.
      const rd: Redirect = { id: newId(10), from: pg.path, to: b.path, createdAt: nowIso() };
      await p.db.set(P.redirect(a, site.id, rd.id), rd);
      for (const m of await p.db.list<Menu>(P.menus(a, site.id))) {
        const [items, changed] = repointMenu(m.items, pg.path, b.path);
        if (changed) await p.db.update(P.menu(a, site.id, m.handle), { items });
      }
    }
    return c.json(next);
  });

  r.delete('/sites/:s/pages/:id', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const pg = await p.db.get<Page>(P.page(a, site.id, c.req.param('id')));
    if (!pg) throw notFound('Page not found');
    if (pg.system) throw badRequest(`“${pg.title}” is part of every site and can’t be deleted`);
    await p.db.delete(P.page(a, site.id, pg.id));
    if (pg.status === 'published') await noteEdit(p, a, site.id, `page-deleted:${pg.id}`);
    return c.json({ ok: true });
  });

  /* ---------- menus ---------- */
  r.get('/sites/:s/menus', need('websites'), async (c) => c.json(await p.db.list<Menu>(P.menus(c.get('account').id, c.req.param('s')))));
  r.put('/sites/:s/menus/:handle', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const b = await body(c, Menu);
    if (b.handle !== c.req.param('handle')) throw badRequest('The menu handle in the body must match the address');
    await p.db.set(P.menu(a, site.id, b.handle), b);
    await noteEdit(p, a, site.id, `menu:${b.handle}`);
    return c.json(b);
  });
  r.delete('/sites/:s/menus/:handle', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    await p.db.delete(P.menu(a, c.req.param('s'), c.req.param('handle')));
    await noteEdit(p, a, c.req.param('s'), `menu:${c.req.param('handle')}`);
    return c.json({ ok: true });
  });

  /* ---------- redirects ---------- */
  r.get('/sites/:s/redirects', need('websites'), async (c) => c.json(await p.db.list<Redirect>(P.redirects(c.get('account').id, c.req.param('s')))));
  r.post('/sites/:s/redirects', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const b = await body(c, RedirectInput);
    if (b.from === b.to) throw badRequest('A redirect can’t point to itself');
    const existing = await p.db.list<Redirect>(P.redirects(a, site.id), { where: [['from', '==', b.from]] });
    if (existing.length) throw conflict(`${b.from} already redirects to ${existing[0].to}`);
    const rd: Redirect = { id: newId(10), ...b, createdAt: nowIso() };
    await p.db.set(P.redirect(a, site.id, rd.id), rd);
    return c.json(rd, 201);
  });
  r.delete('/sites/:s/redirects/:id', need('websites', 'full'), async (c) => {
    await p.db.delete(P.redirect(c.get('account').id, c.req.param('s'), c.req.param('id')));
    await noteEdit(p, c.get('account').id, c.req.param('s'), `redirect-deleted:${c.req.param('id')}`);
    return c.json({ ok: true });
  });

  /* ---------- embeds (#19) ---------- */

  /**
   * The site page's Embeds tab: the script tag for any website, the site's tours for the component snippets, and the
   * account's allowed sites. Allowed sites belong to the account, not the site (the script takes only the account),
   * so every site's Embeds tab shows the same list. `hosted` is each Makana site's address, where the components
   * always load. The check itself is embedAccess in routes/book.ts.
   */
  const embedsView = async (acct: Account, site: Site) => {
    const [tours, settings, sites, partners, look] = await Promise.all([siteTours(p, acct.id, site), settingsOf(p, acct.id), p.db.list<Site>(P.sites(acct.id)), p.db.list<Partner>(P.partners(acct.id)), lookOf(acct.id, site)]);
    const resellers = partners.filter((x) => x.kind === 'reseller').sort((x, y) => x.name.localeCompare(y.name));
    const name = new Map(partners.map((x) => [x.id, x.name]));
    return {
      script: `${p.config.apiUrl}/v1/embed.js`,
      /** The site's theme colours, for the live preview of the calendar. */
      colors: { brand: look.brand, accent: look.accent },
      account: acct.handle,
      // The business's own tours before resold ones, the most reviewed first, so the snippets name its best sellers.
      tours: tours
        .sort((x, y) => Number(x.source === 'resale') - Number(y.source === 'resale') || (y.rating?.count ?? 0) - (x.rating?.count ?? 0) || x.name.localeCompare(y.name))
        .map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
      hosted: sites.map((s) => ({ site: s.id, name: s.name, host: primaryDomain(s) })),
      allowed: settings.embeds.allowed.map((x) => ({ ...x, partner: x.partnerId ? (name.get(x.partnerId) ?? '') : '' })),
      resellers: resellers.map((x) => ({ id: x.id, name: x.name, status: x.status }))
    };
  };
  r.get('/sites/:s/embeds', need('websites'), async (c) => {
    const acct = c.get('account');
    return c.json(await embedsView(acct, await loadSite(acct.id, c.req.param('s'))));
  });
  r.post('/sites/:s/embeds/allowed', need('websites', 'full'), async (c) => {
    const acct = c.get('account');
    const site = await loadSite(acct.id, c.req.param('s'));
    const b = await body(c, z.object({ domain: z.string().max(300), partnerId: z.string().max(40).default('') }));
    const domain = embedDomain(b.domain);
    if (!domain) throw badRequest('Enter a domain like hotel-site.com');
    const sites = await p.db.list<Site>(P.sites(acct.id));
    const own = sites.find((s) => s.domains.some((d) => d.host === domain));
    if (own) throw badRequest(`${domain} is your Makana site ${own.name}, so the components load there already.`);
    // Allowing Makana's free-address domain would let every business's free site sell this account's tours. Locally
    // the dashboard and API are on "localhost", which isn't skipped so test names like hotel.localhost can be allowed.
    const makana = [p.config.siteDomain, hostOf(p.config.websiteUrl), hostOf(p.config.dashboardUrl), hostOf(p.config.apiUrl)].filter((h) => h.includes('.'));
    if (makana.some((m) => hostCovered(domain, m) || hostCovered(m, domain))) throw badRequest(`${domain} is one of Makana’s own domains. Your Makana sites load the components already.`);
    let partner: Partner | null = null;
    if (b.partnerId) {
      partner = await p.db.get<Partner>(P.partner(acct.id, b.partnerId));
      if (!partner || partner.kind !== 'reseller') throw badRequest('Choose a reseller partner, or none');
    }
    const member = c.get('member');
    await p.db.transaction(async (tx) => {
      const raw = (await tx.get<Record<string, unknown>>(P.settings(acct.id))) ?? {};
      const cur = AccountSettings.parse(raw).embeds.allowed;
      if (cur.some((x) => x.domain === domain)) throw conflict(`${domain} is allowed already`);
      if (cur.length >= 100) throw badRequest('You can allow up to 100 sites');
      const entry: AllowedSite = { domain, partnerId: partner?.id ?? '', addedAt: nowIso(), addedBy: member.name || member.email };
      tx.set(P.settings(acct.id), { ...raw, embeds: { allowed: [...cur, entry] } });
    });
    await audit(p, acct.id, { name: member.name || member.email, uid: member.uid }, `Allowed booking components on ${domain}${partner ? ` · credited to ${partner.name}` : ''}`);
    return c.json(await embedsView(acct, site), 201);
  });
  r.delete('/sites/:s/embeds/allowed/:domain', need('websites', 'full'), async (c) => {
    const acct = c.get('account');
    const site = await loadSite(acct.id, c.req.param('s'));
    const domain = c.req.param('domain').toLowerCase();
    let found = false;
    await p.db.transaction(async (tx) => {
      const raw = (await tx.get<Record<string, unknown>>(P.settings(acct.id))) ?? {};
      const cur = AccountSettings.parse(raw).embeds.allowed;
      found = cur.some((x) => x.domain === domain);
      if (found) tx.set(P.settings(acct.id), { ...raw, embeds: { allowed: cur.filter((x) => x.domain !== domain) } });
    });
    if (!found) throw notFound(`${domain} isn’t on the list`);
    const member = c.get('member');
    await audit(p, acct.id, { name: member.name || member.email, uid: member.uid }, `Stopped allowing booking components on ${domain}`);
    return c.json(await embedsView(acct, site));
  });

  /* ---------- quick list for pickers ---------- */
  r.get('/sites/:s/links', need('websites'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const [pages, tours, cats] = await Promise.all([
      p.db.list<Page>(P.pages(a, site.id)),
      siteTours(p, a, site),
      p.db.list<Category>(P.categories(a), { where: [['status', '==', 'published']] })
    ]);
    return c.json([
      ...pages.filter((x) => x.path !== '/404').map((x) => ({ title: x.title, url: x.path, kind: 'page' })),
      ...tours.map((t) => ({ title: t.name, url: `/${site.tourPrefix}/${t.slug}`, kind: 'tour' })),
      ...sortCategories(cats).map((x) => ({ title: x.name, url: `/${site.categoryPrefix}/${x.slug}`, kind: 'category' }))
    ]);
  });

  return r;
}

