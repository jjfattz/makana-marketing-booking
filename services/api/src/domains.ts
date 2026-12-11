/**
 * Custom domains on websites.
 *
 * Connecting a domain adds it to the site as pending, with the records to add at the registrar: A and AAAA at the
 * load balancer (a CNAME to the free address for a subdomain such as www), a TXT that proves the business owns it,
 * and the CNAME Certificate Manager needs to issue the certificate. Checks run every few minutes from the job runner
 * (and on "Check again"). Once every required record is found, the certificate is requested and the host added to the
 * load balancer's certificate map; once Google issues it, the edge starts serving the site there (hosts/<host>).
 * Live domains are re-checked hourly, and a problem raises the "Domain or SSL problem" alert.
 */
import { apexOf, newId, normalizeHost, nowIso, relativeName, type Account, type DnsRecord, type Domain, type Site } from '@makana/core';
import type { DnsAnswers, Platform } from '@makana/platform';
import { P, badRequest, conflict, notFound, type HostRecord } from './lib.ts';
import { notify } from './booking.ts';
import { hqAudit } from './support.ts';

const MIN = 6e4;
const H = 36e5;
/** Failed checks in a row before a live domain is treated as broken. */
const MISSES = 3;
const MAX_DOMAINS = 10;

/** True when the edge should serve this domain: the free address, a live domain, or a live one with a problem. */
const servable = (d: Domain) => d.managed || d.status === 'active' || (d.status === 'error' && !!d.liveAt);

/** Where visitors land: the primary domain once it's live, otherwise the free address. */
export function primaryOf(site: Site, siteDomain: string): string {
  return (site.domains.find((d) => d.primary && d.status === 'active') ?? site.domains.find((d) => d.managed))?.host ?? `${site.handle}.${siteDomain}`;
}

export const securityOf = (site: Site) => ({ forceHttps: site.security?.forceHttps ?? true, hsts: site.security?.hsts ?? true });

/** The host records the edge reads for this site, one per servable domain. */
export function hostRecords(p: Platform, site: Site, accountId: string, version = site.liveVersion): Record<string, HostRecord> {
  const sec = securityOf(site);
  const out: Record<string, HostRecord> = {};
  for (const d of site.domains.filter(servable)) {
    out[d.host] = { accountId, siteId: site.id, version, primary: primaryOf(site, p.config.siteDomain), https: sec.forceHttps, hsts: sec.forceHttps && sec.hsts };
  }
  return out;
}

/**
 * Writes the edge's host records for the site's servable domains and removes them for domains that aren't (or that
 * were removed). A custom host already serving another site is left alone unless `claim` names it: only a domain
 * that has just proved ownership with its TXT record takes a host over.
 */
export async function syncHosts(p: Platform, a: string, siteId: string, opts: { removed?: string[]; claim?: string } = {}) {
  await p.db.transaction(async (tx) => {
    const site = await tx.get<Site>(P.site(a, siteId));
    if (!site) return;
    const want = hostRecords(p, site, a);
    const hosts = [...new Set([...site.domains.map((d) => d.host), ...(opts.removed ?? [])])];
    const cur = await Promise.all(hosts.map((h) => tx.get<HostRecord>(P.host(h))));
    hosts.forEach((h, i) => {
      const mine = !cur[i] || cur[i]!.siteId === siteId;
      if (want[h] && (mine || opts.claim === h)) tx.set(P.host(h), want[h]);
      else if (!want[h] && cur[i] && cur[i]!.siteId === siteId) tx.delete(P.host(h));
    });
  });
}

/** The records a domain needs, without what the last check found. */
export function expectedRecords(p: Platform, site: Site, d: Domain, auth: { name: string; value: string } | null): DnsRecord[] {
  const apex = apexOf(d.host);
  const out: DnsRecord[] = [];
  const rec = (type: DnsRecord['type'], name: string, value: string, purpose: DnsRecord['purpose'], required = true): DnsRecord => ({ type, name, value, purpose, required, found: false, other: [] });
  if (d.host === apex) {
    if (p.config.lbIpv4) out.push(rec('A', d.host, p.config.lbIpv4, 'point'));
    if (p.config.lbIpv6) out.push(rec('AAAA', d.host, p.config.lbIpv6, 'point', false));
  } else {
    // A subdomain (www, book) points at the free address, which resolves to the load balancer.
    out.push(rec('CNAME', d.host, `${site.handle}.${p.config.siteDomain}`, 'point'));
  }
  out.push(rec('TXT', `_makana.${apex}`, `makana-verify=${d.token}`, 'verify'));
  // Until Google has made the authorization, the record shows as being prepared.
  out.push(rec('CNAME', auth?.name ?? `_acme-challenge.${d.host}`, auth?.value ?? '', 'certificate'));
  return out;
}

const lc = (s: string) => s.toLowerCase().replace(/\.$/, '');

/** Fills in found and other from DNS answers. */
export function matchRecords(p: Platform, records: DnsRecord[], answers: Map<string, DnsAnswers>): DnsRecord[] {
  return records.map((r) => {
    const ans = answers.get(lc(r.name)) ?? { a: [], aaaa: [], cname: [], txt: [] };
    if (r.type === 'A') {
      const other = ans.a.filter((x) => x !== r.value);
      return { ...r, found: ans.a.includes(r.value) && !other.length, other };
    }
    if (r.type === 'AAAA') {
      const other = ans.aaaa.filter((x) => lc(x) !== lc(r.value));
      return { ...r, found: ans.aaaa.some((x) => lc(x) === lc(r.value)) && !other.length, other };
    }
    if (r.type === 'TXT') return { ...r, found: ans.txt.includes(r.value), other: [] };
    if (r.purpose === 'point') {
      // A CNAME to the free address, or a flattened record that resolves to the load balancer.
      const cname = ans.cname.some((x) => lc(x) === lc(r.value));
      const flat = !!p.config.lbIpv4 && ans.a.includes(p.config.lbIpv4) && ans.a.every((x) => x === p.config.lbIpv4);
      const other = cname || flat ? [] : [...ans.cname, ...ans.a];
      return { ...r, found: cname || flat, other };
    }
    return { ...r, found: !!r.value && ans.cname.some((x) => lc(x) === lc(r.value)), other: [] };
  });
}

/** A record counts when it's found, or when it's optional and nothing else is there. */
const ok = (r: DnsRecord) => r.found || (!r.required && !r.other.length);

function dnsProblem(records: DnsRecord[]): string | null {
  const stray = records.find((r) => r.other.length);
  if (stray) return `${stray.type} ${stray.name} also points to ${stray.other.join(', ')}. Remove ${stray.other.length > 1 ? 'those records' : 'that record'} so every visitor reaches Makana.`;
  return null;
}

/** Changes one domain of a site inside a transaction, so a check and a change from the dashboard never overwrite each other. */
async function updateDomain(p: Platform, a: string, siteId: string, host: string, fn: (d: Domain, site: Site) => Partial<Domain>): Promise<Site> {
  return p.db.transaction(async (tx) => {
    const site = await tx.get<Site>(P.site(a, siteId));
    if (!site) throw notFound('Site not found');
    const i = site.domains.findIndex((d) => d.host === host);
    if (i < 0) throw notFound('That domain isn’t on this site');
    const domains = site.domains.map((d, j) => (j === i ? { ...d, ...fn(d, site) } : d));
    tx.update(P.site(a, siteId), { domains });
    return { ...site, domains };
  });
}

/* ---------- connecting and removing ---------- */

export async function connectDomain(p: Platform, account: Account, site: Site, input: { host: string; www: boolean }): Promise<Site> {
  const host = normalizeHost(input.host);
  if (!host) throw badRequest('Enter a domain you own, like yourbusiness.com');
  if (!p.config.lbIpv4) throw badRequest('Custom domains are not set up on this server (LB_IPV4 is missing)');
  const own = [p.config.siteDomain, ...[p.config.websiteUrl, p.config.dashboardUrl, p.config.apiUrl].map((u) => apexOf(new URL(u).hostname))];
  if (own.some((d) => host === d || host.endsWith(`.${d}`))) throw badRequest(`${host} is one of Makana’s own addresses. Connect a domain your business owns.`);
  const hosts = [host];
  if (input.www && host === apexOf(host)) hosts.push(`www.${host}`);
  for (const h of hosts) {
    if (site.domains.some((d) => d.host === h)) throw conflict(`${h} is already on this site`);
    const rec = await p.db.get<HostRecord>(P.host(h));
    if (rec && rec.siteId !== site.id) throw conflict(`${h} is already connected to another Makana website. Contact Makana support if it’s yours.`);
  }
  if (site.domains.filter((d) => !d.managed).length + hosts.length > MAX_DOMAINS) throw badRequest(`A website can have up to ${MAX_DOMAINS} domains`);

  // One TXT record proves ownership of a domain and its www together.
  const token = site.domains.find((d) => !d.managed && apexOf(d.host) === apexOf(host))?.token ?? newId(20);
  const now = nowIso();
  const hasPrimary = site.domains.some((d) => d.primary && !d.managed);
  const added: Domain[] = hosts.map((h, i) => ({ host: h, primary: !hasPrimary && i === 0, status: 'pending-dns', managed: false, token, addedAt: now, checkedAt: null, records: [] }));
  await p.db.transaction(async (tx) => {
    const cur = await tx.get<Site>(P.site(account.id, site.id));
    if (!cur) throw notFound('Site not found');
    if (cur.domains.some((d) => hosts.includes(d.host))) throw conflict(`${host} is already on this site`);
    // The new domain becomes primary once it's live; until then visitors keep landing on the free address.
    const domains = [...cur.domains.map((d) => (added.some((x) => x.primary) ? { ...d, primary: false } : d)), ...added];
    tx.update(P.site(account.id, site.id), { domains, updatedAt: now });
  });
  for (const h of hosts) await checkDomain(p, account.id, site.id, h).catch((e) => console.error(`domains: first check of ${h}:`, (e as Error).message));
  return (await p.db.get<Site>(P.site(account.id, site.id)))!;
}

export async function removeDomain(p: Platform, a: string, siteId: string, host: string): Promise<Site> {
  const site = await p.db.transaction(async (tx) => {
    const s = await tx.get<Site>(P.site(a, siteId));
    if (!s) throw notFound('Site not found');
    const d = s.domains.find((x) => x.host === host);
    if (!d) throw notFound('That domain isn’t on this site');
    if (d.managed) throw badRequest('The free Makana address can’t be removed');
    let domains = s.domains.filter((x) => x.host !== host);
    // Without a primary of its own, the site's free address takes over.
    if (d.primary) domains = domains.map((x) => ({ ...x, primary: x.managed }));
    tx.update(P.site(a, siteId), { domains, updatedAt: nowIso() });
    return { ...s, domains };
  });
  await syncHosts(p, a, siteId, { removed: [host] });
  // The certificate and map entry are removed in the background; the job runner retries until Google confirms.
  await p.db.set(P.domainCleanup(host), { host, at: nowIso() });
  await cleanupCerts(p).catch(() => undefined);
  return site;
}

export async function makePrimary(p: Platform, a: string, siteId: string, host: string): Promise<Site> {
  const site = await p.db.transaction(async (tx) => {
    const s = await tx.get<Site>(P.site(a, siteId));
    if (!s) throw notFound('Site not found');
    const d = s.domains.find((x) => x.host === host);
    if (!d) throw notFound('That domain isn’t on this site');
    if (!d.managed && d.status !== 'active') throw badRequest(`${host} can become primary once it’s live`);
    const domains = s.domains.map((x) => ({ ...x, primary: x.host === host }));
    tx.update(P.site(a, siteId), { domains, updatedAt: nowIso() });
    return { ...s, domains };
  });
  await syncHosts(p, a, siteId);
  return site;
}

/** Removes certificates of removed domains. Each call moves every one a step further; done ones are forgotten. */
export async function cleanupCerts(p: Platform) {
  for (const job of await p.db.list<{ host: string; at: string }>('domainCleanup')) {
    // A domain removed and then connected again keeps its certificate.
    if (await p.db.get(P.host(job.host))) {
      await p.db.delete(P.domainCleanup(job.host));
      continue;
    }
    try {
      if (await p.certs.detach(job.host)) await p.db.delete(P.domainCleanup(job.host));
    } catch (e) {
      console.error(`domains: removing the certificate for ${job.host}:`, (e as Error).message);
    }
  }
}

/* ---------- checking ---------- */

/**
 * Looks up a domain's records and moves it along: pending → issuing the certificate → live, or to error when the
 * certificate fails or a live domain stops pointing at Makana. `retry` (Check again, HQ's Retry) also asks Google
 * for a new certificate when the last one failed.
 */
export async function checkDomain(p: Platform, a: string, siteId: string, host: string, opts: { retry?: boolean } = {}): Promise<Site> {
  const site = await p.db.get<Site>(P.site(a, siteId));
  const d = site?.domains.find((x) => x.host === host);
  if (!site || !d) throw notFound('That domain isn’t on this site');
  if (d.managed) return site;
  // Domains added before tokens existed get one now.
  const token = d.token ?? site.domains.find((x) => x.token && apexOf(x.host) === apexOf(host))?.token ?? newId(20);

  let auth: { name: string; value: string } | null = null;
  let certError: string | null = null;
  try {
    auth = await p.certs.authorize(host);
  } catch (e) {
    certError = (e as Error).message;
  }
  const expected = expectedRecords(p, site, { ...d, token }, auth);
  const names = [...new Set(expected.map((r) => lc(r.name)))];
  const answers = new Map(await Promise.all(names.map(async (n) => [n, await p.dns.lookup(n)] as const)));
  const records = matchRecords(p, expected, answers);
  const verified = records.some((r) => r.purpose === 'verify' && r.found);
  // Ownership is proved once: the TXT record can go after that. The certificate CNAME stays, for renewals.
  const allOk = !!auth && records.some((r) => r.purpose === 'point' && r.found) && records.every((r) => (r.purpose === 'verify' ? r.found || !!d.verifiedAt : ok(r)));
  const now = nowIso();

  let patch: Partial<Domain> = { token, records, checkedAt: now, ...(verified && !d.verifiedAt ? { verifiedAt: now } : {}) };
  let alert: { title: string; body: string; tone: 'warn' | 'danger' } | null = null;
  let live = false;

  if (d.status === 'pending-dns' || (d.status === 'error' && !d.liveAt)) {
    const failed = d.status === 'error';
    if (allOk && (!failed || opts.retry)) {
      try {
        // A failed certificate is replaced; the authorization (and so the CNAME the business added) stays.
        if (failed && !(await p.certs.detach(host, { keepAuthorization: true }))) throw new Error('Google is still removing the failed certificate. Try again in a minute.');
        await p.certs.attach(host);
        patch = { ...patch, status: 'issuing-certificate', certAt: now, problem: null, alertedAt: null };
      } catch (e) {
        patch = { ...patch, problem: (e as Error).message };
      }
    } else if (!failed) {
      patch = { ...patch, problem: certError ?? dnsProblem(records) };
      // Still not there after 3 days: tell the business once.
      if (!d.alertedAt && d.addedAt && Date.parse(now) - Date.parse(d.addedAt) > 72 * H) {
        alert = { title: `${host} is still waiting on DNS`, body: `Add the records shown in Websites → ${site.name} → Domains & SSL at the company where you bought the domain. The site stays on its free address until then.`, tone: 'warn' };
        patch.alertedAt = now;
      }
    }
  }

  // Straight on from requesting the certificate, in case Google already has it.
  if ((patch.status ?? d.status) === 'issuing-certificate') {
    if (!allOk) patch = { ...patch, status: 'pending-dns', problem: certError ?? dnsProblem(records) };
    else {
      try {
        await p.certs.attach(host);
        const st = await p.certs.status(host);
        if (st.state === 'active') {
          patch = { ...patch, status: 'active', liveAt: d.liveAt ?? now, certExpiresAt: st.expiresAt ?? null, problem: null, misses: 0, alertedAt: null };
          live = true;
        } else if (st.state === 'failed') {
          patch = { ...patch, status: 'error', problem: st.problem ?? 'Google couldn’t issue the certificate', alertedAt: now };
          alert = { title: `SSL certificate failed for ${host}`, body: `${patch.problem} Fix it, then use Check again in Domains & SSL.`, tone: 'danger' };
        } else patch = { ...patch, problem: st.problem ?? null };
      } catch (e) {
        patch = { ...patch, problem: (e as Error).message };
      }
    }
  }

  if (d.status === 'active' || (d.status === 'error' && d.liveAt)) {
    let st: Awaited<ReturnType<Platform['certs']['status']>> | null = null;
    try {
      st = await p.certs.status(host);
    } catch {
      /* Certificate Manager unreachable: judge on DNS alone this time. */
    }
    const certOk = !st || st.state === 'active';
    const healthy = allOk && certOk;
    if (healthy) {
      patch = { ...patch, misses: 0, ...(st?.expiresAt ? { certExpiresAt: st.expiresAt } : {}) };
      if (d.status === 'error') patch = { ...patch, status: 'active', problem: null, alertedAt: null };
    } else {
      const misses = (d.misses ?? 0) + 1;
      patch.misses = misses;
      const why = st?.state === 'failed' ? `The SSL certificate couldn’t renew: ${st.problem ?? 'Google couldn’t issue it'}` : (dnsProblem(records) ?? `The DNS records for ${host} no longer point to Makana.`);
      if (d.status === 'active' && (misses >= MISSES || st?.state === 'failed')) {
        patch = { ...patch, status: 'error', problem: why, alertedAt: now };
        alert = { title: `Problem with ${host}`, body: `${why} Visitors may not reach your site on this domain until it’s fixed.`, tone: 'danger' };
      } else if (d.status === 'error') patch.problem = why;
    }
  }

  const next = await updateDomain(p, a, siteId, host, () => patch);
  const before = servable(d);
  const after = servable({ ...d, ...patch } as Domain);
  // Going live or dropping out changes what the edge serves and where the site's other addresses redirect.
  if (before !== after || live) await syncHosts(p, a, siteId, live ? { claim: host } : {});
  const href = `/websites/${siteId}?tab=domains`;
  if (alert) await notify(p, a, { ic: 'lock', tone: alert.tone, kind: 'Websites', title: alert.title, body: alert.body, href, events: ['domain'] }).catch(() => undefined);
  // HQ's audit log records what happened to certificates, as the System.
  if (live) await hqAudit(p, 'System', `Certificate issued · ${host}`).catch(() => undefined);
  else if (alert) await hqAudit(p, 'System', `${alert.title}${patch.problem ? ` · ${patch.problem}` : ''}`).catch(() => undefined);
  // One notice for a domain and its www: the www says nothing when the domain it redirects to is primary.
  const quiet = !d.primary && site.domains.some((x) => x.host !== host && x.token === d.token && x.primary);
  if (live && !quiet) await notify(p, a, { ic: 'globe', tone: 'ok', kind: 'Websites', title: `${host} is live`, body: `${site.name} is now served on ${host} with a Google-managed SSL certificate.`, href }).catch(() => undefined);
  return next;
}

/** When a domain is due for a check: pending ones every run (hourly after 3 days), live ones hourly. */
export function checkDue(d: Domain, now: number): boolean {
  if (d.managed) return false;
  const last = d.checkedAt ? Date.parse(d.checkedAt) : 0;
  const age = d.addedAt ? now - Date.parse(d.addedAt) : Infinity;
  if (d.status === 'active') return now - last >= H - MIN;
  if (d.status === 'error' && d.liveAt) return now - last >= 10 * MIN;
  if (d.status === 'issuing-certificate') return true;
  if (d.status === 'error') return now - last >= H - MIN;
  return age > 72 * H ? now - last >= H - MIN : now - last >= 2 * MIN;
}

/** Checks every domain that's due, for one account. Called by the job runner. */
export async function checkAccountDomains(p: Platform, a: string, now = Date.now()): Promise<number> {
  let n = 0;
  for (const site of await p.db.list<Site>(P.sites(a))) {
    for (const d of site.domains) {
      if (!checkDue(d, now)) continue;
      try {
        await checkDomain(p, a, site.id, d.host);
        n++;
      } catch (e) {
        console.error(`domains: checking ${d.host}:`, (e as Error).message);
      }
    }
  }
  return n;
}

/** The records as plain text, for the "Email these to my web person" email. */
export function recordsText(site: Site, hosts: Domain[]): string {
  const apex = apexOf(hosts[0].host);
  const rows = new Map<string, DnsRecord>();
  for (const d of hosts) for (const r of d.records ?? []) rows.set(`${r.type} ${r.name} ${r.value}`, r);
  const lines = [...rows.values()].map((r) => `  ${r.type.padEnd(6)} ${relativeName(r.name, apex).padEnd(28)} ${r.value || '(being prepared, check the dashboard in a few minutes)'}${r.required ? '' : '   (recommended)'}`);
  return `Type   Name                         Value\n${lines.join('\n')}`;
}
