/**
 * Screenshots dashboard pages and the matching mockup pages, for side-by-side comparison.
 * Needs `npm run dev` running and the sample data (`npm run seed`). Signs in as WHO (default the sample owner).
 *   SHOTS='[["dash-tours","dash:/tours"],["mock-tours","mock:#tours"],["dash-team","dash:/settings/team",null,true]]' \
 *     node scripts/compare/cdp.mjs scripts/compare/shoot.mjs
 * Each entry: [file name, "dash:<path inside the account>" or "mock:#<mockup route>", optional JS to run first, full page?].
 * Makana HQ paths ("dash:/hq/requests") are used as they are; sign in as staff with WHO=jordan@makana.example.
 * Pictures go to .compare/ (ignored by git). DASH sets the dashboard's address when it isn't on :5173 (another dev
 * server already has the port).
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const D = process.env.OUT ?? `${ROOT}.compare`;
mkdirSync(D, { recursive: true });
const MOCK = pathToFileURL(`${ROOT}mockup/index.html`).href;
const DASH = process.env.DASH ?? 'http://localhost:5173';
export default async (b) => {
  const shots = JSON.parse(process.env.SHOTS);
  let base = null;
  const login = async () => {
    await b.go(`${DASH}/`);
    await b.waitFor(`document.querySelector('input[type=email]') || document.querySelector('.side')`);
    if (await b.eval(`return !!document.querySelector('input[type=email]')`)) {
      await b.type('input[type=email]', process.env.WHO || 'leilani@kaiocean.example');
      await b.click('button[type=submit]');
      await b.waitFor(`document.querySelector('.sample-note b')`);
      const code = await b.eval(`return document.querySelector('.sample-note b').textContent`);
      await b.type('.otp input', code);
    }
    await b.waitFor(`document.querySelector('.side') && /^\\/(a\\/|hq)/.test(location.pathname)`, 15000);
    base = await b.eval(`return location.pathname.match(/^\\/a\\/[^/]+/)?.[0] ?? ''`);
  };
  for (const [name, where, js, full] of shots) {
    if (where.startsWith('dash:')) {
      if (base == null) await login();
      // Makana HQ pages (staff, WHO=jordan@makana.example) live outside any account.
      const path = where.slice(5);
      await b.go(`${DASH}${path.startsWith('/hq') ? '' : base}${path}`);
      await b.sleep(1800);
    } else {
      await b.go(`${MOCK}${where.slice(5)}`);
      await b.sleep(900);
    }
    if (js) { await b.eval(js); await b.sleep(900); }
    await b.shot(`${D}/${name}.png`, { full: !!full });
  }
};
