/** Themes that ship with Makana, starter page layouts, and a blank theme for developers. */
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { readThemeDir } from './files.ts';
import { extractSchema, withDefaults, type SectionData, type TemplateJson } from './schema.ts';
import type { ThemeFiles } from './files.ts';

export interface LibraryTheme {
  id: string;
  name: string;
  version: string;
  description: string;
}

export const LIBRARY: LibraryTheme[] = [
  { id: 'harbor', name: 'Harbor', version: '2.4.0', description: 'Big photos, clear prices and a booking calendar beside every tour. Built for boat and water tours.' }
];

const DIRS: Record<string, string> = { harbor: fileURLToPath(new URL('../harbor', import.meta.url)) };

export async function loadLibraryTheme(id: string) {
  const dir = DIRS[id];
  if (!dir) throw new Error(`No library theme "${id}"`);
  return readThemeDir(dir);
}

export const sectionId = (type: string) => `${type.replace(/[^a-z0-9]+/gi, '_')}_${randomBytes(4).toString('hex')}`;
export const blockId = (type: string) => `${type.replace(/[^a-z0-9]+/gi, '_')}_${randomBytes(3).toString('hex')}`;

/** A new section from the type's first preset (or defaults), with fresh block ids. */
export function sectionFromSchema(files: ThemeFiles, type: string, overrides: Record<string, unknown> = {}): SectionData | null {
  const src = files.get(`sections/${type}.liquid`);
  if (src == null) return null;
  const { schema } = extractSchema(src);
  const preset = schema?.presets?.[0];
  const settings = { ...withDefaults(schema?.settings, preset?.settings ?? {}), ...overrides };
  const blocks: Record<string, { type: string; settings: Record<string, unknown> }> = {};
  const order: string[] = [];
  for (const b of preset?.blocks ?? []) {
    const def = schema?.blocks.find((x) => x.type === b.type);
    const id = blockId(b.type);
    blocks[id] = { type: b.type, settings: withDefaults(def?.settings, b.settings ?? {}) };
    order.push(id);
  }
  const out: SectionData = { type, settings };
  if (order.length) {
    out.blocks = blocks;
    out.block_order = order;
  }
  return out;
}

type Step = [type: string, settings?: Record<string, unknown>];
export const PAGE_PRESETS: Record<string, { name: string; description: string; steps: (title: string) => Step[] }> = {
  blank: { name: 'Blank', description: 'One text section to start from', steps: (t) => [['rich-text', { heading: t, text: '<p>Start writing here, or add sections from the panel on the left.</p>', alignment: 'left' }]] },
  landing: { name: 'Landing page', description: 'Hero, tours, reviews and a signup', steps: (t) => [['hero', { heading: t, height: 'medium' }], ['trust-bar'], ['featured-tours'], ['reviews'], ['newsletter']] },
  about: { name: 'About us', description: 'Your story, photos and reviews', steps: (t) => [['rich-text', { heading: t }], ['image-with-text'], ['reviews']] },
  contact: { name: 'Contact', description: 'Text and an inquiry form', steps: (t) => [['rich-text', { heading: t, text: '<p>Call us or send a message. We reply within a day.</p>', padding_bottom: 8 }], ['inquiry-form', { heading: 'Send us a message', ask_date: false, ask_size: false }]] },
  faq: { name: 'FAQ', description: 'Questions grouped by topic', steps: (t) => [['rich-text', { heading: t, text: '', padding_bottom: 8 }], ['faq']] },
  collection: { name: 'Tour collection', description: 'A hand-picked set of tours', steps: (t) => [['rich-text', { heading: t, text: '<p>Our favorite ways to spend a day.</p>', alignment: 'left', padding_bottom: 12 }], ['featured-tours', { heading: '', limit: 8, columns: '4', link_label: '', padding_top: 12 }]] }
};

/** Builds a page template from a preset, skipping section types the theme doesn't have. */
export function presetTemplate(files: ThemeFiles, preset: string, title: string): TemplateJson {
  const steps = (PAGE_PRESETS[preset] ?? PAGE_PRESETS.blank).steps(title);
  const t: TemplateJson = { sections: {}, order: [] };
  for (const [type, s] of steps) {
    const sec = sectionFromSchema(files, type, s);
    if (!sec) continue;
    const id = sectionId(type);
    t.sections[id] = sec;
    t.order.push(id);
  }
  if (!t.order.length && files.has('templates/page.json')) return JSON.parse(files.get('templates/page.json')!);
  return t;
}

/** The smallest working theme, for developers who want to start from scratch. */
export function blankTheme(): Map<string, string> {
  const j = (x: unknown) => JSON.stringify(x, null, 2) + '\n';
  return new Map([
    ['layout/theme.liquid', `<!doctype html>
<html lang="{{ request.locale.iso_code | split: '-' | first }}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ page_title }} · {{ site.name }}</title>
    {{ 'theme.css' | asset_url | stylesheet_tag }}
    {{ content_for_header }}
  </head>
  <body>
    <header class="wrap"><a href="/">{{ site.name }}</a></header>
    <main class="wrap">{{ content_for_layout }}</main>
  </body>
</html>
`],
    ['sections/content.liquid', `<section>
  {%- if section.settings.heading != blank %}<h1>{{ section.settings.heading | escape }}</h1>{% endif -%}
  {{ section.settings.text }}
</section>

{% schema %}
${j({ name: 'Content', settings: [{ type: 'text', id: 'heading', label: 'Heading', default: 'Hello' }, { type: 'richtext', id: 'text', label: 'Text' }], presets: [{ name: 'Content' }] }).trim()}
{% endschema %}
`],
    ['sections/tour-list.liquid', `<section class="tours">
  {%- for tour in tours -%}
    <a href="{{ tour.url }}"><b>{{ tour.name | escape }}</b> · {{ tour.price | money }}</a>
  {%- endfor -%}
</section>

{% schema %}
${j({ name: 'Tour list', settings: [], presets: [{ name: 'Tour list' }] }).trim()}
{% endschema %}
`],
    ['sections/tour-main.liquid', `<article>
  <h1>{{ tour.name | escape }}</h1>
  <p>{{ tour.subtitle | escape }}</p>
  {{ tour.description }}
  <makana-book tour="{{ tour.id }}"><a href="{{ tour.url }}#book">Check availability</a></makana-book>
</article>

{% schema %}
${j({ name: 'Tour', settings: [], enabled_on: { templates: ['tour'] } }).trim()}
{% endschema %}
`],
    ['templates/index.json', j({ sections: { main: { type: 'content', settings: { heading: 'Welcome' } }, tours: { type: 'tour-list' } }, order: ['main', 'tours'] })],
    ['templates/page.json', j({ sections: { main: { type: 'content', settings: { heading: '{{ page.title }}' } } }, order: ['main'] })],
    ['templates/tours.json', j({ sections: { main: { type: 'tour-list' } }, order: ['main'] })],
    ['templates/tour.json', j({ sections: { main: { type: 'tour-main' } }, order: ['main'] })],
    ['templates/category.json', j({ sections: { main: { type: 'content', settings: { heading: '{{ category.name }}' } } }, order: ['main'] })],
    ['templates/404.json', j({ sections: { main: { type: 'content', settings: { heading: 'Page not found' } } }, order: ['main'] })],
    ['templates/cart.json', j({ sections: { main: { type: 'content', settings: { heading: 'Your cart', text: '<makana-cart-page></makana-cart-page>' } } }, order: ['main'] })],
    ['config/settings_schema.json', j([{ name: 'theme_info', theme_name: 'Blank', theme_version: '1.0.0', theme_author: 'You' }])],
    ['config/settings_data.json', j({ current: {} })],
    ['assets/theme.css', `body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: #18181b; }\n.wrap { max-width: 1100px; margin: 0 auto; padding: 24px; }\n.tours { display: grid; gap: 8px; }\n`],
    ['locales/en.default.json', j({ general: { book_now: 'Book now' } })]
  ]);
}
