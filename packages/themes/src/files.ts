/**
 * Theme files. A theme is a flat map of paths ("sections/hero.liquid") to text. Binary assets
 * (images, fonts) are listed by path but not loaded; they're served from storage by URL.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { unzipSync, zipSync, strToU8 } from 'fflate';

export const THEME_DIRS = ['layout', 'templates', 'sections', 'blocks', 'snippets', 'assets', 'config', 'locales'] as const;
export type ThemeDir = (typeof THEME_DIRS)[number];

const TEXT_EXT = /\.(liquid|json|css|js|mjs|svg|txt|md|html)$/i;
export const isTextPath = (p: string) => TEXT_EXT.test(p);
export const isThemePath = (p: string) =>
  /^(layout|templates|sections|blocks|snippets|assets|config|locales)\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(p) && !p.split('/').some((s) => s.startsWith('.'));

/** Extra rules for files a user creates or uploads. */
export function checkNewPath(p: string): string | null {
  if (!isThemePath(p)) return 'Use a theme folder (layout, templates, sections, blocks, snippets, assets, config, locales) and letters, numbers, dots, dashes or underscores.';
  const [dir] = p.split('/');
  if (['layout', 'sections', 'blocks', 'snippets'].includes(dir) && !p.endsWith('.liquid')) return `Files in ${dir}/ end in .liquid`;
  if (dir === 'templates' && !/\.(json|liquid)$/.test(p)) return 'Templates end in .json or .liquid';
  if (dir === 'templates' && p.split('/').length > 2 && !p.startsWith('templates/customers/')) return 'Templates can’t be in sub-folders';
  if ((dir === 'config' || dir === 'locales') && !p.endsWith('.json')) return `Files in ${dir}/ end in .json`;
  return null;
}

export type ThemeFiles = Map<string, string>;

export interface ThemeBundle {
  /** Text files, by path. */
  files: ThemeFiles;
  /** Every path, including binary assets. */
  paths: string[];
}

export const sha = (s: string | Buffer | Uint8Array) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/** Reads a theme folder from disk (the bundled library themes). */
export async function readThemeDir(dir: string): Promise<{ text: Map<string, string>; binary: Map<string, Buffer> }> {
  const text = new Map<string, string>();
  const binary = new Map<string, Buffer>();
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) await walk(full);
      else {
        const rel = relative(dir, full).split(sep).join('/');
        if (!isThemePath(rel)) continue;
        if (isTextPath(rel)) text.set(rel, await readFile(full, 'utf8'));
        else binary.set(rel, await readFile(full));
      }
    }
  };
  await walk(dir);
  return { text, binary };
}

export interface ZipEntry {
  path: string;
  data: Uint8Array;
}

/**
 * Unpacks an uploaded theme .zip. Accepts a zip whose files sit at the root or inside one
 * top-level folder (how most tools export themes). Rejects path tricks and oversized archives.
 */
export function unzipTheme(zip: Uint8Array, limits = { files: 2000, bytes: 50 * 1024 * 1024 }): { entries: ZipEntry[]; skipped: string[] } {
  let total = 0;
  let count = 0;
  const raw = unzipSync(zip, {
    filter: (f) => {
      count++;
      total += f.originalSize;
      if (count > limits.files) throw new Error(`The .zip has more than ${limits.files} files`);
      if (total > limits.bytes) throw new Error(`The .zip unpacks to more than ${Math.round(limits.bytes / 1048576)} MB`);
      return !f.name.endsWith('/');
    }
  });
  const names = Object.keys(raw).filter((n) => !n.startsWith('__MACOSX/') && !n.split('/').some((s) => s === '.DS_Store'));
  // Strip one shared top-level folder, e.g. "harbor-main/sections/x.liquid".
  const tops = new Set(names.map((n) => n.split('/')[0]));
  const strip = tops.size === 1 && !THEME_DIRS.includes([...tops][0] as ThemeDir) ? [...tops][0] + '/' : '';
  const entries: ZipEntry[] = [];
  const skipped: string[] = [];
  for (const n of names) {
    const p = strip && n.startsWith(strip) ? n.slice(strip.length) : n;
    if (!isThemePath(p) || p.includes('..')) {
      skipped.push(n);
      continue;
    }
    entries.push({ path: p, data: raw[n] });
  }
  return { entries, skipped };
}

export function zipTheme(files: { path: string; data: string | Uint8Array }[]): Uint8Array {
  return zipSync(Object.fromEntries(files.map((f) => [f.path, typeof f.data === 'string' ? strToU8(f.data) : f.data])), { level: 6 });
}
