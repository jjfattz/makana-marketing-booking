import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { placeholderSvg } from '@makana/themes/placeholders';
import { Crumbs, useAccount } from '../App.tsx';
import { API_URL, api, download, get, type CheckIssue, type Deploy, type Menu, type MenuItem, type Page, type Redirect, type Site, type SiteCard, type SiteDomain, type SiteEmbeds, type SiteStatus, type SiteTraffic, type SiteVisits, type Theme } from '../api.ts';
import { Btn, Callout, Card, Drawer, Empty, ErrorBox, Field, Icon, IconBtn, Link, Loading, Modal, PageHead, Pill, PopMenu, Seg, Tabs, ago, bytes, slugify, useAction, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { Columns, Kpi, Table, ToggleRow, copyText, num, pct, plural, signedPct, usd } from '../kit.tsx';

/* ---------- list ---------- */

/**
 * The mockup's site cards (R.websites in mockup/assets/pages-sites.js, #16): a browser-frame preview in the main
 * theme's colours with its hero art, then name, Live / Setting up, the address with its SSL state, and the numbers.
 * Visits and booking rate are the last 30 days from the sites' beacons (#8, GET /sites/traffic); pages are counted in
 * the live build; the preview comes from GET /sites (packages/themes/src/preview.ts).
 */
export function Websites() {
  const { acct, base, can } = useAccount();
  const { go, path } = useRoute();
  const a = acct.account.id;
  const sites = useLoad((s) => get<SiteCard[]>(`/accounts/${a}/sites`, s), [a]);
  const traffic = useLoad((s) => get<SiteVisits[]>(`/accounts/${a}/sites/traffic`, s), [a]);
  const [creating, setCreating] = useState(path.includes('new=1'));
  const full = can('websites', 'full');
  return (
    <>
      <Crumbs items={[[null, 'Websites']]} />
      <PageHead title="Websites" sub="Fast static sites hosted by Makana, built from your tours and categories. Connect your own domain and we handle DNS checks, SSL and the CDN.">
        {full && <Btn kind="primary" icon="plus" onClick={() => setCreating(true)}>Add website</Btn>}
      </PageHead>
      {sites.error && <ErrorBox error={sites.error} retry={sites.reload} />}
      {!sites.data && !sites.error && <Loading />}
      {sites.data && (sites.data.length || full) ? (
        <div className="site-grid">
          {sites.data.map((s) => (
            <SiteCardView key={s.id} site={s} to={`${base}/websites/${s.id}`} visits={traffic.data ? (traffic.data.find((x) => x.id === s.id) ?? null) : undefined} />
          ))}
          {full && (
            <button type="button" className="card" onClick={() => setCreating(true)} style={{ display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 8, minHeight: 300, borderStyle: 'dashed', color: 'var(--muted)', background: 'transparent' }}>
              <Icon n="plus" cls="lg" />
              <b style={{ color: 'var(--ink)' }}>Add a website</b>
              <span style={{ fontSize: 13, maxWidth: '30ch' }}>Launch a landing page for one tour, a brand, or another island</span>
            </button>
          )}
        </div>
      ) : (
        sites.data && (
          <Card>
            <Empty icon="globe" title="No websites yet">
              Websites are booking sites for your tours, hosted by Makana. Ask an admin to add one.
            </Empty>
          </Card>
        )
      )}
      {creating && <NewSite onClose={() => setCreating(false)} onCreated={(s) => go(`${base}/websites/${s.id}`)} />}
    </>
  );
}

/** The address a card shows: the custom domain once one is connected (live or still being set up), else the free address. */
const cardHost = (s: Site) => {
  const custom = s.domains.filter((d) => !d.managed);
  const d = custom.find((x) => x.primary) ?? custom.find((x) => !x.host.startsWith('www.')) ?? custom[0] ?? s.domains.find((x) => x.managed);
  return d?.host ?? s.url.replace(/^https?:\/\//, '');
};

/** visits: undefined while the numbers load, null when the site has none. */
function SiteCardView({ site: s, to, visits }: { site: SiteCard; to: string; visits: SiteVisits | null | undefined }) {
  const host = cardHost(s);
  const ssl = sslPill(s);
  const sslOk = !ssl || ssl[1] === 'ok';
  const live = s.liveVersion != null;
  return (
    <Link cls="card" to={to} style={{ display: 'grid', overflow: 'hidden' }}>
      <div style={{ padding: '14px 14px 0' }}>
        <MiniSite preview={s.preview} host={host} />
      </div>
      <div className="card-b stack sm">
        <div className="row between">
          <h3>{s.name}</h3>
          {live ? <Pill tone="ok">Live</Pill> : <Pill tone="warn">Setting up</Pill>}
        </div>
        <div className="row tight" style={{ fontSize: 13 }}>
          <span className="nowrap">
            <Icon n={sslOk ? 'lock' : 'alert'} cls="sm" /> {host}
          </span>
          {!sslOk && <Pill tone={ssl![1]}>{ssl![0]}</Pill>}
        </div>
        <div className="row" style={{ fontSize: 12.5, color: 'var(--muted)', gap: '6px 14px' }}>
          {s.pages != null && <span>{s.pages === 1 ? '1 page' : `${num(s.pages)} pages`}</span>}
          {visits !== undefined && <span>{visits?.visits ? `${num(visits.visits)} visits · 30 d` : 'No traffic yet'}</span>}
          {visits?.visits ? <span>{pct(visits.rate)} book</span> : null}
          <span>{live ? `v${s.liveVersion} · ${ago(s.publishedAt)}` : 'Not published yet'}</span>
        </div>
      </div>
    </Link>
  );
}

/** The mockup's little browser window: the theme's menu band and buttons over the home page's hero image or art. */
function MiniSite({ preview, host }: { preview: SiteCard['preview']; host: string }) {
  const art = useMemo(() => (preview.image ? '' : placeholderSvg(preview.scene, 'scene')), [preview.image, preview.scene]);
  return (
    <div className="browser">
      <div className="bar">
        <i />
        <i />
        <i />
        <span>{host}</span>
      </div>
      <div className="mini-site" style={{ '--sb': preview.brand, '--sa': preview.accent } as CSSProperties}>
        <div className="mn">
          <i />
          <i />
          <i />
          <i />
          <b />
        </div>
        <div className="hero">
          {preview.image ? <img className="scene" src={preview.image} alt="" loading="lazy" /> : <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: art }} />}
          <div className="cap">
            <i />
            <i />
            <b />
          </div>
        </div>
      </div>
    </div>
  );
}

function NewSite({ onClose, onCreated }: { onClose: () => void; onCreated: (s: Site) => void }) {
  const { acct } = useAccount();
  const run = useAction();
  const [name, setName] = useState(acct.account.name);
  const [handle, setHandle] = useState(slugify(acct.account.name).slice(0, 40));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Add a website"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!name.trim()}
            onClick={async () => {
              setBusy(true);
              const s = await run(() => api<Site>('POST', `/accounts/${acct.account.id}/sites`, { name, handle: handle || undefined }), 'Website created');
              setBusy(false);
              if (s) onCreated(s);
            }}
          >
            Create website
          </Btn>
        </>
      }
    >
      <div className="stack">
        <Field label="Name">
          <input className="in" value={name} onChange={(e) => (setName(e.target.value), !touched && setHandle(slugify(e.target.value).slice(0, 40)))} />
        </Field>
        <Field label="Free address" hint="You can connect your own domain later.">
          <div className="affix r">
            <input className="in" value={handle} onChange={(e) => (setTouched(true), setHandle(slugify(e.target.value).slice(0, 40)))} />
            <span>.makana.marketing</span>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- one site ---------- */

/** The mockup's tabs (#20 renamed Publishing to Deploys and moved menus into Pages & URLs, as the mockup has them). */
type SiteTab = 'overview' | 'pages' | 'design' | 'domains' | 'embeds' | 'deploys';
/** Links made before #20 still land on the right tab. */
const OLD_TABS: Record<string, SiteTab> = { menus: 'pages', publishing: 'deploys' };

/** The address visitors reach today: the primary custom domain once it's live, else the free address. */
export const liveHost = (s: Site) => (s.domains.find((d) => d.primary && d.status === 'active') ?? s.domains.find((d) => d.managed))?.host ?? s.url.replace(/^https?:\/\//, '');
/** A custom domain still being connected (records, certificate or a problem before it ever went live). */
const connecting = (s: Site) => s.domains.find((d) => !d.managed && d.status !== 'active' && !d.liveAt);

/**
 * One website (R.site in mockup/assets/pages-sites.js): Live / Setting up and SSL pills above the name, the address with
 * the live version and when it was published, Visit site, and Publish with the edits waiting (GET /sites/:s/status).
 * It opens on Overview (#18), or on Domains & SSL for a site that isn't live while its domain is still connecting, as
 * the mockup does for Kona Night Dives.
 */
export function SitePage({ siteId }: { siteId: string }) {
  const { acct, base, can } = useAccount();
  const { path, go } = useRoute();
  const a = acct.account.id;
  const site = useLoad((s) => get<Site>(`/accounts/${a}/sites/${siteId}`, s), [a, siteId]);
  const q = new URLSearchParams(path.split('?')[1]).get('tab');
  const asked = q ? (OLD_TABS[q] ?? (q as SiteTab)) : null;
  // Reloaded on every tab change and site reload, so edits made in the other tabs and publishes show in the button.
  const status = useLoad((s) => get<SiteStatus>(`/accounts/${a}/sites/${siteId}/status`, s), [a, siteId, asked, site.data]);
  const setTab = (t: SiteTab) => go(`${base}/websites/${siteId}?tab=${t}`, true);
  if (site.error) return <ErrorBox error={site.error} retry={site.reload} />;
  if (!site.data) return <Loading />;
  const s = site.data;
  const live = s.liveVersion != null;
  const tab: SiteTab = asked || (!live && connecting(s) ? 'domains' : 'overview');
  const [sslWords, sslTone] = sslPill(s) ?? ['SSL active', 'ok'];
  // Where the site is now once it's live; before that, the address it's being set up for, as on its card.
  const host = live ? liveHost(s) : cardHost(s);
  const changes = status.data?.changes ?? 0;
  return (
    <>
      <Crumbs items={[[`${base}/websites`, 'Websites'], [null, host]]} />
      <div className="ph">
        <div className="t">
          <div className="row tight" style={{ marginBottom: 6 }}>
            {live ? <Pill tone="ok">Live</Pill> : <Pill tone="warn">Setting up</Pill>}
            <Pill tone={sslTone}>{sslWords}</Pill>
          </div>
          <h1>{s.name}</h1>
          <p>
            {live ? (
              <a className="nowrap" style={{ textDecoration: 'underline' }} href={s.url} target="_blank" rel="noreferrer">
                {host}
              </a>
            ) : (
              <span className="nowrap">{host}</span>
            )}{' '}
            · {live ? `v${s.liveVersion} · ${ago(s.publishedAt)}` : 'Not published yet'}
          </p>
        </div>
        <div className="row">
          {live ? (
            <a className="btn" href={s.url} target="_blank" rel="noreferrer">
              <Icon n="out" />
              <span>Visit site</span>
            </a>
          ) : (
            <Btn icon="out" disabled title="The site isn’t published yet">Visit site</Btn>
          )}
          {can('websites', 'full') && <PublishButton site={s} host={host} onDone={site.reload} label={live && changes ? `Publish ${changes} ${changes === 1 ? 'change' : 'changes'}` : 'Publish'} />}
        </div>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          ['overview', 'Overview'],
          ['pages', 'Pages & URLs'],
          ['design', 'Design'],
          ['domains', 'Domains & SSL'],
          ['embeds', 'Embeds'],
          ['deploys', 'Deploys']
        ]}
      />
      <div style={{ marginTop: 16 }}>
        {tab === 'overview' && <OverviewTab site={s} status={status.data ?? undefined} onChange={site.reload} onTab={setTab} />}
        {tab === 'pages' && <PagesTab site={s} />}
        {tab === 'design' && <DesignTab site={s} onChange={site.reload} />}
        {tab === 'domains' && <DomainsTab site={s} onChange={site.reload} />}
        {tab === 'embeds' && <EmbedsTab site={s} />}
        {tab === 'deploys' && <DeploysTab site={s} onChange={site.reload} />}
      </div>
    </>
  );
}

/** The header's Publish button; it opens the publish dialog, which builds the site and shows each step. */
export function PublishButton({ site, host, onDone, label = 'Publish' }: { site: Site; host: string; onDone?: (d: Deploy) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn kind="primary" icon="rocket" onClick={() => setOpen(true)}>
        {label}
      </Btn>
      {open && <PublishDialog site={site} host={host} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

/**
 * The publish dialog (MK.A.deploy in mockup/assets/pages-sites.js, #20). It starts the build at once and follows the
 * real steps: the API records each one on the deploy as it goes (`step` in publishSite, services/api/src/sites.ts),
 * and the dialog polls the newest deploy while the publish request runs. The mockup's "Optimize images" and "Purge
 * CDN cache" steps aren't here because the build doesn't do them: images are uploaded as they are, and pages reach
 * the CDN as its cache runs out (5 minutes).
 */
function PublishDialog({ site, host, onClose, onDone }: { site: Site; host: string; onClose: () => void; onDone?: (d: Deploy) => void }) {
  const { acct } = useAccount();
  const toast = useToast();
  const url = `/accounts/${acct.account.id}/sites/${site.id}`;
  const [d, setD] = useState<Deploy | null>(null);
  const [result, setResult] = useState<{ ok: Deploy } | { error: string; issues: CheckIssue[] } | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let running = true;
    (async () => {
      // The version before this publish, so the poll knows which deploy is this one.
      const before = (await get<Deploy[]>(`${url}/deploys?limit=1`).catch(() => []))[0]?.version ?? 0;
      const poll = async () => {
        while (running) {
          const [latest] = await get<Deploy[]>(`${url}/deploys?limit=1`).catch(() => []);
          if (running && latest && latest.version > before) setD(latest);
          await new Promise((r) => setTimeout(r, 500));
        }
      };
      void poll();
      try {
        const done = await api<Deploy>('POST', `${url}/publish`);
        setD(done);
        setResult({ ok: done });
        toast(`${host} is live · v${done.version}`, 'rocket');
        onDone?.(done);
      } catch (e) {
        const det = (e as { details?: { issues?: CheckIssue[] } }).details;
        // A failed build keeps the step it stopped at; a theme error stops before there's a deploy at all.
        const [latest] = await get<Deploy[]>(`${url}/deploys?limit=1`).catch(() => []);
        if (latest && latest.version > before) setD(latest);
        setResult({ error: (e as Error).message, issues: det?.issues ?? [] });
      } finally {
        running = false;
      }
    })();
    // The publish carries on if the dialog is closed; only the polling stops with it.
    return () => {
      running = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const failed = result && 'error' in result;
  // 0 checks the theme (before the deploy exists), then render, upload and switch; 5 is live.
  const at = result && 'ok' in result ? 5 : d ? { render: 1, upload: 2, switch: 3 }[d.step ?? 'render'] : 0;
  const v = d ? `v${d.version}` : 'the new version';
  const steps = [
    'Check the theme',
    d?.pages ? `Render ${num(d.pages)} pages` : 'Render pages',
    d?.files ? `Upload ${num(d.files)} files to Cloud Storage` : 'Upload to Cloud Storage',
    'Point your addresses at it',
    `Live as ${v}`
  ];
  const ok = result && 'ok' in result ? result.ok : null;
  return (
    <Modal title={`Publish ${host}`} onClose={onClose} foot={<Btn onClick={onClose}>Close</Btn>}>
      <div className="steps" id="dep-steps">
        {steps.map((a, i) => {
          const st = i < at ? 'done' : i === at ? (failed ? 'fail' : 'doing') : '';
          return (
            <div key={i} className={`step ${st}`}>
              <span className="b">{st === 'done' ? <Icon n="check" cls="sm" /> : st === 'fail' ? <Icon n="x" cls="sm" /> : i + 1}</span>
              <span className="x">
                <b>{a}</b>
              </span>
            </div>
          );
        })}
      </div>
      {ok && (
        <p className="muted" style={{ fontSize: 12.5, marginTop: 14 }}>
          Built in {buildTime(ok.durationMs ?? 0)} · {bytes(ok.bytes)}. Visitors see the new pages within 5 minutes, as the CDN’s copies run out.
        </p>
      )}
      {result && 'error' in result && (
        <div className="stack sm" style={{ marginTop: 14 }}>
          <Callout tone="danger" icon="alert">
            {result.error.replace(/\.$/, '')}. The live site hasn’t changed.
          </Callout>
          {result.issues.length > 0 && <IssueList issues={result.issues} />}
        </div>
      )}
    </Modal>
  );
}

/** A build's time as the Deploys tab shows it, like the mockup's: <1 s (local builds), 38 s, 1 min 4 s. */
const buildTime = (ms: number) => (ms < 1000 ? '<1 s' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

export function IssuesModal({ issues, onClose, title }: { issues: CheckIssue[]; onClose: () => void; title: string }) {
  return (
    <Modal title={title} onClose={onClose} wide foot={<Btn onClick={onClose}>Close</Btn>}>
      <IssueList issues={issues} />
    </Modal>
  );
}
export function IssueList({ issues, onOpen }: { issues: CheckIssue[]; onOpen?: (i: CheckIssue) => void }) {
  if (!issues.length)
    return (
      <p className="row tight muted">
        <Icon n="okc" cls="up" /> No problems found.
      </p>
    );
  return (
    <div className="stack sm">
      {issues.map((i, n) => (
        <button key={n} type="button" className={`prob ${i.severity === 'error' ? 'err' : i.severity === 'warning' ? 'warn' : 'info'}`} onClick={() => onOpen?.(i)} disabled={!onOpen}>
          <Icon n={i.severity === 'error' ? 'xc' : i.severity === 'warning' ? 'alert' : 'info'} cls="sm" />
          <span>
            {i.message}
            <code>
              {i.file}
              {i.line ? `:${i.line}` : ''}
            </code>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ---------- pages & redirects ---------- */

interface Preset {
  id: string;
  name: string;
  description: string;
}

function PagesTab({ site }: { site: Site }) {
  const { acct, base, can } = useAccount();
  const { go } = useRoute();
  const a = acct.account.id;
  const pages = useLoad((s) => get<Page[]>(`/accounts/${a}/sites/${site.id}/pages`, s), [a, site.id]);
  const redirects = useLoad((s) => get<Redirect[]>(`/accounts/${a}/sites/${site.id}/redirects`, s), [a, site.id]);
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Page | null>(null);
  const full = can('websites', 'full');
  const design = (pg: Page) => go(`${base}/websites/${site.id}/themes/${site.mainThemeId}/editor?page=${pg.id}`);
  return (
    <div className="stack">
      <Card title="Pages" actions={full && <Btn size="sm" icon="plus" onClick={() => setAdding(true)}>Add page</Btn>} flush>
        {pages.data ? (
          <div className="tw">
            <table className="tbl stk">
              <thead>
                <tr>
                  <th>Page</th>
                  <th>Template</th>
                  <th>Status</th>
                  <th className="r"></th>
                </tr>
              </thead>
              <tbody>
                {pages.data.map((pg) => (
                  <tr key={pg.id} className="link" onClick={() => setEdit(pg)}>
                    <td className="lead">
                      <b>
                        {pg.title} {pg.system && <Icon n="lock" cls="sm muted" />}
                      </b>
                      <span className="sub">{pg.path}</span>
                    </td>
                    <td data-l="Template">
                      <code className="muted">{pg.template}</code>
                    </td>
                    <td data-l="Status">{pg.status === 'published' ? <Pill tone="ok">Published</Pill> : <Pill tone="mute">Draft</Pill>}</td>
                    <td className="r" onClick={(e) => e.stopPropagation()}>
                      <Btn size="sm" icon="palette" onClick={() => design(pg)}>
                        Design
                      </Btn>
                    </td>
                  </tr>
                ))}
                <tr className="link" onClick={() => go(`${base}/websites/${site.id}/themes/${site.mainThemeId}/editor?template=tour`)}>
                  <td className="lead">
                    <b>Tour pages</b>
                    <span className="sub">/{site.tourPrefix}/…</span>
                  </td>
                  <td data-l="Template"><code className="muted">tour</code></td>
                  <td data-l="Status"><Pill tone="info">One per active tour</Pill></td>
                  <td className="r"><Btn size="sm" icon="palette">Design</Btn></td>
                </tr>
                <tr className="link" onClick={() => go(`${base}/websites/${site.id}/themes/${site.mainThemeId}/editor?template=category`)}>
                  <td className="lead">
                    <b>Category pages</b>
                    <span className="sub">/{site.categoryPrefix}/…</span>
                  </td>
                  <td data-l="Template"><code className="muted">category</code></td>
                  <td data-l="Status"><Pill tone="info">One per category</Pill></td>
                  <td className="r"><Btn size="sm" icon="palette">Design</Btn></td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <Loading />
        )}
      </Card>
      <MenusCard site={site} />
      <RedirectsCard site={site} list={redirects.data} reload={redirects.reload} />
      {adding && (
        <NewPage
          site={site}
          onClose={() => setAdding(false)}
          onCreated={(pg, open) => {
            setAdding(false);
            pages.reload();
            if (open) design(pg);
          }}
        />
      )}
      {edit && (
        <PageDrawer
          site={site}
          page={edit}
          onClose={() => setEdit(null)}
          onDesign={() => design(edit)}
          onSaved={() => {
            setEdit(null);
            pages.reload();
            redirects.reload();
          }}
        />
      )}
    </div>
  );
}

function NewPage({ site, onClose, onCreated }: { site: Site; onClose: () => void; onCreated: (p: Page, open: boolean) => void }) {
  const { acct } = useAccount();
  const run = useAction();
  const presets = useLoad((s) => get<Preset[]>(`/accounts/${acct.account.id}/page-presets`, s), [acct.account.id]);
  const [title, setTitle] = useState('');
  const [path, setPath] = useState('');
  const [touched, setTouched] = useState(false);
  const [preset, setPreset] = useState('landing');
  const [busy, setBusy] = useState(false);
  const create = async (open: boolean) => {
    setBusy(true);
    const pg = await run(() => api<Page>('POST', `/accounts/${acct.account.id}/sites/${site.id}/pages`, { title, path: path || undefined, preset, status: 'draft' }), 'Page created');
    setBusy(false);
    if (pg) onCreated(pg, open);
  };
  return (
    <Modal
      wide
      title="Add a page"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn busy={busy} disabled={!title.trim()} onClick={() => create(false)}>Create</Btn>
          <Btn kind="primary" busy={busy} disabled={!title.trim()} onClick={() => create(true)}>Create and design</Btn>
        </>
      }
    >
      <div className="stack">
        <div className="grid g2">
          <Field label="Title">
            <input className="in" value={title} autoFocus onChange={(e) => (setTitle(e.target.value), !touched && setPath(e.target.value ? `/${slugify(e.target.value)}` : ''))} placeholder="Private events" />
          </Field>
          <Field label="Address">
            <input className="in" value={path} onChange={(e) => (setTouched(true), setPath(e.target.value))} placeholder="/private-events" />
          </Field>
        </div>
        <Field label="Start from" hint="Every section can be changed, removed or added to afterwards. The page starts as a draft.">
          <div className="ts-grid">
            {presets.data?.map((p) => (
              <button key={p.id} type="button" className={`lib-c ${preset === p.id ? 'on' : ''}`} onClick={() => setPreset(p.id)} style={preset === p.id ? { borderColor: 'var(--ink)', boxShadow: '0 0 0 1px var(--ink)' } : undefined}>
                <b>{p.name}</b>
                <span>{p.description}</span>
              </button>
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function PageDrawer({ site, page, onClose, onSaved, onDesign }: { site: Site; page: Page; onClose: () => void; onSaved: () => void; onDesign: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const confirm = useConfirm();
  const [d, setD] = useState({ title: page.title, path: page.path, status: page.status, seo: page.seo });
  const [busy, setBusy] = useState(false);
  const ro = !can('websites', 'full');
  const url = `/accounts/${acct.account.id}/sites/${site.id}/pages/${page.id}`;
  return (
    <Drawer
      title={page.title}
      onClose={onClose}
      foot={
        <>
          {!page.system && !ro && (
            <Btn
              kind="ghost danger"
              icon="trash"
              onClick={async () => {
                if (!(await confirm({ title: `Delete ${page.title}?`, body: 'The page comes off your website the next time you publish. Its template stays in the theme.', ok: 'Delete page', danger: true }))) return;
                if (await run(() => api('DELETE', url), 'Page deleted')) onSaved();
              }}
            >
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn icon="palette" onClick={onDesign}>Design</Btn>
          {!ro && (
            <Btn
              kind="primary"
              busy={busy}
              onClick={async () => {
                setBusy(true);
                const ok = await run(() => api('PATCH', url, d), 'Page saved');
                setBusy(false);
                if (ok) onSaved();
              }}
            >
              Save
            </Btn>
          )}
        </>
      }
    >
      <fieldset disabled={ro} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {page.system && <Callout icon="lock">This page is part of every site. You can change its title, design and SEO, but not its address.</Callout>}
        <Field label="Title">
          <input className="in" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        </Field>
        <Field label="Address" hint={d.path !== page.path ? `Saving adds a redirect from ${page.path}.` : undefined}>
          <input className="in" value={d.path} readOnly={page.system} onChange={(e) => setD({ ...d, path: e.target.value })} />
        </Field>
        {!page.system && (
          <Field label="Visibility">
            <Seg value={d.status} onChange={(v) => setD({ ...d, status: v })} options={[['published', 'Published'], ['draft', 'Draft']]} cls="ed-seg" />
          </Field>
        )}
        <Field label="Template">
          <code>templates/{page.template}.json</code>
        </Field>
        <Field label="SEO title">
          <input className="in" value={d.seo.title} placeholder={`${d.title} | ${site.name}`} onChange={(e) => setD({ ...d, seo: { ...d.seo, title: e.target.value } })} />
        </Field>
        <Field label="Meta description">
          <textarea className="ta" value={d.seo.description} onChange={(e) => setD({ ...d, seo: { ...d.seo, description: e.target.value } })} style={{ minHeight: 70 }} />
        </Field>
        <label className="row tight" style={{ fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" className="cb" checked={d.seo.noindex} onChange={(e) => setD({ ...d, seo: { ...d.seo, noindex: e.target.checked } })} />
          Hide from search engines
        </label>
      </fieldset>
    </Drawer>
  );
}

function RedirectsCard({ site, list, reload }: { site: Site; list: Redirect[] | null; reload: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const url = `/accounts/${acct.account.id}/sites/${site.id}/redirects`;
  return (
    <Card title="Redirects" actions={<span className="muted" style={{ fontSize: 13 }}>Old addresses that forward to new ones (301). Added for you when a page or tour moves.</span>} flush>
      {list && list.length > 0 && (
        <div className="tw">
          <table className="tbl">
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td><code>{r.from}</code></td>
                  <td style={{ width: 30 }}><Icon n="chevr" cls="sm muted" /></td>
                  <td><code>{r.to}</code></td>
                  <td className="r muted">{ago(r.createdAt)}</td>
                  <td className="r" style={{ width: 40 }}>{can('websites', 'full') && <IconBtn cls="tb" n="trash" title={`Remove redirect from ${r.from}`} onClick={async () => (await run(() => api('DELETE', `${url}/${r.id}`), 'Redirect removed')) && reload()} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {can('websites', 'full') && (
        <form
          className="row"
          style={{ padding: 16 }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => api('POST', url, { from, to }), 'Redirect added')) {
              setFrom('');
              setTo('');
              reload();
            }
          }}
        >
          <input className="in" style={{ flex: '1 1 200px' }} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="/old-address" aria-label="From" />
          <Icon n="chevr" cls="sm muted" />
          <input className="in" style={{ flex: '1 1 200px' }} value={to} onChange={(e) => setTo(e.target.value)} placeholder="/new-address or https://…" aria-label="To" />
          <Btn type="submit" disabled={!from || !to}>Add redirect</Btn>
        </form>
      )}
    </Card>
  );
}

/* ---------- design: theme library ---------- */

function DesignTab({ site, onChange }: { site: Site; onChange: () => void }) {
  const { acct, base, can } = useAccount();
  const { go } = useRoute();
  const run = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const a = acct.account.id;
  const themes = useLoad((s) => get<Theme[]>(`/accounts/${a}/sites/${site.id}/themes`, s), [a, site.id]);
  const library = useLoad((s) => get<{ id: string; name: string; version: string; description: string }[]>(`/accounts/${a}/theme-library`, s), [a]);
  const [uploadResult, setUploadResult] = useState<{ theme: Theme; issues: CheckIssue[] } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [publishIssues, setPublishIssues] = useState<CheckIssue[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const full = can('websites', 'full');
  const T = `/accounts/${a}/sites/${site.id}/themes`;
  const live = themes.data?.find((t) => t.role === 'main');
  const others = themes.data?.filter((t) => t.role !== 'main') ?? [];
  const edit = (t: Theme) => go(`${base}/websites/${site.id}/themes/${t.id}/editor`);
  const preview = async (t: Theme) => {
    const r = await run(() => api<{ url: string }>('POST', `${T}/${t.id}/preview-link`));
    if (r) {
      open(r.url, '_blank', 'noopener');
      navigator.clipboard?.writeText(r.url).catch(() => {});
      toast('Preview link copied. It works for 7 days.', 'link');
    }
  };
  const publish = async (t: Theme) => {
    if (!(await confirm({ title: `Publish ${t.name}?`, body: `${t.name} becomes the live design of ${site.name}. ${live ? `${live.name} stays in your library.` : ''}`, ok: 'Publish theme' }))) return;
    try {
      await api('POST', `${T}/${t.id}/publish`);
      toast(`${t.name} is live`, 'rocket');
      themes.reload();
      onChange();
    } catch (e) {
      const det = (e as { details?: { issues?: CheckIssue[] } }).details;
      if (det?.issues?.length) setPublishIssues(det.issues);
      else toast((e as Error).message, 'alert');
    }
  };
  const menu = (t: Theme) => [
    { label: 'Customize', icon: 'palette', onClick: () => edit(t) },
    { label: 'Preview link', icon: 'eye', onClick: () => preview(t) },
    ...(full
      ? [
          ...(t.role !== 'main' ? [{ label: 'Publish', icon: 'rocket', onClick: () => publish(t) }] : []),
          { label: 'Duplicate', icon: 'copy', onClick: async () => (await run(() => api('POST', T, { from: 'copy', themeId: t.id }), 'Theme duplicated')) && themes.reload() },
          {
            label: 'Rename',
            icon: 'edit',
            onClick: async () => {
              const name = prompt('Theme name', t.name);
              if (name && name !== t.name && (await run(() => api('PATCH', `${T}/${t.id}`, { name }), 'Renamed'))) themes.reload();
            }
          },
          { label: 'Download .zip', icon: 'download', onClick: () => run(() => download(`${T}/${t.id}/download`, `${slugify(t.name)}.zip`)) },
          ...(t.role !== 'main'
            ? [
                'sep' as const,
                {
                  label: 'Delete',
                  icon: 'trash',
                  danger: true,
                  onClick: async () => {
                    if (!(await confirm({ title: `Delete ${t.name}?`, body: 'Its customizations are deleted too. This can’t be undone.', ok: 'Delete theme', danger: true }))) return;
                    if (await run(() => api('DELETE', `${T}/${t.id}`), 'Theme deleted')) themes.reload();
                  }
                }
              ]
            : [])
        ]
      : [])
  ];
  const changes = (t: Theme) => (t.customized || t.added ? `${t.customized} customized, ${t.added} added files` : 'No code changes');
  return (
    <div className="stack">
      {themes.error && <ErrorBox error={themes.error} retry={themes.reload} />}
      {live && (
        <Card cls="th-card">
          <div className="th-live">
            <div className="th-shot">
              <iframe title={`${live.name} preview`} src={site.liveVersion != null ? site.url : 'about:blank'} loading="lazy" tabIndex={-1} sandbox="" />
            </div>
            <div className="th-info">
              <Pill tone="ok">Live theme</Pill>
              <h2 style={{ fontSize: 22 }}>{live.name}</h2>
              <div className="th-stats">
                <span>
                  Based on <b>{live.base.name} {live.base.version}</b>
                </span>
                <span>{changes(live)}</span>
                <span>Saved {ago(live.updatedAt)}</span>
              </div>
              <div className="row">
                <Btn kind="primary" icon="palette" onClick={() => edit(live)}>
                  Customize
                </Btn>
                <PopMenu items={menu(live)} align="left" trigger={({ toggle, ref }) => <button type="button" className="btn" onClick={toggle} ref={ref} aria-label="More theme actions"><Icon n="more" /></button>} />
              </div>
            </div>
          </div>
        </Card>
      )}
      <Card title="Theme library" actions={<span className="muted" style={{ fontSize: 13 }}>Try a different design without touching the live site.</span>} flush>
        {others.length ? (
          others.map((t) => (
            <div className="th-row" key={t.id}>
              <span className="ico-tile"><Icon n="palette" /></span>
              <div className="grow">
                <b>{t.name}</b>
                <span className="sub">
                  {t.base.kind === 'upload' ? 'Uploaded' : t.base.kind === 'blank' ? 'Blank theme' : `${t.base.name} ${t.base.version}`} · {changes(t)} · saved {ago(t.updatedAt)}
                </span>
              </div>
              <Btn size="sm" onClick={() => edit(t)}>Customize</Btn>
              {full && <Btn size="sm" onClick={() => publish(t)}>Publish</Btn>}
              <PopMenu items={menu(t)} align="right" trigger={({ toggle, ref }) => <button type="button" className="tb" onClick={toggle} ref={ref} aria-label={`More for ${t.name}`}><Icon n="more" cls="sm" /></button>} />
            </div>
          ))
        ) : (
          <p className="muted" style={{ padding: '4px 16px 16px' }}>No other themes yet. Add one below to work on a new design.</p>
        )}
      </Card>
      {full && (
        <Card title="Add a theme">
          <div className="ts-grid">
            {library.data?.map((l) => (
              <div className="ts-card" key={l.id}>
                <div className="ts-b">
                  <b>{l.name}</b>
                  <p>{l.description}</p>
                  <div><Btn size="sm" icon="plus" onClick={async () => (await run(() => api('POST', T, { from: 'library', id: l.id }), `${l.name} added`)) && themes.reload()}>Add {l.name}</Btn></div>
                </div>
              </div>
            ))}
            <div className="ts-card">
              <div className="ts-b">
                <b>Blank theme</b>
                <p>The minimum: a layout, a content section and the templates every site needs. For building a design from scratch in code.</p>
                <div><Btn size="sm" icon="plus" onClick={async () => (await run(() => api('POST', T, { from: 'blank' }), 'Blank theme added')) && themes.reload()}>Add blank theme</Btn></div>
              </div>
            </div>
            <div className="ts-card">
              <div className="ts-b">
                <b>Upload a theme</b>
                <p>A .zip with layout, templates, sections, snippets, assets, config and locales folders. Liquid, in the same format as Shopify themes.</p>
                <div>
                  <Btn size="sm" icon="upload" busy={uploading} onClick={() => file.current?.click()}>Upload .zip</Btn>
                  <input
                    ref={file}
                    type="file"
                    accept=".zip,application/zip"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setUploading(true);
                      const r = await run(() => api<{ theme: Theme; issues: CheckIssue[] }>('POST', `${T}/upload?name=${encodeURIComponent(f.name.replace(/\.zip$/i, ''))}`, undefined, { raw: f, type: 'application/zip' }));
                      setUploading(false);
                      if (r) {
                        setUploadResult(r);
                        themes.reload();
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}
      {uploadResult && (
        <Modal
          wide
          title={`${uploadResult.theme.name} uploaded`}
          onClose={() => setUploadResult(null)}
          foot={
            <>
              <Btn onClick={() => setUploadResult(null)}>Close</Btn>
              <Btn kind="primary" icon="code" onClick={() => edit(uploadResult.theme)}>Open in the editor</Btn>
            </>
          }
        >
          <div className="stack">
            <p>
              It’s in your library, not live. Theme check found {uploadResult.issues.filter((i) => i.severity === 'error').length} errors and {uploadResult.issues.filter((i) => i.severity === 'warning').length} warnings.
              {uploadResult.issues.some((i) => i.severity === 'error') && ' Fix the errors before publishing.'}
            </p>
            <IssueList issues={uploadResult.issues} />
          </div>
        </Modal>
      )}
      {publishIssues && <IssuesModal issues={publishIssues} onClose={() => setPublishIssues(null)} title="Fix these before publishing" />}
    </div>
  );
}

/* ---------- menus ---------- */

/**
 * The Menus card on Pages & URLs (#20; the mockup has no Menus tab, MK.sitePages in mockup/assets/pages-builder.js):
 * one row per menu with its link counts and Edit, which opens the menu editor.
 */
function MenusCard({ site }: { site: Site }) {
  const { acct, can } = useAccount();
  const a = acct.account.id;
  const menus = useLoad((s) => get<Menu[]>(`/accounts/${a}/sites/${site.id}/menus`, s), [a, site.id]);
  const links = useLoad((s) => get<{ title: string; url: string; kind: string }[]>(`/accounts/${a}/sites/${site.id}/links`, s), [a, site.id]);
  const [open, setOpen] = useState<Menu | null>(null);
  const run = useAction();
  const add = async () => {
    const title = prompt('Menu name', 'Secondary menu');
    if (!title) return;
    const m = { handle: slugify(title), title, items: [] };
    if (await run(() => api('PUT', `/accounts/${a}/sites/${site.id}/menus/${m.handle}`, m), 'Menu added')) {
      menus.reload();
      setOpen(m);
    }
  };
  const count = (m: Menu) => {
    const sub = m.items.reduce((n, i) => n + (i.items?.length ?? 0), 0);
    return m.items.length ? `${plural(m.items.length, 'link')} · ${sub} in dropdowns` : 'Empty';
  };
  return (
    <>
      <Card title="Menus" actions={can('websites', 'full') && <Btn size="sm" icon="plus" onClick={add}>Add menu</Btn>} flush>
        {menus.data ? (
          menus.data.map((m) => (
            <div key={m.handle} className="list-row">
              <Icon n="menu" />
              <span className="grow">
                <b>{m.title}</b>
                <span className="sub" style={{ display: 'block' }}>{count(m)}</span>
              </span>
              <Btn size="sm" onClick={() => setOpen(m)}>{can('websites', 'full') ? 'Edit' : 'View'}</Btn>
            </div>
          ))
        ) : (
          <Loading />
        )}
      </Card>
      {open && <MenuEditor site={site} menu={open} links={links.data ?? []} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), menus.reload())} />}
    </>
  );
}

export function MenuEditor({ site, menu, links, onClose, onSaved }: { site: Site; menu: Menu; links: { title: string; url: string; kind: string }[]; onClose: () => void; onSaved: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const confirm = useConfirm();
  type Row = { title: string; url: string; sub: boolean };
  const flat = (items: MenuItem[]): Row[] => items.flatMap((i) => [{ title: i.title, url: i.url, sub: false }, ...(i.items ?? []).map((s) => ({ title: s.title, url: s.url, sub: true }))]);
  const tree = (rows: Row[]): MenuItem[] => {
    const out: MenuItem[] = [];
    for (const r of rows) {
      if (r.sub && out.length) (out[out.length - 1].items ??= []).push({ title: r.title, url: r.url });
      else out.push({ title: r.title, url: r.url });
    }
    return out;
  };
  const [title, setTitle] = useState(menu.title);
  const [rows, setRows] = useState<Row[]>(() => flat(menu.items));
  const ro = !can('websites', 'full');
  const set = (i: number, r: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const swap = (i: number, j: number) => {
    const n = [...rows];
    [n[i], n[j]] = [n[j], n[i]];
    if (n[0]?.sub) n[0] = { ...n[0], sub: false };
    setRows(n);
  };
  const url = `/accounts/${acct.account.id}/sites/${site.id}/menus/${menu.handle}`;
  return (
    <Drawer
      wide
      title={menu.title}
      onClose={onClose}
      foot={
        !ro && (
          <>
            {!['main-menu', 'footer'].includes(menu.handle) && (
              <Btn kind="ghost danger" icon="trash" onClick={async () => (await confirm({ title: `Delete ${menu.title}?`, body: 'Sections that use it will show no links.', ok: 'Delete menu', danger: true })) && (await run(() => api('DELETE', url), 'Menu deleted')) && onSaved()}>
                Delete
              </Btn>
            )}
            <span className="spacer" />
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn kind="primary" onClick={async () => (await run(() => api('PUT', url, { handle: menu.handle, title, items: tree(rows.filter((r) => r.title.trim())) }), 'Menu saved')) && onSaved()}>
              Save menu
            </Btn>
          </>
        )
      }
    >
      <fieldset disabled={ro} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <Field label="Name">
          <input className="in" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Links" hint="Indent a link to put it in a dropdown under the link above it.">
          <div className="stack sm">
            <datalist id="menu-links">
              {links.map((l) => (
                <option key={l.url} value={l.url}>
                  {l.title}
                </option>
              ))}
            </datalist>
            {rows.map((r, i) => (
              <div key={i} className={`menu-r ${r.sub ? 'sub' : ''}`}>
                <Icon n={r.sub ? 'chevr' : 'link'} cls="sm" />
                <input className="in" value={r.title} placeholder="Label" onChange={(e) => set(i, { title: e.target.value })} aria-label="Label" />
                <input
                  className="in"
                  value={r.url}
                  placeholder="/page or https://"
                  list="menu-links"
                  onChange={(e) => {
                    const l = links.find((x) => x.url === e.target.value);
                    set(i, { url: e.target.value, ...(l && !r.title ? { title: l.title } : {}) });
                  }}
                  aria-label="Link"
                />
                <IconBtn cls="tb" n={r.sub ? 'chevl' : 'chevr'} title={r.sub ? 'Outdent' : 'Indent'} disabled={i === 0} onClick={() => set(i, { sub: !r.sub })} />
                <IconBtn cls="tb" n="arrowup" title="Move up" disabled={i === 0} onClick={() => swap(i, i - 1)} />
                <IconBtn cls="tb" n="trash" title="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))} />
              </div>
            ))}
            <div>
              <Btn size="sm" icon="plus" onClick={() => setRows([...rows, { title: '', url: '', sub: false }])}>Add link</Btn>
            </div>
          </div>
        </Field>
      </fieldset>
    </Drawer>
  );
}

/* ---------- domains and publishing ---------- */

/** Domains connected together (a domain and its www) share one TXT record and one setup card. */
const groupsOf = (domains: SiteDomain[]) => {
  const out: SiteDomain[][] = [];
  for (const d of domains.filter((x) => !x.managed)) {
    const g = out.find((x) => x[0].token && x[0].token === d.token);
    if (g) g.push(d);
    else out.push([d]);
  }
  return out;
};
/** The registrable domain, for naming records the way registrars want them. */
const apexOf = (host: string) => {
  const parts = host.split('.');
  return parts.slice(parts.length > 2 && /^(co|com|org|net|ne|or)\.[a-z]{2}$/.test(parts.slice(-2).join('.')) ? -3 : -2).join('.');
};
const relName = (name: string, apex: string) => (name === apex ? '@' : name.endsWith(`.${apex}`) ? name.slice(0, -apex.length - 1) : name);
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The SSL pill for the page head: the state of the custom domains still being connected, or of the live ones. */
export function sslPill(site: Site): [string, string] | null {
  const custom = site.domains.filter((d) => !d.managed);
  if (!custom.length) return null;
  if (custom.some((d) => d.status === 'error')) return ['SSL problem', 'danger'];
  if (custom.some((d) => d.status === 'pending-dns')) return ['Waiting on DNS', 'warn'];
  if (custom.some((d) => d.status === 'issuing-certificate')) return ['Issuing certificate', 'info'];
  return ['SSL active', 'ok'];
}

function DomainsTab({ site, onChange }: { site: Site; onChange: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const confirm = useConfirm();
  const [connecting, setConnecting] = useState(false);
  const [sec, setSec] = useState(site.security ?? { forceHttps: true, hsts: true });
  const edit = can('websites', 'full');
  const S = `/accounts/${acct.account.id}/sites/${site.id}`;
  const groups = groupsOf(site.domains);
  const setting = groups.filter((g) => g.some((d) => d.status !== 'active' && !d.liveAt));
  const livePrimary = site.domains.find((d) => d.primary && d.status === 'active');
  const saveSec = async (next: { forceHttps: boolean; hsts: boolean }) => {
    setSec(next);
    if (!(await run(() => api('PATCH', S, { security: next }), 'Saved · applies within a minute'))) setSec(sec);
  };
  const remove = async (d: SiteDomain) => {
    if (!(await confirm({ title: `Remove ${d.host}?`, body: `${site.name} stops answering on ${d.host} and its SSL certificate is removed. ${d.primary ? 'Visitors land on the free address instead. ' : ''}You can connect it again later.`, ok: 'Remove domain', danger: true }))) return;
    if (await run(() => api('DELETE', `${S}/domains/${encodeURIComponent(d.host)}`), `${d.host} removed`)) onChange();
  };
  const primary = async (d: SiteDomain) => {
    if (await run(() => api('POST', `${S}/domains/${encodeURIComponent(d.host)}/primary`), `${d.host} is now the primary address`)) onChange();
  };
  // As in the mockup: the primary domain, then the ones that redirect to it, then the free address.
  const rank = (d: SiteDomain) => (d.managed ? 2 : d.primary ? 0 : 1);
  const role = (d: SiteDomain) => (d.managed ? (livePrimary ? 'Free Makana address' : 'Free Makana address · where visitors land') : d.primary ? (d.status === 'active' ? 'Primary' : 'Primary once live') : 'Redirects to primary');
  const ssl = (d: SiteDomain): [string, string] =>
    d.managed || d.status === 'active'
      ? [d.certExpiresAt ? `Active · renews ${fmtDay(new Date(Date.parse(d.certExpiresAt) - 30 * 864e5).toISOString())}` : 'Active', 'ok']
      : d.status === 'issuing-certificate'
        ? ['Issuing', 'info']
        : d.status === 'error'
          ? [d.liveAt ? 'Active · problem' : 'Failed', 'danger']
          : ['Waiting on DNS', 'warn'];
  const dns = (d: SiteDomain): [string, string] => {
    if (d.managed) return ['Managed', 'ok'];
    if (d.status === 'error' && d.liveAt) return ['Not pointing to Makana', 'danger'];
    if (d.verifiedAt && (d.status === 'active' || d.status === 'issuing-certificate')) return ['Verified', 'ok'];
    const recs = (d.records ?? []).filter((r) => r.required);
    const found = recs.filter((r) => r.found).length;
    return [!d.checkedAt ? 'Not checked yet' : found ? `${found} of ${recs.length} found` : 'Not found', 'warn'];
  };

  return (
    <>
      <div className="grid g-main">
        <div className="stack">
          {setting.map((g) => (
            <DomainSetup key={g[0].host} site={site} group={g} onChange={onChange} />
          ))}
          <section className="card">
            <div className="card-h">
              <h2>Domains</h2>
              {edit && <Btn size="sm" icon="plus" onClick={() => setConnecting(true)}>Connect a domain</Btn>}
            </div>
            <div className="card-b flush">
              <div className="tw">
                <table className="tbl stk">
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>Role</th>
                      <th>SSL</th>
                      <th>DNS</th>
                      {edit && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {[...site.domains].sort((x, y) => rank(x) - rank(y)).map((d) => {
                      const [sl, st] = ssl(d);
                      const [dl, dt] = dns(d);
                      return (
                        <tr key={d.host}>
                          <td className="lead">
                            <b>{d.host}</b>
                            {d.problem && d.status === 'error' && <span className="sub" style={{ color: 'var(--danger)' }}>{d.problem}</span>}
                          </td>
                          <td data-l="Role">{role(d)}</td>
                          <td data-l="SSL"><Pill tone={st}>{sl}</Pill></td>
                          <td data-l="DNS"><Pill tone={dt}>{dl}</Pill></td>
                          {edit && (
                            <td className="r">
                              {!d.managed || !d.primary ? (
                                <PopMenu
                                  align="right"
                                  items={[
                                    ...(!d.primary && (d.managed || d.status === 'active') ? [{ label: 'Make primary', icon: 'star', onClick: () => primary(d) }] : []),
                                    ...(!d.managed ? [{ label: 'Remove', icon: 'trash', danger: true, onClick: () => remove(d) }] : [])
                                  ]}
                                  trigger={({ toggle, ref }) => (
                                    <button type="button" className="icon-btn" onClick={toggle} ref={ref} aria-label={`More for ${d.host}`}>
                                      <Icon n="more" />
                                    </button>
                                  )}
                                />
                              ) : null}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
        <div className="stack">
          <Card title="Security">
            <ToggleRow title="Force HTTPS" sub="Redirect every http:// request" on={sec.forceHttps} disabled={!edit} onChange={(v) => saveSec({ forceHttps: v, hsts: v && sec.hsts })} />
            <ToggleRow title="HSTS" sub={sec.forceHttps ? 'Tell browsers to always use HTTPS' : 'Needs Force HTTPS'} on={sec.forceHttps && sec.hsts} disabled={!edit || !sec.forceHttps} onChange={(v) => saveSec({ ...sec, hsts: v })} />
          </Card>
          {setting.length > 0 && (
            <>
              <Card title={<>Easier option <Pill tone="mute">Planned</Pill></>}>
                <p style={{ fontSize: 13.5 }}>Pointing the domain’s nameservers to Makana, so we create every record for you, is planned. For now, add the records at your registrar.</p>
              </Card>
              <Callout>
                <b>Why the A record?</b> Your domain points at Makana’s global load balancer. We add the domain to our certificate map, so the SSL certificate is issued and renewed without anything else from you.
              </Callout>
            </>
          )}
        </div>
      </div>
      {connecting && <ConnectDomain site={site} onClose={() => setConnecting(false)} onDone={() => (setConnecting(false), onChange())} />}
    </>
  );
}

function DomainSetup({ site, group, onChange }: { site: Site; group: SiteDomain[]; onChange: () => void }) {
  const { acct, can } = useAccount();
  const toast = useToast();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const main = group.find((d) => d.primary) ?? group[0];
  const apex = apexOf(main.host);
  const S = `/accounts/${acct.account.id}/sites/${site.id}`;
  // One row per record; a TXT shared by the domain and its www shows once.
  const rows = [...new Map(group.flatMap((d) => d.records ?? []).map((r) => [`${r.type} ${r.name}`, r])).values()];
  const required = rows.filter((r) => r.required);
  const recordsDone = required.length > 0 && required.every((r) => r.found) && rows.every((r) => !r.other.length);
  const verified = group.every((d) => d.verifiedAt);
  const issuing = group.some((d) => d.status === 'issuing-certificate');
  const failed = group.find((d) => d.status === 'error');
  const live = group.every((d) => d.status === 'active');
  const certDone = live;
  const checked = group.map((d) => d.checkedAt).filter(Boolean).sort().at(-1);
  const check = async () => {
    setBusy(true);
    const s = await run(() => api<Site>('POST', `${S}/domains/${encodeURIComponent(main.host)}/check`));
    setBusy(false);
    if (!s) return;
    const g = s.domains.filter((d) => group.some((x) => x.host === d.host));
    const all = g.every((d) => (d.records ?? []).filter((r) => r.required).every((r) => r.found));
    toast(g.every((d) => d.status === 'active') ? `${main.host} is live` : all ? 'All records found · domain verified' : 'Some records aren’t there yet', all ? 'check' : 'info');
    onChange();
  };
  const steps: [string, ReactNode, 'done' | 'doing' | 'fail' | ''][] = [
    ['Add the domain', group.map((d) => d.host).join(' and '), 'done'],
    ['Add these records at your registrar', 'We look for them every few minutes. Most registrars update within an hour.', recordsDone ? 'done' : 'doing'],
    ['Verify ownership', 'Automatic once the TXT record is found', verified ? 'done' : ''],
    [
      'Issue SSL certificate',
      failed ? <span style={{ color: 'var(--danger)' }}>{failed.problem ?? 'Google couldn’t issue the certificate'}. Fix it, then Check again.</span> : issuing ? 'Issuing certificate · usually 10 to 30 minutes' : 'Google-managed certificate, renews automatically',
      failed ? 'fail' : certDone ? 'done' : issuing ? 'doing' : ''
    ],
    ['Live', 'Site served from Makana’s CDN on your domain', live ? 'done' : '']
  ];
  const problem = group.find((d) => d.problem && d.status === 'pending-dns')?.problem;
  return (
    <section className="card">
      <div className="card-h">
        <h2>Connect {main.host}</h2>
        <span className="muted" style={{ fontSize: 12.5 }}>{checked ? `Checked ${ago(checked)}` : 'Not checked yet'}</span>
      </div>
      <div className="card-b">
        <div className="steps">
          {steps.map(([a, b, st], i) => (
            <div key={i} className={`step ${st}`}>
              <span className="b">{st === 'done' ? <Icon n="check" cls="sm" /> : st === 'fail' ? <Icon n="x" cls="sm" /> : i + 1}</span>
              <span className="x">
                <b>{a}</b>
                <span>{b}</span>
                {i === 1 && (
                  <>
                    <div className="tw" style={{ marginTop: 10, border: '1px solid var(--line)', borderRadius: 10 }}>
                      <table className="dns">
                        <thead>
                          <tr>
                            <th>Type</th>
                            <th>Name</th>
                            <th>Value</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => (
                            <tr key={`${r.type} ${r.name}`}>
                              <td>{r.type}</td>
                              <td>{relName(r.name, apex)}</td>
                              <td>
                                {r.value ? (
                                  <span className="copy-box">
                                    {r.value}{' '}
                                    <button className="btn ghost sm" type="button" style={{ height: 24, padding: '0 6px' }} aria-label={`Copy ${r.value}`} onClick={() => copyText(r.value, toast)}>
                                      <Icon n="copy" cls="sm" />
                                    </button>
                                  </span>
                                ) : (
                                  <span className="muted" style={{ fontFamily: 'var(--font)' }}>Being prepared · check again in a minute</span>
                                )}
                                {r.other.length > 0 && <span className="sub" style={{ display: 'block', fontFamily: 'var(--font)', color: 'var(--danger)', fontSize: 12 }}>Remove: {r.other.join(', ')}</span>}
                              </td>
                              <td style={{ fontFamily: 'var(--font)' }}>
                                <Pill tone={r.found && !r.other.length ? 'ok' : r.other.length ? 'danger' : r.required ? 'warn' : 'mute'}>{r.found && !r.other.length ? 'Found' : r.other.length ? 'Points elsewhere' : r.required ? 'Not found' : 'Recommended'}</Pill>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {problem && <p style={{ marginTop: 8, fontSize: 12.5, color: 'var(--danger)' }}>{problem}</p>}
                    {can('websites', 'full') && (
                      <div className="row" style={{ marginTop: 10 }}>
                        <Btn size="sm" icon="refresh" busy={busy} onClick={check}>{busy ? 'Checking…' : 'Check again'}</Btn>
                        <Btn size="sm" kind="ghost" icon="mail" onClick={() => setEmailing(true)}>Email these to my web person</Btn>
                      </div>
                    )}
                  </>
                )}
                {i === 3 && failed && can('websites', 'full') && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <Btn size="sm" icon="refresh" busy={busy} onClick={check}>Check again</Btn>
                  </div>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
      {emailing && <EmailRecords site={site} host={main.host} onClose={() => setEmailing(false)} />}
    </section>
  );
}

function ConnectDomain({ site, onClose, onDone }: { site: Site; onClose: () => void; onDone: () => void }) {
  const { acct } = useAccount();
  const run = useAction();
  const [host, setHost] = useState('');
  const [www, setWww] = useState(true);
  const [busy, setBusy] = useState(false);
  const clean = host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const sub = clean.split('.').length > 2 && apexOf(clean) !== clean;
  const go = async () => {
    setBusy(true);
    const s = await run(() => api<Site>('POST', `/accounts/${acct.account.id}/sites/${site.id}/domains`, { host: clean, www: www && !sub }), 'Domain added · now add the records');
    setBusy(false);
    if (s) onDone();
  };
  return (
    <Modal
      title="Connect a domain"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!clean.includes('.')} onClick={go}>Continue</Btn>
        </>
      }
    >
      <Field label="Domain you own" hint="Don’t have one yet? You can buy one from any registrar and come back.">
        <input className="in" value={host} placeholder="example.com" autoFocus onChange={(e) => setHost(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && clean.includes('.') && go()} />
      </Field>
      {!sub && <ToggleRow title="Also connect www" sub={`www.${clean || 'example.com'} redirects to ${clean || 'example.com'}`} on={www} onChange={setWww} />}
    </Modal>
  );
}

function EmailRecords({ site, host, onClose }: { site: Site; host: string; onClose: () => void }) {
  const { acct } = useAccount();
  const run = useAction();
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Email the records"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="mail"
            busy={busy}
            disabled={!/^\S+@\S+\.\S+$/.test(to.trim())}
            onClick={async () => {
              setBusy(true);
              const ok = await run(() => api('POST', `/accounts/${acct.account.id}/sites/${site.id}/domains/${encodeURIComponent(host)}/email`, { to: to.trim(), note }), `Records sent to ${to.trim()}`);
              setBusy(false);
              if (ok) onClose();
            }}
          >
            Send
          </Btn>
        </>
      }
    >
      <div className="stack">
        <Field label="Their email" hint="They get every record above, with where to add them. Replies come to you.">
          <input className="in" type="email" value={to} placeholder="webperson@example.com" onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <textarea className="in" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- overview ---------- */

/** The same formats as GA4_ID and META_PIXEL_ID in packages/core/src/schemas.ts (the dashboard can't import core's values). */
const GA4_RE = /^G-[A-Z0-9]{6,12}$/;
const PIXEL_RE = /^\d{10,20}$/;

/**
 * The site's Overview tab (overview() in mockup/assets/pages-sites.js, #18): KPIs, visits per day and top pages from
 * the site's beacons (GET /sites/:s/traffic, services/api/src/visits.ts), the Health card from real checks, and the
 * Analytics card (#17). Page speed and the CDN's cache share aren't measured yet, so they say planned. A site that
 * isn't live gets the mockup's callout instead of the numbers.
 */
function OverviewTab({ site, status, onChange, onTab }: { site: Site; status: SiteStatus | undefined; onChange: () => void; onTab: (t: SiteTab) => void }) {
  const { acct } = useAccount();
  const live = site.liveVersion != null;
  const traffic = useLoad((s) => (live ? get<SiteTraffic>(`/accounts/${acct.account.id}/sites/${site.id}/traffic?days=30`, s) : Promise.resolve(null)), [acct.account.id, site.id, live]);
  const free = site.domains.find((d) => d.managed)?.host ?? liveHost(site);
  const health = <HealthCard site={site} status={status} />;
  const analytics = <AnalyticsCard site={site} onChange={onChange} />;
  if (!live) {
    const domainsLink = (
      <button type="button" className="a-link" style={{ font: 'inherit', fontWeight: 700 }} onClick={() => onTab('domains')}>
        Domains & SSL
      </button>
    );
    return (
      <div className="stack">
        <Callout tone="warn" icon="alert">
          {connecting(site) ? (
            <>This site isn’t live yet. Finish connecting the domain in {domainsLink}; once you publish, it’s also at {free}.</>
          ) : (
            <>This site isn’t live yet. Publish it to put it live at {liveHost(site)}. To use your own domain, connect it in {domainsLink}.</>
          )}
        </Callout>
        <div className="grid g-main">
          <div className="stack">{health}</div>
          <div className="stack">{analytics}</div>
        </div>
      </div>
    );
  }
  const t = traffic.data;
  const change = (now: number, before: number) => (before ? (now - before) / before : null);
  const visitsChange = t ? change(t.visits, t.prev.visits) : null;
  const revenueChange = t && t.revenue != null && t.prev.revenue != null ? change(t.revenue, t.prev.revenue) : null;
  const ratePts = t && t.prev.visits ? (t.rate - t.prev.rate) * 100 : null;
  const series = (t?.series ?? []).map((d, i, all) => ({ label: fmtDay(`${d.day}T12:00:00`), short: String(Number(d.day.slice(8))), v: d.visits, partial: i === all.length - 1 }));
  return (
    <div className="grid g-main">
      <div className="stack">
        {traffic.error && <ErrorBox error={traffic.error} retry={traffic.reload} />}
        <div className="kpis">
          <Kpi l="Visits, 30 d" v={t ? num(t.visits) : '…'} d={visitsChange != null ? signedPct(visitsChange) : undefined} up={(visitsChange ?? 0) >= 0} />
          <Kpi l="Booking rate" v={t ? pct(t.rate) : '…'} d={ratePts != null ? `${ratePts >= 0 ? '+' : '−'}${Math.abs(ratePts).toFixed(1)} pts` : undefined} up={(ratePts ?? 0) >= 0} />
          {(!t || t.revenue != null) && <Kpi l="Revenue from site" v={t ? usd(t.revenue ?? 0) : '…'} d={revenueChange != null ? signedPct(revenueChange) : undefined} up={(revenueChange ?? 0) >= 0} />}
          <div className="kpi">
            <span className="l">Largest paint</span>
            <span className="v muted">Planned</span>
            <span className="d muted" style={{ fontWeight: 500 }}>Page speed isn’t measured yet</span>
          </div>
        </div>
        <section className="card">
          <div className="card-h">
            <h2>Visits per day</h2>
          </div>
          <div className="card-b">{t ? <Columns data={series} label="Visits per day" money={false} height={200} /> : <Loading />}</div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Top pages</h2>
          </div>
          <div className="card-b flush">
            {t ? (
              <Table<SiteTraffic['pages'][number]>
                id="site-top-pages"
                rows={t.pages}
                limit={5}
                stack={false}
                cols={[
                  { l: 'Page', k: 'path', f: (r) => <code>{r.path}</code> },
                  { l: 'Visits', k: 'visits', r: true, f: (r) => num(r.visits) },
                  { l: 'Booked', k: 'rate', r: true, f: (r) => pct(r.rate) }
                ]}
                empty={<Empty icon="activity" title="No visits in the last 30 days">Visits show here once people open the published site.</Empty>}
              />
            ) : (
              <Loading />
            )}
          </div>
        </section>
      </div>
      <div className="stack">
        {health}
        {analytics}
      </div>
    </div>
  );
}

type Check = [icon: string, tone: string, title: string, detail: ReactNode];

/**
 * The mockup's Health card, from real checks: SSL and DNS from the site's domains (services/api/src/domains.ts),
 * the booking widget by timing the public availability API the calendar uses (routes/book.ts), and search indexing
 * from the live build's sitemap.xml. The CDN's cache share isn't measured, so that row says planned.
 */
function HealthCard({ site, status }: { site: Site; status: SiteStatus | undefined }) {
  const { acct } = useAccount();
  const live = site.liveVersion != null;
  const [widget, setWidget] = useState<{ ms: number } | { error: string } | null>(null);
  const tour = status?.tour ?? null;
  useEffect(() => {
    if (!tour) return;
    const ctl = new AbortController();
    const t0 = performance.now();
    fetch(`${API_URL}/v1/book/${acct.account.id}/tours/${encodeURIComponent(tour)}/sessions?site=${site.id}&days=7`, { signal: ctl.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `It answered ${r.status}`);
        setWidget({ ms: Math.round(performance.now() - t0) });
      })
      .catch((e: Error) => !ctl.signal.aborted && setWidget({ error: e.message }));
    return () => ctl.abort();
  }, [acct.account.id, site.id, tour]);

  const custom = site.domains.filter((d) => !d.managed);
  const live2 = custom.filter((d) => d.status === 'active');
  const broken = custom.find((d) => d.status === 'error');
  const waiting = custom.find((d) => d.status === 'pending-dns');
  const issuing = custom.find((d) => d.status === 'issuing-certificate');
  const ssl: Check = !custom.length
    ? ['okc', 'up', 'SSL certificate', `Makana’s certificate covers ${liveHost(site)} · renews automatically`]
    : broken
      ? ['xc', 'down', 'SSL certificate', `${broken.host}: ${broken.problem || 'the certificate couldn’t be issued'}`]
      : waiting
        ? ['clock', 'warn', 'SSL certificate', `Issued once ${waiting.host} points to Makana`]
        : issuing
          ? ['clock', 'warn', 'SSL certificate', `Google is issuing the certificate for ${issuing.host}, usually within 30 minutes`]
          : ['okc', 'up', 'SSL certificate', 'Google-managed · renews automatically'];
  const needed = custom.flatMap((d) => (d.records ?? []).filter((r) => r.required));
  const pointing = live2.flatMap((d) => (d.records ?? []).filter((r) => r.required && r.purpose === 'point'));
  const types = [...new Set(pointing.map((r) => r.type))];
  const dns: Check = !custom.length
    ? ['okc', 'up', 'DNS', 'Free address · managed by Makana']
    : broken?.liveAt
      ? ['xc', 'down', 'DNS', `${broken.host} no longer points to Makana`]
      : waiting
        ? ['clock', 'warn', 'DNS', `${needed.filter((r) => r.found).length} of ${needed.length} records found · checked every few minutes`]
        : ['okc', 'up', 'DNS', types.length ? `${types.length > 1 ? `${types.slice(0, -1).join(', ')} and ${types.at(-1)}` : types[0]} ${pointing.length === 1 ? 'record points' : 'records point'} to Makana` : 'Records point to Makana'];
  const cdn: Check = ['info', 'muted', 'CDN', 'Cloud CDN · cache hit rate planned'];
  const booking: Check = !status
    ? ['clock', 'muted', 'Booking widget', 'Checking…']
    : !status.tours
      ? ['alert', 'warn', 'Booking widget', 'This site sells no active tours, so the calendar has nothing to show']
      : !widget
        ? ['clock', 'muted', 'Booking widget', 'Checking…']
        : 'ms' in widget
          ? ['okc', 'up', 'Booking widget', `Availability API responding in ${widget.ms} ms`]
          : ['xc', 'down', 'Booking widget', `Availability API didn’t answer: ${widget.error}`];
  const search: Check = !live || status?.sitemap == null
    ? ['info', 'muted', 'Search indexing', live ? 'Checking…' : 'A sitemap is made when the site is published']
    : ['okc', 'up', 'Search indexing', `Sitemap lists ${plural(status.sitemap, 'page')} · linked from robots.txt`];
  return (
    <Card title="Health">
      {[ssl, dns, cdn, booking, search].map(([ic, tone, a, b]) => (
        <div className="check" key={a}>
          <Icon n={ic} cls={tone} />
          <span>
            <b style={{ fontWeight: 600 }}>{a}</b>
            <span className="muted" style={{ display: 'block', fontSize: 12.5 }}>
              {b}
            </span>
          </span>
        </div>
      ))}
    </Card>
  );
}

/**
 * Google Analytics 4 and Meta pixel IDs for the site (#17). The tags are added to every page when the site is next
 * published (buildSite in packages/themes/src/build.ts), and the Makana checkout sends a purchase event with the order's
 * value to both (trackPurchase in services/api/src/embed/v1.js).
 */
function AnalyticsCard({ site, onChange }: { site: Site; onChange: () => void }) {
  const { acct, can } = useAccount();
  const toast = useToast();
  const edit = can('websites', 'full');
  const saved = { ga4: site.analytics?.ga4 ?? '', metaPixel: site.analytics?.metaPixel ?? '' };
  const [ga4, setGa4] = useState(saved.ga4);
  const [pixel, setPixel] = useState(saved.metaPixel);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ ga4?: string; metaPixel?: string }>({});
  const next = { ga4: ga4.trim().toUpperCase(), metaPixel: pixel.trim() };
  const dirty = next.ga4 !== saved.ga4 || next.metaPixel !== saved.metaPixel;
  const save = async () => {
    const bad = {
      ga4: next.ga4 && !GA4_RE.test(next.ga4) ? 'Measurement IDs look like G-8K2XQ7R1PD. Find yours in Google Analytics under Admin → Data streams.' : undefined,
      metaPixel: next.metaPixel && !PIXEL_RE.test(next.metaPixel) ? 'A pixel ID is only digits, usually 15 or 16. Find yours in Meta Events Manager under Data sources.' : undefined
    };
    setErr(bad);
    if (bad.ga4 || bad.metaPixel) return;
    setBusy(true);
    try {
      await api('PATCH', `/accounts/${acct.account.id}/sites/${site.id}`, { analytics: next });
      setGa4(next.ga4);
      toast(site.liveVersion != null ? 'Saved · publish the site to update its pages' : 'Saved · the tags go live when you publish');
      onChange();
    } catch (e) {
      toast((e as Error).message.replace(/analytics\.\w+: /g, ''), 'alert');
    } finally {
      setBusy(false);
    }
  };
  const errStyle = { color: 'var(--danger)' };
  const bad = { borderColor: 'var(--danger)' };
  return (
    <Card title="Analytics" foot={edit && dirty ? <div className="row" style={{ justifyContent: 'flex-end' }}><Btn onClick={() => (setGa4(saved.ga4), setPixel(saved.metaPixel), setErr({}))}>Cancel</Btn><Btn kind="primary" busy={busy} onClick={save}>Save</Btn></div> : undefined}>
      <Field label="Google Analytics 4" hint={err.ga4 && <span style={errStyle}>{err.ga4}</span>}>
        <input className="in" style={err.ga4 ? bad : undefined} aria-invalid={!!err.ga4} value={ga4} disabled={!edit} placeholder="Not connected" spellCheck={false} onChange={(e) => (setGa4(e.target.value), setErr({ ...err, ga4: undefined }))} onKeyDown={(e) => e.key === 'Enter' && dirty && save()} aria-label="Google Analytics 4 measurement ID" />
      </Field>
      <div style={{ height: 10 }} />
      <Field label="Meta pixel" hint={err.metaPixel && <span style={errStyle}>{err.metaPixel}</span>}>
        <input className="in" style={err.metaPixel ? bad : undefined} aria-invalid={!!err.metaPixel} value={pixel} disabled={!edit} placeholder="Not connected" inputMode="numeric" spellCheck={false} onChange={(e) => (setPixel(e.target.value), setErr({ ...err, metaPixel: undefined }))} onKeyDown={(e) => e.key === 'Enter' && dirty && save()} aria-label="Meta pixel ID" />
      </Field>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
        Purchase events fire with order value from the Makana checkout.
        {(saved.ga4 || saved.metaPixel) && site.liveVersion == null ? ' The tags go live when you publish the site.' : ''}
      </p>
    </Card>
  );
}

/* ---------- embeds ---------- */

/**
 * The site's Embeds tab (embeds() in mockup/assets/pages-sites.js, #19): the components script for any website, the
 * components with copyable snippets, a live preview of the booking calendar, and the allowed sites
 * (GET /sites/:s/embeds and /sites/:s/embeds/allowed in services/api/src/routes/sites.ts). Allowed sites belong to
 * the account, so every site's tab shows the same list; the API refuses the components anywhere else (embedAccess in
 * routes/book.ts) and they hide themselves (services/api/src/embed/v1.js). The tour grid and the cart aren't built
 * yet, so they're labelled Planned and have no Copy button.
 */
function EmbedsTab({ site }: { site: Site }) {
  const { acct, can } = useAccount();
  const toast = useToast();
  const run = useAction();
  const confirm = useConfirm();
  const edit = can('websites', 'full');
  const url = `/accounts/${acct.account.id}/sites/${site.id}/embeds`;
  const data = useLoad((sig) => get<SiteEmbeds>(url, sig), [url]);
  const [view, setView] = useState<SiteEmbeds | null>(null);
  const [adding, setAdding] = useState(false);
  const e = view ?? data.data;
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  if (!e) return <Loading />;
  const [first, second] = [e.tours[0]?.slug ?? 'your-tour', (e.tours[1] ?? e.tours[0])?.slug ?? 'your-tour'];
  const script = `<script src="${e.script}" data-account="${e.account}" async></script>`;
  const items: { name: string; desc: string; code: string; html: ReactNode; planned?: boolean }[] = [
    {
      name: 'Booking calendar',
      desc: 'Live availability and prices for one tour',
      code: `<makana-calendar tour="${first}"></makana-calendar>`,
      html: <>&lt;<span className="k">makana-calendar</span> tour=<span className="s">"{first}"</span>&gt;&lt;/<span className="k">makana-calendar</span>&gt;</>
    },
    {
      name: 'Book button',
      desc: 'Opens the booking flow in an overlay',
      code: `<makana-book tour="${second}">Book now</makana-book>`,
      html: <>&lt;<span className="k">makana-book</span> tour=<span className="s">"{second}"</span>&gt;Book now&lt;/<span className="k">makana-book</span>&gt;</>
    },
    {
      name: 'Tour grid',
      desc: 'Cards for a category or hand-picked tours',
      code: '',
      html: <>&lt;<span className="k">makana-tours</span> category=<span className="s">"snorkel-tours"</span> limit=<span className="s">"6"</span>&gt;&lt;/<span className="k">makana-tours</span>&gt;</>,
      planned: true
    },
    { name: 'Cart', desc: 'Mini cart that follows the guest across pages', code: '', html: <>&lt;<span className="k">makana-cart</span>&gt;&lt;/<span className="k">makana-cart</span>&gt;</>, planned: true }
  ];
  const remove = async (domain: string) => {
    const ok = await confirm({ title: `Stop allowing ${domain}?`, body: <p>Booking components on that site stop loading right away. Existing bookings aren’t affected.</p>, ok: 'Remove', danger: true });
    if (!ok) return;
    const next = await run(() => api<SiteEmbeds>('DELETE', `${url}/allowed/${encodeURIComponent(domain)}`), `${domain} removed`);
    if (next) setView(next);
  };
  return (
    <div className="grid g-main">
      <div className="stack">
        <Card title="1. Add the script once">
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 10 }}>
            Works on any site: WordPress, Squarespace, a hotel’s site or plain HTML. Your Makana-hosted sites include it already.
          </p>
          <div className="code">
            <button className="copy" type="button" onClick={() => copyText(script, toast)}>
              Copy
            </button>
            &lt;<span className="k">script</span> src=<span className="s">"{e.script}"</span> data-account=<span className="s">"{e.account}"</span> async&gt;&lt;/<span className="k">script</span>&gt;
          </div>
        </Card>
        <section className="card">
          <div className="card-h">
            <h2>2. Place components</h2>
          </div>
          <div className="card-b stack">
            {items.map((x) => (
              <div key={x.name}>
                <b style={{ fontWeight: 600 }}>{x.name}</b> {x.planned && <Pill tone="mute">Planned</Pill>}
                <p className="muted" style={{ fontSize: 13, margin: '2px 0 8px' }}>
                  {x.desc}
                  {x.planned ? '. Not available yet.' : ''}
                </p>
                <div className="code" style={x.planned ? { opacity: 0.55 } : undefined}>
                  {!x.planned && (
                    <button className="copy" type="button" onClick={() => copyText(x.code, toast)}>
                      Copy
                    </button>
                  )}
                  {x.html}
                </div>
              </div>
            ))}
            {!e.tours.length && <p className="muted" style={{ fontSize: 13 }}>This site sells no active tours yet. Put a tour’s slug in tour="…" once it does.</p>}
          </div>
        </section>
      </div>
      <div className="stack">
        <Card title="Preview: booking calendar">
          {e.tours[0] ? (
            <CalendarPreview embeds={e} site={site} tour={e.tours[0].slug} />
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>The preview shows here once the site sells an active tour.</p>
          )}
        </Card>
        <Card title="Allowed sites">
          <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
            Components only load on these domains.
          </p>
          {e.hosted.map((h) => (
            <div className="row" key={h.site} style={{ padding: '6px 0', flexWrap: 'nowrap' }}>
              <code style={{ flex: 1 }}>{h.host}</code>
              <span className="muted" style={{ fontSize: 12.5 }}>Makana site</span>
            </div>
          ))}
          {e.allowed.map((x) => (
            <div className="row" key={x.domain} style={{ padding: '6px 0', flexWrap: 'nowrap' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <code>{x.domain}</code>
                {x.partnerId && (
                  <span className="muted" style={{ display: 'block', fontSize: 12.5 }}>
                    Credited to {x.partner || 'a partner that was removed'}
                  </span>
                )}
              </span>
              {edit && <Btn size="sm" kind="ghost" icon="x" title={`Remove ${x.domain}`} onClick={() => remove(x.domain)} />}
            </div>
          ))}
          {edit && (
            <Btn size="sm" kind="ghost" icon="plus" onClick={() => setAdding(true)}>
              Add domain
            </Btn>
          )}
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Subdomains are included. The list is shared by all your websites.</p>
        </Card>
      </div>
      {adding && <AllowSite url={url} resellers={e.resellers} onClose={() => setAdding(false)} onDone={(next) => (setView(next), setAdding(false))} />}
    </div>
  );
}

/** Loads the components script once into the dashboard, in preview mode, so checkout stays off here. */
function loadComponents(src: string) {
  if (customElements.get('makana-calendar') || document.querySelector('script[data-makana-components]')) return;
  const tag = document.createElement('script');
  tag.src = `${src}?preview=1`;
  tag.async = true;
  tag.dataset.makanaComponents = '';
  document.head.appendChild(tag);
}

/**
 * The real <makana-calendar> for the site's first tour, in the site's theme colours: the same script and availability
 * API a guest's page uses (the dashboard's origin is always allowed). Checkout is off in preview mode.
 */
function CalendarPreview({ embeds, site, tour }: { embeds: SiteEmbeds; site: Site; tour: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    loadComponents(embeds.script);
    const cal = document.createElement('makana-calendar');
    cal.setAttribute('account', embeds.account);
    cal.setAttribute('site', site.id);
    cal.setAttribute('tour', tour);
    el.replaceChildren(cal);
    return () => el.replaceChildren();
  }, [embeds.script, embeds.account, site.id, tour]);
  const colors = { '--pb': embeds.colors.brand, '--pa': embeds.colors.accent, '--mk-accent': embeds.colors.accent, '--mk-accent-text': '#fff' } as CSSProperties;
  return <div ref={box} className="pv" style={{ boxShadow: 'none', border: '1px solid var(--line)', padding: 14, ...colors }} />;
}

/** "Allow another site" (allow-add in the mockup): a domain, and optionally the reseller partner its sales are credited to. */
function AllowSite({ url, resellers, onClose, onDone }: { url: string; resellers: SiteEmbeds['resellers']; onClose: () => void; onDone: (e: SiteEmbeds) => void }) {
  const run = useAction();
  const [domain, setDomain] = useState('');
  const [partner, setPartner] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = domain.trim().includes('.') || domain.trim().toLowerCase() === 'localhost';
  const go = async () => {
    setBusy(true);
    const next = await run(() => api<SiteEmbeds>('POST', `${url}/allowed`, { domain: domain.trim(), partnerId: partner }), 'Domain allowed · components load there now');
    setBusy(false);
    if (next) onDone(next);
  };
  return (
    <Modal
      title="Allow another site"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!ok} onClick={go}>Allow</Btn>
        </>
      }
    >
      <Field label="Domain" hint="Subdomains are included, e.g. www.">
        <input className="in" value={domain} placeholder="partner-site.com" autoFocus spellCheck={false} onChange={(ev) => setDomain(ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && ok && go()} />
      </Field>
      <Field label="Partner" hint="Sales from this site are credited to the partner">
        <select className="in" value={partner} onChange={(ev) => setPartner(ev.target.value)}>
          <option value="">None (my own site)</option>
          {resellers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
              {r.status !== 'active' ? ` (${r.status}, not credited until active)` : ''}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

/* ---------- deploys ---------- */

/** What a deploy changed, for the Changes column and the roll back dialog. */
function changesOf(d: Deploy): string {
  if (d.changes === null) return 'First publish';
  if (d.changes === undefined) return `${d.themeName} theme`;
  if (!d.changes.length) return 'Rebuilt with no changes';
  const total = d.changeCount ?? d.changes.length;
  const shown = d.changes.slice(0, 3);
  return total > shown.length ? `${shown.join(', ')} and ${total - shown.length} more` : shown.join(', ');
}
const whoOf = (d: Deploy) => (d.auto ? `Auto · ${d.auto} change` : d.byName || d.by);

/**
 * The Deploys tab (deploys() and MK.A.rollback in mockup/assets/pages-sites.js, #20): every build with its Live or
 * Failed pill, what it changed and who (or "Auto · tour change"), the build time and when, and Roll back or Roll
 * forward on the builds that are still kept (the newest 10, KEPT_VERSIONS in services/api/src/sites.ts). Rolling
 * points the site's addresses at that build's files; nothing is rebuilt. The header's toggle is "Publish catalog
 * changes automatically" (autoPublish in services/api/src/sites.ts).
 */
function DeploysTab({ site, onChange }: { site: Site; onChange: () => void }) {
  const { acct, can } = useAccount();
  const toast = useToast();
  const confirm = useConfirm();
  const url = `/accounts/${acct.account.id}/sites/${site.id}`;
  const deploys = useLoad((s) => get<Deploy[]>(`${url}/deploys`, s), [url, site.liveVersion]);
  const [poll, setPoll] = useState(0);
  const [busy, setBusy] = useState('');
  const full = can('websites', 'full');
  useEffect(() => {
    if (deploys.data?.some((d) => d.status === 'building')) {
      const t = setTimeout(() => (deploys.reload(), setPoll(poll + 1)), 2000);
      return () => clearTimeout(t);
    }
  }, [deploys.data, poll, deploys]);
  const list = deploys.data ?? [];
  const newest = list.reduce((m, d) => Math.max(m, d.version), 0);
  const live = site.liveVersion;
  // A rollback is in effect when a newer build than the live one went live before.
  const rolledBack = live != null && list.some((d) => d.status === 'superseded' && d.version > live);
  const kept = (d: Deploy) => !d.pruned && d.version > newest - 10;
  const setAuto = async (on: boolean) => {
    try {
      await api('PATCH', url, { autoPublish: on });
      toast(on ? 'Tour and category edits publish automatically' : 'Tour and category edits wait for you to publish');
      onChange();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  const restore = async (d: Deploy) => {
    const back = live != null && d.version < live;
    const v = `v${d.version}`;
    const ok = await confirm({
      title: `${back ? 'Roll back' : 'Roll forward'} to ${v}?`,
      body: (
        <>
          <p>
            The site goes {back ? 'back' : 'forward'} to how it was at {v} (“{changesOf(d)}”). Live prices and availability still come from Makana, so they stay current.
          </p>
          <p className="notice">{back ? 'You can roll forward again from this list.' : 'You can roll back again from this list.'}</p>
        </>
      ),
      ok: back ? 'Roll back' : 'Roll forward'
    });
    if (!ok) return;
    setBusy(d.id);
    try {
      await api('POST', `${url}/deploys/${d.id}/restore`);
      toast(`${back ? 'Rolled back' : 'Rolled forward'} to ${v} · live within 5 minutes`, 'undo');
      onChange();
    } catch (e) {
      toast((e as Error).message, 'alert');
    } finally {
      setBusy('');
    }
  };
  return (
    <section className="card">
      <div className="card-h">
        <h2>Deploy history</h2>
        <ToggleRow title="Publish catalog changes automatically" on={!!site.autoPublish} onChange={setAuto} disabled={!full} style={{ padding: 0, border: 0 }} />
      </div>
      <div className="card-b flush">
        {deploys.data ? (
          list.length ? (
            <Table<Deploy>
              id="site-deploys"
              rows={list}
              cols={[
                {
                  l: 'Version',
                  s: (d) => d.version,
                  f: (d) => (
                    <>
                      <b>v{d.version}</b>
                      {d.status === 'live' && <> <Pill tone="ok">Live</Pill></>}
                      {d.status === 'failed' && <> <Pill tone="danger">Failed</Pill></>}
                      {d.status === 'building' && <> <Pill tone="info">Building</Pill></>}
                    </>
                  )
                },
                {
                  l: 'Changes',
                  s: (d) => changesOf(d),
                  f: (d) => (
                    <>
                      {changesOf(d)}
                      <span className="sub">{whoOf(d)}</span>
                      {d.error && <span className="sub" style={{ color: 'var(--danger)' }}>{d.error}</span>}
                      {d.restored && d.status === 'live' && <span className="sub">Made live again by {d.restored.by} · {ago(d.restored.at)}</span>}
                    </>
                  )
                },
                { l: 'Build', r: true, s: (d) => d.durationMs ?? 0, f: (d) => (d.durationMs != null ? buildTime(d.durationMs) : '') },
                { l: 'When', r: true, s: (d) => d.createdAt, f: (d) => ago(d.createdAt) },
                {
                  l: '',
                  r: true,
                  f: (d) =>
                    d.status !== 'superseded' || live == null || !full ? null : kept(d) ? (
                      <Btn size="sm" icon={d.version < live ? 'undo' : 'history'} busy={busy === d.id} disabled={!!busy && busy !== d.id} onClick={() => restore(d)}>
                        {d.version < live ? 'Roll back' : 'Roll forward'}
                      </Btn>
                    ) : (
                      <span className="muted" style={{ fontSize: 12.5 }} title="Only the newest 10 versions are kept">
                        Not kept
                      </span>
                    )
                }
              ]}
            />
          ) : (
            <Empty icon="rocket" title="Not published yet">Publishing builds every page and puts the site live at its address.</Empty>
          )
        ) : (
          <Loading />
        )}
      </div>
      <div className="card-f">
        <span className="muted" style={{ fontSize: 12.5 }}>
          {rolledBack && site.autoPublish && <b style={{ color: 'var(--ink)' }}>Automatic publishing is paused while an older version is live; it starts again after your next publish. </b>}
          Each deploy renders static HTML and uploads it to Cloud Storage; the CDN serves the new pages within 5 minutes. The newest 10 versions are kept for rolling back.
          {site.autoPublish ? ' Tour and category edits publish on their own a few minutes after the last change, unless other edits are waiting to be published.' : ''}
        </span>
      </div>
    </section>
  );
}

export { Link };
