/**
 * Builds a whole site to static files: every published page, tour and category page, the 404 page,
 * sitemap.xml, robots.txt, theme assets and a redirect table for the edge.
 */
import type { Redirect } from '@makana/core';
import { ThemeRenderer, type RenderIssue, type RenderOptions } from './engine.ts';
import type { SiteData } from './drops.ts';
import { tourUrl, categoryUrl } from './drops.ts';
import type { ThemeFiles } from './files.ts';

export interface BuiltFile {
  path: string;
  body: Buffer | string;
  contentType?: string;
  cacheControl?: string;
}

export interface BuildInput {
  files: ThemeFiles;
  /** Every theme path, including binary assets. */
  paths: string[];
  data: SiteData;
  redirects: Redirect[];
  /** Reads a binary theme asset (images, fonts). */
  readAsset: (path: string) => Promise<Buffer | null>;
  version: number;
  formAction?: string;
  componentsUrl?: string;
  /** Where pages report a visit (one beacon per page view with the page's path, no cookies). */
  visitUrl?: string;
}

export interface BuildResult {
  files: BuiltFile[];
  issues: (RenderIssue & { url: string })[];
  pages: string[];
}

/** "/about" -> "about/index.html", "/" -> "index.html" */
export function outputPath(urlPath: string): string {
  const clean = urlPath.replace(/^\/+|\/+$/g, '');
  return clean ? `${clean}/index.html` : 'index.html';
}

const xmlEsc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

export async function buildSite(input: BuildInput): Promise<BuildResult> {
  const { data, files, version } = input;
  const opts: RenderOptions = {
    assetUrl: (p) => `/${p}?v=${version}`,
    formAction: input.formAction,
    componentsUrl: input.componentsUrl
  };
  const r = new ThemeRenderer(files, data, opts);
  const out: BuiltFile[] = [];
  const issues: BuildResult['issues'] = [];
  const pages: string[] = [];
  const sitemap: string[] = [];
  // One beacon per page view with the page's path. Headless browsers and pages shown in a frame don't count.
  const beacon = input.visitUrl
    ? `<script>(function(){try{if(navigator.webdriver||window.top!==window.self)return;navigator.sendBeacon(${JSON.stringify(input.visitUrl + '?p=')}+encodeURIComponent(location.pathname))}catch(e){}})()</script>`
    : '';
  const html = (path: string, body: string) => out.push({ path, body: beacon && body.includes('</body>') ? body.replace(/<\/body>(?![\s\S]*<\/body>)/, `${beacon}</body>`) : body, contentType: 'text/html; charset=utf-8', cacheControl: 'public, max-age=60, s-maxage=300' });

  const render = async (url: string, req: Parameters<ThemeRenderer['renderPage']>[0], noindex = false) => {
    const res = await r.renderPage(req);
    for (const i of res.issues) issues.push({ ...i, url });
    if (url === '/404') {
      out.push({ path: '404.html', body: res.html, contentType: 'text/html; charset=utf-8', cacheControl: 'public, max-age=60' });
    } else {
      html(outputPath(url), res.html);
      pages.push(url);
      if (!noindex) sitemap.push(url);
    }
  };

  for (const p of data.pages) {
    if (p.status !== 'published') continue;
    await render(p.path, { template: p.template, path: p.path, page: p }, p.seo.noindex);
  }
  if (!data.pages.some((p) => p.path === '/404' && p.status === 'published')) await render('/404', { template: '404', path: '/404' });
  for (const t of data.tours) {
    const url = tourUrl(data.site, t);
    await render(url, { template: t.template || 'tour', path: url, tour: t }, t.seo.noindex);
  }
  for (const c of data.categories) {
    if (c.status !== 'published') continue;
    const url = categoryUrl(data.site, c);
    await render(url, { template: c.template || 'category', path: url, category: c }, c.seo.noindex);
  }

  for (const path of input.paths) {
    if (!path.startsWith('assets/')) continue;
    const text = files.get(path);
    const body = text ?? (await input.readAsset(path));
    if (body == null) continue;
    out.push({ path, body, cacheControl: 'public, max-age=31536000, immutable' });
  }

  const base = data.site.url.replace(/\/$/, '');
  out.push({
    path: 'sitemap.xml',
    contentType: 'application/xml; charset=utf-8',
    body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap
      .map((u) => `  <url><loc>${xmlEsc(base + (u === '/' ? '/' : u))}</loc></url>`)
      .join('\n')}\n</urlset>\n`
  });
  out.push({ path: 'robots.txt', contentType: 'text/plain; charset=utf-8', body: `User-agent: *\nDisallow: /cart\nSitemap: ${base}/sitemap.xml\n` });
  out.push({
    path: '_makana/redirects.json',
    contentType: 'application/json',
    body: JSON.stringify(Object.fromEntries(input.redirects.map((x) => [x.from, x.to])))
  });
  out.push({
    path: '_makana/site.json',
    contentType: 'application/json',
    body: JSON.stringify({ version, builtAt: new Date().toISOString(), pages })
  });
  return { files: out, issues, pages };
}
