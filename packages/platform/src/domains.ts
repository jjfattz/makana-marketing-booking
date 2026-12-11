/**
 * Custom domains: DNS lookups, and Google-managed certificates in Certificate Manager.
 *
 * A business's own domain points at the same global load balancer as *.makana.marketing. The load balancer's HTTPS
 * proxy uses one certificate map: each custom host gets a DNS authorization, a managed certificate and a map entry,
 * and the URL map's default route already sends every host it doesn't know to the site edge.
 */
import { createHash } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import type { DocStore } from './db.ts';

/** What DNS says about one name. Empty lists when there's nothing there. */
export interface DnsAnswers {
  a: string[];
  aaaa: string[];
  cname: string[];
  txt: string[];
}

export interface DnsResolver {
  lookup(name: string): Promise<DnsAnswers>;
}

/** A record Certificate Manager needs before it can issue a certificate (a CNAME under _acme-challenge). */
export interface CertRecord {
  name: string;
  type: 'CNAME';
  value: string;
}

export interface CertStatus {
  /** none: no certificate yet. provisioning: Google is issuing it. */
  state: 'none' | 'provisioning' | 'active' | 'failed';
  /** Why issuing failed or is stuck, in Google's words. */
  problem?: string;
  expiresAt?: string;
}

export interface Certificates {
  kind: 'google' | 'local' | 'missing';
  /** Starts (or reads) the DNS authorization for a host. Null while Google is still preparing the record. */
  authorize(host: string): Promise<CertRecord | null>;
  /**
   * Requests the managed certificate and adds the host to the load balancer's certificate map. Safe to call again;
   * returns true once both exist (Google creates them in the background, so it can take a few calls).
   */
  attach(host: string): Promise<boolean>;
  status(host: string): Promise<CertStatus>;
  /**
   * Removes the map entry, certificate and authorization (or only the first two, to issue a new certificate with the
   * same DNS record). Returns true once they're gone.
   */
  detach(host: string, opts?: { keepAuthorization?: boolean }): Promise<boolean>;
}

const clean = (s: string) => s.toLowerCase().replace(/\.$/, '');

/** Real DNS through public resolvers, so answers aren't stale copies cached inside Google Cloud. */
export class SystemDns implements DnsResolver {
  private r: Resolver;
  constructor(servers = ['8.8.8.8', '1.1.1.1']) {
    this.r = new Resolver({ timeout: 4000, tries: 2 });
    this.r.setServers(servers);
  }
  async lookup(name: string): Promise<DnsAnswers> {
    const soft = async <T>(f: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await f();
      } catch (e) {
        const code = (e as { code?: string }).code;
        // No such name or no records of this type: an empty answer, not a failure.
        if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ESERVFAIL' || code === 'ENONAME') return [];
        throw e;
      }
    };
    const [a, aaaa, cname, txt] = await Promise.all([
      soft(() => this.r.resolve4(name)),
      soft(() => this.r.resolve6(name)),
      soft(() => this.r.resolveCname(name)),
      soft(() => this.r.resolveTxt(name))
    ]);
    return { a, aaaa: aaaa.map((x) => x.toLowerCase()), cname: cname.map(clean), txt: txt.map((parts) => parts.join('')) };
  }
}

/**
 * DNS for development and tests, kept in the document store at devDns/<name>. The seed adds the sample domains'
 * records; `npm run dev` has POST /dev/dns to add the records a domain asks for.
 */
export class LocalDns implements DnsResolver {
  private db: DocStore;
  constructor(db: DocStore) {
    this.db = db;
  }
  async lookup(name: string): Promise<DnsAnswers> {
    const r = await this.db.get<Partial<DnsAnswers>>(`devDns/${clean(name)}`);
    return { a: r?.a ?? [], aaaa: r?.aaaa ?? [], cname: (r?.cname ?? []).map(clean), txt: r?.txt ?? [] };
  }
  async set(name: string, answers: Partial<DnsAnswers>): Promise<void> {
    const cur = await this.lookup(name);
    await this.db.set(`devDns/${clean(name)}`, { ...cur, ...answers });
  }
  async clear(name: string): Promise<void> {
    await this.db.delete(`devDns/${clean(name)}`);
  }
}

/** Certificate Manager resource ids: lowercase, at most 63 characters, unique per host. */
export function certId(host: string): string {
  const slug = host.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `mk-${slug}-${createHash('sha256').update(host).digest('hex').slice(0, 10)}`;
}

/** Google's managed certificates through the Certificate Manager REST API, as the API's service account. */
export class GoogleCertificates implements Certificates {
  kind = 'google' as const;
  private base: string;
  private project: string;
  private map: string;
  private client: Promise<{ request: (o: { url: string; method: string; data?: unknown; validateStatus?: () => boolean }) => Promise<{ status: number; data: any }> }>;
  constructor(project: string, map: string) {
    this.project = project;
    this.map = map;
    this.base = `https://certificatemanager.googleapis.com/v1/projects/${project}/locations/global`;
    this.client = import('google-auth-library').then(({ GoogleAuth }) => new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient() as any);
  }
  private async call(method: string, path: string, data?: unknown): Promise<{ status: number; data: any }> {
    const c = await this.client;
    const res = await c.request({ url: `${this.base}/${path}`, method, data, validateStatus: () => true });
    if (res.status >= 400 && res.status !== 404 && res.status !== 409) {
      throw new Error(`Certificate Manager: ${res.data?.error?.message ?? `HTTP ${res.status}`}`);
    }
    return res;
  }
  async authorize(host: string): Promise<CertRecord | null> {
    const id = certId(host);
    let got = await this.call('GET', `dnsAuthorizations/${id}`);
    if (got.status === 404) {
      await this.call('POST', `dnsAuthorizations?dnsAuthorizationId=${id}`, { domain: host, description: `Makana custom domain ${host}` });
      got = await this.call('GET', `dnsAuthorizations/${id}`);
    }
    const rr = got.status === 200 ? got.data?.dnsResourceRecord : null;
    return rr?.name && rr?.data ? { name: clean(rr.name), type: 'CNAME', value: clean(rr.data) } : null;
  }
  async attach(host: string): Promise<boolean> {
    const id = certId(host);
    const cert = await this.call('GET', `certificates/${id}`);
    if (cert.status === 404) {
      await this.call('POST', `certificates?certificateId=${id}`, {
        description: `Makana custom domain ${host}`,
        managed: { domains: [host], dnsAuthorizations: [`projects/${this.project}/locations/global/dnsAuthorizations/${id}`] }
      });
      return false;
    }
    const entry = await this.call('GET', `certificateMaps/${this.map}/certificateMapEntries/${id}`);
    if (entry.status === 404) {
      await this.call('POST', `certificateMaps/${this.map}/certificateMapEntries?certificateMapEntryId=${id}`, { hostname: host, certificates: [cert.data.name] });
      return false;
    }
    return true;
  }
  async status(host: string): Promise<CertStatus> {
    const got = await this.call('GET', `certificates/${certId(host)}`);
    if (got.status === 404) return { state: 'none' };
    const m = got.data?.managed ?? {};
    const expiresAt = got.data?.expireTime || undefined;
    if (m.state === 'ACTIVE') return { state: 'active', expiresAt };
    const attempt = (m.authorizationAttemptInfo ?? []).find((x: { state?: string }) => x.state === 'FAILED');
    const problem = m.provisioningIssue?.details || attempt?.details || (m.provisioningIssue?.reason ? String(m.provisioningIssue.reason).replace(/_/g, ' ').toLowerCase() : undefined);
    if (m.state === 'FAILED') return { state: 'failed', problem: problem ?? 'Google couldn’t issue the certificate', expiresAt };
    return { state: 'provisioning', problem, expiresAt };
  }
  /** Waits up to ~15 s for a resource Google is deleting in the background. */
  private async gone(path: string): Promise<boolean> {
    for (let i = 0; i < 15; i++) {
      if ((await this.call('GET', path)).status === 404) return true;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }
  async detach(host: string, opts: { keepAuthorization?: boolean } = {}): Promise<boolean> {
    const id = certId(host);
    const paths = [`certificateMaps/${this.map}/certificateMapEntries/${id}`, `certificates/${id}`, ...(opts.keepAuthorization ? [] : [`dnsAuthorizations/${id}`])];
    // In order: a certificate can't be deleted while a map entry uses it, nor an authorization while a certificate does.
    for (const path of paths) {
      if ((await this.call('GET', path)).status === 404) continue;
      await this.call('DELETE', path);
      if (!(await this.gone(path))) return false;
    }
    return true;
  }
}

/**
 * Certificates for development and tests, kept in the document store at devCerts/<host>. A certificate is issued
 * `issueAfterMs` after it's requested; `fail` makes one fail, as a CAA record blocking Google would.
 */
export class LocalCertificates implements Certificates {
  kind = 'local' as const;
  private db: DocStore;
  private issueAfterMs: number;
  constructor(db: DocStore, issueAfterMs = 60_000) {
    this.db = db;
    this.issueAfterMs = issueAfterMs;
  }
  async authorize(host: string): Promise<CertRecord> {
    // Shaped like Google's record, under a .localhost name so it can't be mistaken for a real one.
    return { name: `_acme-challenge.${host}`, type: 'CNAME', value: `${createHash('sha256').update(host).digest('hex').slice(0, 12)}.authorize.certificates.localhost` };
  }
  async attach(host: string): Promise<boolean> {
    const cur = await this.db.get<{ at: number }>(`devCerts/${host}`);
    if (!cur) await this.db.set(`devCerts/${host}`, { at: Date.now() });
    return true;
  }
  async status(host: string): Promise<CertStatus> {
    const cur = await this.db.get<{ at: number; failed?: string }>(`devCerts/${host}`);
    if (!cur) return { state: 'none' };
    if (cur.failed) return { state: 'failed', problem: cur.failed };
    if (Date.now() - cur.at < this.issueAfterMs) return { state: 'provisioning' };
    return { state: 'active', expiresAt: new Date(cur.at + 90 * 864e5).toISOString() };
  }
  async detach(host: string, _opts: { keepAuthorization?: boolean } = {}): Promise<boolean> {
    await this.db.delete(`devCerts/${host}`);
    return true;
  }
  async fail(host: string, problem: string): Promise<void> {
    await this.db.set(`devCerts/${host}`, { at: Date.now(), failed: problem });
  }
}

/** Production without CERT_MAP: every certificate call says so. */
export function missingCertificates(): Certificates {
  const no = async (): Promise<never> => {
    throw new Error('Custom domains are not set up on this server (CERT_MAP is missing)');
  };
  return { kind: 'missing', authorize: no, attach: no, status: no, detach: no };
}
