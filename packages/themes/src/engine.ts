/**
 * The theme renderer. Renders a page of a site from a theme's files with LiquidJS:
 * template JSON -> sections (with schema settings and blocks) -> layout.
 *
 * Customer themes are untrusted, so Liquid runs with own-property-only lookups and with parse,
 * render-time and memory limits. Liquid can't run JavaScript on the server.
 */
import { Liquid, Tag, Hash, Value, TypeGuards, type TagToken, type TopLevelToken, type Context, type Emitter, type Template, type FS, type Parser } from 'liquidjs';
import { formatMoney, slugify, time12, durationLabel, type Category, type Page, type Tour } from '@makana/core';
import type { ThemeFiles } from './files.ts';
import {
  extractSchema,
  stripSchema,
  parseJson,
  settingDefault,
  type GroupJson,
  type SectionData,
  type SectionSchema,
  type SettingDef,
  type TemplateJson
} from './schema.ts';
import { imageDrop, menusFor, pageDrop, siteGlobals, type Drop, type SiteData } from './drops.ts';
import { placeholderSvg } from './placeholders.ts';

export interface RenderOptions {
  /** Public URL of a theme asset: assets/theme.css -> /assets/theme.css?v=12 */
  assetUrl: (path: string) => string;
  /** Adds editor hooks (section ids, click-to-select) to the page. */
  designMode?: boolean;
  /** Where forms post, e.g. https://api.makanamarketing.com/v1/forms/<site id> */
  formAction?: string;
  /** Script URL for <makana-*> booking components. */
  componentsUrl?: string;
}

export interface PageRequest {
  /** "index", "page", "page.about", "tours", "tour", "tour.private-charter", "category", "cart", "404" */
  template: string;
  path: string;
  page?: Page;
  tour?: Tour;
  category?: Category;
  /** Unsaved editor state, used instead of the files. */
  templateJson?: TemplateJson;
  groups?: Record<string, GroupJson>;
  settingsData?: unknown;
}

export interface RenderIssue {
  file: string;
  message: string;
  line?: number;
}

export interface RenderResult {
  html: string;
  issues: RenderIssue[];
  /** The template file actually used, after fallbacks. */
  templateFile: string | null;
}

export const FONTS: Record<string, { stack: string; google?: string }> = {
  'Schibsted Grotesk': { stack: "'Schibsted Grotesk', ui-sans-serif, system-ui, sans-serif", google: 'Schibsted+Grotesk:wght@400;600;700;800' },
  Inter: { stack: "'Inter', ui-sans-serif, system-ui, sans-serif", google: 'Inter:wght@400;500;600;700' },
  'DM Sans': { stack: "'DM Sans', ui-sans-serif, system-ui, sans-serif", google: 'DM+Sans:wght@400;500;700' },
  Fraunces: { stack: "'Fraunces', ui-serif, Georgia, serif", google: 'Fraunces:wght@400;600;800' },
  'Playfair Display': { stack: "'Playfair Display', ui-serif, Georgia, serif", google: 'Playfair+Display:wght@400;700;800' },
  Outfit: { stack: "'Outfit', ui-sans-serif, system-ui, sans-serif", google: 'Outfit:wght@400;500;700;800' },
  Lora: { stack: "'Lora', ui-serif, Georgia, serif", google: 'Lora:wght@400;600;700' },
  'Work Sans': { stack: "'Work Sans', ui-sans-serif, system-ui, sans-serif", google: 'Work+Sans:wght@400;500;700' },
  System: { stack: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif' }
};

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Removes scripts and inline handlers from merchant-entered HTML (Custom Liquid, rich text). */
export function stripScripts(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|formaction|xlink:href)\s*=\s*(["']?)\s*(?:javascript|vbscript|data:text\/html)[^"'\s>]*/gi, '$1=$2#');
}

/* ---------- per-render state, reached from tags and filters ---------- */

interface RenderState {
  renderer: ThemeRenderer;
  styles: Map<string, string>;
  scripts: Map<string, string>;
  issues: RenderIssue[];
  scope: Drop;
  groups?: Record<string, GroupJson>;
}
const STATE = new WeakMap<object, RenderState>();
const stateOf = (ctx: Context): RenderState => {
  const s = STATE.get(ctx.globals as object);
  if (!s) throw new Error('Render state missing');
  return s;
};

/* ---------- custom tags ---------- */

function rawBlock(name: string, onRender: (state: RenderState, text: string, file: string) => string) {
  return class extends Tag {
    text: string;
    file: string;
    constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid) {
      super(token, remain, liquid);
      const parts: string[] = [];
      this.file = token.file ?? '';
      while (remain.length) {
        const t = remain.shift()!;
        if (TypeGuards.isTagToken(t) && t.name === 'end' + name) {
          this.text = parts.join('');
          return;
        }
        parts.push(t.getText());
      }
      throw new Error(`tag ${token.getText()} not closed`);
    }
    render(ctx: Context) {
      return onRender(stateOf(ctx), this.text, this.file);
    }
  };
}

class SectionTag extends Tag {
  value: Value;
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid) {
    super(token, remain, liquid);
    this.value = new Value(this.tokenizer.readFilteredValue(), liquid);
  }
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const name = String(yield this.value.value(ctx, false));
    const st = stateOf(ctx);
    const html = (yield st.renderer.renderStaticSection(name, st)) as string;
    emitter.write(html);
  }
}

class SectionsTag extends Tag {
  value: Value;
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid) {
    super(token, remain, liquid);
    this.value = new Value(this.tokenizer.readFilteredValue(), liquid);
  }
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const name = String(yield this.value.value(ctx, false));
    const st = stateOf(ctx);
    const html = (yield st.renderer.renderGroup(name, st)) as string;
    emitter.write(html);
  }
}

class FormTag extends Tag {
  type: Value;
  hash: Hash;
  templates: Template[] = [];
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(token, remain, liquid);
    this.type = new Value(this.tokenizer.readFilteredValue(), liquid);
    this.tokenizer.skipBlank();
    if (this.tokenizer.peek() === ',') this.tokenizer.advance();
    this.hash = new Hash(this.tokenizer);
    while (remain.length) {
      const t = remain.shift()!;
      if (TypeGuards.isTagToken(t) && t.name === 'endform') return;
      this.templates.push(parser.parseToken(t, remain));
    }
    throw new Error(`tag ${token.getText()} not closed`);
  }
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const type = slugify(String(yield this.type.value(ctx, false))) || 'contact';
    const attrs = (yield this.hash.render(ctx)) as Record<string, unknown>;
    const st = stateOf(ctx);
    const action = st.renderer.opts.formAction ? `${st.renderer.opts.formAction}/${type}` : `/__makana/forms/${type}`;
    const extra = Object.entries(attrs)
      .filter(([k]) => /^(class|id|data-[a-z0-9-]+|aria-[a-z-]+|novalidate)$/.test(k))
      .map(([k, v]) => ` ${k}="${esc(v)}"`)
      .join('');
    emitter.write(`<form method="post" action="${esc(action)}" accept-charset="UTF-8" data-makana-form="${esc(type)}"${extra}><input type="hidden" name="form_type" value="${esc(type)}">`);
    ctx.push({ form: { type, errors: [], posted_successfully: false } });
    const html = (yield this.liquid.renderer.renderTemplates(this.templates, ctx)) as string;
    ctx.pop();
    emitter.write(html);
    emitter.write('</form>');
  }
}

class StyleTag extends Tag {
  templates: Template[] = [];
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(token, remain, liquid);
    while (remain.length) {
      const t = remain.shift()!;
      if (TypeGuards.isTagToken(t) && t.name === 'endstyle') return;
      this.templates.push(parser.parseToken(t, remain));
    }
    throw new Error(`tag ${token.getText()} not closed`);
  }
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const css = (yield this.liquid.renderer.renderTemplates(this.templates, ctx)) as string;
    emitter.write(`<style>${css.replace(/<\/style/gi, '')}</style>`);
  }
}

/* ---------- the renderer ---------- */

/** Script injected into the editor preview: click to select, hover outlines, and messages to the editor. */
export const DESIGN_SCRIPT = `(() => {
  const post = (m) => parent.postMessage(Object.assign({ source: 'makana-preview' }, m), '*');
  const css = '[data-section-id]{cursor:pointer}.mk-box{position:absolute;z-index:2147483646;pointer-events:none;display:none;box-sizing:border-box}.mk-box.sel{border:2px solid #2563eb}.mk-box.hov{border:2px solid rgb(37 99 235 / .45)}.mk-box.blk{border:2px dashed #2563eb}.mk-tag{position:absolute;left:-2px;top:-24px;height:22px;padding:0 8px;border-radius:5px 5px 0 0;background:#2563eb;color:#fff;font:600 11.5px/22px Inter,system-ui,sans-serif;white-space:nowrap}.mk-box.low .mk-tag{top:0;border-radius:0 0 5px 0}.mk-hidden-section{display:flex;align-items:center;justify-content:center;gap:8px;padding:10px;font:500 12.5px/1.4 Inter,system-ui,sans-serif;color:#6b6b74;background:repeating-linear-gradient(135deg,#f6f6f7 0 8px,#efeff1 8px 16px);border-block:1px dashed #d9d9de}.mk-error{margin:12px;padding:14px 16px;border-radius:10px;background:#fef2f2;color:#991b1b;font:13px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;border:1px solid #fecaca}';
  const groupOf = (el) => { const g = el.closest('[data-section-group]'); return g ? g.dataset.sectionGroup : null; };
  const init = () => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    const mk = (cls) => { const d = document.createElement('div'); d.className = 'mk-box ' + cls; document.body.appendChild(d); return d; };
    const hov = mk('hov');
    const sel = mk('sel');
    const tag = document.createElement('span');
    tag.className = 'mk-tag';
    sel.appendChild(tag);
    const blk = mk('blk');
    let cur = null;
    let curBlock = null;
    const place = (box, el) => {
      if (!el || !el.isConnected) { box.style.display = 'none'; return; }
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) { box.style.display = 'none'; return; }
      box.style.cssText = 'display:block;top:' + (r.top + scrollY) + 'px;left:' + (r.left + scrollX) + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
      if (box === sel) box.classList.toggle('low', r.top + scrollY < 26);
    };
    const redraw = () => { place(sel, cur); place(blk, curBlock); };
    const select = (id, block, scroll, group) => {
      cur = id ? [...document.querySelectorAll('[data-section-id="' + CSS.escape(id) + '"]')].find((n) => groupOf(n) === (group || null)) || null : null;
      curBlock = cur && block ? cur.querySelector('[data-block-id="' + CSS.escape(block) + '"]') : null;
      tag.textContent = cur ? (cur.dataset.sectionName || cur.dataset.sectionType || '') : '';
      redraw();
      if (cur && scroll) (curBlock || cur).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    document.addEventListener('mouseover', (e) => {
      const s = e.target.closest && e.target.closest('[data-section-id]');
      place(hov, s && s !== cur ? s : null);
    });
    document.documentElement.addEventListener('mouseleave', () => place(hov, null));
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a,button,form,input,select,textarea,summary,label');
      if (a && a.tagName !== 'SUMMARY') e.preventDefault();
      const s = e.target.closest('[data-section-id]');
      if (!s) return;
      const b = e.target.closest('[data-block-id]');
      const group = groupOf(s);
      const block = b && s.contains(b) ? b.dataset.blockId : null;
      select(s.dataset.sectionId, block, false, group);
      place(hov, null);
      post({ type: 'select', section: s.dataset.sectionId, block, group });
    }, true);
    document.addEventListener('submit', (e) => e.preventDefault(), true);
    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.source !== 'makana-editor') return;
      if (m.type === 'select') select(m.section, m.block, m.scroll !== false, m.group);
      if (m.type === 'scroll') scrollTo(0, m.y || 0);
    });
    addEventListener('scroll', () => post({ type: 'scroll', y: scrollY }), { passive: true });
    addEventListener('resize', redraw);
    addEventListener('load', redraw);
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(document.body);
    post({ type: 'ready' });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();`;

export class ThemeRenderer {
  readonly liquid: Liquid;
  readonly opts: RenderOptions;
  private files: ThemeFiles;
  private data: SiteData;
  private parsed = new Map<string, Template[]>();
  private schemaCache = new Map<string, ReturnType<typeof extractSchema>>();
  private dynamicCache = new Map<string, Template[]>();
  private site: ReturnType<typeof siteGlobals>;
  private locale: Record<string, unknown> | null = null;
  private fallbackLocale: Record<string, unknown> | null = null;

  constructor(files: ThemeFiles, data: SiteData, opts: RenderOptions) {
    this.files = files;
    this.data = data;
    this.opts = opts;
    this.site = siteGlobals(data);
    const fs: FS = {
      exists: async (p) => files.has(p),
      existsSync: (p) => files.has(p),
      readFile: async (p) => this.read(p),
      readFileSync: (p) => this.read(p),
      resolve: (_dir, file, ext) => `snippets/${file.endsWith(ext) ? file : file + ext}`,
      contains: async () => true,
      containsSync: () => true,
      sep: '/',
      dirname: (p) => p.split('/').slice(0, -1).join('/')
    };
    this.liquid = new Liquid({
      fs,
      root: ['snippets'],
      partials: ['snippets'],
      layouts: ['layout'],
      extname: '.liquid',
      relativeReference: false,
      dynamicPartials: true,
      strictFilters: true,
      strictVariables: false,
      ownPropertyOnly: true,
      jsTruthy: false,
      cache: true,
      parseLimit: 2_000_000,
      renderLimit: 4000,
      memoryLimit: 64_000_000
    });
    this.registerTags();
    this.registerFilters();
  }

  private read(p: string): string {
    const s = this.files.get(p);
    if (s == null) {
      const e = new Error(`Can't find ${p}`) as Error & { code: string };
      e.code = 'ENOENT';
      throw e;
    }
    return p.startsWith('sections/') ? stripSchema(s) : s;
  }

  private registerTags() {
    const l = this.liquid;
    l.registerTag('schema', rawBlock('schema', () => ''));
    l.registerTag(
      'stylesheet',
      rawBlock('stylesheet', (st, css, file) => {
        st.styles.set(file, css);
        return '';
      })
    );
    l.registerTag(
      'javascript',
      rawBlock('javascript', (st, js, file) => {
        st.scripts.set(file, js);
        return '';
      })
    );
    l.registerTag('section', SectionTag);
    l.registerTag('sections', SectionsTag);
    l.registerTag('form', FormTag);
    l.registerTag('style', StyleTag);
  }

  private registerFilters() {
    const l = this.liquid;
    const self = this;
    const currency = this.data.site.currency;
    const locale = this.data.site.locale.includes('-') ? this.data.site.locale : 'en-US';
    const kw = (args: unknown[]) => {
      const out: Record<string, unknown> = {};
      for (const a of args) if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'string') out[a[0]] = a[1];
      return out;
    };
    const srcOf = (v: unknown): string => (v && typeof v === 'object' ? String((v as Drop).src ?? (v as Drop).url ?? '') : String(v ?? ''));

    l.registerFilter('asset_url', (v: unknown) => self.opts.assetUrl(`assets/${String(v)}`));
    l.registerFilter('asset_img_url', (v: unknown) => self.opts.assetUrl(`assets/${String(v)}`));
    l.registerFilter('stylesheet_tag', (url: unknown) => `<link rel="stylesheet" href="${esc(url)}">`);
    l.registerFilter('script_tag', (url: unknown) => `<script src="${esc(url)}" defer></script>`);
    l.registerFilter('preload_tag', (url: unknown, as = 'style') => `<link rel="preload" href="${esc(url)}" as="${esc(as)}">`);
    l.registerFilter('image_url', (v: unknown, ...args: unknown[]) => {
      const src = srcOf(v);
      const { width } = kw(args);
      if (!src || !width || /\.svg(\?|$)/i.test(src) || src.startsWith('data:')) return src;
      return `${src}${src.includes('?') ? '&' : '?'}width=${Number(width)}`;
    });
    l.registerFilter('img_url', (v: unknown) => srcOf(v));
    l.registerFilter('image_tag', (v: unknown, ...args: unknown[]) => {
      const o = kw(args);
      const img = v && typeof v === 'object' ? (v as Drop) : null;
      const src = srcOf(v);
      if (!src) return '';
      const alt = o.alt ?? img?.alt ?? '';
      const attrs = Object.entries({ loading: 'lazy', decoding: 'async', ...o, alt })
        .filter(([k, val]) => val != null && val !== false && /^(alt|class|id|loading|decoding|sizes|width|height|fetchpriority|style|srcset)$/.test(k))
        .map(([k, val]) => ` ${k}="${esc(val)}"`)
        .join('');
      const wh = img?.width && img?.height && o.width == null ? ` width="${img.width}" height="${img.height}"` : '';
      return `<img src="${esc(src)}"${attrs}${wh}>`;
    });
    l.registerFilter('placeholder_svg_tag', (kind: unknown, cls?: unknown) => placeholderSvg(String(kind ?? 'island'), cls ? String(cls) : ''));
    l.registerFilter('money', (cents: unknown) => formatMoney(Math.round(Number(cents) || 0), currency, locale));
    l.registerFilter('money_with_currency', (cents: unknown) => `${formatMoney(Math.round(Number(cents) || 0), currency, locale)} ${currency}`);
    l.registerFilter('money_without_currency', (cents: unknown) => ((Number(cents) || 0) / 100).toFixed(2));
    l.registerFilter('time12', (v: unknown) => (/^\d{1,2}:\d{2}$/.test(String(v)) ? time12(String(v)) : String(v ?? '')));
    l.registerFilter('duration', (v: unknown) => durationLabel(Number(v) || 0));
    l.registerFilter('handleize', (v: unknown) => slugify(String(v ?? '')));
    l.registerFilter('handle', (v: unknown) => slugify(String(v ?? '')));
    l.registerFilter('link_to', (text: unknown, url: unknown, title?: unknown) => `<a href="${esc(url)}"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`);
    l.registerFilter('font_family', (name: unknown) => (FONTS[String(name)] ?? FONTS.System).stack);
    l.registerFilter('font_url', (...names: unknown[]) => {
      const fams = [...new Set(names.flat().map(String))].map((n) => FONTS[n]?.google).filter(Boolean);
      return fams.length ? `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${f}`).join('&')}&display=swap` : '';
    });
    l.registerFilter('t', function (this: { context: Context }, key: unknown, ...args: unknown[]) {
      return self.translate(String(key), kw(args));
    });
    l.registerFilter('sanitize', (v: unknown) => stripScripts(String(v ?? '')));
  }

  private translate(key: string, vars: Record<string, unknown>): string {
    if (!this.locale) {
      const lang = this.data.site.locale.split('-')[0];
      const find = (re: RegExp) => [...this.files.keys()].find((p) => re.test(p));
      const own = find(new RegExp(`^locales/${lang}(\\.default)?\\.json$`));
      const def = find(/^locales\/[a-z-]+\.default\.json$/);
      const load = (p?: string) => {
        try {
          return p ? (JSON.parse(this.files.get(p)!) as Record<string, unknown>) : {};
        } catch {
          return {};
        }
      };
      this.locale = load(own);
      this.fallbackLocale = load(def);
    }
    const look = (o: Record<string, unknown> | null) => key.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
    let s = look(this.locale) ?? look(this.fallbackLocale);
    if (s && typeof s === 'object' && 'one' in (s as object)) s = Number(vars.count) === 1 ? (s as Drop).one : (s as Drop).other;
    if (typeof s !== 'string') return `Translation missing: ${key}`;
    // Numbers are written the local way, e.g. 2,216 reviews.
    return s.replace(/{{\s*(\w+)\s*}}/g, (_, k) => (typeof vars[k] === 'number' ? (vars[k] as number).toLocaleString(this.data.site.locale) : String(vars[k] ?? '')));
  }

  /* ---------- schemas and templates ---------- */

  schemaOf(type: string): SectionSchema | null {
    const path = `sections/${type}.liquid`;
    const src = this.files.get(path);
    if (src == null) return null;
    let s = this.schemaCache.get(path);
    if (!s) {
      s = extractSchema(src);
      this.schemaCache.set(path, s);
    }
    return s.schema;
  }

  /** Finds the template file for a name, with Shopify's fallbacks (page.about -> page). */
  templateFile(name: string): string | null {
    const base = name.split('.')[0];
    for (const n of [name, base]) {
      for (const ext of ['json', 'liquid']) if (this.files.has(`templates/${n}.${ext}`)) return `templates/${n}.${ext}`;
    }
    return null;
  }

  readTemplate(name: string): TemplateJson | null {
    const f = this.templateFile(name);
    if (!f || !f.endsWith('.json')) return null;
    return parseJson<TemplateJson>(this.files.get(f), f);
  }

  readGroup(name: string): GroupJson | null {
    const p = `sections/${name}.json`;
    return this.files.has(p) ? parseJson<GroupJson>(this.files.get(p), p) : null;
  }

  /** Global theme settings: schema defaults, then settings_data.json "current". */
  settings(override?: unknown): Drop {
    let schema: { settings?: SettingDef[] }[] = [];
    try {
      schema = parseJson(this.files.get('config/settings_schema.json') ?? '[]', 'config/settings_schema.json');
    } catch {
      /* theme check reports it */
    }
    let data: any = override;
    if (data === undefined) {
      try {
        data = parseJson(this.files.get('config/settings_data.json') ?? '{}', 'config/settings_data.json');
      } catch {
        data = {};
      }
    }
    let current = data?.current ?? {};
    if (typeof current === 'string') current = data?.presets?.[current] ?? {};
    const out: Drop = {};
    for (const group of Array.isArray(schema) ? schema : []) {
      for (const def of group.settings ?? []) {
        if (!def.id) continue;
        const v = Object.prototype.hasOwnProperty.call(current, def.id) ? current[def.id] : settingDefault(def);
        if (def.type === 'color_scheme_group') {
          const schemes = Object.entries((v as Record<string, { name?: string; settings?: Drop }>) ?? {}).map(([id, s]) => ({ id, name: s.name ?? id, ...(s.settings ?? {}), settings: s.settings ?? {} }));
          const arr: Drop[] = [...schemes];
          for (const s of schemes) Object.defineProperty(arr, s.id, { value: s, enumerable: false });
          out[def.id] = arr;
        } else out[def.id] = this.simpleValue(def, v);
      }
    }
    return out;
  }

  private simpleValue(def: SettingDef, v: unknown): unknown {
    switch (def.type) {
      case 'image_picker':
        return imageDrop(v as never);
      case 'checkbox':
        return v === true || v === 'true';
      case 'range':
      case 'number':
        return v === null || v === '' ? null : Number(v);
      case 'link_list':
        return null;
      default:
        return v;
    }
  }

  /* ---------- rendering ---------- */

  private parseSection(path: string): Template[] {
    let t = this.parsed.get(path);
    if (!t) {
      t = this.liquid.parse(stripSchema(this.files.get(path)!), path);
      this.parsed.set(path, t);
    }
    return t;
  }

  private async renderDynamic(text: string, scope: Drop): Promise<string> {
    let t = this.dynamicCache.get(text);
    if (!t) {
      t = this.liquid.parse(text);
      if (this.dynamicCache.size > 500) this.dynamicCache.clear();
      this.dynamicCache.set(text, t);
    }
    return this.liquid.render(t, {}, { globals: scope });
  }

  private async resolveSettings(defs: SettingDef[] = [], saved: Record<string, unknown> = {}, scope: Drop): Promise<Drop> {
    const out: Drop = {};
    for (const def of defs) {
      if (!def.id) continue;
      let v = Object.prototype.hasOwnProperty.call(saved, def.id) ? saved[def.id] : settingDefault(def);
      switch (def.type) {
        case 'image_picker':
          v = imageDrop(v as never);
          break;
        case 'tour':
          v = this.findTour(v);
          break;
        case 'tour_list':
          v = (Array.isArray(v) ? v : []).map((x) => this.findTour(x)).filter(Boolean);
          break;
        case 'category':
          v = this.findCategory(v);
          break;
        case 'category_list':
          v = (Array.isArray(v) ? v : []).map((x) => this.findCategory(x)).filter(Boolean);
          break;
        case 'link_list':
          v = typeof v === 'string' ? ((scope.menus as Drop)[v] ?? null) : null;
          break;
        case 'page':
          v = typeof v === 'string' ? ((scope.pages as Drop[]).find((p) => p.handle === v || p.id === v) ?? null) : null;
          break;
        case 'checkbox':
          v = v === true || v === 'true';
          break;
        case 'range':
        case 'number':
          v = v === null || v === '' || v === undefined ? null : Number(v);
          break;
        case 'liquid':
          v = typeof v === 'string' && v ? stripScripts(await this.renderDynamic(v, scope)) : '';
          break;
        case 'html':
          v = typeof v === 'string' ? stripScripts(v) : '';
          break;
        case 'text':
        case 'textarea':
        case 'richtext':
        case 'inline_richtext':
        case 'url':
          if (typeof v === 'string' && (v.includes('{{') || v.includes('{%'))) v = await this.renderDynamic(v, scope);
          if (def.type === 'richtext' || def.type === 'inline_richtext') v = stripScripts(String(v ?? ''));
          break;
      }
      out[def.id] = v;
    }
    return out;
  }

  private findTour(v: unknown): Drop | null {
    if (!v) return null;
    if (typeof v === 'object') return v as Drop;
    const key = String(v);
    return this.site.tourDrops.get(key) ?? ([...this.site.tourDrops.values()].find((t) => t.handle === key) ?? null);
  }
  private findCategory(v: unknown): Drop | null {
    if (!v) return null;
    const key = String(v);
    return this.site.categoryDrops.get(key) ?? ([...this.site.categoryDrops.values()].find((c) => c.handle === key) ?? null);
  }

  private errorBox(file: string, e: unknown): string {
    return this.opts.designMode ? `<div class="mk-error"><b>${esc(file)}</b>\n${esc((e as Error).message)}</div>` : '';
  }

  /** Renders one section of a template or group, wrapped like Shopify does. */
  async renderSection(id: string, sd: SectionData, where: { location: string; index: number }, st: RenderState): Promise<string> {
    const path = `sections/${sd.type}.liquid`;
    const design = !!this.opts.designMode;
    const schema = this.schemaOf(sd.type);
    const label = sd.name || schema?.name || sd.type;
    if (sd.disabled) {
      return design ? `<div class="mk-hidden-section" data-section-id="${esc(id)}" data-section-type="${esc(sd.type)}" data-hidden>Hidden · ${esc(label)}</div>` : '';
    }
    if (!this.files.has(path)) {
      st.issues.push({ file: path, message: `Section type "${sd.type}" doesn't exist in this theme` });
      return design ? `<div data-section-id="${esc(id)}">${this.errorBox(path, new Error(`Missing section file ${path}`))}</div>` : '';
    }
    try {
      const settings = await this.resolveSettings(schema?.settings, sd.settings ?? {}, st.scope);
      const order = sd.block_order ?? Object.keys(sd.blocks ?? {});
      const blocks: Drop[] = [];
      for (const bid of order) {
        const b = sd.blocks?.[bid];
        if (!b || b.disabled) continue;
        const def = schema?.blocks.find((x) => x.type === b.type) ?? schema?.blocks.find((x) => x.type === '@app');
        const attrs = `data-block-id="${esc(bid)}" data-block-type="${esc(b.type)}"`;
        blocks.push({
          id: bid,
          type: b.type,
          settings: await this.resolveSettings(def?.settings, b.settings ?? {}, st.scope),
          makana_attributes: design ? attrs : '',
          shopify_attributes: design ? attrs : ''
        });
      }
      const section = { id, type: sd.type, name: label, settings, blocks, index: where.index + 1, index0: where.index, location: where.location };
      const html = await this.liquid.render(this.parseSection(path), { section }, { globals: st.scope });
      const tag = ['article', 'aside', 'div', 'footer', 'header', 'section', 'nav'].includes(schema?.tag ?? '') ? schema!.tag! : 'div';
      const css = (sd.custom_css ?? []).filter((r) => typeof r === 'string').join('\n').replace(/<\/?style/gi, '').replace(/</g, '');
      const scoped = css ? `<style>#section-${esc(id)}{${css}}</style>` : '';
      const cls = `section section-${esc(sd.type)}${schema?.class ? ' ' + esc(schema.class) : ''}`;
      const data = design ? ` data-section-id="${esc(id)}" data-section-type="${esc(sd.type)}" data-section-name="${esc(label)}"` : '';
      return `<${tag} id="section-${esc(id)}" class="${cls}"${data}>${scoped}${html}</${tag}>`;
    } catch (e) {
      st.issues.push({ file: path, message: (e as Error).message });
      return design ? `<div data-section-id="${esc(id)}" data-section-type="${esc(sd.type)}">${this.errorBox(path, e)}</div>` : '';
    }
  }

  async renderGroup(name: string, st: RenderState): Promise<string> {
    let g: GroupJson | null = st.groups?.[name] ?? null;
    if (!g) {
      try {
        g = this.readGroup(name);
      } catch (e) {
        st.issues.push({ file: `sections/${name}.json`, message: (e as Error).message });
        return this.errorBox(`sections/${name}.json`, e);
      }
    }
    if (!g) return '';
    const parts: string[] = [];
    for (const [i, id] of (g.order ?? []).entries()) {
      const sd = g.sections?.[id];
      if (sd) parts.push(await this.renderSection(id, sd, { location: name, index: i }, st));
    }
    return this.opts.designMode ? `<div data-section-group="${esc(name)}">${parts.join('')}</div>` : parts.join('');
  }

  async renderStaticSection(type: string, st: RenderState): Promise<string> {
    const saved = (st.scope.__static_sections as Record<string, SectionData> | undefined)?.[type];
    return this.renderSection(type, { type, settings: saved?.settings ?? {}, blocks: saved?.blocks, block_order: saved?.block_order }, { location: 'static', index: 0 }, st);
  }

  private head(req: PageRequest, scope: Drop, st: RenderState): string {
    const parts: string[] = [];
    const site = scope.site as Drop;
    const canonical = `${site.url}${req.path === '/' ? '/' : req.path}`;
    const desc = String(scope.page_description ?? '');
    const image = (scope.tour as Drop | undefined)?.featured_image as Drop | undefined;
    parts.push(`<meta name="generator" content="Makana">`);
    if (desc) parts.push(`<meta name="description" content="${esc(desc)}">`);
    parts.push(`<link rel="canonical" href="${esc(canonical)}">`);
    parts.push(`<meta property="og:site_name" content="${esc(site.name)}"><meta property="og:title" content="${esc(scope.page_title)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:type" content="website">`);
    if (desc) parts.push(`<meta property="og:description" content="${esc(desc)}">`);
    if (image?.src) parts.push(`<meta property="og:image" content="${esc(String(image.src).startsWith('http') ? image.src : String(site.url) + String(image.src))}">`);
    const noindex = this.opts.designMode || req.page?.seo.noindex || req.tour?.seo.noindex || req.category?.seo.noindex;
    if (noindex) parts.push(`<meta name="robots" content="noindex">`);
    if (req.tour) {
      const t = scope.tour as Drop;
      const ld = {
        '@context': 'https://schema.org',
        '@type': 'TouristTrip',
        name: t.name,
        description: t.subtitle || undefined,
        url: canonical,
        image: (t.images as Drop[]).map((i) => i.src),
        offers: { '@type': 'Offer', price: (Number(t.price) / 100).toFixed(2), priceCurrency: site.currency, availability: 'https://schema.org/InStock', url: canonical },
        provider: { '@type': 'Organization', name: site.name, url: site.url }
      };
      parts.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
    }
    for (const [file, css] of st.styles) parts.push(`<style data-from="${esc(file)}">${css.replace(/<\/style/gi, '')}</style>`);
    for (const [file, js] of st.scripts) parts.push(`<script data-from="${esc(file)}" defer>${js.replace(/<\/script/gi, '<\\/script')}</script>`);
    if (this.opts.componentsUrl) parts.push(`<script src="${esc(this.opts.componentsUrl)}" async></script>`);
    if (this.opts.designMode) parts.push(`<script>${DESIGN_SCRIPT}</script>`);
    return parts.join('\n');
  }

  /** Renders a full page. Issues are collected rather than thrown, so one broken section doesn't blank the page. */
  async renderPage(req: PageRequest): Promise<RenderResult> {
    const [tplType, suffix = null] = [req.template.split('.')[0], req.template.split('.').slice(1).join('.') || null];
    const page = req.page ? pageDrop(req.page) : null;
    const tour = req.tour ? (this.site.tourDrops.get(req.tour.id) ?? null) : null;
    const category = req.category ? (this.site.categoryDrops.get(req.category.id) ?? null) : null;
    const siteName = String(this.site.globals.site.name);
    const title = String(tour?.seo_title ?? category?.seo_title ?? page?.seo_title ?? siteName);
    const description = String(tour?.seo_description ?? category?.seo_description ?? page?.seo_description ?? '');
    let settingsData: any;
    if (req.settingsData !== undefined) settingsData = req.settingsData;
    const scope: Drop = {
      ...this.site.globals,
      menus: menusFor(this.data.menus, req.path),
      settings: this.settings(settingsData),
      template: { name: tplType, suffix, directory: null },
      request: { path: req.path, design_mode: !!this.opts.designMode, locale: { iso_code: this.data.site.locale } },
      page,
      tour,
      category,
      page_title: title,
      page_description: description,
      canonical_url: `${this.site.globals.site.url}${req.path}`,
      powered_by_link: '<a href="https://makanamarketing.com" rel="nofollow" target="_blank">Booking by Makana</a>'
    };
    scope.linklists = scope.menus;
    try {
      const sd = parseJson<{ current?: { sections?: unknown } }>(this.files.get('config/settings_data.json') ?? '{}', 'settings_data');
      if (sd.current && typeof sd.current === 'object') scope.__static_sections = sd.current.sections ?? {};
    } catch {
      /* reported by settings() users */
    }
    const st: RenderState = { renderer: this, styles: new Map(), scripts: new Map(), issues: [], scope, groups: req.groups };
    STATE.set(scope, st);

    let content = '';
    let layoutName: string | false = 'theme';
    const file = req.templateJson ? `templates/${req.template}.json` : this.templateFile(req.template);
    if (!file) {
      st.issues.push({ file: `templates/${req.template}.json`, message: `No template for "${req.template}"` });
    } else if (file.endsWith('.liquid') && !req.templateJson) {
      try {
        content = await this.liquid.render(this.liquid.parse(this.files.get(file)!, file), {}, { globals: scope });
      } catch (e) {
        st.issues.push({ file, message: (e as Error).message });
        content = this.errorBox(file, e);
      }
    } else {
      let tpl: TemplateJson | null = req.templateJson ?? null;
      if (!tpl) {
        try {
          tpl = this.readTemplate(req.template);
        } catch (e) {
          st.issues.push({ file, message: (e as Error).message });
          content = this.errorBox(file, e);
        }
      }
      if (tpl) {
        if (tpl.layout !== undefined) layoutName = tpl.layout;
        const parts: string[] = [];
        for (const [i, id] of (tpl.order ?? []).entries()) {
          const sd = tpl.sections?.[id];
          if (sd) parts.push(await this.renderSection(id, sd, { location: 'template', index: i }, st));
        }
        content = parts.join('\n');
        if (tpl.wrapper && /^(div|main|section)([.#][\w-]+)*$/.test(tpl.wrapper)) {
          const [tag, ...rest] = tpl.wrapper.split(/(?=[.#])/);
          const id = rest.find((r) => r.startsWith('#'))?.slice(1);
          const cls = rest.filter((r) => r.startsWith('.')).map((r) => r.slice(1)).join(' ');
          content = `<${tag}${id ? ` id="${id}"` : ''}${cls ? ` class="${cls}"` : ''}>${content}</${tag}>`;
        }
      }
    }

    let html = content;
    if (layoutName !== false) {
      const lf = `layout/${layoutName}.liquid`;
      if (!this.files.has(lf)) {
        st.issues.push({ file: lf, message: `Layout ${lf} is missing` });
      } else {
        try {
          // Render the layout once to collect {% stylesheet %} from snippets, then build the head.
          scope.content_for_layout = content;
          scope.content_for_header = '';
          const layoutTpl = this.liquid.parse(this.files.get(lf)!, lf);
          const marker = `<!--mk-head-${Math.random().toString(36).slice(2)}-->`;
          scope.content_for_header = marker;
          html = await this.liquid.render(layoutTpl, {}, { globals: scope });
          html = html.replace(marker, this.head(req, scope, st));
          if (!html.includes('<meta name="generator" content="Makana">') && /<\/head>/i.test(html)) {
            html = html.replace(/<\/head>/i, `${this.head(req, scope, st)}</head>`);
            st.issues.push({ file: lf, message: 'The layout should print {{ content_for_header }} inside <head>' });
          }
        } catch (e) {
          st.issues.push({ file: lf, message: (e as Error).message });
          html = this.errorBox(lf, e) + content;
        }
      }
    }
    return { html, issues: st.issues, templateFile: file };
  }
}
