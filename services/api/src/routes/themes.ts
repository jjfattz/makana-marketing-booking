/**
 * Themes: the library, uploads, the code editor's file API, the visual editor's template API,
 * live preview rendering, theme check and publishing.
 */
import { Hono } from 'hono';
import { newId, nowIso, z, type Category, type Page, type Site, type Theme, type Tour } from '@makana/core';
import type { Platform } from '@makana/platform';
import {
  LIBRARY,
  FONTS,
  ThemeRenderer,
  blankTheme,
  checkNewPath,
  checkTheme,
  extractSchema,
  isTextPath,
  parseJson,
  unzipTheme,
  validateTemplate,
  zipTheme,
  type GroupJson,
  type TemplateJson
} from '@makana/themes';
import { P, HttpError, body, badRequest, need, notFound, signToken, withAccount, type Env } from '../lib.ts';
import { componentsUrl, publishSite, siteData } from '../sites.ts';
import type { ThemeStore } from '../theme-store.ts';

const TemplateBody = z.object({ json: z.record(z.string(), z.unknown()), rev: z.number().int().optional() });

export function assetToken(p: Platform, a: string, s: string, t: string, ttl = 6 * 3600) {
  return signToken(p.config.previewSecret, { a, s, t, k: 'asset' }, ttl);
}

/** Validates a file's content before saving: JSON must parse, Liquid must compile. */
function validateFile(path: string, content: string, files: Map<string, string>): string | null {
  if (path.endsWith('.json')) {
    try {
      const v = parseJson<unknown>(content, path);
      if (path.startsWith('templates/') || /^sections\/[^/]+\.json$/.test(path)) {
        const errs = validateTemplate(v, path);
        if (errs.length) return errs.join('\n');
      }
    } catch (e) {
      return (e as Error).message;
    }
  }
  if (path.endsWith('.liquid')) {
    const next = new Map(files);
    next.set(path, content);
    const errs = checkTheme(next).filter((i) => i.file === path && (i.check === 'liquid-syntax' || (i.check === 'schema' && i.severity === 'error')));
    if (errs.length) return errs.map((e) => (e.line ? `Line ${e.line}: ${e.message}` : e.message)).join('\n');
  }
  return null;
}

export function themeRoutes(p: Platform, store: ThemeStore) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));

  const loadSite = async (a: string, s: string) => {
    const site = await p.db.get<Site>(P.site(a, s));
    if (!site) throw notFound('Site not found');
    return site;
  };
  const loadTheme = async (a: string, s: string, t: string) => {
    const theme = await p.db.get<Theme>(P.theme(a, s, t));
    if (!theme) throw notFound('Theme not found');
    return theme;
  };
  const summary = (t: Theme) => {
    const files = Object.values(t.files);
    return { ...t, customized: files.filter((f) => f.state === 'custom').length, added: files.filter((f) => f.state === 'added').length };
  };
  const ids = (c: { req: { param: (k: string) => string | undefined } }) => ({ s: c.req.param('s')!, t: c.req.param('t')! });

  r.get('/theme-library', (c) => c.json(LIBRARY));

  r.get('/sites/:s/themes', need('websites'), async (c) => {
    const a = c.get('account').id;
    await loadSite(a, c.req.param('s'));
    const list = await p.db.list<Theme>(P.themes(a, c.req.param('s')));
    return c.json(list.map(summary).sort((x, y) => (x.role === 'main' ? -1 : y.role === 'main' ? 1 : y.updatedAt.localeCompare(x.updatedAt))));
  });

  r.post('/sites/:s/themes', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const b = await body(c, z.discriminatedUnion('from', [
      z.object({ from: z.literal('library'), id: z.string(), name: z.string().max(80).optional() }),
      z.object({ from: z.literal('copy'), themeId: z.string(), name: z.string().max(80).optional() }),
      z.object({ from: z.literal('blank'), name: z.string().max(80).optional() })
    ]));
    const now = nowIso();
    const by = c.get('user').email;
    const id = newId(12);
    let theme: Theme;
    if (b.from === 'library') {
      const base = await store.ensureLibrary(b.id);
      theme = { id, name: b.name || base.name, role: 'unpublished', base, files: {}, rev: 0, createdAt: now, updatedAt: now, updatedBy: by };
    } else if (b.from === 'copy') {
      const src = await loadTheme(a, site.id, b.themeId);
      await store.copyOverrides(a, src, id);
      theme = { ...src, id, name: b.name || `Copy of ${src.name}`, role: 'unpublished', base: { ...src.base, kind: src.base.kind }, rev: 0, createdAt: now, updatedAt: now, updatedBy: by };
    } else {
      const key = `accounts/${a}/theme-bases/${id}`;
      await store.writeFiles(key, [...blankTheme()].map(([path, data]) => ({ path, data })));
      theme = { id, name: b.name || 'Blank theme', role: 'unpublished', base: { kind: 'blank', name: 'Blank', version: '1.0.0', key }, files: {}, rev: 0, createdAt: now, updatedAt: now, updatedBy: by };
    }
    await p.db.set(P.theme(a, site.id, id), theme);
    return c.json(summary(theme), 201);
  });

  /** Upload a theme .zip. It always lands as an unpublished theme, with theme check results. */
  r.post('/sites/:s/themes/upload', need('websites', 'full'), async (c) => {
    const a = c.get('account').id;
    const site = await loadSite(a, c.req.param('s'));
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (!buf.length) throw badRequest('Choose a .zip file to upload');
    if (buf.length > 30 * 1024 * 1024) throw badRequest('Theme .zip files can be at most 30 MB. Put large videos and photos in Photos & files instead.');
    let unz;
    try {
      unz = unzipTheme(buf);
    } catch (e) {
      throw badRequest(`That isn't a theme .zip we can read: ${(e as Error).message}`);
    }
    if (!unz.entries.some((e) => e.path === 'layout/theme.liquid')) throw badRequest('That .zip has no layout/theme.liquid, so it isn’t a theme');
    const text = new Map<string, string>();
    for (const e of unz.entries) if (isTextPath(e.path)) text.set(e.path, new TextDecoder().decode(e.data));
    const issues = checkTheme(text, unz.entries.map((e) => e.path));
    let name = (c.req.query('name') ?? '').trim();
    let version = '1.0.0';
    try {
      const info = (parseJson<{ name?: string; theme_name?: string; theme_version?: string }[]>(text.get('config/settings_schema.json'), 'settings_schema') ?? []).find((g) => g.name === 'theme_info');
      name ||= info?.theme_name ?? '';
      version = info?.theme_version ?? version;
    } catch {
      /* reported by check */
    }
    const id = newId(12);
    const key = `accounts/${a}/theme-bases/${id}`;
    await store.writeFiles(key, unz.entries.map((e) => ({ path: e.path, data: e.data })));
    const now = nowIso();
    const theme: Theme = { id, name: (name || 'Uploaded theme').slice(0, 80), role: 'unpublished', base: { kind: 'upload', name: name || 'Uploaded theme', version, key }, files: {}, rev: 0, createdAt: now, updatedAt: now, updatedBy: c.get('user').email };
    await p.db.set(P.theme(a, site.id, id), theme);
    return c.json({ theme: summary(theme), issues, skipped: unz.skipped }, 201);
  });

  r.get('/sites/:s/themes/:t', need('websites'), async (c) => {
    const { s, t } = ids(c);
    return c.json(summary(await loadTheme(c.get('account').id, s, t)));
  });
  r.patch('/sites/:s/themes/:t', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const b = await body(c, z.object({ name: z.string().trim().min(1).max(80) }));
    const next = { ...theme, name: b.name, updatedAt: nowIso() };
    await p.db.set(P.theme(a, s, t), next);
    return c.json(summary(next));
  });
  r.delete('/sites/:s/themes/:t', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    if (theme.role === 'main') throw badRequest('Publish another theme before deleting the live one');
    await p.db.delete(P.theme(a, s, t));
    return c.json({ ok: true });
  });

  r.post('/sites/:s/themes/:t/publish', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const site = await loadSite(a, s);
    const theme = await loadTheme(a, s, t);
    const deploy = await publishSite(p, store, c.get('account'), site, { email: c.get('user').email, name: c.get('user').name }, theme.id);
    if (site.mainThemeId !== theme.id) {
      await p.db.transaction(async (tx) => {
        const old = site.mainThemeId ? await tx.get<Theme>(P.theme(a, s, site.mainThemeId)) : null;
        if (old) tx.update(P.theme(a, s, old.id), { role: 'unpublished' });
        tx.update(P.theme(a, s, theme.id), { role: 'main' });
        tx.update(P.site(a, s), { mainThemeId: theme.id });
      });
    }
    return c.json(deploy);
  });

  r.get('/sites/:s/themes/:t/download', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const { files, paths } = await store.load(a, theme);
    const out: { path: string; data: string | Uint8Array }[] = [];
    for (const path of paths) {
      const text = files.get(path);
      const data = text ?? (await store.readRaw(a, theme, path));
      if (data != null) out.push({ path, data });
    }
    const zip = zipTheme(out);
    const name = theme.name.replace(/[^\w.-]+/g, '-').toLowerCase();
    return new Response(zip, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}.zip"` } });
  });

  /* ---------- files (code editor) ---------- */

  r.get('/sites/:s/themes/:t/files', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const { paths } = await store.load(a, theme);
    return c.json({
      rev: theme.rev,
      files: paths.map((path) => ({ path, state: theme.files[path]?.state ?? 'base', text: isTextPath(path), updatedAt: theme.files[path]?.updatedAt ?? null, updatedBy: theme.files[path]?.updatedBy ?? null })),
      deleted: Object.entries(theme.files).filter(([, f]) => f.state === 'deleted').map(([path]) => path)
    });
  });

  r.get('/sites/:s/themes/:t/file', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const path = c.req.query('path') ?? '';
    const theme = await loadTheme(a, s, t);
    const raw = await store.readRaw(a, theme, path);
    if (raw == null) throw notFound(`${path} isn't in this theme`);
    const state = theme.files[path]?.state ?? 'base';
    const text = isTextPath(path);
    return c.json({
      path,
      state,
      rev: theme.rev,
      content: text ? raw.toString('utf8') : null,
      base: state === 'custom' && text ? await store.baseText(theme, path) : null,
      url: `${p.config.apiUrl}/v1/theme-assets/${assetToken(p, a, s, t)}/${path}`,
      size: raw.length
    });
  });

  r.put('/sites/:s/themes/:t/file', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const path = c.req.query('path') ?? '';
    const b = await body(c, z.object({ content: z.string().max(4 * 1024 * 1024), rev: z.number().int().optional() }));
    const theme = await loadTheme(a, s, t);
    const { files } = await store.load(a, theme);
    if (!files.has(path) && !theme.files[path]) {
      const bad = checkNewPath(path);
      if (bad) throw badRequest(bad);
      if (!isTextPath(path)) throw badRequest('Upload images and fonts as assets instead');
    }
    const problem = validateFile(path, b.content, files);
    if (problem) throw new HttpError(422, problem);
    const next = await store.save(a, s, t, path, b.content, c.get('user').email, b.rev);
    return c.json({ rev: next.rev, state: next.files[path]?.state ?? 'base' });
  });

  r.post('/sites/:s/themes/:t/assets', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const name = (c.req.query('filename') ?? '').replace(/[^\w.-]+/g, '-');
    const path = `assets/${name}`;
    const bad = checkNewPath(path);
    if (!name || bad) throw badRequest(bad ?? 'Give the file a name');
    const buf = Buffer.from(await c.req.arrayBuffer());
    if (name.endsWith('.svg') && /<script|\bon[a-z]+\s*=/i.test(buf.toString('utf8'))) throw badRequest('SVG files can’t contain scripts');
    const next = await store.save(a, s, t, path, buf, c.get('user').email);
    return c.json({ path, rev: next.rev, state: next.files[path]?.state }, 201);
  });

  r.delete('/sites/:s/themes/:t/file', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const path = c.req.query('path') ?? '';
    const mode = c.req.query('mode') === 'delete' ? 'delete' : 'revert';
    if (mode === 'delete' && ['layout/theme.liquid', 'config/settings_schema.json', 'templates/index.json'].includes(path)) throw badRequest(`${path} is required`);
    const next = await store.remove(a, s, t, path, c.get('user').email, mode);
    return c.json({ rev: next.rev });
  });

  r.get('/sites/:s/themes/:t/file-history', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const path = c.req.query('path') ?? '';
    const versions = await store.history(a, theme, path);
    return c.json(versions.map((v) => ({ id: v, savedAt: new Date(parseInt(v.split('-')[0], 36)).toISOString(), current: theme.files[path]?.sha === v })));
  });
  r.get('/sites/:s/themes/:t/file-version', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const path = c.req.query('path') ?? '';
    const v = c.req.query('v') ?? '';
    if (!/^[0-9a-z]+-[0-9a-f]+$/.test(v)) throw badRequest('Unknown version');
    const buf = await p.content.get(store.overrideKey(a, t, path, v));
    if (!buf) throw notFound('Version not found');
    return c.json({ path, content: buf.toString('utf8') });
  });

  /* ---------- visual editor ---------- */

  r.get('/sites/:s/themes/:t/editor', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const { files } = await store.load(a, theme);
    const sections: Record<string, unknown> = {};
    for (const [path, src] of files) {
      const m = /^sections\/([^/]+)\.liquid$/.exec(path);
      if (m) sections[m[1]] = extractSchema(src).schema ?? { name: m[1], settings: [], blocks: [] };
    }
    const templates = [...files.keys()].filter((k) => /^templates\/[^/]+\.(json|liquid)$/.test(k)).map((k) => k.slice(10).replace(/\.(json|liquid)$/, ''));
    const groups = [...files.keys()].filter((k) => /^sections\/[^/]+\.json$/.test(k)).map((k) => k.slice(9, -5));
    const json = (path: string) => {
      try {
        return parseJson(files.get(path), path);
      } catch {
        return null;
      }
    };
    return c.json({
      theme: summary(theme),
      sections,
      templates,
      groups: Object.fromEntries(groups.map((g) => [g, json(`sections/${g}.json`)])),
      settingsSchema: json('config/settings_schema.json') ?? [],
      settingsData: json('config/settings_data.json') ?? { current: {} },
      fonts: Object.keys(FONTS),
      assetBase: `${p.config.apiUrl}/v1/theme-assets/${assetToken(p, a, s, t)}`
    });
  });

  r.get('/sites/:s/themes/:t/template', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const name = c.req.query('name') ?? 'index';
    const theme = await loadTheme(a, s, t);
    const { files } = await store.load(a, theme);
    const own = files.has(`templates/${name}.json`) ? `templates/${name}.json` : null;
    const fallback = own ?? (files.has(`templates/${name.split('.')[0]}.json`) ? `templates/${name.split('.')[0]}.json` : null);
    if (!fallback) {
      if (files.has(`templates/${name}.liquid`)) return c.json({ name, file: `templates/${name}.liquid`, json: null, liquid: true });
      throw notFound(`There's no template for ${name}`);
    }
    return c.json({ name, file: fallback, inherited: !own, json: parseJson(files.get(fallback), fallback), rev: theme.rev });
  });

  r.put('/sites/:s/themes/:t/template', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const name = c.req.query('name') ?? '';
    if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(name)) throw badRequest('Template names use lowercase letters, numbers, dots and dashes');
    const b = await body(c, TemplateBody);
    const errs = validateTemplate(b.json, `templates/${name}.json`);
    if (errs.length) throw new HttpError(422, errs.join('\n'));
    const next = await store.save(a, s, t, `templates/${name}.json`, JSON.stringify(b.json, null, 2) + '\n', c.get('user').email, b.rev);
    return c.json({ rev: next.rev });
  });

  r.put('/sites/:s/themes/:t/group', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const name = c.req.query('name') ?? '';
    if (!/^[a-z0-9-]+$/.test(name)) throw badRequest('Unknown section group');
    const b = await body(c, TemplateBody);
    const errs = validateTemplate(b.json, `sections/${name}.json`);
    if (errs.length) throw new HttpError(422, errs.join('\n'));
    const next = await store.save(a, s, t, `sections/${name}.json`, JSON.stringify(b.json, null, 2) + '\n', c.get('user').email, b.rev);
    return c.json({ rev: next.rev });
  });

  r.put('/sites/:s/themes/:t/settings', need('websites', 'full'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const b = await body(c, z.object({ data: z.object({ current: z.record(z.string(), z.unknown()) }).passthrough(), rev: z.number().int().optional(), css: z.string().max(200_000).optional() }));
    let next = await store.save(a, s, t, 'config/settings_data.json', JSON.stringify(b.data, null, 2) + '\n', c.get('user').email, b.rev);
    if (b.css != null) next = await store.save(a, s, t, 'assets/custom.css', b.css, c.get('user').email);
    return c.json({ rev: next.rev });
  });

  /** Renders a page of the theme for the editor preview, with unsaved changes applied. */
  r.post('/sites/:s/themes/:t/render', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const account = c.get('account');
    const a = account.id;
    const b = await body(c, z.object({
      template: z.string().min(1).max(80),
      pageId: z.string().optional(),
      tourId: z.string().optional(),
      categoryId: z.string().optional(),
      templateJson: z.record(z.string(), z.unknown()).optional(),
      groups: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
      settingsData: z.record(z.string(), z.unknown()).optional(),
      css: z.string().optional()
    }));
    const site = await loadSite(a, s);
    const theme = await loadTheme(a, s, t);
    const [{ files }, data] = await Promise.all([store.load(a, theme), siteData(p, account, site)]);
    if (b.css != null) files.set('assets/custom.css', b.css);
    const tok = assetToken(p, a, s, t);
    const r2 = new ThemeRenderer(files, data, {
      designMode: true,
      // Live availability in the preview; checkout is off there.
      componentsUrl: componentsUrl(p, a, s, true),
      assetUrl: (path) => (path === 'assets/custom.css' && b.css != null ? `data:text/css;base64,${Buffer.from(b.css).toString('base64')}` : `${p.config.apiUrl}/v1/theme-assets/${tok}/${path}?r=${theme.rev}`)
    });
    const kind = b.template.split('.')[0];
    let page: Page | undefined;
    let tour: Tour | undefined;
    let category: Category | undefined;
    let path = '/';
    if (kind === 'tour') {
      tour = (b.tourId ? await p.db.get<Tour>(P.tour(a, b.tourId)) : null) ?? data.tours[0] ?? (await p.db.list<Tour>(P.tours(a), { limit: 1 }))[0];
      if (!tour) throw badRequest('Add a tour to preview tour pages');
      path = `/${site.tourPrefix}/${tour.slug}`;
    } else if (kind === 'category') {
      category = (b.categoryId ? await p.db.get<Category>(P.category(a, b.categoryId)) : null) ?? data.categories[0];
      if (!category) throw badRequest('Add a category to preview category pages');
      path = `/${site.categoryPrefix}/${category.slug}`;
    } else {
      page = b.pageId ? ((await p.db.get<Page>(P.page(a, s, b.pageId))) ?? undefined) : data.pages.find((x) => x.template === b.template);
      path = page?.path ?? (kind === '404' ? '/404' : '/');
    }
    const res = await r2.renderPage({
      template: b.template,
      path,
      page,
      tour,
      category,
      templateJson: b.templateJson as TemplateJson | undefined,
      groups: b.groups as Record<string, GroupJson> | undefined,
      settingsData: b.settingsData
    });
    return c.json({ html: res.html, issues: res.issues, path });
  });

  r.post('/sites/:s/themes/:t/check', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    const theme = await loadTheme(a, s, t);
    const { files, paths } = await store.load(a, theme);
    return c.json(checkTheme(files, paths));
  });

  r.post('/sites/:s/themes/:t/preview-link', need('websites'), async (c) => {
    const { s, t } = ids(c);
    const a = c.get('account').id;
    await loadTheme(a, s, t);
    const days = 7;
    const token = signToken(p.config.previewSecret, { a, s, t, k: 'preview' }, days * 86400);
    return c.json({ url: `${p.config.apiUrl}/preview/${token}/`, expiresAt: new Date(Date.now() + days * 86400_000).toISOString() });
  });

  return r;
}
