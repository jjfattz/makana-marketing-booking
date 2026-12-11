/**
 * File storage: Cloud Storage in production, a local folder in development.
 * Keys are bucket object names such as "themes/harbor/2.4.0/sections/hero.liquid".
 */
import { mkdir, readFile, writeFile, rm, readdir, stat } from 'node:fs/promises';
import { join, dirname, resolve, sep, extname } from 'node:path';

export interface PutOptions {
  contentType?: string;
  cacheControl?: string;
}

export interface BlobStore {
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer | string, opts?: PutOptions): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every key under a prefix, recursively. */
  list(prefix: string): Promise<string[]>;
  deletePrefix(prefix: string): Promise<void>;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.liquid': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf'
};
export function contentTypeFor(key: string): string {
  return TYPES[extname(key).toLowerCase()] ?? 'application/octet-stream';
}

function checkKey(key: string) {
  if (!key || key.startsWith('/') || key.split('/').some((s) => s === '..' || s === '.' || s === '')) {
    throw new Error(`Bad storage key: ${key}`);
  }
}

export class LocalBlobStore implements BlobStore {
  private root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string) {
    checkKey(key);
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error(`Bad storage key: ${key}`);
    return p;
  }
  async get(key: string) {
    try {
      return await readFile(this.path(key));
    } catch (e: any) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR') return null;
      throw e;
    }
  }
  async put(key: string, body: Buffer | string) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }
  async list(prefix: string) {
    const base = prefix ? this.path(prefix.replace(/\/$/, '')) : this.root;
    const out: string[] = [];
    const walk = async (dir: string) => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else out.push(full.slice(this.root.length + 1).split(sep).join('/'));
      }
    };
    try {
      const s = await stat(base);
      if (s.isFile()) return [prefix];
    } catch {
      return [];
    }
    await walk(base);
    return out.sort();
  }
  async deletePrefix(prefix: string) {
    if (!prefix) throw new Error('Refusing to delete everything');
    await rm(this.path(prefix.replace(/\/$/, '')), { recursive: true, force: true });
  }
}

export class GcsBlobStore implements BlobStore {
  private bucket: import('@google-cloud/storage').Bucket;
  constructor(bucket: import('@google-cloud/storage').Bucket) {
    this.bucket = bucket;
  }
  async get(key: string) {
    checkKey(key);
    try {
      const [buf] = await this.bucket.file(key).download();
      return buf;
    } catch (e: any) {
      if (e?.code === 404) return null;
      throw e;
    }
  }
  async put(key: string, body: Buffer | string, opts: PutOptions = {}) {
    checkKey(key);
    await this.bucket.file(key).save(typeof body === 'string' ? Buffer.from(body) : body, {
      resumable: false,
      contentType: opts.contentType ?? contentTypeFor(key),
      metadata: opts.cacheControl ? { cacheControl: opts.cacheControl } : undefined
    });
  }
  async delete(key: string) {
    checkKey(key);
    await this.bucket.file(key).delete({ ignoreNotFound: true });
  }
  async list(prefix: string) {
    const [files] = await this.bucket.getFiles({ prefix });
    return files.map((f) => f.name).sort();
  }
  async deletePrefix(prefix: string) {
    if (!prefix) throw new Error('Refusing to delete everything');
    await this.bucket.deleteFiles({ prefix, force: true });
  }
}
