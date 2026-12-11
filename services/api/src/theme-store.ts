/**
 * Theme file storage. A theme is a read-only base (a library theme version, an upload or a blank
 * theme) plus per-file overrides. Override blobs are content-addressed, so every save is kept and
 * old versions can be restored:
 *   base:      library/harbor/2.4.0/sections/hero.liquid
 *   override:  accounts/<a>/themes/<t>/files/sections/hero.liquid/<sha>
 */
import { nowIso, type Theme, type ThemeFileState } from '@makana/core';
import type { Platform } from '@makana/platform';
import { isTextPath, isThemePath, loadLibraryTheme, LIBRARY, sha, type ThemeFiles } from '@makana/themes';
import { P, badRequest, notFound } from './lib.ts';

interface Base {
  paths: string[];
  text: Map<string, string>;
}

const MAX_CACHE = 40;

export class ThemeStore {
  private bases = new Map<string, Promise<Base>>();
  private blobs = new Map<string, string>();
  private p: Platform;
  constructor(p: Platform) {
    this.p = p;
  }

  overrideKey(a: string, t: string, path: string, digest: string) {
    return `accounts/${a}/themes/${t}/files/${path}/${digest}`;
  }

  /** Uploads a library theme's files once and returns its base reference. */
  async ensureLibrary(id: string): Promise<Theme['base']> {
    const lib = LIBRARY.find((l) => l.id === id);
    if (!lib) throw badRequest(`There's no theme called ${id}`);
    const key = `library/${lib.id}/${lib.version}`;
    if (!(await this.p.content.get(`${key}.complete`))) {
      const { text, binary } = await loadLibraryTheme(lib.id);
      await this.writeFiles(key, [...[...text].map(([path, data]) => ({ path, data })), ...[...binary].map(([path, data]) => ({ path, data }))]);
      await this.p.content.put(`${key}.complete`, nowIso());
    }
    return { kind: 'library', name: lib.name, version: lib.version, key };
  }

  async writeFiles(prefix: string, files: { path: string; data: string | Uint8Array }[]) {
    const queue = [...files];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) await this.p.content.put(`${prefix}/${f.path}`, typeof f.data === 'string' ? f.data : Buffer.from(f.data));
    };
    await Promise.all(Array.from({ length: 12 }, worker));
  }

  private async loadBase(key: string): Promise<Base> {
    let b = this.bases.get(key);
    if (!b) {
      b = (async () => {
        const keys = (await this.p.content.list(`${key}/`)).map((k) => k.slice(key.length + 1)).filter(isThemePath);
        const text = new Map<string, string>();
        await Promise.all(
          keys.filter(isTextPath).map(async (path) => {
            const buf = await this.p.content.get(`${key}/${path}`);
            if (buf) text.set(path, buf.toString('utf8'));
          })
        );
        return { paths: keys.sort(), text };
      })();
      if (this.bases.size > MAX_CACHE) this.bases.delete(this.bases.keys().next().value!);
      this.bases.set(key, b);
      b.catch(() => this.bases.delete(key));
    }
    return b;
  }

  private async readOverride(key: string): Promise<string | null> {
    const hit = this.blobs.get(key);
    if (hit != null) return hit;
    const buf = await this.p.content.get(key);
    if (!buf) return null;
    const s = buf.toString('utf8');
    if (this.blobs.size > 2000) this.blobs.clear();
    this.blobs.set(key, s);
    return s;
  }

  /** The theme's text files and every path (with overrides applied). */
  async load(a: string, theme: Theme): Promise<{ files: ThemeFiles; paths: string[] }> {
    const base = await this.loadBase(theme.base.key);
    const files = new Map(base.text);
    const paths = new Set(base.paths);
    await Promise.all(
      Object.entries(theme.files).map(async ([path, f]) => {
        if (f.state === 'deleted') {
          files.delete(path);
          paths.delete(path);
          return;
        }
        paths.add(path);
        if (isTextPath(path)) {
          const s = await this.readOverride(this.overrideKey(a, theme.id, path, f.sha));
          if (s != null) files.set(path, s);
        }
      })
    );
    return { files, paths: [...paths].sort() };
  }

  async baseHas(theme: Theme, path: string): Promise<boolean> {
    return (await this.loadBase(theme.base.key)).paths.includes(path);
  }

  async baseText(theme: Theme, path: string): Promise<string | null> {
    return (await this.loadBase(theme.base.key)).text.get(path) ?? null;
  }

  /** Raw bytes of any file, override first. */
  async readRaw(a: string, theme: Theme, path: string): Promise<Buffer | null> {
    const f = theme.files[path];
    if (f?.state === 'deleted') return null;
    if (f) return this.p.content.get(this.overrideKey(a, theme.id, path, f.sha));
    return this.p.content.get(`${theme.base.key}/${path}`);
  }

  /** Saves a file as an override. Saving a base file's original content reverts it. */
  async save(a: string, s: string, themeId: string, path: string, data: string | Buffer, by: string, expectRev?: number): Promise<Theme> {
    if (!isThemePath(path)) throw badRequest(`"${path}" isn't a valid theme path`);
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    if (buf.length > 4 * 1024 * 1024) throw badRequest('Files can be at most 4 MB');
    // Time-prefixed so a file's saved versions list newest-last by name.
    const digest = `${Date.now().toString(36).padStart(9, '0')}-${sha(buf)}`;
    const theme0 = await this.p.db.get<Theme>(P.theme(a, s, themeId));
    if (!theme0) throw notFound('Theme not found');
    const inBase = await this.baseHas(theme0, path);
    const baseText = inBase && isTextPath(path) ? await this.baseText(theme0, path) : null;
    const same = baseText != null && baseText === buf.toString('utf8');
    if (!same) await this.p.content.put(this.overrideKey(a, themeId, path, digest), buf);
    return this.p.db.transaction(async (tx) => {
      const theme = await tx.get<Theme>(P.theme(a, s, themeId));
      if (!theme) throw notFound('Theme not found');
      if (expectRev != null && theme.rev !== expectRev) {
        throw Object.assign(new Error('Someone else saved this theme since you opened it. Reload to get their changes.'), { status: 409 });
      }
      const files = { ...theme.files };
      if (same) delete files[path];
      else files[path] = { state: inBase ? 'custom' : 'added', size: buf.length, sha: digest, updatedAt: nowIso(), updatedBy: by } satisfies ThemeFileState;
      const next = { ...theme, files, rev: theme.rev + 1, updatedAt: nowIso(), updatedBy: by };
      tx.set(P.theme(a, s, themeId), next);
      return next;
    });
  }

  /** Reverts a customized file to the base, removes an added file, or hides a base file. */
  async remove(a: string, s: string, themeId: string, path: string, by: string, mode: 'revert' | 'delete'): Promise<Theme> {
    const theme0 = await this.p.db.get<Theme>(P.theme(a, s, themeId));
    if (!theme0) throw notFound('Theme not found');
    const inBase = await this.baseHas(theme0, path);
    return this.p.db.transaction(async (tx) => {
      const theme = await tx.get<Theme>(P.theme(a, s, themeId));
      if (!theme) throw notFound('Theme not found');
      const files = { ...theme.files };
      if (mode === 'revert') {
        if (!files[path]) throw badRequest('This file has no changes to revert');
        delete files[path];
      } else if (inBase) {
        files[path] = { state: 'deleted', size: 0, sha: '', updatedAt: nowIso(), updatedBy: by };
      } else {
        if (!files[path]) throw notFound('File not found');
        delete files[path];
      }
      const next = { ...theme, files, rev: theme.rev + 1, updatedAt: nowIso(), updatedBy: by };
      tx.set(P.theme(a, s, themeId), next);
      return next;
    });
  }

  /** Copies another theme's overrides into a new theme id. */
  async copyOverrides(a: string, from: Theme, toId: string) {
    await Promise.all(
      Object.entries(from.files).map(async ([path, f]) => {
        if (f.state === 'deleted') return;
        const buf = await this.p.content.get(this.overrideKey(a, from.id, path, f.sha));
        if (buf) await this.p.content.put(this.overrideKey(a, toId, path, f.sha), buf);
      })
    );
  }

  /** Earlier saved versions of one file, newest first (content-addressed keys). */
  async history(a: string, theme: Theme, path: string): Promise<string[]> {
    const keys = await this.p.content.list(`accounts/${a}/themes/${theme.id}/files/${path}/`);
    return keys.map((k) => k.split('/').pop()!).sort().reverse();
  }
}
