/**
 * Theme check: runs on every upload, every code save and before every publish.
 * Errors block publishing; warnings don't.
 */
import { ThemeRenderer } from './engine.ts';
import { extractSchema, parseJson, sectionAllowed, validateTemplate, type GroupJson, type SectionSchema, type TemplateJson } from './schema.ts';
import type { ThemeFiles } from './files.ts';

export interface CheckIssue {
  severity: 'error' | 'warning';
  check: string;
  file: string;
  line?: number;
  message: string;
}

export const SETTING_TYPES = new Set([
  'text', 'textarea', 'richtext', 'inline_richtext', 'html', 'liquid', 'url', 'checkbox', 'range', 'number', 'select', 'radio',
  'color', 'color_background', 'color_scheme', 'color_scheme_group', 'font_picker', 'image_picker', 'video_url', 'tour', 'tour_list',
  'category', 'category_list', 'link_list', 'page', 'text_alignment', 'header', 'paragraph'
]);
const NO_ID = new Set(['header', 'paragraph']);

const EMPTY_DATA = {
  site: { id: 'check', name: 'Check', handle: 'check', url: 'https://check.makana.marketing', locale: 'en', currency: 'USD', tourPrefix: 'tours', categoryPrefix: 'activities' },
  tours: [],
  categories: [],
  pages: [],
  menus: []
};

function lineOf(err: unknown): number | undefined {
  const m = /line:(\d+)/.exec(String((err as Error)?.message ?? ''));
  return m ? Number(m[1]) : undefined;
}

function checkSettings(file: string, where: string, defs: unknown, out: CheckIssue[]) {
  if (!Array.isArray(defs)) {
    out.push({ severity: 'error', check: 'schema', file, message: `${where}: "settings" must be an array` });
    return;
  }
  const ids = new Set<string>();
  for (const d of defs as Record<string, unknown>[]) {
    const type = String(d?.type ?? '');
    if (!SETTING_TYPES.has(type)) out.push({ severity: 'error', check: 'schema', file, message: `${where}: unknown setting type "${type}"` });
    if (NO_ID.has(type)) continue;
    const id = d?.id;
    if (typeof id !== 'string' || !/^[a-z0-9_]+$/i.test(id)) {
      out.push({ severity: 'error', check: 'schema', file, message: `${where}: every ${type} setting needs an "id" of letters, numbers and _` });
      continue;
    }
    if (ids.has(id)) out.push({ severity: 'error', check: 'schema', file, message: `${where}: setting id "${id}" is used twice` });
    ids.add(id);
    if ((type === 'select' || type === 'radio') && Array.isArray(d.options) && d.default !== undefined && !(d.options as { value: string }[]).some((o) => o.value === d.default)) {
      out.push({ severity: 'error', check: 'schema', file, message: `${where}: the default of "${id}" isn't one of its options` });
    }
    if (type === 'range' && (typeof d.min !== 'number' || typeof d.max !== 'number' || (d.min as number) >= (d.max as number))) {
      out.push({ severity: 'error', check: 'schema', file, message: `${where}: range "${id}" needs a min below its max` });
    }
    if (!d.label && type !== 'color_scheme_group') out.push({ severity: 'warning', check: 'schema', file, message: `${where}: setting "${id}" has no label, so the editor shows its id` });
  }
}

export function checkTheme(files: ThemeFiles, paths: string[] = [...files.keys()]): CheckIssue[] {
  const out: CheckIssue[] = [];
  const err = (check: string, file: string, message: string, line?: number) => out.push({ severity: 'error', check, file, message, line });
  const warn = (check: string, file: string, message: string, line?: number) => out.push({ severity: 'warning', check, file, message, line });

  for (const req of ['layout/theme.liquid', 'config/settings_schema.json']) if (!files.has(req)) err('required-files', req, `${req} is required`);
  if (!files.has('templates/index.json') && !files.has('templates/index.liquid')) err('required-files', 'templates/index.json', 'A home page template (templates/index.json) is required');
  if (paths.length > 1500) err('size', '', `Themes can have at most 1500 files (this one has ${paths.length})`);

  const r = new ThemeRenderer(files, EMPTY_DATA, { assetUrl: (p) => `/${p}` });
  const schemas = new Map<string, SectionSchema>();

  for (const [path, src] of files) {
    if (src.length > 512 * 1024) warn('size', path, `This file is ${Math.round(src.length / 1024)} KB. Keep text files under 512 KB so pages stay fast.`);
    if (path.endsWith('.liquid')) {
      try {
        r.liquid.parse(path.startsWith('sections/') ? src.replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/, (m) => m.replace(/[^\n]/g, ' ')) : src, path);
      } catch (e) {
        err('liquid-syntax', path, String((e as Error).message).replace(/, file:[^,]+/, ''), lineOf(e));
      }
      const lines = src.split('\n');
      lines.forEach((l, i) => {
        if (/<img\b(?![^>]*\balt=)[^>]*>/i.test(l)) warn('img-alt', path, 'Images need alt text for screen readers (alt="" for decoration)', i + 1);
        if (/{%-?\s*include\s/.test(l)) warn('deprecated-include', path, 'Use {% render %} instead of {% include %}', i + 1);
        if (/<script[^>]+src=["']http:/i.test(l)) err('insecure-script', path, 'Scripts must load over https', i + 1);
        if (/document\.write\(/.test(l)) warn('performance', path, 'Avoid document.write; it blocks the page', i + 1);
      });
    }
    if (path.startsWith('sections/') && path.endsWith('.liquid')) {
      const { schema, error, line } = extractSchema(src);
      const type = path.slice(9, -7);
      if (error) err('schema', path, error, line);
      else if (!schema) warn('schema', path, 'This section has no {% schema %}, so it has no settings in the editor');
      else {
        schemas.set(type, schema);
        checkSettings(path, schema.name, schema.settings, out);
        const btypes = new Set<string>();
        for (const b of schema.blocks) {
          if (!b?.type) err('schema', path, `${schema.name}: every block needs a "type"`);
          else if (btypes.has(b.type)) err('schema', path, `${schema.name}: block type "${b.type}" is defined twice`);
          btypes.add(b?.type);
          if (b?.settings) checkSettings(path, `${schema.name} › ${b.name ?? b.type}`, b.settings, out);
        }
      }
    }
    if (path.endsWith('.json')) {
      let parsed: unknown;
      try {
        parsed = parseJson(src, path);
      } catch (e) {
        err('json-syntax', path, (e as Error).message);
        continue;
      }
      if (path === 'config/settings_schema.json') {
        if (!Array.isArray(parsed)) err('schema', path, 'settings_schema.json must be an array of groups');
        else for (const g of parsed as { name?: string; settings?: unknown }[]) if (g.settings) checkSettings(path, g.name ?? 'Theme settings', g.settings, out);
      }
    }
  }

  const checkSections = (file: string, t: TemplateJson, where: { template?: string; group?: string }) => {
    for (const msg of validateTemplate(t, file)) err('template', file, msg);
    for (const [id, s] of Object.entries(t.sections ?? {})) {
      const schema = schemas.get(s?.type);
      if (!files.has(`sections/${s?.type}.liquid`)) {
        err('missing-section', file, `Section ${id} uses type "${s?.type}", but sections/${s?.type}.liquid doesn't exist`);
        continue;
      }
      if (schema && !sectionAllowed(schema, where)) warn('section-placement', file, `"${schema.name}" isn't meant for this ${where.group ? 'group' : 'template'}`);
      for (const [bid, b] of Object.entries(s.blocks ?? {})) {
        if (schema && schema.blocks.length && !schema.blocks.some((x) => x.type === b?.type || x.type === '@app' || x.type === '@theme')) {
          err('unknown-block', file, `Block ${bid} in section ${id} has type "${b?.type}", which "${schema.name}" doesn't define`);
        }
      }
      if (schema?.max_blocks != null && Object.keys(s.blocks ?? {}).length > schema.max_blocks) {
        err('max-blocks', file, `Section ${id} has more than ${schema.max_blocks} blocks`);
      }
    }
  };
  for (const [path, src] of files) {
    if (path.startsWith('templates/') && path.endsWith('.json')) {
      try {
        checkSections(path, parseJson<TemplateJson>(src, path), { template: path.slice(10, -5) });
      } catch {
        /* reported above */
      }
    } else if (/^sections\/[^/]+\.json$/.test(path)) {
      try {
        const g = parseJson<GroupJson>(src, path);
        checkSections(path, g, { group: g.type });
      } catch {
        /* reported above */
      }
    }
  }

  const layout = files.get('layout/theme.liquid');
  if (layout != null) {
    if (!layout.includes('content_for_layout')) err('layout', 'layout/theme.liquid', 'The layout must print {{ content_for_layout }}');
    if (!layout.includes('content_for_header')) warn('layout', 'layout/theme.liquid', 'Print {{ content_for_header }} in <head> so Makana can add SEO tags and the booking components');
  }
  return out.sort((a, b) => (a.severity === b.severity ? a.file.localeCompare(b.file) : a.severity === 'error' ? -1 : 1));
}
