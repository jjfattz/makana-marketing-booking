/**
 * A minimal Chrome DevTools Protocol driver: starts headless Chrome at 1440x900 and runs a script against it.
 *   node scripts/compare/cdp.mjs scripts/compare/shoot.mjs
 * Set CHROME to the browser's path if it isn't the macOS default. No dependencies beyond Node 24.
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333 + Math.floor(Math.random() * 300);
const profile = mkdtempSync(join(tmpdir(), 'cdp-'));
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) {
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
      break;
    }
  } catch {}
  await sleep(200);
}
let id = 0;
const waiting = new Map();
const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) {
    const { res, rej } = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
  } else if (msg.method) events.push(msg);
};
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiting.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const errors = [];
setInterval(() => {
  while (events.length) {
    const e = events.shift();
    if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
    if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') errors.push(e.params.args.map((a) => a.value ?? a.description).join(' '));
  }
}, 50);

const api = {
  sleep,
  errors,
  async go(url) { await send('Page.navigate', { url }); await sleep(800); },
  async eval(expr) {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  },
  async waitFor(cond, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try { if (await api.eval(`return !!(${cond})`)) return true; } catch {}
      await sleep(120);
    }
    throw new Error(`Timed out waiting for: ${cond}`);
  },
  async click(sel, text) {
    await api.waitFor(text ? `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().includes(${JSON.stringify(text)}))` : `document.querySelector(${JSON.stringify(sel)})`);
    const box = await api.eval(`const el = ${text ? `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().includes(${JSON.stringify(text)}))` : `document.querySelector(${JSON.stringify(sel)})`}; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2};`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(250);
  },
  async type(sel, text) {
    await api.waitFor(`document.querySelector(${JSON.stringify(sel)})`);
    await api.eval(`document.querySelector(${JSON.stringify(sel)}).focus()`);
    await send('Input.insertText', { text });
    await sleep(150);
  },
  async key(key, modifiers = 0) {
    const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers });
    await sleep(200);
  },
  async shot(file, opts = {}) {
    const r = await send('Page.captureScreenshot', { format: 'png', ...(opts.full ? { captureBeyondViewport: true } : {}) });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
  },
  async viewport(width, height, mobile = false) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); },
  send
};

try {
  const mod = await import(pathToFileURL(resolve(process.argv[2])).href);
  await mod.default(api);
  console.log('PAGE ERRORS:', errors.length ? errors : 'none');
} catch (e) {
  console.log('FAILED:', e.message);
  console.log('PAGE ERRORS:', errors);
  try { await api.shot(process.argv[2].replace(/\.mjs$/, '-fail.png')); } catch {}
  process.exitCode = 1;
} finally {
  proc.kill();
  process.exit();
}
