/**
 * Makana's public website (makanamarketing.com) is plain static files in apps/website (#31): no build step.
 * In production they're copied to the website bucket behind the load balancer (infra/terraform/lb.tf, "The public
 * website" in infra/README.md). This script previews them locally the way the load balancer and bucket serve them:
 *
 *   npm run website            http://localhost:8790   (WEBSITE_PORT to change it)
 *
 * - /help is served from help/index.html (production uploads a copy named "help", so there's no redirect to /help/);
 * - unknown paths get 404.html with status 404;
 * - WEBSITE_REDIRECTS go to the dashboard. In production that's app.makanamarketing.com; locally DASHBOARD_URL
 *   (http://localhost:5173 by default). Keep the list in step with the "website" path matcher in lb.tf; the test
 *   (scripts/test/website.test.ts) compares them.
 *
 * Links between pages are root-relative (/help); links to the dashboard are absolute (https://app.makanamarketing.com),
 * so locally those open the real dashboard address.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEBSITE_DIR = resolve(fileURLToPath(new URL('../apps/website', import.meta.url)));

/** Paths on makanamarketing.com that redirect to the dashboard: path → dashboard path (null keeps the same path). */
export const WEBSITE_REDIRECTS: Record<string, string | null> = {
  '/request-access': null,
  '/sign-in': '/',
  '/login': '/'
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml'
};

/** The file a path is served from, or null when it would be a 404. */
export function websiteFile(path: string, dir = WEBSITE_DIR): string | null {
  let p: string;
  try {
    p = decodeURIComponent(path.split('?')[0]);
  } catch {
    return null;
  }
  const full = normalize(join(dir, p));
  if (full !== dir && !full.startsWith(dir + sep)) return null;
  if (existsSync(full) && statSync(full).isFile()) return full;
  const index = join(full, 'index.html');
  return existsSync(index) ? index : null;
}

function serve(port: number, dashboardUrl: string) {
  createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const to = Object.hasOwn(WEBSITE_REDIRECTS, url.pathname) ? WEBSITE_REDIRECTS[url.pathname] : undefined;
    if (to !== undefined) {
      res.writeHead(301, { location: `${dashboardUrl}${to ?? url.pathname}${to ? '' : url.search}` }).end();
      return;
    }
    const file = websiteFile(url.pathname);
    const body = readFileSync(file ?? join(WEBSITE_DIR, '404.html'));
    res.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(file ?? '.html')] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  }).listen(port, () => console.log(`Makana website: http://localhost:${port}`));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  serve(Number(process.env.WEBSITE_PORT ?? 8790), (process.env.DASHBOARD_URL ?? 'http://localhost:5173').replace(/\/$/, ''));
}
