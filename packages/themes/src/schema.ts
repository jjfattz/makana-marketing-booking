/** Section schemas, template JSON and settings, following Shopify's Online Store 2.0 formats. */

export interface SettingOption {
  value: string;
  label: string;
}
export interface SettingDef {
  type: string;
  id?: string;
  label?: string;
  info?: string;
  default?: unknown;
  placeholder?: string;
  options?: SettingOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** header and paragraph settings */
  content?: string;
  /** Liquid condition, e.g. "{{ section.settings.layout == 'grid' }}" */
  visible_if?: string;
}
export interface BlockDef {
  type: string;
  name?: string;
  limit?: number;
  settings?: SettingDef[];
}
export interface Preset {
  name: string;
  category?: string;
  settings?: Record<string, unknown>;
  blocks?: { type: string; settings?: Record<string, unknown> }[];
}
export interface SectionSchema {
  name: string;
  tag?: string;
  class?: string;
  limit?: number;
  settings: SettingDef[];
  blocks: BlockDef[];
  max_blocks?: number;
  presets?: Preset[];
  enabled_on?: { templates?: string[]; groups?: string[] };
  disabled_on?: { templates?: string[]; groups?: string[] };
  /** Makana additions for the section library. */
  category?: string;
  description?: string;
  icon?: string;
}

export interface BlockData {
  type: string;
  settings?: Record<string, unknown>;
  disabled?: boolean;
}
export interface SectionData {
  type: string;
  name?: string;
  settings?: Record<string, unknown>;
  blocks?: Record<string, BlockData>;
  block_order?: string[];
  disabled?: boolean;
  /** CSS rules scoped to this section. */
  custom_css?: string[];
}
export interface TemplateJson {
  layout?: string | false;
  wrapper?: string;
  sections: Record<string, SectionData>;
  order: string[];
}
export interface GroupJson extends TemplateJson {
  type: string;
  name: string;
}

const SCHEMA_RE = /{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/;

export function extractSchema(source: string): { schema: SectionSchema | null; error?: string; line?: number } {
  const m = SCHEMA_RE.exec(source);
  if (!m) return { schema: null };
  const line = source.slice(0, m.index).split('\n').length;
  try {
    const raw = JSON.parse(m[1]);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { schema: null, error: 'The schema must be a JSON object', line };
    return {
      schema: {
        ...raw,
        name: typeof raw.name === 'string' ? raw.name : 'Section',
        settings: Array.isArray(raw.settings) ? raw.settings : [],
        blocks: Array.isArray(raw.blocks) ? raw.blocks : []
      },
      line
    };
  } catch (e) {
    return { schema: null, error: `The schema isn't valid JSON: ${(e as Error).message}`, line };
  }
}

export function stripSchema(source: string): string {
  return source.replace(SCHEMA_RE, '');
}

/** The value a setting has when nothing is saved. */
export function settingDefault(def: SettingDef): unknown {
  if (def.default !== undefined) return def.default;
  switch (def.type) {
    case 'checkbox':
      return false;
    case 'range':
      return def.min ?? 0;
    case 'number':
      return null;
    case 'select':
    case 'radio':
      return def.options?.[0]?.value ?? '';
    case 'tour_list':
    case 'category_list':
      return [];
    case 'image_picker':
    case 'tour':
    case 'category':
    case 'link_list':
    case 'page':
      return null;
    default:
      return '';
  }
}

/** Saved values merged over schema defaults. Unknown keys are dropped. */
export function withDefaults(defs: SettingDef[] = [], saved: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of defs) {
    if (!d.id) continue;
    out[d.id] = Object.prototype.hasOwnProperty.call(saved, d.id) ? saved[d.id] : settingDefault(d);
  }
  return out;
}

export function parseJson<T>(text: string | undefined, what: string): T {
  if (text == null) throw new Error(`${what} is missing`);
  try {
    // Shopify allows a leading comment block in JSON templates.
    return JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
  } catch (e) {
    throw new Error(`${what} isn't valid JSON: ${(e as Error).message}`);
  }
}

export function validateTemplate(t: unknown, what = 'Template'): string[] {
  const errs: string[] = [];
  if (!t || typeof t !== 'object') return [`${what} must be a JSON object`];
  const x = t as TemplateJson;
  if (!x.sections || typeof x.sections !== 'object' || Array.isArray(x.sections)) errs.push(`${what} needs a "sections" object`);
  if (!Array.isArray(x.order)) errs.push(`${what} needs an "order" array`);
  if (errs.length) return errs;
  for (const id of x.order) if (!x.sections[id]) errs.push(`${what}: "order" lists ${id}, which isn't in "sections"`);
  for (const [id, s] of Object.entries(x.sections)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) errs.push(`${what}: section id "${id}" can only use letters, numbers, - and _`);
    if (!s || typeof s.type !== 'string' || !s.type) errs.push(`${what}: section ${id} needs a "type"`);
    if (s?.block_order && !Array.isArray(s.block_order)) errs.push(`${what}: section ${id} "block_order" must be an array`);
    for (const b of s?.block_order ?? []) if (!s.blocks?.[b]) errs.push(`${what}: section ${id} lists block ${b}, which isn't in "blocks"`);
  }
  if (x.order.length > 50) errs.push(`${what} has more than 50 sections`);
  return errs;
}

/** Can this section go on this template / in this group? */
export function sectionAllowed(schema: SectionSchema, where: { template?: string; group?: string }): boolean {
  const tplType = where.template?.split('.')[0];
  const hit = (rule?: { templates?: string[]; groups?: string[] }) =>
    !!rule &&
    ((tplType != null && (rule.templates?.includes('*') || rule.templates?.includes(tplType))) ||
      (where.group != null && (rule.groups?.includes('*') || rule.groups?.includes(where.group))));
  if (schema.enabled_on && !hit(schema.enabled_on)) return false;
  if (schema.disabled_on && hit(schema.disabled_on)) return false;
  return true;
}
