/**
 * A theme's look in a few values, for the small browser-frame preview on the dashboard's Websites cards (#16):
 * the brand colour (the preview's menu band), the accent (its buttons) and the home page's hero art.
 *
 * - **brand**: the background of the first dark colour scheme (Harbor's "Brand", #0f3b4c), or the first scheme's
 *   link colour when no scheme is dark.
 * - **accent**: the first colour scheme's button colour (Harbor's #ff7a59).
 * - **image / scene**: the first section on the home page with an image or placeholder setting (Harbor's hero). The
 *   image's address when one is chosen, otherwise the placeholder art's name (see placeholders.ts).
 *
 * Saved settings (config/settings_data.json, templates/index.json) win over the schema defaults, as when rendering.
 * Nothing here throws: a broken file gives the defaults, and theme check reports the file.
 */
import type { ThemeFiles } from './files.ts';
import { PLACEHOLDERS } from './placeholders.ts';
import { extractSchema, parseJson, settingDefault, type SettingDef, type TemplateJson } from './schema.ts';

export interface ThemePreview {
  brand: string;
  accent: string;
  /** Placeholder art name, used when there's no image. */
  scene: string;
  image: string | null;
}

export const PREVIEW_DEFAULTS: ThemePreview = { brand: '#0f3b4c', accent: '#ff7a59', scene: 'island', image: null };

const tryJson = <T>(files: ThemeFiles, path: string): T | null => {
  try {
    return parseJson<T>(files.get(path), path);
  } catch {
    return null;
  }
};
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(v.trim());
/** Relative luminance below about a third counts as dark. */
const isDark = (hex: string) => {
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.35;
};

export function themePreview(files: ThemeFiles): ThemePreview {
  const out = { ...PREVIEW_DEFAULTS };

  /* colours */
  const schema = tryJson<{ settings?: SettingDef[] }[]>(files, 'config/settings_schema.json');
  const data = tryJson<{ current?: unknown; presets?: Record<string, Record<string, unknown>> }>(files, 'config/settings_data.json');
  let current = (data?.current ?? {}) as Record<string, unknown> | string;
  if (typeof current === 'string') current = data?.presets?.[current] ?? {};
  const group = (Array.isArray(schema) ? schema : []).flatMap((g) => g.settings ?? []).find((d) => d.type === 'color_scheme_group' && d.id);
  if (group) {
    const v = Object.prototype.hasOwnProperty.call(current, group.id!) ? current[group.id!] : settingDefault(group);
    const schemes = Object.values((v ?? {}) as Record<string, { settings?: Record<string, unknown> }>).map((s) => s?.settings ?? {});
    const first = schemes[0];
    const dark = schemes.find((s) => isColor(s.background) && isDark(s.background));
    if (dark) out.brand = (dark.background as string).trim();
    else if (first && isColor(first.link)) out.brand = first.link.trim();
    if (first && isColor(first.button)) out.accent = first.button.trim();
  }

  /* hero art */
  const index = tryJson<TemplateJson>(files, 'templates/index.json');
  for (const key of index?.order ?? Object.keys(index?.sections ?? {})) {
    const sec = index?.sections?.[key];
    if (!sec || sec.disabled) continue;
    const src = files.get(`sections/${sec.type}.liquid`);
    const defs = (src ? extractSchema(src).schema?.settings : null) ?? [];
    const imageDef = defs.find((d) => d.type === 'image_picker');
    const placeholderDef = defs.find((d) => d.id === 'placeholder');
    if (!imageDef && !placeholderDef) continue;
    const saved = (sec.settings ?? {}) as Record<string, unknown>;
    const img = imageDef?.id ? saved[imageDef.id] : null;
    const imgSrc = typeof img === 'string' ? img : img && typeof img === 'object' && typeof (img as { src?: unknown }).src === 'string' ? (img as { src: string }).src : '';
    if (imgSrc) out.image = imgSrc;
    const scene = placeholderDef ? (saved.placeholder ?? settingDefault(placeholderDef)) : null;
    if (typeof scene === 'string' && PLACEHOLDERS.includes(scene)) out.scene = scene;
    break;
  }
  return out;
}
