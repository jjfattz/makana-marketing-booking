/** Theme data shapes for the editor (the same JSON as Shopify's Online Store 2.0 themes). */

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
  content?: string;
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
  settings: SettingDef[];
  blocks: BlockDef[];
  max_blocks?: number;
  limit?: number;
  presets?: Preset[];
  enabled_on?: { templates?: string[]; groups?: string[] };
  disabled_on?: { templates?: string[]; groups?: string[] };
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
  custom_css?: string[];
}
export interface TemplateJson {
  sections: Record<string, SectionData>;
  order: string[];
  layout?: string | false;
  wrapper?: string;
  name?: string;
}
export interface GroupJson extends TemplateJson {
  type: string;
  name: string;
}
export interface SettingsGroup {
  name: string;
  settings?: SettingDef[];
  theme_name?: string;
  theme_version?: string;
  theme_author?: string;
}
export interface SettingsData {
  current: Record<string, unknown>;
  presets?: Record<string, unknown>;
}

export interface EditorData {
  theme: { id: string; name: string; role: string; rev: number; base: { name: string; version: string; kind: string } };
  sections: Record<string, SectionSchema>;
  templates: string[];
  groups: Record<string, GroupJson | null>;
  settingsSchema: SettingsGroup[];
  settingsData: SettingsData;
  fonts: string[];
  assetBase: string;
}

/** Where a section lives: the page template or a section group (header-group, footer-group…). */
export type Where = { kind: 'template' } | { kind: 'group'; name: string };
export interface Selection {
  where: Where;
  id: string;
  block?: string;
}
export const sameWhere = (a: Where, b: Where) => a.kind === b.kind && (a.kind === 'template' || a.name === (b as { name: string }).name);

const rid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
export const sectionKey = (type: string, taken: Iterable<string>) => {
  const used = new Set(taken);
  let id = type.replace(/-/g, '_');
  if (!used.has(id)) return id;
  do id = rid(type.replace(/-/g, '_'));
  while (used.has(id));
  return id;
};
export const blockKey = (type: string) => rid(type.replace(/[^a-z0-9]/gi, '_'));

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
    default:
      return '';
  }
}
export function withDefaults(defs: SettingDef[] = [], given: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = {};
  for (const d of defs) if (d.id) out[d.id] = Object.prototype.hasOwnProperty.call(given, d.id) ? given[d.id] : settingDefault(d);
  return out;
}

/** A new section from a schema preset, with every setting filled in. */
export function sectionFromPreset(type: string, schema: SectionSchema, preset?: Preset): SectionData {
  const blocks: Record<string, BlockData> = {};
  const order: string[] = [];
  for (const b of preset?.blocks ?? []) {
    const def = schema.blocks.find((x) => x.type === b.type);
    const id = blockKey(b.type);
    blocks[id] = { type: b.type, settings: withDefaults(def?.settings, b.settings) };
    order.push(id);
  }
  return { type, settings: withDefaults(schema.settings, preset?.settings), ...(order.length ? { blocks, block_order: order } : {}) };
}
export function blockFromDef(def: BlockDef): BlockData {
  return { type: def.type, settings: withDefaults(def.settings) };
}

export function sectionAllowed(schema: SectionSchema, where: { template?: string; group?: string }): boolean {
  const tplType = where.template?.split('.')[0];
  const hit = (rule?: { templates?: string[]; groups?: string[] }) =>
    !!rule &&
    ((tplType != null && (rule.templates?.includes('*') || rule.templates?.includes(tplType))) || (where.group != null && (rule.groups?.includes('*') || rule.groups?.includes(where.group))));
  if (schema.enabled_on && !hit(schema.enabled_on)) return false;
  if (schema.disabled_on && hit(schema.disabled_on)) return false;
  return true;
}

/** Very small evaluator for visible_if, e.g. "{{ section.settings.layout == 'grid' }}". Unknown expressions show the field. */
export function visible(def: SettingDef, scope: { section?: Record<string, unknown>; block?: Record<string, unknown>; settings?: Record<string, unknown> }): boolean {
  if (!def.visible_if) return true;
  const m = /^\{\{\s*(section|block)?\.?settings\.([\w-]+)\s*(?:(==|!=)\s*(['"]?)([^'"]*)\4)?\s*\}\}$/.exec(def.visible_if.trim());
  if (!m) return true;
  const src = m[1] === 'block' ? scope.block : m[1] === 'section' ? scope.section : scope.settings;
  const v = src?.[m[2]];
  if (!m[3]) return !!v;
  const want = m[5] === 'true' ? true : m[5] === 'false' ? false : m[5];
  return m[3] === '==' ? String(v) === String(want) : String(v) !== String(want);
}

/** Lucide-style icon names from the section schema's icon, with fallbacks. */
export const sectionIcon = (s?: SectionSchema) => (s?.icon && ICON_OK.has(s.icon) ? s.icon : 'layout');
const ICON_OK = new Set(['image', 'layout', 'star', 'grid', 'text', 'para', 'list', 'listcheck', 'mail', 'menu', 'compass', 'layers', 'code', 'calendar', 'help', 'tag', 'cart', 'ticket', 'users', 'globe', 'phone', 'paperclip', 'zap', 'sparkle', 'gift', 'clock', 'shield', 'boat', 'sun', 'doc', 'box', 'archive', 'at', 'send', 'bell', 'inbox', 'pin']);
