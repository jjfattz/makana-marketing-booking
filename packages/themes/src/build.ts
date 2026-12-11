/**
 * Builds a whole site to static files: every published page, tour and category page, the 404 page,
 * sitemap.xml, robots.txt, theme assets and a redirect table for the edge. Pages get the visit beacon and the site's
 * GA4 and Meta pixel tags, which only published builds carry.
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
  /** The site's Google Analytics 4 and Meta pixel IDs (#17); empty or missing adds nothing. */
  analytics?: { ga4?: string; metaPixel?: string };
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

/**
 * The site's analytics tags for <head>: Google's gtag.js snippet and Meta's pixel base code, each as their own setup
 * guides give them, sending a page view. Only published pages get them (the editor and share previews render through
 * ThemeRenderer, never buildSite), so editing a site never counts as traffic. The Makana checkout sends the purchase
 * event to whichever of `gtag` and `fbq` it finds on the page (services/api/src/embed/v1.js). IDs that don't match the
 * stored formats are skipped, so nothing but an ID can reach the script.
 */
export function analyticsTags(ids: BuildInput['analytics']): string {
  const ga4 = ids?.ga4 && /^G-[A-Z0-9]{6,12}$/.test(ids.ga4) ? ids.ga4 : '';
  const pixel = ids?.metaPixel && /^\d{10,20}$/.test(ids.metaPixel) ? ids.metaPixel : '';
  const out: string[] = [];
  if (ga4) {
    out.push(
      `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga4}"></script>`,
      `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga4}');</script>`
    );
  }
  if (pixel) {
    out.push(
      `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixel}');fbq('track','PageView');</script>`
    );
  }
  return out.join('\n');
}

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
  const tags = analyticsTags(input.analytics);
  // Analytics tags go at the end of <head>, as Google and Meta ask (before </body> if a layout has no </head>).
  const withTags = (body: string) => {
    if (!tags) return body;
    if (/<\/head>/i.test(body)) return body.replace(/<\/head>/i, () => `${tags}\n</head>`);
    return body.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${tags}\n</body>`);
  };
  const html = (path: string, body: string) => out.push({ path, body: withTags(beacon && body.includes('</body>') ? body.replace(/<\/body>(?![\s\S]*<\/body>)/, `${beacon}</body>`) : body), contentType: 'text/html; charset=utf-8', cacheControl: 'public, max-age=60, s-maxage=300' });

  const render = async (url: string, req: Parameters<ThemeRenderer['renderPage']>[0], noindex = false) => {
    const res = await r.renderPage(req);
    for (const i of res.issues) issues.push({ ...i, url });
    if (url === '/404') {
      out.push({ path: '404.html', body: withTags(res.html), contentType: 'text/html; charset=utf-8', cacheControl: 'public, max-age=60' });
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
