/**
 * A small document-store interface shaped like Firestore, with an in-memory version for
 * development and tests and a Firestore version for production. Paths are Firestore paths:
 * "accounts/abc/tours/xyz" is a document, "accounts/abc/tours" a collection.
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains';
export type Where = [field: string, op: WhereOp, value: unknown];
export interface Query {
  where?: Where[];
  orderBy?: [field: string, dir?: 'asc' | 'desc'];
  limit?: number;
}

export interface Tx {
  get<T>(path: string): Promise<T | null>;
  set(path: string, data: object): void;
  create(path: string, data: object): void;
  update(path: string, patch: object): void;
  delete(path: string): void;
}

export interface DocStore {
  get<T>(path: string): Promise<T | null>;
  getMany<T>(paths: string[]): Promise<(T | null)[]>;
  list<T>(collection: string, query?: Query): Promise<T[]>;
  set(path: string, data: object): Promise<void>;
  /** Fails with ConflictError if the document exists. */
  create(path: string, data: object): Promise<void>;
  /** Shallow merge. Fails with NotFoundError if the document doesn't exist. */
  update(path: string, patch: object): Promise<void>;
  delete(path: string): Promise<void>;
  /** Deletes a document and everything under it. */
  deleteTree(path: string): Promise<void>;
  /** Reads must come before writes, as in Firestore. */
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R>;
}

export class NotFoundError extends Error {
  status = 404;
}
export class ConflictError extends Error {
  status = 409;
}

const segments = (p: string) => p.split('/').filter(Boolean);
const isDocPath = (p: string) => segments(p).length % 2 === 0;
function assertDoc(p: string) {
  if (!isDocPath(p)) throw new Error(`Not a document path: ${p}`);
}

function field(obj: any, path: string): unknown {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function cmp(a: any, b: any): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  return a < b ? -1 : 1;
}
function matches(doc: any, [f, op, v]: Where): boolean {
  const x = field(doc, f) as any;
  switch (op) {
    case '==': return x === v;
    case '!=': return x !== v;
    case '<': return x < (v as any);
    case '<=': return x <= (v as any);
    case '>': return x > (v as any);
    case '>=': return x >= (v as any);
    case 'in': return (v as unknown[]).includes(x);
    case 'array-contains': return Array.isArray(x) && x.includes(v);
  }
}

export function applyQuery<T>(docs: T[], q: Query = {}): T[] {
  let out = docs.filter((d) => (q.where ?? []).every((w) => matches(d, w)));
  if (q.orderBy) {
    const [f, dir = 'asc'] = q.orderBy;
    out.sort((a, b) => cmp(field(a, f), field(b, f)) * (dir === 'desc' ? -1 : 1));
  }
  if (q.limit != null) out = out.slice(0, q.limit);
  return out;
}

/* ---------- in memory ---------- */

export class MemoryStore implements DocStore {
  private docs = new Map<string, object>();
  /** Doc paths by parent collection, so listing a collection doesn't scan everything. */
  private cols = new Map<string, Set<string>>();
  private lock: Promise<unknown> = Promise.resolve();
  private saveTimer: NodeJS.Timeout | null = null;
  private file?: string;

  constructor(opts: { file?: string } = {}) {
    this.file = opts.file;
    if (this.file) {
      try {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, object>;
        for (const [k, v] of Object.entries(raw)) this.put(k, v);
      } catch {
        /* first run */
      }
    }
  }

  private norm(p: string) {
    return segments(p).join('/');
  }
  private put(key: string, v: object) {
    this.docs.set(key, v);
    const parent = key.slice(0, key.lastIndexOf('/'));
    let set = this.cols.get(parent);
    if (!set) this.cols.set(parent, (set = new Set()));
    set.add(key);
  }
  private drop(key: string) {
    this.docs.delete(key);
    this.cols.get(key.slice(0, key.lastIndexOf('/')))?.delete(key);
  }
  private persist() {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flush(), 150);
  }
  /** Writes pending changes to disk now (dev persistence only). */
  flush() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.docs)));
    renameSync(tmp, this.file);
  }

  async get<T>(path: string): Promise<T | null> {
    assertDoc(path);
    const d = this.docs.get(this.norm(path));
    return d ? (structuredClone(d) as T) : null;
  }
  async getMany<T>(paths: string[]): Promise<(T | null)[]> {
    return Promise.all(paths.map((p) => this.get<T>(p)));
  }
  async list<T>(collection: string, q?: Query): Promise<T[]> {
    const out: T[] = [];
    const where = q?.where ?? [];
    for (const k of this.cols.get(this.norm(collection)) ?? []) {
      const v = this.docs.get(k)!;
      // Filter before copying: collections like bookings get large.
      if (where.every((w) => matches(v, w))) out.push(structuredClone(v) as T);
    }
    if (!q?.orderBy) out.sort((a: any, b: any) => cmp(a.createdAt ?? a.id, b.createdAt ?? b.id));
    return applyQuery(out, q);
  }
  async set(path: string, data: object) {
    assertDoc(path);
    this.put(this.norm(path), structuredClone(data));
    this.persist();
  }
  async create(path: string, data: object) {
    assertDoc(path);
    if (this.docs.has(this.norm(path))) throw new ConflictError(`Already exists: ${path}`);
    await this.set(path, data);
  }
  async update(path: string, patch: object) {
    assertDoc(path);
    const cur = this.docs.get(this.norm(path));
    if (!cur) throw new NotFoundError(`Not found: ${path}`);
    this.docs.set(this.norm(path), { ...cur, ...structuredClone(patch) });
    this.persist();
  }
  async delete(path: string) {
    assertDoc(path);
    this.drop(this.norm(path));
    this.persist();
  }
  async deleteTree(path: string) {
    const p = this.norm(path);
    for (const k of [...this.docs.keys()]) if (k === p || k.startsWith(p + '/')) this.drop(k);
    this.persist();
  }
  async transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    const run = async () => {
      const writes: (() => Promise<void>)[] = [];
      const pendingCreates = new Set<string>();
      const tx: Tx = {
        get: (p) => this.get(p),
        set: (p, d) => void writes.push(() => this.set(p, d)),
        create: (p, d) => {
          if (this.docs.has(this.norm(p)) || pendingCreates.has(this.norm(p))) throw new ConflictError(`Already exists: ${p}`);
          pendingCreates.add(this.norm(p));
          writes.push(() => this.set(p, d));
        },
        update: (p, d) => {
          if (!this.docs.has(this.norm(p))) throw new NotFoundError(`Not found: ${p}`);
          writes.push(() => this.update(p, d));
        },
        delete: (p) => void writes.push(() => this.delete(p))
      };
      const result = await fn(tx);
      for (const w of writes) await w();
      return result;
    };
    const next = this.lock.then(run, run);
    this.lock = next.catch(() => undefined);
    return next;
  }
}

/* ---------- Firestore ---------- */

export class FirestoreStore implements DocStore {
  private db: import('firebase-admin/firestore').Firestore;
  constructor(db: import('firebase-admin/firestore').Firestore) {
    this.db = db;
  }

  async get<T>(path: string) {
    const s = await this.db.doc(path).get();
    return s.exists ? (s.data() as T) : null;
  }
  async getMany<T>(paths: string[]) {
    if (!paths.length) return [];
    const snaps = await this.db.getAll(...paths.map((p) => this.db.doc(p)));
    return snaps.map((s) => (s.exists ? (s.data() as T) : null));
  }
  async list<T>(collection: string, q: Query = {}) {
    let ref: import('firebase-admin/firestore').Query = this.db.collection(collection);
    for (const [f, op, v] of q.where ?? []) ref = ref.where(f, op, v);
    if (q.orderBy) ref = ref.orderBy(q.orderBy[0], q.orderBy[1] ?? 'asc');
    if (q.limit != null) ref = ref.limit(q.limit);
    const snap = await ref.get();
    return snap.docs.map((d) => d.data() as T);
  }
  async set(path: string, data: object) {
    await this.db.doc(path).set(data);
  }
  async create(path: string, data: object) {
    try {
      await this.db.doc(path).create(data);
    } catch (e: any) {
      if (e?.code === 6) throw new ConflictError(`Already exists: ${path}`);
      throw e;
    }
  }
  async update(path: string, patch: object) {
    try {
      await this.db.doc(path).update(patch as never);
    } catch (e: any) {
      if (e?.code === 5) throw new NotFoundError(`Not found: ${path}`);
      throw e;
    }
  }
  async delete(path: string) {
    await this.db.doc(path).delete();
  }
  async deleteTree(path: string) {
    await this.db.recursiveDelete(isDocPath(path) ? this.db.doc(path) : this.db.collection(path));
  }
  async transaction<R>(fn: (tx: Tx) => Promise<R>) {
    return this.db.runTransaction(async (t) =>
      fn({
        get: async (p) => {
          const s = await t.get(this.db.doc(p));
          return s.exists ? (s.data() as any) : null;
        },
        set: (p, d) => void t.set(this.db.doc(p), d),
        create: (p, d) => void t.create(this.db.doc(p), d),
        update: (p, d) => void t.update(this.db.doc(p), d as never),
        delete: (p) => void t.delete(this.db.doc(p))
      })
    );
  }
}
