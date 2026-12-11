/** Settings: eleven sections with a side nav, ported from the mockup's pages-settings. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AccountSettings, AlertPrefs, CancelPolicy, EmailTemplate, Plan, PlanBilling, Tour, Waiver } from '@makana/core';
import { ALERT_EVENTS, WEBHOOK_EVENTS } from '@makana/core/calc';
import { AREAS, ROLES, ROLE_LABELS, level, type Area } from '@makana/core/roles';
import { Crumbs } from '../App.tsx';
import { api, download, get, signOut, type ApiError, type Member, type Role } from '../api.ts';
import { CardFields, type CardHandle } from './Pos.tsx';
import { Avatar, Btn, Callout, Card, ErrorBox, Field, Icon, Loading, Modal, Pill, PopMenu, Switch, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct, useMe } from '../shared.tsx';
import { Check, Dl, Meter, Table, ToggleRow, copyText, num, rel, stampIn, usd, usd2, useBusy, useQuery } from '../kit.tsx';
import { LANGS, RichText, fmtK } from './tourKit.tsx';

type Section = 'account' | 'profile' | 'team' | 'emails' | 'payments' | 'taxes' | 'alerts' | 'policies' | 'developers' | 'billing' | 'audit';
const NAV: [Section, string, string, Area | '', 'view' | 'full'][] = [
  ['account', 'Business', 'building', 'account', 'view'],
  ['profile', 'Your profile', 'user', '', 'view'],
  ['team', 'Team & roles', 'users', 'team', 'view'],
  ['emails', 'Email & SMS', 'mail', 'account', 'view'],
  ['payments', 'Payments & payouts', 'card', 'payments', 'view'],
  ['taxes', 'Taxes & fees', 'percent', 'account', 'view'],
  ['alerts', 'Notification rules', 'bell', '', 'view'],
  ['policies', 'Policies & waivers', 'doc', 'account', 'view'],
  ['developers', 'Developers & API', 'code', 'account', 'full'],
  ['billing', 'Makana plan', 'wallet', 'payments', 'view'],
  ['audit', 'Audit log', 'history', 'account', 'full']
];

type SettingsRes = { settings: AccountSettings; nextOrder: number; orders: number };
/** The account's settings, with a save that sends whole top-level sections (the API merges one level deep). */
function useSettings() {
  const { a } = useAcct();
  const d = useLoad((s) => get<SettingsRes>(a('/settings'), s), []);
  const save = async (patch: Partial<AccountSettings>) => {
    const next = await api<AccountSettings>('PATCH', a('/settings'), patch);
    d.set((x) => ({ ...x, settings: next }));
    return next;
  };
  return { ...d, save };
}

export function Settings() {
  const { base, can } = useAcct();
  const { path, go } = useRoute();
  const want = (path.split('?')[0].match(/\/settings\/([a-z]+)/)?.[1] ?? '') as Section;
  const allowed = NAV.filter(([, , , area, lvl]) => !area || can(area, lvl));
  const sec = allowed.find((n) => n[0] === want)?.[0] ?? allowed[0][0];
  useEffect(() => {
    if (want && want !== sec) go(`${base}/settings/${sec}`, true);
  }, [want, sec, base, go]);
  const title = NAV.find((n) => n[0] === sec)![1];
  return (
    <>
      <Crumbs items={[[`${base}/settings`, 'Settings'], [null, title]]} />
      <div className="set">
        <nav className="set-nav" aria-label="Settings">
          {allowed.map(([k, l, ic]) => (
            <a
              key={k}
              href={`${base}/settings/${k}`}
              className={k === sec ? 'on' : ''}
              onClick={(e) => {
                e.preventDefault();
                go(`${base}/settings/${k}`);
              }}
            >
              <Icon n={ic} cls="sm" />
              {l}
            </a>
          ))}
        </nav>
        <div>
          {sec === 'account' && <Business />}
          {sec === 'profile' && <Profile />}
          {sec === 'team' && <Team />}
          {sec === 'emails' && <Emails />}
          {sec === 'payments' && <Payments />}
          {sec === 'taxes' && <Taxes />}
          {sec === 'alerts' && <Alerts />}
          {sec === 'policies' && <Policies />}
          {sec === 'developers' && <Developers />}
          {sec === 'billing' && <Billing />}
          {sec === 'audit' && <Audit />}
        </div>
      </div>
    </>
  );
}

const Head = ({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) => (
  <div className="ph" style={{ marginBottom: 24 }}>
    <div className="t">
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </div>
    {children && <div className="row">{children}</div>}
  </div>
);
const Sec = ({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) => (
  <div className="set-sec">
    <div>
      <h3>{title}</h3>
      {sub && <p>{sub}</p>}
    </div>
    <div className="stack">{children}</div>
  </div>
);
const Wait = ({ d }: { d: { error: string | null; reload: () => void } }) => (d.error ? <ErrorBox error={d.error} retry={d.reload} /> : <Loading />);

/* ================= Business ================= */

const DATE_FMT: [AccountSettings['dateFormat'], Intl.DateTimeFormatOptions | 'iso', string][] = [
  ['mdy', { month: 'short', day: 'numeric', year: 'numeric' }, 'en-US'],
  ['dmy', { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB'],
  ['iso', 'iso', '']
];
const LANG_SETS = [['en'], ['en', 'ja'], ['en', 'ja', 'ko'], ['en', 'ja', 'zh'], ['en', 'es']];

function Business() {
  const { a, acct, can, reloadMe, name, tz } = useAcct();
  const st = useSettings();
  const toast = useToast();
  const { busy, run } = useBusy();
  const [v, setV] = useState<null | { name: string; phone: string; kind: string; timezone: string; currency: string; legalName: string; supportEmail: string; address: string; orderPrefix: string; orderSuffix: string; dateFormat: AccountSettings['dateFormat']; languages: string[]; brandColor: string; logo: string }>(null);
  const [closing, setClosing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ro = !can('account', 'full');
  useEffect(() => {
    if (!st.data || v) return;
    const s = st.data.settings;
    const ac = acct.account;
    setV({ name: ac.name, phone: ac.phone ?? '', kind: ac.kind, timezone: ac.timezone, currency: ac.currency, legalName: s.legalName, supportEmail: s.supportEmail, address: s.address, orderPrefix: s.orderPrefix, orderSuffix: s.orderSuffix, dateFormat: s.dateFormat, languages: s.languages, brandColor: s.brandColor, logo: s.logo });
  }, [st.data, v, acct.account]);
  if (!st.data || !v) return <Wait d={st} />;
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [v.timezone];
  const last = st.data.nextOrder - 1;
  const save = () =>
    run(async () => {
      await api('PATCH', a(''), { name: v.name.trim(), phone: v.phone, kind: v.kind, timezone: v.timezone, currency: v.currency });
      await st.save({ legalName: v.legalName, supportEmail: v.supportEmail, address: v.address, orderPrefix: v.orderPrefix, orderSuffix: v.orderSuffix, dateFormat: v.dateFormat, languages: v.languages, brandColor: v.brandColor, logo: v.logo });
      reloadMe();
    }, 'Settings saved');
  const upload = async (f: File) => {
    try {
      const m = await api<{ url: string }>('POST', `${a('/media')}?filename=${encodeURIComponent(f.name)}&alt=${encodeURIComponent(`${name} logo`)}`, undefined, { raw: f, type: f.type });
      set({ logo: m.url });
      toast('Logo uploaded · save to use it');
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  const today = new Date();
  const fmtSample = (k: (typeof DATE_FMT)[number]) => (k[1] === 'iso' ? new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(today) : today.toLocaleDateString(k[2], { ...k[1], timeZone: tz }));
  const langLabel = (l: string[]) => l.map((x) => (x === 'ja' ? 'Japanese' : x === 'ko' ? 'Korean' : x === 'zh' ? 'Chinese' : x === 'es' ? 'Spanish' : x === 'en' ? 'English' : LANGS[x] ?? x)).join(', ');
  const langOpts = [...LANG_SETS.map((l) => l.join(',')), v.languages.join(',')].filter((x, i, all) => all.indexOf(x) === i);
  return (
    <>
      <Head title="Business" sub="How your business appears to guests, partners and on receipts.">
        {!ro && (
          <Btn kind="primary" busy={busy} onClick={save}>
            Save
          </Btn>
        )}
      </Head>
      <fieldset disabled={ro} className="card pad" style={{ minWidth: 0 }}>
        <Sec title="Profile" sub="Shown on receipts, emails and your websites.">
          <div className="fgrid">
            <Field label="Business name">
              <input className="in" value={v.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Legal name">
              <input className="in" value={v.legalName} onChange={(e) => set({ legalName: e.target.value })} />
            </Field>
            <Field label="Support email">
              <input className="in" type="email" value={v.supportEmail} onChange={(e) => set({ supportEmail: e.target.value })} />
            </Field>
            <Field label="Support phone">
              <input className="in" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Field>
            <Field label="Address" cls="full">
              <input className="in" value={v.address} onChange={(e) => set({ address: e.target.value })} />
            </Field>
          </div>
        </Sec>
        <Sec title="Order numbers" sub="Plain numbers that count up. Changing the format only affects new orders.">
          <div className="fgrid">
            <Field label="Prefix" hint="e.g. # or KAI-">
              <input className="in" value={v.orderPrefix} onChange={(e) => set({ orderPrefix: e.target.value })} />
            </Field>
            <Field label="Suffix">
              <input className="in" value={v.orderSuffix} placeholder="None" onChange={(e) => set({ orderSuffix: e.target.value })} />
            </Field>
            <Field label="First order number" hint="Set when the account was created">
              <input className="in" value="1001" readOnly />
            </Field>
            <Field label="Next order" hint={`${num(st.data.orders)} orders so far`}>
              <input className="in" value={String(st.data.nextOrder)} readOnly />
            </Field>
          </div>
          <p className="notice">
            Bookings inside an order are numbered with a dash: order {v.orderPrefix}
            {last}
            {v.orderSuffix} has booking {v.orderPrefix}
            {last}-1, {v.orderPrefix}
            {last}-2… Reseller vouchers and tickets use the same number, so guests, crew and partners all quote one reference.
          </p>
        </Sec>
        <Sec title="What you do" sub="Controls which features you see. You can change this later.">
          <div className="choice">
            {(
              [
                ['operator', 'Operator', 'I run my own tours'],
                ['reseller', 'Reseller', 'I sell other operators’ tours'],
                ['both', 'Both', 'I do both']
              ] as const
            ).map(([k, t, s]) => (
              <label key={k} className={`opt ${v.kind === k ? 'on' : ''}`}>
                <input type="radio" name="kind" checked={v.kind === k} onChange={() => set({ kind: k })} />
                <span>
                  <b>{t}</b>
                  <span>{s}</span>
                </span>
              </label>
            ))}
          </div>
        </Sec>
        <Sec title="Region" sub="Used for availability, reports and payouts.">
          <div className="fgrid">
            <Field label="Time zone">
              <select className="sel" value={v.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z === 'Pacific/Honolulu' ? 'Pacific/Honolulu (HST)' : z}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Currency">
              <select className="sel" value={v.currency} onChange={(e) => set({ currency: e.target.value })}>
                {[
                  ['USD', 'USD $'],
                  ['CAD', 'CAD $'],
                  ['EUR', 'EUR €'],
                  ['GBP', 'GBP £'],
                  ['AUD', 'AUD $'],
                  ['NZD', 'NZD $'],
                  ['JPY', 'JPY ¥'],
                  ['MXN', 'MXN $']
                ].map(([c, l]) => (
                  <option key={c} value={c}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date format">
              <select className="sel" value={v.dateFormat} onChange={(e) => set({ dateFormat: e.target.value as AccountSettings['dateFormat'] })}>
                {DATE_FMT.map((k) => (
                  <option key={k[0]} value={k[0]}>
                    {fmtSample(k)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Languages">
              <select className="sel" value={v.languages.join(',')} onChange={(e) => set({ languages: e.target.value.split(',') })}>
                {langOpts.map((x) => (
                  <option key={x} value={x}>
                    {langLabel(x.split(','))}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </Sec>
        <Sec title="Branding" sub="Your logo and colour on emails, receipts and checkout.">
          <div className="row">
            <span className="thumb s64">{v.logo ? <img src={v.logo} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="scene" style={{ background: v.brandColor }} />}</span>
            <Btn icon="upload" size="sm" onClick={() => fileRef.current?.click()}>
              Upload logo
            </Btn>
            <input ref={fileRef} type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <label className="swatch">
              <input type="color" value={v.brandColor} aria-label="Brand colour" onChange={(e) => set({ brandColor: e.target.value })} />
              Brand colour
            </label>
          </div>
        </Sec>
        {acct.role === 'owner' && (
          <Sec title="Close account" sub="Exports your data, then deletes it after 30 days.">
            <div>
              <Btn kind="danger" onClick={() => setClosing(true)}>
                {st.data.settings.closeRequestedAt ? 'Closure requested' : 'Request account closure'}
              </Btn>
            </div>
          </Sec>
        )}
      </fieldset>
      {closing && <CloseModal onClose={() => setClosing(false)} onDone={st.reload} />}
    </>
  );
}

function CloseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { a, name, can } = useAcct();
  const [typed, setTyped] = useState('');
  const [exp, setExp] = useState(true);
  const { busy, run } = useBusy();
  const pay = useLoad((s) => (can('payments') ? get<{ pending: number }>(a('/payouts'), s) : Promise.resolve(null)), []);
  const sites = useLoad((s) => (can('websites') ? get<{ id: string; domains: { managed: boolean }[] }[]>(a('/sites'), s) : Promise.resolve([])), []);
  const custom = (sites.data ?? []).reduce((n, x) => n + x.domains.filter((d) => !d.managed).length, 0);
  const go = () =>
    run(async () => {
      await api('POST', a('/close-request'), { confirm: typed, export: exp });
      onDone();
      onClose();
    }, 'Closure request sent · Makana support will call you to confirm');
  return (
    <Modal
      title={`Close ${name}?`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Keep my account</Btn>
          <Btn kind="primary" cls="danger-solid" busy={busy} disabled={typed.trim() !== name} onClick={go}>
            Request closure
          </Btn>
        </>
      }
    >
      <Callout tone="danger" icon="alert">
        <b>This can’t be undone after 30 days.</b> Your websites go offline, upcoming bookings must be refunded or moved, and resellers lose access.
      </Callout>
      <div className="stack sm">
        {(
          [
            ['Upcoming bookings', 'Refund or hand off before closing'],
            ...(pay.data ? [[`Stripe balance of ${usd2(pay.data.pending)}`, 'Paid out on the normal schedule']] : []),
            ...(sites.data ? [[`${sites.data.length} website${sites.data.length === 1 ? '' : 's'}${custom ? ` and ${custom} custom domain${custom === 1 ? '' : 's'}` : ''}`, 'Taken offline on the closing date']] : [])
          ] as [string, string][]
        ).map(([t, s]) => (
          <div className="list-row" key={t}>
            <span className="ico-tile t-warn">
              <Icon n="alert" />
            </span>
            <span className="grow">
              <b>{t}</b>
              <span className="sub" style={{ display: 'block' }}>
                {s}
              </span>
            </span>
          </div>
        ))}
      </div>
      <Check label="Email me a full export first (orders, customers, bookings, CSV + JSON)" on={exp} onChange={setExp} />
      <Field label="Type the business name to confirm">
        <input className="in" value={typed} placeholder={name} onChange={(e) => setTyped(e.target.value)} />
      </Field>
    </Modal>
  );
}

/* ================= Profile ================= */

const device = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'This computer';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return { name: `${os} · ${br}`, mobile: /iPhone|Android/.test(ua) };
};

function Profile() {
  const { a } = useAcct();
  const { me, reload } = useMe();
  const toast = useToast();
  const { busy, run } = useBusy();
  const u = me.user as typeof me.user & { phone?: string; lastSignInAt?: string | null };
  const [v, setV] = useState({ name: u.name, phone: u.phone ?? '' });
  const [emailDlg, setEmailDlg] = useState(false);
  const dv = device();
  return (
    <>
      <Head title="Your profile" sub="Your own details and how you sign in.">
        <Btn kind="primary" busy={busy} disabled={!v.name.trim()} onClick={() => run(async () => (await api('PATCH', '/me', { name: v.name.trim(), phone: v.phone.trim() }), reload()), 'Profile saved')}>
          Save
        </Btn>
      </Head>
      <div className="card pad">
        <Sec title="Details">
          <div className="row">
            <Avatar name={v.name || u.email} cls="lg" />
            <Btn size="sm" onClick={() => toast('Profile photos are planned. Your initials show for now.', 'info')}>
              Change photo
            </Btn>
          </div>
          <div className="fgrid">
            <Field label="Name">
              <input className="in" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
            <Field label="Mobile" hint="For text alerts">
              <input className="in" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
            </Field>
          </div>
        </Sec>
        <Sec title="Sign-in" sub="Makana has no passwords. We email a 6-digit code each time you sign in, sent from Makana’s own mail service.">
          <Field label="Email" hint="Codes expire after 10 minutes and work once.">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="in" value={u.email} readOnly />
              <Btn size="sm" onClick={() => setEmailDlg(true)}>
                Change
              </Btn>
            </div>
          </Field>
        </Sec>
        <Sec title="Where you’re signed in">
          <div className="card">
            <div className="list-row">
              <Icon n={dv.mobile ? 'mobile' : 'desktop'} />
              <span className="grow">
                <b>{dv.name}</b>
                <span className="sub" style={{ display: 'block' }}>
                  This device{u.lastSignInAt ? ` · signed in ${rel(u.lastSignInAt)}` : ''}
                </span>
              </span>
              <Pill tone="ok">Current</Pill>
            </div>
          </div>
          <div>
            <Btn size="sm" icon="out" onClick={() => signOut()}>
              Sign out on this device
            </Btn>
          </div>
        </Sec>
      </div>
      {emailDlg && <EmailChange onClose={() => setEmailDlg(false)} account={a('')} />}
    </>
  );
}

function EmailChange({ onClose, account }: { onClose: () => void; account: string }) {
  const { me } = useMe();
  const [to, setTo] = useState('');
  const { busy, run } = useBusy();
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());
  return (
    <Modal
      title="Change sign-in email"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!ok}
            onClick={() =>
              run(async () => {
                await api('POST', `${account}/help`, { subject: 'Change sign-in email', message: `Please change my sign-in email from ${me.user.email} to ${to.trim()}.` });
                onClose();
              }, 'Request sent · Makana support confirms with both addresses')
            }
          >
            Send request
          </Btn>
        </>
      }
    >
      <Field label="New email">
        <input className="in" type="email" value={to} placeholder="you@business.com" onChange={(e) => setTo(e.target.value)} />
      </Field>
      <p className="notice">Makana support checks the change with both your current and new address before switching it, so nobody can take over your sign-in.</p>
    </Modal>
  );
}

/* ================= Team ================= */

const AREA_LABEL: Record<Area, string> = {
  orders: 'Orders & payments',
  refunds: 'Refunds',
  bookings: 'Bookings & manifests',
  checkin: 'Check-in guests',
  pos: 'Point of sale',
  customers: 'Customers',
  catalog: 'Tours & pricing',
  availability: 'Availability',
  websites: 'Websites & domains',
  reports: 'Reports',
  payments: 'Payment setup & payouts',
  team: 'Team & roles',
  account: 'Account settings'
};
const LVL = { full: 'Edit', view: 'View', none: '—' } as const;
const ASSIGNABLE = ROLES.filter((r) => r !== 'owner');
type TeamRow = Member & { lastSignInAt: string | null; tourIds?: string[] };

function Team() {
  const { a, can, tz } = useAcct();
  const { me } = useMe();
  const { path } = useRoute();
  const toast = useToast();
  const confirm = useConfirm();
  const d = useLoad((s) => get<{ members: TeamRow[]; seats: number }>(a('/team'), s), []);
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const [inviting, setInviting] = useState(path.includes('invite=1'));
  const [limit, setLimit] = useState<TeamRow | null>(null);
  const full = can('team', 'full');
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      d.reload();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  const last = (m: TeamRow) => {
    if (m.status === 'invited' || !m.lastSignInAt) return '—';
    const mins = (Date.now() - Date.parse(m.lastSignInAt)) / 6e4;
    if (mins < 5) return 'Now';
    if (mins < 180) return rel(m.lastSignInAt);
    const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
    const when = day(new Date(m.lastSignInAt));
    if (when === day(new Date())) return `Today, ${new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(m.lastSignInAt))}`;
    if (when === day(new Date(Date.now() - 864e5))) return 'Yesterday';
    return rel(m.lastSignInAt);
  };
  // Active people by role, then invites still waiting.
  const rank = (m: TeamRow) => (m.status === 'invited' ? 10 : 0) + [...ROLES.slice(0, 4), 'accountant', 'guide', 'designer'].indexOf(m.role);
  const rows = [...(d.data?.members ?? [])].sort((x, y) => rank(x) - rank(y));
  return (
    <>
      <Head title="Team & roles" sub="Invite your staff and choose what each role can see and do.">
        {full && (
          <Btn icon="userplus" kind="primary" onClick={() => setInviting(true)}>
            Invite people
          </Btn>
        )}
      </Head>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>People</h2>
            {d.data && (
              <span className="muted" style={{ fontSize: 13 }}>
                {d.data.members.length} of {d.data.seats} seats
              </span>
            )}
          </div>
          <div className="card-b flush">
            {!d.data ? (
              <Wait d={d} />
            ) : (
              <Table<TeamRow>
                id="team"
                rows={rows}
                sortable={false}
                cols={[
                  {
                    l: 'Name',
                    f: (u) => (
                      <span className="who-cell">
                        <Avatar name={u.name || u.email} cls="sm" />
                        <span>
                          <b>
                            {u.name || u.email}
                            {u.uid === me.user.id && <span className="muted" style={{ fontWeight: 500 }}> (you)</span>}
                          </b>
                          <span>{u.email}</span>
                        </span>
                      </span>
                    )
                  },
                  {
                    l: 'Role',
                    f: (u) =>
                      u.role === 'owner' || !full || u.uid === me.user.id ? (
                        <b>{ROLE_LABELS[u.role]}</b>
                      ) : (
                        <select className="sel" style={{ height: 34, width: 'auto' }} aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => act(() => api('PATCH', a(`/members/${u.uid}`), { role: e.target.value }), `${u.name} is now ${ROLE_LABELS[e.target.value as Role]}`)}>
                          {ASSIGNABLE.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )
                  },
                  { l: 'Last active', ns: true, f: last },
                  { l: 'Status', f: (u) => <Pill tone={u.status === 'active' ? 'ok' : 'warn'}>{u.status === 'active' ? 'Active' : 'Invited'}</Pill> },
                  {
                    l: '',
                    ns: true,
                    r: true,
                    f: (u) =>
                      full && u.role !== 'owner' && u.uid !== me.user.id ? (
                        <PopMenu
                          align="right"
                          items={[
                            { label: u.status === 'invited' ? 'Resend invite' : 'Send sign-in link', icon: 'mail', onClick: () => act(() => api('POST', a(`/members/${u.uid}/resend`)), u.status === 'invited' ? 'Invite resent' : 'Sign-in link emailed') },
                            { label: u.tourIds?.length ? `Limited to ${u.tourIds.length} tour${u.tourIds.length === 1 ? '' : 's'}` : 'Limit to tours', icon: 'layers', onClick: () => setLimit(u) },
                            'sep',
                            {
                              label: 'Remove from team',
                              icon: 'trash',
                              danger: true,
                              onClick: async () => {
                                if (await confirm({ title: `Remove ${u.name}?`, body: <p>They’re signed out right away. Bookings and notes they made stay, with their name.</p>, ok: 'Remove', danger: true })) act(() => api('DELETE', a(`/members/${u.uid}`)), `${u.name} removed`);
                              }
                            }
                          ]}
                          trigger={({ toggle, ref }) => (
                            <button type="button" className="btn sm ghost" title="Member options" aria-label="Member options" onClick={toggle} ref={ref}>
                              <Icon n="more" />
                            </button>
                          )}
                        />
                      ) : null
                  }
                ]}
              />
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Roles and permissions</h2>
            {full && (
              <Btn size="sm" icon="plus" onClick={() => toast('Custom roles are planned. Pick the closest role for now.', 'info')}>
                Custom role
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            <div className="tw">
              <table className="perm">
                <thead>
                  <tr>
                    <th>Area</th>
                    {ROLES.map((r) => (
                      <th key={r}>{ROLE_LABELS[r]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {AREAS.map((ar) => (
                    <tr key={ar}>
                      <td>{AREA_LABEL[ar]}</td>
                      {ROLES.map((r) => {
                        const l = level(r, ar);
                        return (
                          <td key={r}>
                            <span className={`lv ${l}`}>{LVL[l]}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card-f">
            <span className="muted" style={{ fontSize: 12.5 }}>
              Captains and guides see only the departures they’re assigned to. Every change here is written to the audit log.
            </span>
          </div>
        </section>
      </div>
      {inviting && <InviteModal tours={tours.data ?? []} onClose={() => setInviting(false)} onDone={d.reload} />}
      {limit && <LimitModal m={limit} tours={tours.data ?? []} onClose={() => setLimit(null)} onDone={d.reload} />}
    </>
  );
}

function InviteModal({ tours, onClose, onDone }: { tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<Role>('sales');
  const [scope, setScope] = useState<'all' | 'tours'>('all');
  const [ids, setIds] = useState<string[]>([]);
  const { busy, run } = useBusy();
  const list = emails
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const valid = list.length > 0 && list.every((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  const go = () =>
    run(async () => {
      for (const email of list) {
        const m = await api<{ uid: string }>('POST', a('/members'), { email, role });
        if (scope === 'tours' && ids.length) await api('PUT', a(`/members/${m.uid}/tours`), { tourIds: ids });
      }
      onDone();
      onClose();
    }, list.length === 1 ? `Invite sent to ${list[0]}` : `${list.length} invites sent`);
  return (
    <Modal
      title="Invite people"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!valid} onClick={go}>
            Send invites
          </Btn>
        </>
      }
    >
      <Field label="Emails" hint="They’ll get an email with a sign-in code. No passwords to set.">
        <textarea className="ta" style={{ minHeight: 70 }} value={emails} placeholder="name@business.com, another@business.com" onChange={(e) => setEmails(e.target.value)} autoFocus />
      </Field>
      <Field label="Role">
        <select className="sel" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ASSIGNABLE.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Limit to tours" hint="Useful for guides and captains">
        <select className="sel" value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'tours')}>
          <option value="all">All tours</option>
          <option value="tours">Selected tours</option>
        </select>
      </Field>
      {scope === 'tours' && (
        <div className="grid g2" style={{ gap: 8 }}>
          {tours
            .filter((t) => t.status !== 'archived')
            .map((t) => (
              <Check key={t.id} label={t.name} on={ids.includes(t.id)} onChange={(x) => setIds(x ? [...ids, t.id] : ids.filter((y) => y !== t.id))} />
            ))}
        </div>
      )}
    </Modal>
  );
}

function LimitModal({ m, tours, onClose, onDone }: { m: TeamRow; tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const [ids, setIds] = useState<string[]>(m.tourIds ?? []);
  const { busy, run } = useBusy();
  return (
    <Modal
      title={`Limit ${m.name} to tours`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            onClick={() =>
              run(async () => {
                await api('PUT', a(`/members/${m.uid}/tours`), { tourIds: ids });
                onDone();
                onClose();
              }, ids.length ? `${m.name} limited to ${ids.length} tour${ids.length === 1 ? '' : 's'}` : `${m.name} sees every tour`)
            }
          >
            Save
          </Btn>
        </>
      }
    >
      <p className="muted">They’ll only see departures and manifests for these tours. Leave all unticked for every tour.</p>
      <div className="grid g2" style={{ gap: 8 }}>
        {tours
          .filter((t) => t.status !== 'archived')
          .map((t) => (
            <Check key={t.id} label={t.name} on={ids.includes(t.id)} onChange={(x) => setIds(x ? [...ids, t.id] : ids.filter((y) => y !== t.id))} />
          ))}
      </div>
    </Modal>
  );
}

/* ================= Email & SMS ================= */

const VARS = ['customer.first_name', 'tour.name', 'booking.date', 'booking.time', 'booking.guests', 'tour.meeting_point', 'order.number', 'order.total', 'manage_booking_url'];
const CH_LABEL = { email: 'Email', sms: 'SMS', both: 'Email + SMS' } as const;

function Emails() {
  const { a, can, name } = useAcct();
  const { me } = useMe();
  const toast = useToast();
  const list = useLoad((s) => get<EmailTemplate[]>(a('/templates'), s), []);
  const st = useSettings();
  const usage = useLoad((s) => (can('payments') ? get<{ usage: { texts: number } }>(a('/billing'), s) : Promise.resolve(null)), []);
  const [cur, setCur] = useState('confirm');
  const t = list.data?.find((x) => x.id === cur) ?? list.data?.[0];
  const [draft, setDraft] = useState<EmailTemplate | null>(null);
  const [preview, setPreview] = useState<{ order: { id: string; name: string } | null; subject: string; body: string; sms: string } | null>(null);
  const [test, setTest] = useState(false);
  const [send, setSend] = useState<{ fromName: string; replyTo: string } | null>(null);
  const { busy, run } = useBusy();
  const edit = can('account', 'full');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(t ? { ...t } : null), [t]);
  useEffect(() => {
    if (!t) return;
    const c = new AbortController();
    get<typeof preview>(a(`/templates/${t.id}/preview`), c.signal).then(setPreview, () => undefined);
    return () => c.abort();
  }, [t, a]);
  useEffect(() => {
    if (st.data && !send) setSend({ ...st.data.settings.email });
  }, [st.data, send]);
  if (!list.data || !t || !draft) return <Wait d={list} />;
  const sms = draft.channel === 'sms';
  const save = () =>
    run(async () => {
      const next = await api<EmailTemplate>('PUT', a(`/templates/${t.id}`), { subject: draft.subject, body: draft.body, sms: draft.sms, on: draft.on });
      list.set((l) => l.map((x) => (x.id === next.id ? next : x)));
    }, 'Template saved');
  const insert = (v: string) => {
    const k = sms ? 'sms' : 'body';
    const el = bodyRef.current;
    const tag = `{{${v}}}`;
    if (!el) return setDraft({ ...draft, [k]: draft[k] + tag });
    const at = el.selectionStart ?? draft[k].length;
    setDraft({ ...draft, [k]: draft[k].slice(0, at) + tag + draft[k].slice(el.selectionEnd ?? at) });
  };
  const paras = (preview?.body ?? '').split(/\n{2,}/).filter(Boolean);
  return (
    <>
      <Head title="Email & SMS" sub="Messages guests receive. Edit the wording, then preview with a real booking." />
      <div className="tpl">
        <section className="card">
          <div className="card-b tpl-list" style={{ padding: 8 }}>
            {list.data.map((x) => (
              <a
                key={x.id}
                href="#"
                className={x.id === t.id ? 'on' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  setCur(x.id);
                }}
              >
                <b>{x.name}</b>
                <span>
                  {x.when} · {CH_LABEL[x.channel]}
                  {x.on ? '' : ' · off'}
                </span>
              </a>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>{t.name}</h2>
            {t.system ? <Pill tone="mute">System</Pill> : <Switch on={draft.on} label="Enabled" onChange={(on) => setDraft({ ...draft, on })} />}
          </div>
          <fieldset disabled={!edit} className="card-b stack" style={{ border: 0, minWidth: 0 }}>
            {!sms && (
              <Field label="Subject">
                <input className="in" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
              </Field>
            )}
            {draft.channel !== 'sms' && (
              <Field label="Body">
                <textarea ref={bodyRef} className="ta" style={{ minHeight: 220 }} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
              </Field>
            )}
            {draft.channel !== 'email' && (
              <Field label="Text message" hint={`${draft.sms.length} of 160 characters · ${Math.max(1, Math.ceil(draft.sms.length / 153))} segment${draft.sms.length > 160 ? 's' : ''}`}>
                <textarea ref={sms ? bodyRef : undefined} className="ta" style={{ minHeight: 100 }} value={draft.sms} onChange={(e) => setDraft({ ...draft, sms: e.target.value })} />
              </Field>
            )}
            <div>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Insert
              </div>
              <div className="row tight">
                {VARS.map((v) => (
                  <button key={v} type="button" className="var" style={{ border: 0, cursor: 'pointer' }} onClick={() => insert(v)}>{`{{${v}}}`}</button>
                ))}
              </div>
            </div>
            <div className="row">
              <Btn size="sm" icon="sparkle" cls="ai-btn" onClick={() => toast('AI rewriting is planned for a later version', 'info')}>
                Rewrite with AI
              </Btn>
              <Btn size="sm" icon="send" onClick={() => setTest(true)}>
                Send test
              </Btn>
              <span className="spacer" />
              {edit && (
                <Btn kind="primary" size="sm" busy={busy} onClick={save}>
                  Save
                </Btn>
              )}
            </div>
          </fieldset>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Preview</h2>
            {preview?.order && (
              <span className="muted" style={{ fontSize: 12.5 }}>
                With order #{preview.order.id}
              </span>
            )}
          </div>
          <div className="card-b">
            {!preview ? (
              <Loading />
            ) : sms ? (
              <div className="email">
                <div style={{ maxWidth: 280, margin: '0 auto', background: '#fff', borderRadius: 18, padding: 14 }}>
                  <div style={{ background: '#e9e9eb', borderRadius: 16, padding: '10px 12px', fontSize: 14, lineHeight: 1.45 }}>{preview.sms}</div>
                </div>
              </div>
            ) : (
              <div className="email">
                <div className="em">
                  <div className="em-h">{name}</div>
                  <div className="em-b">
                    <b style={{ fontSize: 16 }}>{preview.subject}</b>
                    {paras.map((p, i) =>
                      /^https?:\/\/\S+$/.test(p.trim()) ? (
                        <div className="btnx" key={i}>
                          Manage booking
                        </div>
                      ) : (
                        <p key={i} style={{ whiteSpace: 'pre-line' }}>
                          {p}
                        </p>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}
            <p className="notice" style={{ marginTop: 8 }}>
              Unsaved edits show here after you save.
            </p>
          </div>
        </section>
      </div>
      <div className="card pad" style={{ marginTop: 16 }}>
        <Sec title="Sending" sub="Guest emails go out through Makana’s mail service with your business name. Replies go straight to you.">
          {send && (
            <fieldset disabled={!edit} className="fgrid" style={{ border: 0, padding: 0, minWidth: 0 }}>
              <Field label="From name">
                <input className="in" value={send.fromName} onChange={(e) => setSend({ ...send, fromName: e.target.value })} />
              </Field>
              <Field label="Reply-to">
                <input className="in" type="email" value={send.replyTo} onChange={(e) => setSend({ ...send, replyTo: e.target.value })} />
              </Field>
            </fieldset>
          )}
          <div className="row">
            <Pill tone="ok">Sending through Makana</Pill>
            <span className="muted" style={{ fontSize: 13 }}>
              Sending from your own domain is planned.
            </span>
            <span className="spacer" />
            {edit && send && (
              <Btn size="sm" onClick={() => run(() => st.save({ email: send }), 'Sending details saved')}>
                Save sending details
              </Btn>
            )}
          </div>
        </Sec>
        <Sec title="Text messages" sub="Sent from Makana’s registered US number.">
          <div className="row">
            <Pill tone="ok">Text messages on</Pill>
            {usage.data && (
              <span className="muted" style={{ fontSize: 13 }}>
                {num(usage.data.usage.texts)} texts this month
              </span>
            )}
          </div>
        </Sec>
      </div>
      {test && <TestModal t={t} to={me.user.email} order={preview?.order ?? null} onClose={() => setTest(false)} />}
    </>
  );
}

function TestModal({ t, to: to0, order, onClose }: { t: EmailTemplate; to: string; order: { id: string; name: string } | null; onClose: () => void }) {
  const { a } = useAcct();
  const [to, setTo] = useState(to0);
  const [withOrder, setWithOrder] = useState(order ? order.id : '');
  const { busy, run } = useBusy();
  return (
    <Modal
      title="Send a test"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="send"
            busy={busy}
            onClick={() =>
              run(async () => {
                await api('POST', a(`/templates/${t.id}/test`), { to, ...(withOrder ? { order: withOrder } : {}) });
                onClose();
              }, `Test sent to ${to}`)
            }
          >
            Send test
          </Btn>
        </>
      }
    >
      <Field label="Send to">
        <input className="in" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <Field label="Fill in with">
        <select className="sel" value={withOrder} onChange={(e) => setWithOrder(e.target.value)}>
          {order && <option value={order.id}>{`Order #${order.id} · ${order.name}`}</option>}
          <option value="">Sample data</option>
        </select>
      </Field>
    </Modal>
  );
}

/* ================= Payments ================= */

type Payouts = { rows: { date: string; label: string; payments: number; gross: number; fees: number; net: number; status: string }[]; next: { label: string; net: number; date: string } | null; pending: number; feePct: number; feeFixed: number; minFee: boolean };
/** Plain words for what Stripe still needs (its requirement keys). */
const stripeNeeds = (due: string[]) => [
  ...new Set(
    due.map((k) =>
      /verification\.(additional_)?document/.test(k) ? 'an identity document'
      : /external_account/.test(k) ? 'a bank account for payouts'
      : /tos_acceptance/.test(k) ? 'accepting Stripe’s terms'
      : /\.ssn|id_number/.test(k) ? 'a tax ID'
      : /business_profile/.test(k) ? 'business details'
      : /dob|address|first_name|last_name|phone|email/.test(k) ? 'personal details'
      : 'more information'
    )
  )
];
const SCHEDULE = { daily: 'Daily, 2-day rolling', weekly: 'Weekly', monthly: 'Monthly' } as const;
const METHODS: [keyof AccountSettings['payments']['methods'], string, string][] = [
  ['card', 'Cards', 'Visa, Mastercard, Amex, Discover, JCB'],
  ['wallets', 'Apple Pay and Google Pay', 'Shown automatically on supported devices'],
  ['link', 'Link', 'Stripe’s one-click checkout'],
  ['installments', 'Pay in installments', 'Affirm and Klarna for orders over $250'],
  ['giftcards', 'Gift cards', 'Sold and redeemed in Makana']
];

function Payments() {
  const { a, can, acct, tz } = useAcct();
  const st = useSettings();
  const pay = useLoad((s) => get<Payouts>(a('/payouts'), s), []);
  const toast = useToast();
  const { busy, run } = useBusy();
  const [qp, setQp] = useQuery();
  const full = can('payments', 'full');
  const owner = acct.role === 'owner';
  const back = qp.get('stripe');
  const loaded = !!st.data;
  // Stripe sends the owner back here: `return` after onboarding, `refresh` when its link expired (or from HQ's email).
  useEffect(() => {
    if (!loaded) return;
    const cur = st.data!.settings.payments;
    if (back === 'refresh') {
      setQp({ stripe: null });
      if (owner) void run(async () => window.location.assign((await api<{ url: string }>('POST', a('/payments/connect'))).url));
      else toast('Only the owner can connect payments.', 'alert');
    } else if (back === 'return' || (cur.accountId && cur.status !== 'enabled')) {
      if (back) setQp({ stripe: null });
      api<AccountSettings['payments']>('POST', a('/payments/sync')).then(
        (next) => {
          st.set((x) => ({ ...x, settings: { ...x.settings, payments: next } }));
          if (back) toast(next.status === 'enabled' ? 'Stripe connected · payouts on' : next.status === 'restricted' ? 'Stripe needs more information' : 'Stripe saved your progress. Finish the remaining steps any time.', next.status === 'enabled' ? undefined : 'info');
        },
        () => {}
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  if (!st.data) return <Wait d={st} />;
  const s = st.data.settings;
  const p = s.payments;
  const on = p.status === 'enabled';
  const stuck = p.status === 'restricted';
  const started = !!p.accountId && !on;
  const needs = stripeNeeds(p.due ?? []);
  const toStripe = () => run(async () => window.location.assign((await api<{ url: string }>('POST', a('/payments/connect'))).url));
  const openDashboard = () => run(async () => void window.open((await api<{ url: string }>('POST', a('/payments/dashboard'))).url, '_blank', 'noopener'));
  const setMethod = (k: keyof typeof p.methods, v: boolean) => run(() => st.save({ payments: { ...p, methods: { ...p.methods, [k]: v } } }), 'Payment methods saved');
  const todayK = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const nextLabel = pay.data?.next ? (pay.data.next.date === new Date(Date.parse(todayK) + 864e5).toISOString().slice(0, 10) ? 'tomorrow' : pay.data.next.label) : '';
  return (
    <>
      <Head title="Payments & payouts" sub="Guests pay you directly through your own Stripe account, connected to Makana." />
      <div className="stack">
        <section className="card">
          <div className="card-b">
            <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <span className={`ico-tile ${on ? 't-ok' : stuck ? 't-danger' : 't-warn'}`}>
                <Icon n={stuck ? 'alert' : 'card'} />
              </span>
              <div className="grow">
                <div className="row between">
                  <h2>{on ? 'Stripe account connected' : stuck ? 'Stripe needs more information' : started ? 'Finish setting up Stripe' : 'Connect Stripe to get paid'}</h2>
                  {on ? (
                    full && (
                      <Btn size="sm" icon="out" busy={busy} onClick={openDashboard}>
                        Open Stripe dashboard
                      </Btn>
                    )
                  ) : (
                    owner && (
                      <Btn size="sm" kind="primary" busy={busy} onClick={toStripe}>
                        {stuck ? 'Update in Stripe' : started ? 'Continue with Stripe' : 'Connect with Stripe'}
                      </Btn>
                    )
                  )}
                </div>
                <p className="muted" style={{ marginTop: 2 }}>
                  {on
                    ? `${s.legalName || acct.account.name} · ${p.accountId} · connected ${p.connectedAt ? fmtK(p.connectedAt.slice(0, 10), { month: 'long', day: 'numeric', year: 'numeric' }) : ''}`
                    : stuck
                      ? `Stripe paused card payments or payouts until it gets ${needs.length ? needs.join(', ') : 'more information'}.${owner ? '' : ' The owner can update it.'}`
                      : started
                        ? `Stripe needs a few more details before guests can pay by card${needs.length ? `: ${needs.join(', ')}` : ''}. Your progress is saved.${owner ? '' : ' The owner can finish it.'}`
                        : `Takes about 5 minutes. Guests pay you directly; payouts go to your bank.${owner ? '' : ' Only the owner can connect payments.'}`}
                </p>
                {on && (
                  <div className="row" style={{ marginTop: 12 }}>
                    <Pill tone="ok">Card payments on</Pill>
                    <Pill tone="ok">Payouts on</Pill>
                    <Pill tone="ok">Identity verified</Pill>
                    {p.bankLast4 && <span className="pill t-mute plain">Bank ••{p.bankLast4}</span>}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
        <div className="grid g2">
          <Card title="Payment methods">
            {METHODS.map(([k, t, sub]) => (
              <ToggleRow key={k} title={t} sub={sub} on={p.methods[k]} disabled={!full} onChange={(v) => setMethod(k, v)} />
            ))}
          </Card>
          <Card title="Payouts">
            {!pay.data ? (
              <Wait d={pay} />
            ) : (
              <>
                <Dl
                  items={[
                    ['Schedule', SCHEDULE[p.payoutSchedule] ?? 'Daily, 2-day rolling'],
                    ['Next payout', pay.data.next ? `${usd2(pay.data.next.net)} · ${nextLabel}` : 'Nothing pending'],
                    ['Balance', `${usd2(pay.data.pending)} pending`]
                  ]}
                />
                <div style={{ marginTop: 14 }}>
                  <Callout tone="info">
                    <b>Fees on each payment:</b> Stripe processing (2.9% + 30¢ for US cards) plus the Makana fee for your plan ({pay.data.feePct}%{pay.data.feeFixed ? ` + ${usd2(pay.data.feeFixed)} per order` : ''}{pay.data.minFee ? ', at least 50¢ a booking' : ''}). Both are taken before payout.
                  </Callout>
                </div>
              </>
            )}
          </Card>
        </div>
        <section className="card">
          <div className="card-h">
            <h2>Recent payouts</h2>
          </div>
          <div className="card-b flush">
            {!pay.data ? (
              <Loading />
            ) : (
              <Table
                id="payouts"
                rows={pay.data.rows.filter((r) => r.status !== 'Pending').slice(0, 4)}
                sortable={false}
                empty={<p className="muted" style={{ padding: 16 }}>No payouts yet.</p>}
                cols={[
                  { l: 'Date', f: (r) => r.label },
                  { l: 'Payments', r: true, f: (r) => num(r.payments) },
                  { l: 'Gross', r: true, f: (r) => usd2(r.gross) },
                  { l: 'Fees', r: true, f: (r) => `−${usd2(r.fees)}` },
                  { l: 'Paid out', r: true, f: (r) => <b>{usd2(r.net)}</b> },
                  { l: 'Status', f: (r) => <Pill tone={r.status === 'Paid' ? 'ok' : 'info'}>{r.status}</Pill> }
                ]}
              />
            )}
          </div>
        </section>
      </div>
    </>
  );
}

/* ================= Taxes & fees ================= */

type TaxRate = AccountSettings['taxes']['rates'][number];
type Fee = AccountSettings['fees'][number];
const pct3 = (r: number) => `${+(r * 100).toFixed(3)}%`;
const feeAmount = (f: Fee) => (f.per === 'pct' ? `${f.amount}%` : `${usd2(f.amount)} / ${f.per === 'guest' ? 'guest' : 'order'}`);

function Taxes() {
  const { a, can } = useAcct();
  const st = useSettings();
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const { busy, run } = useBusy();
  const [dlg, setDlg] = useState<null | 'tax' | 'fee'>(null);
  const [disp, setDisp] = useState<null | Pick<AccountSettings['taxes'], 'separateLine' | 'inclusive' | 'stripeTax' | 'license' | 'ein'>>(null);
  const edit = can('account', 'full');
  useEffect(() => {
    if (st.data && !disp) {
      const t = st.data.settings.taxes;
      setDisp({ separateLine: t.separateLine, inclusive: t.inclusive, stripeTax: t.stripeTax, license: t.license, ein: t.ein });
    }
  }, [st.data, disp]);
  if (!st.data || !disp) return <Wait d={st} />;
  const s = st.data.settings;
  const setRate = (id: string, on: boolean) => run(() => st.save({ taxes: { ...s.taxes, rates: s.taxes.rates.map((r) => (r.id === id ? { ...r, on } : r)) } }), 'Tax rate saved');
  const setFee = (id: string, on: boolean) => run(() => st.save({ fees: s.fees.map((f) => (f.id === id ? { ...f, on } : f)) }), 'Fee saved');
  const feeScope = (f: Fee) => (f.scope === 'all' ? 'All tours' : (tours.data ?? []).filter((t) => f.tourIds.includes(t.id)).map((t) => t.name).join(', ') || 'Selected tours');
  return (
    <>
      <Head title="Taxes & fees" sub="Rates applied at checkout. A tour can have its own rate; fees can be per guest, per order or a percent of tickets.">
        {edit && (
          <Btn kind="primary" busy={busy} onClick={() => run(() => st.save({ taxes: { ...s.taxes, ...disp } }), 'Settings saved')}>
            Save
          </Btn>
        )}
      </Head>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Tax rates</h2>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg('tax')}>
                Add rate
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            <Table<TaxRate>
              id="taxes"
              rows={s.taxes.rates}
              sortable={false}
              cols={[
                { l: 'Name', f: (r) => <><b>{r.name}</b><span className="sub">{r.desc}</span></> },
                { l: 'Rate', r: true, f: (r) => pct3(r.rate) },
                { l: 'Applies to', f: (r) => (r.tourIds?.length ? (tours.data ?? []).filter((t) => r.tourIds.includes(t.id)).map((t) => t.name).join(', ') || 'Selected tours' : r.applies) },
                { l: 'On', r: true, f: (r) => (edit ? <Switch on={r.on} label={r.name} onChange={(v) => setRate(r.id, v)} /> : r.on ? 'On' : 'Off') }
              ]}
            />
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Fees</h2>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg('fee')}>
                Add fee
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            <Table<Fee>
              id="fees"
              rows={s.fees}
              sortable={false}
              empty={<p className="muted" style={{ padding: 16 }}>No fees. Add one for harbor fees, fuel surcharges and the like.</p>}
              cols={[
                { l: 'Name', f: (f) => <><b>{f.name}</b><span className="sub">{f.desc || feeScope(f)}</span></> },
                { l: 'Amount', r: true, f: feeAmount },
                { l: 'Taxable', f: (f) => (f.taxable ? 'Yes' : 'No') },
                { l: 'On', r: true, f: (f) => (edit ? <Switch on={f.on} label={f.name} onChange={(v) => setFee(f.id, v)} /> : f.on ? 'On' : 'Off') }
              ]}
            />
          </div>
        </section>
        <fieldset disabled={!edit} className="card pad" style={{ minWidth: 0 }}>
          <Sec title="Display">
            <ToggleRow title="Show tax as a separate line at checkout" sub="Prices on tour pages exclude tax" on={disp.separateLine} onChange={(v) => setDisp({ ...disp, separateLine: v })} />
            <ToggleRow title="Include taxes and fees in displayed prices" sub="Common outside the US" on={disp.inclusive} onChange={(v) => setDisp({ ...disp, inclusive: v })} />
            <ToggleRow title="Calculate with Stripe Tax" sub="Automatic rates for tours sold outside Hawaii · planned" on={disp.stripeTax} disabled onChange={(v) => setDisp({ ...disp, stripeTax: v })} />
          </Sec>
          <Sec title="Tax IDs" sub="Printed on receipts and invoices.">
            <div className="fgrid">
              <Field label="GET license">
                <input className="in" value={disp.license} onChange={(e) => setDisp({ ...disp, license: e.target.value })} />
              </Field>
              <Field label="EIN">
                <input className="in" value={disp.ein} onChange={(e) => setDisp({ ...disp, ein: e.target.value })} />
              </Field>
            </div>
          </Sec>
        </fieldset>
      </div>
      {dlg === 'tax' && <TaxModal tours={tours.data ?? []} onClose={() => setDlg(null)} onSave={(r) => st.save({ taxes: { ...s.taxes, rates: [...s.taxes.rates, r] } })} />}
      {dlg === 'fee' && <FeeModal tours={tours.data ?? []} onClose={() => setDlg(null)} onSave={(f) => st.save({ fees: [...s.fees, f] })} />}
    </>
  );
}

const slugId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'item';

function TaxModal({ tours, onClose, onSave }: { tours: Tour[]; onClose: () => void; onSave: (r: TaxRate) => Promise<unknown> }) {
  const [v, setV] = useState({ name: '', rate: '0.5', desc: '', scope: 'all' as 'all' | 'tours', tourIds: [] as string[] });
  const { busy, run } = useBusy();
  const rate = Number(v.rate) / 100;
  const ok = v.name.trim() && rate >= 0 && rate <= 0.3 && (v.scope === 'all' || v.tourIds.length > 0);
  return (
    <Modal
      title="Add tax rate"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!ok}
            onClick={() => run(async () => (await onSave({ id: `${slugId(v.name)}-${Date.now().toString(36)}`, name: v.name.trim(), desc: v.desc, rate, applies: v.scope === 'all' ? 'Tours & activities, add-ons, fees' : 'Selected tours', tourIds: v.scope === 'tours' ? v.tourIds : [], on: true }), onClose()), 'Tax rate added')}
          >
            Add rate
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name" cls="full">
          <input className="in" value={v.name} placeholder="e.g. Maui County surcharge" onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Rate">
          <div className="affix">
            <input className="in" value={v.rate} inputMode="decimal" onChange={(e) => setV({ ...v, rate: e.target.value.replace(/[^\d.]/g, '') })} />
            <span className="after">%</span>
          </div>
        </Field>
        <Field label="Tours">
          <select className="sel" value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value as 'all' | 'tours' })}>
            <option value="all">All tours</option>
            <option value="tours">Only some tours</option>
          </select>
        </Field>
        <Field label="Description" cls="full">
          <input className="in" value={v.desc} placeholder="e.g. For tours that run on Hawaiʻi Island" onChange={(e) => setV({ ...v, desc: e.target.value })} />
        </Field>
      </div>
      {v.scope === 'tours' && (
        <div className="grid g2" style={{ gap: 8 }}>
          {tours
            .filter((t) => t.status !== 'archived')
            .map((t) => (
              <Check key={t.id} label={t.name} on={v.tourIds.includes(t.id)} onChange={(x) => setV({ ...v, tourIds: x ? [...v.tourIds, t.id] : v.tourIds.filter((y) => y !== t.id) })} />
            ))}
        </div>
      )}
      <p className="notice">{v.scope === 'all' ? 'Charged on tickets, add-ons and taxable fees, after discounts. Rates for all tours add up; a tour with its own rate uses that instead.' : 'These tours are charged this rate in place of the all-tours rates.'}</p>
    </Modal>
  );
}

function FeeModal({ tours, onClose, onSave }: { tours: Tour[]; onClose: () => void; onSave: (f: Fee) => Promise<unknown> }) {
  const [v, setV] = useState({ name: '', desc: '', amount: '2.00', per: 'guest' as Fee['per'], scope: 'all' as Fee['scope'], tourIds: [] as string[], taxable: true, refundable: true });
  const { busy, run } = useBusy();
  const amount = v.per === 'pct' ? Number(v.amount) || 0 : Math.round((Number(v.amount) || 0) * 100);
  return (
    <Modal
      title="Add fee"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!v.name.trim()} onClick={() => run(async () => (await onSave({ id: `${slugId(v.name)}-${Date.now().toString(36)}`, name: v.name.trim(), desc: v.desc, amount, per: v.per, taxable: v.taxable, refundable: v.refundable, on: true, scope: v.scope, tourIds: v.scope === 'tours' ? v.tourIds : [] }), onClose()), 'Fee added')}>
            Add fee
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Name" cls="full" hint="Shown as its own line at checkout">
          <input className="in" value={v.name} placeholder="e.g. Reef conservation fee" onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Amount">
          <div className="affix">
            {v.per !== 'pct' && <span>$</span>}
            <input className="in" value={v.amount} inputMode="decimal" onChange={(e) => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} />
            {v.per === 'pct' && <span className="after">%</span>}
          </div>
        </Field>
        <Field label="Charged">
          <select className="sel" value={v.per} onChange={(e) => setV({ ...v, per: e.target.value as Fee['per'] })}>
            <option value="guest">Per guest</option>
            <option value="order">Per order</option>
            <option value="pct">% of tickets</option>
          </select>
        </Field>
        <Field label="Tours">
          <select className="sel" value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value as Fee['scope'] })}>
            <option value="all">All tours</option>
            <option value="tours">Selected tours</option>
          </select>
        </Field>
        <Field label="Taxable">
          <select className="sel" value={v.taxable ? 'Yes' : 'No'} onChange={(e) => setV({ ...v, taxable: e.target.value === 'Yes' })}>
            <option>Yes</option>
            <option>No</option>
          </select>
        </Field>
      </div>
      {v.scope === 'tours' && (
        <div className="grid g2" style={{ gap: 8 }}>
          {tours
            .filter((t) => t.status !== 'archived')
            .map((t) => (
              <Check key={t.id} label={t.name} on={v.tourIds.includes(t.id)} onChange={(x) => setV({ ...v, tourIds: x ? [...v.tourIds, t.id] : v.tourIds.filter((y) => y !== t.id) })} />
            ))}
        </div>
      )}
      <ToggleRow title="Refundable" sub="Returned with the ticket on cancellation" on={v.refundable} onChange={(x) => setV({ ...v, refundable: x })} />
    </Modal>
  );
}

/* ================= Notification rules ================= */

const CHANNELS = ['Dashboard', 'Email', 'Text', 'Slack'];
/** Until someone sets their rules, every event shows in the dashboard and nowhere else. */
const evOf = (p: AlertPrefs, k: string): [boolean, boolean, boolean, boolean] => p.events[k] ?? [true, false, false, false];

function Alerts() {
  const { a, can } = useAcct();
  const { me } = useMe();
  const d = useLoad((s) => get<AlertPrefs>(a('/me/alerts'), s), []);
  const st = useLoad((s) => (can('account') ? get<SettingsRes>(a('/settings'), s) : Promise.resolve(null)), []);
  const [v, setV] = useState<AlertPrefs | null>(null);
  const [slack, setSlack] = useState<string | null>(null);
  const [slackDlg, setSlackDlg] = useState(false);
  const { busy, run } = useBusy();
  useEffect(() => {
    if (d.data && !v) setV(d.data);
  }, [d.data, v]);
  useEffect(() => {
    if (st.data && slack === null) setSlack(st.data.settings.slack.channel);
  }, [st.data, slack]);
  if (!v) return <Wait d={d} />;
  const flip = (k: string, i: number, x: boolean) => {
    const cur = evOf(v, k);
    const next = [...cur] as typeof cur;
    next[i] = x;
    setV({ ...v, events: { ...v.events, [k]: next } });
  };
  const save = () =>
    run(async () => {
      const full = Object.fromEntries(ALERT_EVENTS.map(([k]) => [k, evOf(v, k)]));
      await api('PUT', a('/me/alerts'), { ...v, events: full });
      if (st.data && can('account', 'full') && slack !== null && slack !== st.data.settings.slack.channel) await api('PATCH', a('/settings'), { slack: { channel: slack } });
    }, 'Notification rules saved');
  const phone = (me.user as { phone?: string }).phone;
  return (
    <>
      <Head title="Notification rules" sub="Choose which events reach you and where. Each teammate sets their own.">
        <Btn kind="primary" busy={busy} onClick={save}>
          Save
        </Btn>
      </Head>
      <div className="stack">
        {!phone && (
          <Callout tone="info">
            Add your mobile number in <a href={a('/settings/profile')}>Your profile</a> to get texts.
          </Callout>
        )}
        <section className="card">
          <div className="card-b flush">
            <div className="tw">
              <table className="perm">
                <thead>
                  <tr>
                    <th>Event</th>
                    {CHANNELS.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ALERT_EVENTS.map(([k, l]) => (
                    <tr key={k}>
                      <td>{l}</td>
                      {evOf(v, k).map((x, i) => (
                        <td key={i}>
                          <input type="checkbox" className="cb" aria-label={`${l}: ${CHANNELS[i]}`} checked={x} onChange={(e) => flip(k, i, e.target.checked)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
        <div className="card pad">
          <Sec title="Daily summary" sub="One email at 6 AM with today’s departures and yesterday’s sales.">
            <ToggleRow title="Send me the daily summary" sub={`To ${me.user.email}`} on={v.daily} onChange={(x) => setV({ ...v, daily: x })} />
          </Sec>
          <Sec title="Quiet hours" sub="Texts wait until morning; email and the dashboard still get everything.">
            <div className="fgrid">
              <Field label="From">
                <input className="in" type="time" value={v.quietFrom} onChange={(e) => setV({ ...v, quietFrom: e.target.value })} />
              </Field>
              <Field label="Until">
                <input className="in" type="time" value={v.quietTo} onChange={(e) => setV({ ...v, quietTo: e.target.value })} />
              </Field>
            </div>
          </Sec>
          {slack !== null && (
            <Sec title="Slack" sub="Posting to Slack is planned. Pick the channel now and your Slack column is used from day one.">
              <div className="row">
                {slack ? <Pill tone="mute">Channel · {slack}</Pill> : <Pill tone="mute">No channel yet</Pill>}
                {can('account', 'full') && (
                  <Btn size="sm" onClick={() => setSlackDlg(true)}>
                    {slack ? 'Change channel' : 'Choose channel'}
                  </Btn>
                )}
              </div>
            </Sec>
          )}
        </div>
      </div>
      {slackDlg && <SlackModal value={slack ?? ''} onClose={() => setSlackDlg(false)} onSave={(x) => (setSlack(x), setSlackDlg(false))} />}
    </>
  );
}

function SlackModal({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  const clean = v.trim() ? `#${v.trim().replace(/^#+/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}` : '';
  return (
    <Modal
      title="Slack channel"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" onClick={() => onSave(clean)}>
            Use channel
          </Btn>
        </>
      }
    >
      <Field label="Channel" hint="Saved with Save at the top of the page.">
        <input className="in" value={v} placeholder="#ops-bookings" autoFocus onChange={(e) => setV(e.target.value)} />
      </Field>
    </Modal>
  );
}


/* ================= Policies & waivers ================= */

const HOURS = [0, 2, 12, 24, 48, 168, 336];
const hoursLabel = (h: number) => (h >= 168 ? `${h / 24} days` : `${h} hour${h === 1 ? '' : 's'}`);
/** "Full refund 24 h+ · 50% 12–24 h · none after" from a policy's steps. */
export function policyLine(p: Pick<CancelPolicy, 'tiers'>) {
  const t = [...p.tiers].sort((x, y) => y.hours - x.hours);
  const h = (n: number) => (n >= 168 ? `${n / 24} days` : `${n} h`);
  const range = (lo: number, hi: number) => (lo < 168 && hi < 168 ? `${lo}–${hi} h` : `${h(lo)}–${h(hi)}`);
  // One cut-off: "Full refund until 2 h before".
  if (t.length === 2 && t[0]!.pct === 100 && t[1]!.pct === 0 && t[1]!.hours === 0) return `Full refund until ${h(t[0]!.hours)} before`;
  return t
    .map((x, i) => {
      if (x.pct === 0) return x.hours === 0 || i === t.length - 1 ? 'none after' : `none ${h(x.hours)}+`;
      const what = x.pct === 100 ? 'Full refund' : `${x.pct}%`;
      return i === 0 ? `${what} ${h(x.hours)}+` : `${what} ${range(x.hours, t[i - 1].hours)}`;
    })
    .join(' · ');
}
/** The sentence guests read. */
function policySentence(p: Pick<CancelPolicy, 'tiers'>) {
  const t = [...p.tiers].sort((x, y) => y.hours - x.hours);
  return t
    .map((x, i) => {
      const when = x.hours === 0 ? 'Within ' + (t[i - 1] ? hoursLabel(t[i - 1].hours) : 'the last hours') : `${hoursLabel(x.hours)} or more before departure`;
      if (x.hours === 0) return `${when}${x.pct ? ` we refund ${x.pct}%` : ', there is no refund'}.`;
      const prev = t[i - 1];
      if (prev) return `Between ${hoursLabel(x.hours)} and ${hoursLabel(prev.hours)} we refund ${x.pct}%.`;
      return `Cancel ${when} for ${x.pct === 100 ? 'a full refund' : `a ${x.pct}% refund`}.`;
    })
    .join(' ');
}

function Policies() {
  const { a, base, can } = useAcct();
  const { go } = useRoute();
  const st = useSettings();
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const [dlg, setDlg] = useState<null | { k: 'pol'; p: CancelPolicy | null } | { k: 'text'; key: 'disclaimer' | 'cancelText' | 'privacy' } | { k: 'waiver'; w: Waiver | null }>(null);
  const [ck, setCk] = useState<AccountSettings['policies']['checkout'] | null>(null);
  const { busy, run } = useBusy();
  const edit = can('account', 'full');
  useEffect(() => {
    if (st.data && !ck) setCk(st.data.settings.policies.checkout);
  }, [st.data, ck]);
  if (!st.data || !ck) return <Wait d={st} />;
  const pol = st.data.settings.policies;
  const live = (tours.data ?? []).filter((t) => t.status !== 'archived');
  const usesPolicy = (id: string) => live.filter((t) => (t.policies.cancelPolicy || pol.defaultCancel) === id).length;
  const usesWaiver = (w: Waiver) => live.filter((t) => t.policies.waiver === w.id).length;
  // "Diamond Head, Circle Island": the first words of each tour's name when there are only a few.
  const waiverTours = (w: Waiver) => {
    const list = live.filter((t) => t.policies.waiver === w.id);
    if (!list.length) return 'not on a tour yet';
    if (list.length > 3) return `${list.length} tours`;
    return list.map((t) => t.name.replace(/^(North Shore|Private)\s+/, '').split(/\s+/).slice(0, 2).join(' ')).join(', ');
  };
  const savePol = (next: Partial<AccountSettings['policies']>) => st.save({ policies: { ...pol, ...next } });
  const wording: ['disclaimer' | 'cancelText' | 'privacy', 'disclaimer' | 'cancel' | 'privacy', string][] = [
    ['disclaimer', 'disclaimer', 'Disclaimer'],
    ['cancelText', 'cancel', 'Cancellation policy'],
    ['privacy', 'privacy', 'Privacy policy']
  ];
  const usage = (k: 'disclaimer' | 'cancel' | 'privacy') => {
    const n = live.filter((t) => t.policies[k].useDefault).length;
    const own = live.filter((t) => !t.policies[k].useDefault && t.policies[k].html).length;
    return n === live.length ? `Used by all ${n} tours` : `Used by ${n} tour${n === 1 ? '' : 's'}${own ? ` · ${own} ${own === 1 ? 'has its' : 'have their'} own` : ''}`;
  };
  return (
    <>
      <Head title="Policies & waivers" sub="Defaults new tours start with. Each tour can override them.">
        {edit && (
          <Btn kind="primary" busy={busy} onClick={() => run(() => savePol({ checkout: ck }), 'Settings saved')}>
            Save
          </Btn>
        )}
      </Head>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Cancellation policies</h2>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'pol', p: null })}>
                New policy
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {pol.cancel.map((p) => {
              const n = usesPolicy(p.id);
              return (
                <div className="list-row" key={p.id}>
                  <span className="grow">
                    <b>
                      {p.name}
                      {p.id === pol.defaultCancel && <span className="muted" style={{ fontWeight: 500 }}> · default</span>}
                    </b>
                    <span className="sub" style={{ display: 'block' }}>
                      {policyLine(p)}
                    </span>
                  </span>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {n} tour{n === 1 ? '' : 's'}
                  </span>
                  {edit && (
                    <Btn size="sm" onClick={() => setDlg({ k: 'pol', p })}>
                      Edit
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Default disclaimer, cancellation and privacy wording</h2>
          </div>
          <div className="card-b flush">
            {wording.map(([key, tk, label]) => (
              <div className="list-row" key={key}>
                <span className="ico-tile">
                  <Icon n="doc" />
                </span>
                <span className="grow">
                  <b>{label}</b>
                  <span className="sub" style={{ display: 'block' }}>
                    Title: “{pol[key].title}” · {usage(tk)}
                  </span>
                </span>
                {edit && (
                  <Btn size="sm" onClick={() => setDlg({ k: 'text', key })}>
                    Edit
                  </Btn>
                )}
              </div>
            ))}
          </div>
          <div className="card-f">
            <span className="notice">Tours use these unless you switch them off on the tour’s Disclaimers & policies tab.</span>
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Waivers</h2>
            {edit && (
              <Btn size="sm" icon="plus" onClick={() => setDlg({ k: 'waiver', w: null })}>
                New waiver
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {pol.waivers.map((w) => {
              const n = usesWaiver(w);
              return (
                <div className="list-row" key={w.id}>
                  <span className="ico-tile">
                    <Icon n="doc" />
                  </span>
                  <span className="grow">
                    <b>{w.name}</b>
                    <span className="sub" style={{ display: 'block' }}>
                      v{w.version} · signed by {num(w.signed)} guests · {waiverTours(w)}
                    </span>
                  </span>
                  {edit && (
                    <Btn size="sm" onClick={() => setDlg({ k: 'waiver', w })}>
                      Edit
                    </Btn>
                  )}
                </div>
              );
            })}
            {!pol.waivers.length && <p className="muted" style={{ padding: 16 }}>No waivers yet.</p>}
          </div>
        </section>
        <fieldset disabled={!edit} className="card pad" style={{ minWidth: 0 }}>
          <Sec title="Checkout" sub="Fields every order asks for.">
            <ToggleRow title="Mobile number" sub="Required for day-of texts" on={ck.mobile} onChange={(x) => setCk({ ...ck, mobile: x })} />
            <ToggleRow title="Marketing opt-in checkbox" sub="Unchecked by default" on={ck.marketing} onChange={(x) => setCk({ ...ck, marketing: x })} />
            <ToggleRow title="Names for every guest" sub="Needed for waivers and manifests" on={ck.guestNames} onChange={(x) => setCk({ ...ck, guestNames: x })} />
          </Sec>
          <Sec title="Legal pages" sub="Linked from checkout and your site footer.">
            <div className="row tight">
              {['Terms of service', 'Privacy policy', 'Cancellation policy'].map((x) => (
                <button key={x} type="button" className="chip" onClick={() => go(`${base}/websites`)}>
                  {x}
                </button>
              ))}
            </div>
          </Sec>
        </fieldset>
      </div>
      {dlg?.k === 'pol' && <PolicyModal p={dlg.p} isDefault={dlg.p?.id === pol.defaultCancel} onClose={() => setDlg(null)} onSave={(p, makeDefault) => savePol({ cancel: dlg.p ? pol.cancel.map((x) => (x.id === p.id ? p : x)) : [...pol.cancel, p], ...(makeDefault ? { defaultCancel: p.id } : {}) })} onDelete={dlg.p && dlg.p.id !== pol.defaultCancel && !usesPolicy(dlg.p.id) ? () => savePol({ cancel: pol.cancel.filter((x) => x.id !== dlg.p!.id) }) : undefined} />}
      {dlg?.k === 'text' && <WordingModal label={wording.find((w) => w[0] === dlg.key)![2]} v={pol[dlg.key]} onClose={() => setDlg(null)} onSave={(v) => savePol({ [dlg.key]: v })} />}
      {dlg?.k === 'waiver' && <WaiverModal w={dlg.w} tours={live} onClose={() => setDlg(null)} onSave={(w) => savePol({ waivers: dlg.w ? pol.waivers.map((x) => (x.id === w.id ? w : x)) : [...pol.waivers, w] })} />}
    </>
  );
}

function PolicyModal({ p, isDefault, onClose, onSave, onDelete }: { p: CancelPolicy | null; isDefault: boolean; onClose: () => void; onSave: (p: CancelPolicy, makeDefault: boolean) => Promise<unknown>; onDelete?: () => Promise<unknown> }) {
  const [v, setV] = useState<CancelPolicy>(p ?? { id: '', name: '', tiers: [{ hours: 24, pct: 100 }, { hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: '' });
  const [def, setDef] = useState(isDefault);
  const { busy, run } = useBusy();
  const tiers = [...v.tiers].sort((x, y) => y.hours - x.hours);
  const setTier = (i: number, t: Partial<CancelPolicy['tiers'][number]>) => setV({ ...v, tiers: tiers.map((x, j) => (j === i ? { ...x, ...t } : x)) });
  const summary = policySentence(v);
  return (
    <Modal
      wide
      title={p ? `Edit ${p.name} policy` : 'New cancellation policy'}
      onClose={onClose}
      foot={
        <>
          {onDelete && (
            <Btn kind="ghost danger" onClick={() => run(async () => (await onDelete(), onClose()), 'Policy deleted')}>
              Delete
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!v.name.trim() || !v.tiers.length} onClick={() => run(async () => (await onSave({ ...v, id: v.id || `${slugId(v.name)}-${Date.now().toString(36)}`, name: v.name.trim(), tiers, summary }, def), onClose()), 'Policy saved · applies to new bookings')}>
            Save policy
          </Btn>
        </>
      }
    >
      <Field label="Name">
        <input className="in" value={v.name} placeholder="e.g. Holiday strict" onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <div className="field">
        <label>Refund rules</label>
        <div className="card">
          {tiers.map((t, i) => (
            <div className="item-row" key={i}>
              <span>If cancelled at least</span>
              <select className="sel" style={{ width: 'auto', height: 34 }} value={t.hours} onChange={(e) => setTier(i, { hours: Number(e.target.value) })}>
                {[...new Set([...HOURS, t.hours])].sort((x, y) => x - y).map((h) => (
                  <option key={h} value={h}>
                    {hoursLabel(h)}
                  </option>
                ))}
              </select>
              <span>before, refund</span>
              <div className="affix" style={{ width: 96 }}>
                <input className="in" value={String(t.pct)} inputMode="numeric" onChange={(e) => setTier(i, { pct: Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                <span className="after">%</span>
              </div>
              <Btn size="sm" kind="ghost" icon="x" title="Remove" disabled={tiers.length < 2} onClick={() => setV({ ...v, tiers: tiers.filter((_, j) => j !== i) })} />
            </div>
          ))}
        </div>
        <div>
          <Btn size="sm" kind="ghost" icon="plus" disabled={tiers.length >= 8} onClick={() => setV({ ...v, tiers: [...tiers, { hours: 0, pct: 0 }] })}>
            Add step
          </Btn>
        </div>
      </div>
      <ToggleRow title="Weather guarantee" sub="Always full refund when you cancel" on={v.weatherFull} onChange={(x) => setV({ ...v, weatherFull: x })} />
      <ToggleRow title="Refund fees too" sub="Harbor fee and booking fees" on={v.refundFees} onChange={(x) => setV({ ...v, refundFees: x })} />
      <ToggleRow title="Offer gift card credit instead" sub="Guests may choose 110% as credit" on={v.creditOption} onChange={(x) => setV({ ...v, creditOption: x })} />
      {!isDefault && <ToggleRow title="Make this the default" sub="Tours without their own policy use it" on={def} onChange={setDef} />}
      <div className="sumbox">
        <span className="notice">Guests will read</span>
        <span>{summary}</span>
      </div>
    </Modal>
  );
}

function WordingModal({ label, v: v0, onClose, onSave }: { label: string; v: { title: string; html: string }; onClose: () => void; onSave: (v: { title: string; html: string }) => Promise<unknown> }) {
  const [v, setV] = useState(v0);
  const { busy, run } = useBusy();
  return (
    <Modal
      wide
      title={`Default ${label.toLowerCase()}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} onClick={() => run(async () => (await onSave(v), onClose()), 'Default wording saved')}>
            Save
          </Btn>
        </>
      }
    >
      <Field label="Title">
        <input className="in" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Field>
      <div className="field">
        <label>Content</label>
        <RichText value={v.html} onChange={(html) => setV({ ...v, html })} label={label} />
      </div>
      <p className="notice">Changes apply to every tour using the default. Past bookings keep the wording they agreed to.</p>
    </Modal>
  );
}

const WAIVER_FIELDS: [keyof Waiver['fields'], string][] = [
  ['dob', 'Date of birth'],
  ['emergency', 'Emergency contact'],
  ['medical', 'Medical conditions'],
  ['photo', 'Photo release'],
  ['initials', 'Initials on each section'],
  ['id', 'Upload ID']
];
function WaiverModal({ w, tours, onClose, onSave }: { w: Waiver | null; tours: Tour[]; onClose: () => void; onSave: (w: Waiver) => Promise<unknown> }) {
  const [v, setV] = useState<Waiver>(w ?? { id: '', name: '', version: 1, html: '<p><b>Release of liability.</b> </p>', fields: { dob: true, emergency: true, medical: false, photo: true, initials: false, id: false }, scope: 'all', tourIds: [], signed: 0 });
  const { busy, run } = useBusy();
  const changed = !!w && v.html !== w.html;
  return (
    <Modal
      wide
      title={w ? w.name : 'New waiver'}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!v.name.trim()} onClick={() => run(async () => (await onSave({ ...v, id: v.id || `${slugId(v.name)}-${Date.now().toString(36)}`, name: v.name.trim(), version: changed ? v.version + 1 : v.version }), onClose()), 'Waiver saved')}>
            Save waiver
          </Btn>
        </>
      }
    >
      <Field label="Name">
        <input className="in" value={v.name} placeholder="e.g. Zipline release" onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <div className="field">
        <label>Waiver text</label>
        <RichText value={v.html} onChange={(html) => setV({ ...v, html })} minHeight={150} label="Waiver text" />
      </div>
      <div className="field">
        <label>Guests also fill in</label>
        <div className="grid g2" style={{ gap: 8 }}>
          {WAIVER_FIELDS.map(([k, l]) => (
            <Check key={k} label={l} on={v.fields[k]} onChange={(x) => setV({ ...v, fields: { ...v.fields, [k]: x } })} />
          ))}
        </div>
      </div>
      <Field label="Used by" hint="Pick the waiver on each tour’s Disclaimers & policies tab.">
        <input className="in" readOnly value={tours.filter((t) => t.policies.waiver === v.id).map((t) => t.name).join(', ') || 'No tours yet'} />
      </Field>
      {w && (
        <Callout tone="info" icon="history">
          {changed ? (
            <>
              Saving creates <b>version {v.version + 1}</b>. Guests who already signed v{v.version} don’t sign again.
            </>
          ) : (
            <>Editing the text creates a new version. Guests who already signed keep the version they signed.</>
          )}
        </Callout>
      )}
    </Modal>
  );
}

/* ================= Developers ================= */

type KeyRow = { id: string; name: string; prefix: string; scope: 'read' | 'write'; lastUsedAt: string | null; createdBy: string; createdAt: string };
type HookRow = { id: string; url: string; events: string[]; on: boolean; lastStatus: number | null; lastAt: string | null; createdAt: string; success7: number | null; sent7: number; retrying: number };

/** "sk_test_ab12…3Asz" as "sk_test_••••••••3Asz". */
const maskKey = (prefix: string) => `${/^[a-z]+_(test|live)_/.exec(prefix)?.[0] ?? ''}••••••••${prefix.slice(-4)}`;
/** Share of sends that succeeded, to one decimal; only a perfect week shows 100%. */
const successPct = (x: number) => (x >= 1 ? '100%' : `${Math.min(99.9, Math.round(x * 1000) / 10).toFixed(1)}%`);

function Developers() {
  const { a, acct } = useAcct();
  const toast = useToast();
  const confirm = useConfirm();
  const keys = useLoad((s) => get<KeyRow[]>(a('/api-keys'), s), []);
  const hooks = useLoad((s) => get<HookRow[]>(a('/webhooks'), s), []);
  const [dlg, setDlg] = useState<null | 'key' | 'hook' | { secret: string }>(null);
  const canKey = ['owner', 'admin'].includes(acct.role);
  const apiBase = useMemo(() => (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8787', []);
  const act = async (fn: () => Promise<unknown>, ok: string, reload: () => void) => {
    try {
      await fn();
      toast(ok);
      reload();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  // Retrying: a failed send is waiting for its next try. Failing: the last send failed and no retries are left.
  const health = (h: HookRow) =>
    !h.on ? ['Paused', 'mute'] : h.retrying ? ['Retrying', 'warn'] : h.lastStatus == null ? ['No deliveries yet', 'mute'] : h.lastStatus >= 200 && h.lastStatus < 300 ? ['Healthy', 'ok'] : ['Failing', 'danger'];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: acct.account.timezone }).format(new Date());
  const example = `curl ${apiBase}/v1${a('/departures')}?date=${today} \\\n  -H "Authorization: Bearer sk_test_…"`;
  return (
    <>
      <Head title="Developers & API" sub="Build on Makana: read availability, create bookings and get events in your own systems." />
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>API keys</h2>
            {canKey && (
              <Btn size="sm" icon="key" onClick={() => setDlg('key')}>
                Create key
              </Btn>
            )}
          </div>
          <div className="card-b flush">
            {!keys.data ? (
              <Wait d={keys} />
            ) : (
              <Table<KeyRow>
                id="keys"
                rows={keys.data}
                sortable={false}
                empty={<p className="muted" style={{ padding: 16 }}>No API keys yet.</p>}
                cols={[
                  { l: 'Name', f: (k) => <><b>{k.name}</b><span className="sub">{k.scope === 'write' ? 'Read and write · acts as a Sales rep' : 'Read only · acts as an Accountant'}</span></> },
                  { l: 'Key', f: (k) => <code>{maskKey(k.prefix)}</code> },
                  { l: 'Last used', f: (k) => (k.lastUsedAt ? rel(k.lastUsedAt) : 'Never') },
                  {
                    l: '',
                    r: true,
                    ns: true,
                    f: (k) =>
                      canKey && (
                        <Btn
                          size="sm"
                          kind="ghost danger"
                          onClick={async () => {
                            if (await confirm({ title: `Revoke “${k.name}”?`, body: <p>Anything using this key stops working right away.</p>, ok: 'Revoke key', danger: true })) act(() => api('DELETE', a(`/api-keys/${k.id}`)), 'Key revoked', keys.reload);
                          }}
                        >
                          Revoke
                        </Btn>
                      )
                  }
                ]}
              />
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>Webhooks</h2>
            <Btn size="sm" icon="plus" onClick={() => setDlg('hook')}>
              Add endpoint
            </Btn>
          </div>
          <div className="card-b flush">
            {!hooks.data ? (
              <Wait d={hooks} />
            ) : (
              <Table<HookRow>
                id="hooks"
                rows={hooks.data}
                sortable={false}
                empty={<p className="muted" style={{ padding: 16 }}>No endpoints yet.</p>}
                cols={[
                  { l: 'Endpoint', f: (h) => <code>{h.url}</code> },
                  { l: 'Events', f: (h) => h.events.join(', ') },
                  { l: 'Success, 7 d', r: true, f: (h) => (h.success7 == null ? '—' : <span title={`${h.sent7} sends in the last 7 days${h.lastStatus == null ? '' : ` · last: ${h.lastStatus === 0 ? 'no response' : `HTTP ${h.lastStatus}`}${h.lastAt ? `, ${rel(h.lastAt)}` : ''}`}`}>{successPct(h.success7)}</span>) },
                  { l: 'Status', f: (h) => <Pill tone={health(h)[1]}>{health(h)[0]}</Pill> },
                  {
                    l: '',
                    r: true,
                    ns: true,
                    f: (h) => (
                      <PopMenu
                        align="right"
                        items={[
                          { label: 'Send test event', icon: 'send', onClick: () => act(async () => { const r = await api<{ status: number }>('POST', a(`/webhooks/${h.id}/test`)); if (!r.status || r.status >= 300) throw new Error(r.status ? `Your endpoint answered HTTP ${r.status}` : 'Your endpoint didn’t answer'); }, 'Test event delivered', hooks.reload) },
                          { label: h.on ? 'Pause' : 'Resume', icon: h.on ? 'pause' : 'play', onClick: () => act(() => api('PATCH', a(`/webhooks/${h.id}`), { on: !h.on }), h.on ? 'Endpoint paused' : 'Endpoint resumed', hooks.reload) },
                          'sep',
                          {
                            label: 'Delete',
                            icon: 'trash',
                            danger: true,
                            onClick: async () => {
                              if (await confirm({ title: 'Delete this endpoint?', body: <p>Events stop going to {h.url} right away.</p>, ok: 'Delete', danger: true })) act(() => api('DELETE', a(`/webhooks/${h.id}`)), 'Endpoint deleted', hooks.reload);
                            }
                          }
                        ]}
                        trigger={({ toggle, ref }) => (
                          <button type="button" className="btn sm ghost" aria-label="Endpoint options" onClick={toggle} ref={ref}>
                            <Icon n="more" />
                          </button>
                        )}
                      />
                    )
                  }
                ]}
              />
            )}
          </div>
        </section>
        <Card title="Example: list today’s departures">
          <div className="code">
            <button className="copy" type="button" onClick={() => copyText(example, toast, 'Example copied')}>
              Copy
            </button>
            <span className="c"># Departures and open seats for a day</span>
            {'\n'}curl {apiBase}/v1{a('/departures')}?date={today} \{'\n'}
            {'  '}-H <span className="s">"Authorization: Bearer sk_test_…"</span>
          </div>
        </Card>
      </div>
      {dlg === 'key' && <KeyModal onClose={() => setDlg(null)} onCreated={(secret) => (keys.reload(), setDlg({ secret }))} />}
      {dlg === 'hook' && <HookModal onClose={() => setDlg(null)} onDone={hooks.reload} />}
      {dlg && typeof dlg === 'object' && (
        <Modal
          title="Copy your secret key"
          onClose={() => setDlg(null)}
          foot={
            <Btn kind="primary" onClick={() => setDlg(null)}>
              I’ve saved it
            </Btn>
          }
        >
          <Callout tone="warn" icon="key">
            <b>This is the only time you’ll see this key.</b> Store it in your password manager or server secrets. If you lose it, create a new one.
          </Callout>
          <div className="row" style={{ flexWrap: 'nowrap', border: '1px solid var(--line)', borderRadius: 10, padding: '8px 8px 8px 12px' }}>
            <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{dlg.secret}</code>
            <Btn size="sm" icon="copy" onClick={() => copyText(dlg.secret, toast, 'Key copied')}>
              Copy
            </Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

function KeyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (secret: string) => void }) {
  const { a } = useAcct();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'write'>('read');
  const { busy, run } = useBusy();
  return (
    <Modal
      title="Create API key"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!name.trim()}
            onClick={() =>
              run(async () => {
                const k = await api<{ secret: string }>('POST', a('/api-keys'), { name: name.trim(), scope });
                onCreated(k.secret);
              })
            }
          >
            Create key
          </Btn>
        </>
      }
    >
      <Field label="Name">
        <input className="in" value={name} placeholder="e.g. QuickBooks sync" onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <div className="field">
        <label>Access</label>
        <div className="stack sm">
          <label className={`opt ${scope === 'read' ? 'on' : ''}`}>
            <input type="radio" name="scope" checked={scope === 'read'} onChange={() => setScope('read')} />
            <span>
              <b>Read only</b>
              <span>Sees orders, bookings, customers, tours and reports, like the Accountant role</span>
            </span>
          </label>
          <label className={`opt ${scope === 'write' ? 'on' : ''}`}>
            <input type="radio" name="scope" checked={scope === 'write'} onChange={() => setScope('write')} />
            <span>
              <b>Read and write</b>
              <span>Also creates bookings and orders, like the Sales rep role</span>
            </span>
          </label>
        </div>
      </div>
    </Modal>
  );
}

function HookModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const [url, setUrl] = useState('');
  const [ev, setEv] = useState<string[]>(['booking.created', 'booking.updated', 'order.refunded']);
  const { busy, run } = useBusy();
  return (
    <Modal
      title="Add webhook endpoint"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!/^https:\/\/\S+$/.test(url.trim()) || !ev.length}
            onClick={() =>
              run(async () => {
                await api('POST', a('/webhooks'), { url: url.trim(), events: ev });
                onDone();
                onClose();
              }, 'Endpoint added')
            }
          >
            Add endpoint
          </Btn>
        </>
      }
    >
      <Field label="URL" hint="Must use https">
        <input className="in" value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
      </Field>
      <div className="field">
        <label>Events</label>
        <div className="grid g2" style={{ gap: 8 }}>
          {WEBHOOK_EVENTS.map((e) => (
            <Check key={e} label={<code>{e}</code>} on={ev.includes(e)} onChange={(x) => setEv(x ? [...ev, e] : ev.filter((y) => y !== e))} />
          ))}
        </div>
      </div>
      <p className="notice">Each request is signed with a secret so you can check it came from Makana.</p>
    </Modal>
  );
}

/* ================= Makana plan ================= */

type Invoice = { id: string; number: string; periodStart: string | null; periodEnd: string | null; total: number; paid: number; remaining: number; status: 'open' | 'paid' | 'void' | 'uncollectible'; attempts: number; nextAttempt: string | null; reason: string; url: string; pdf: string; created: string };
type Billing = {
  plan: Plan;
  plans: Plan[];
  usage: { sites: number; seats: number; texts: number; textLimit: number };
  billing: Omit<PlanBilling, 'pending'> & { pending: { plan: string; at: string } | null; trialDays: number };
  invoices: Invoice[];
  payments: { kind: 'fake' | 'stripe'; publishableKey: string };
};
/** "Dec 14, 2026" */
const longDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const shortDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover' };

function Billing() {
  const { a, acct, reloadMe } = useAcct();
  const d = useLoad((s) => get<Billing>(a('/billing'), s), []);
  const [allInv, setAllInv] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const { busy, run } = useBusy();
  const confirm = useConfirm();
  const toast = useToast();
  if (!d.data) return <Wait d={d} />;
  const { plan, plans, usage, invoices, billing: b } = d.data;
  const owner = acct.role === 'owner';
  const order = plans.map((p) => p.id);
  const trial = b.status === 'trialing';
  const free = trial || b.status === 'paused';
  const pendingPlan = b.pending ? plans.find((p) => p.id === b.pending!.plan) : undefined;
  const failing = b.status === 'past_due' || b.status === 'unpaid';
  const due = invoices.filter((i) => i.status === 'open').reduce((s, i) => s + i.remaining, 0);
  const nextTry = invoices.find((i) => i.status === 'open' && i.nextAttempt)?.nextAttempt;
  const after = () => {
    d.reload();
    reloadMe();
  };
  const change = async (p: Plan) => {
    const up = order.indexOf(p.id) > order.indexOf(plan.id);
    const keep = p.id === plan.id;
    const body = keep
      ? `You stay on ${p.name} and the switch to ${pendingPlan?.name} on ${longDate(b.pending?.at)} is cancelled.`
      : free
        ? `Starts today${trial ? `, free until your trial ends on ${longDate(b.trialEnd)}` : ''}. Then ${usd(p.monthly)} a month, and your booking fee becomes ${p.feePct}%.`
        : up
          ? `Starts today. You pay the difference for the rest of this month, then ${usd(p.monthly)} a month. Your booking fee drops to ${p.feePct}%.`
          : `Starts at your next billing date, ${longDate(b.periodEnd)}. Until then you keep ${plan.name}. Then ${usd(p.monthly)} a month, your booking fee becomes ${p.feePct}%, and the plan allows ${p.sites >= 1000 ? 'unlimited' : p.sites} website${p.sites === 1 ? '' : 's'} and ${p.seats >= 1000 ? 'unlimited' : p.seats} team seats.`;
    if (!(await confirm({ title: keep ? `Keep ${p.name}?` : `${up ? 'Upgrade' : 'Downgrade'} to ${p.name}?`, body: <p>{body}</p>, ok: keep ? `Keep ${p.name}` : up ? (free ? 'Upgrade' : 'Upgrade now') : 'Downgrade' }))) return;
    await run(async () => {
      const r = await api<{ effective: string }>('POST', a('/plan'), { plan: p.id });
      toast(keep ? `Staying on ${p.name}` : r.effective === 'now' ? `${up ? 'Upgraded' : 'Changed'} to ${p.name}` : `Downgrade scheduled for ${longDate(r.effective)}`);
      after();
    });
  };
  const payNow = () =>
    run(async () => {
      await api('POST', a('/billing/pay'));
      toast('Paid · thanks!');
      after();
    });
  const start = () =>
    run(async () => {
      const r = await api<{ status: string }>('POST', a('/billing/start'));
      toast(r.status === 'trialing' ? 'Free trial started' : 'Plan started');
      after();
    });
  const lim = (n: number) => (n >= 1000 ? 'Unlimited' : num(n));
  const cardBtn = owner && (
    <Btn size="sm" kind={b.card ? '' : 'primary'} icon="card" onClick={() => setCardOpen(true)}>
      {b.card ? 'Update card' : 'Add card'}
    </Btn>
  );
  const notice =
    b.status === 'none' ? (
      <Callout tone="warn" icon="wallet">
        <b>Your plan hasn’t started.</b> {owner ? 'Start it to begin your free trial.' : 'The owner can start it here.'}
      </Callout>
    ) : b.status === 'canceled' || b.status === 'incomplete_expired' ? (
      <Callout tone="danger" icon="alert">
        <b>Your subscription ended.</b> We couldn’t collect your plan payment. {owner ? `${b.card ? 'Check your card, then' : 'Add a card, then'} start your plan again.` : 'The owner can start it again here.'}
      </Callout>
    ) : b.status === 'paused' ? (
      <Callout tone="warn" icon="wallet">
        <b>Your free trial ended.</b> Your plan is paused until {owner ? 'you add' : 'the owner adds'} a card. The first month, {usd2(b.amount)}, is charged then.
      </Callout>
    ) : failing ? (
      <Callout tone="danger" icon="alert">
        <b>Your last payment{due ? ` of ${usd2(due)}` : ''} failed.</b> {nextTry ? `We’ll try your card again on ${longDate(nextTry)}.` : 'We won’t try again automatically.'} {owner ? 'Update your card or pay now.' : 'The owner can update the card here.'}
      </Callout>
    ) : trial ? (
      <Callout tone="info" icon="clock">
        <b>Free trial until {longDate(b.trialEnd)}.</b> {b.card ? `Your card ending ${b.card.last4} is charged ${usd2(b.amount)} then.` : `Add a card before then to keep your plan. Without one, it pauses.`}
        {b.coupon?.waits ? ` ${b.coupon.name} (${b.coupon.percentOff}% off) starts with your first payment.` : ''}
      </Callout>
    ) : null;
  return (
    <>
      <Head title="Makana plan" sub="Your subscription to Makana.">
        {owner && (b.status === 'none' || b.status === 'canceled' || b.status === 'incomplete_expired') && (
          <Btn kind="primary" busy={busy} onClick={start}>
            Start plan
          </Btn>
        )}
        {owner && failing && due > 0 && (
          <Btn kind="primary" busy={busy} onClick={payNow}>
            Pay {usd2(due)} now
          </Btn>
        )}
      </Head>
      <div className="stack">
        {notice}
        {b.pending && pendingPlan && (
          <Callout tone="info" icon="calendar">
            <b>Switching to {pendingPlan.name} on {longDate(b.pending.at)}.</b> Until then you keep {plan.name} and its {plan.feePct}% booking fee.{' '}
            {owner && (
              <Btn size="sm" kind="ghost" busy={busy} onClick={() => change(plan)}>
                Keep {plan.name}
              </Btn>
            )}
          </Callout>
        )}
        <div className={`grid ${plans.length >= 4 ? 'g4' : 'g3'}`}>
          {plans.map((p) => {
            const cur = p.id === plan.id;
            const next = p.id === b.pending?.plan;
            return (
              <div key={p.id} className="card pad stack sm" style={cur ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' } : undefined}>
                <div className="row between">
                  <h3>{p.name}</h3>
                  {cur && <Pill tone="accent">{trial ? 'Trial' : 'Current'}</Pill>}
                  {next && <Pill tone="info">From {shortDate(b.pending?.at)}</Pill>}
                </div>
                <div>
                  <span style={{ font: '700 28px var(--display)' }}>{usd(p.monthly)}</span>
                  <span className="muted"> / month</span>
                </div>
                <div className="muted" style={{ fontSize: 13 }}>
                  + {p.feePct}% per booking
                </div>
                {(p.features.length ? p.features : [`${lim(p.sites)} website${p.sites === 1 ? '' : 's'}`, `${lim(p.seats)} team seats`]).map((x) => (
                  <div className="row tight" key={x} style={{ fontSize: 13.5 }}>
                    <Icon n="check" cls="sm" />
                    {x}
                  </div>
                ))}
                {!cur && !next && owner && b.status !== 'none' && (
                  <Btn size="sm" busy={busy} onClick={() => change(p)}>
                    {order.indexOf(p.id) > order.indexOf(plan.id) ? 'Upgrade' : 'Downgrade'}
                  </Btn>
                )}
              </div>
            );
          })}
        </div>
        <Card title="Payment method" actions={cardBtn}>
          <div className="row" style={{ gap: 12 }}>
            <span className="ico-tile">
              <Icon n="card" />
            </span>
            <span className="grow">
              {b.card ? (
                <>
                  <b>
                    {BRANDS[b.card.brand] ?? 'Card'} ending {b.card.last4}
                  </b>
                  <span className="sub" style={{ display: 'block' }}>
                    Expires {String(b.card.expMonth).padStart(2, '0')}/{String(b.card.expYear).slice(-2)}
                    {b.periodEnd && b.status === 'active' ? ` · next charge ${longDate(b.periodEnd)}` : ''}
                  </span>
                </>
              ) : (
                <>
                  <b>No card on file</b>
                  <span className="sub" style={{ display: 'block' }}>
                    {trial ? `Not needed until your trial ends on ${longDate(b.trialEnd)}.` : 'Needed to pay for your plan.'}
                  </span>
                </>
              )}
            </span>
            {b.coupon && !b.coupon.waits && (!b.coupon.until || Date.parse(b.coupon.until) > Date.now()) && (
              <Pill tone="ok">
                {b.coupon.name} · {b.coupon.percentOff}% off{b.coupon.until ? ` until ${shortDate(b.coupon.until)}` : ''}
              </Pill>
            )}
          </div>
          <p className="notice" style={{ marginTop: 10 }}>
            Your plan is billed by Makana through Stripe. Booking fees are separate: they’re taken from each payment before payout.
          </p>
        </Card>
        <Card title="Usage this month">
          {(
            [
              ['Websites', usage.sites, plan.sites],
              ['Team seats', usage.seats, plan.seats],
              ['Text messages', usage.texts, usage.textLimit]
            ] as [string, number, number][]
          ).map(([l, v, m]) => (
            <div key={l} style={{ display: 'grid', gridTemplateColumns: '140px 1fr max-content', gap: 12, alignItems: 'center', padding: '6px 0' }}>
              <span>{l}</span>
              <Meter v={m ? v / m : 0} />
              <span className="num muted">
                {num(v)} / {m >= 1000 && l !== 'Text messages' ? 'Unlimited' : m === 0 ? 'Not included' : num(m)}
              </span>
            </div>
          ))}
        </Card>
        <section className="card">
          <div className="card-h">
            <h2>Invoices</h2>
          </div>
          <div className="card-b flush">
            <Table<Invoice>
              id="invoices"
              rows={allInv ? invoices : invoices.slice(0, 3)}
              sortable={false}
              empty={<p className="muted" style={{ padding: 16 }}>{trial ? `Your first invoice comes when your trial ends on ${longDate(b.trialEnd)}.` : 'No invoices yet.'}</p>}
              cols={[
                {
                  l: 'Invoice',
                  f: (r) =>
                    r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer">
                        {r.number || r.id}
                      </a>
                    ) : (
                      r.number || r.id
                    )
                },
                { l: 'Period', f: (r) => (r.reason === 'subscription_create' && r.total === 0 ? `Free trial · ${shortDate(r.periodStart)} – ${longDate(r.periodEnd)}` : r.reason === 'subscription_update' ? `Plan change · ${longDate(r.created)}` : r.periodStart ? `${shortDate(r.periodStart)} – ${longDate(r.periodEnd)}` : longDate(r.created)) },
                { l: 'Amount', r: true, f: (r) => usd2(r.total) },
                {
                  l: 'Status',
                  f: (r) =>
                    r.status === 'paid' ? (
                      <Pill tone="ok">Paid</Pill>
                    ) : r.status === 'open' ? (
                      <Pill tone={r.attempts ? 'danger' : 'warn'}>{r.attempts ? 'Failed' : 'Due'}</Pill>
                    ) : r.status === 'void' ? (
                      <Pill>Void</Pill>
                    ) : (
                      <Pill tone="danger">Unpaid</Pill>
                    )
                }
              ]}
            />
          </div>
          {invoices.length > 3 && !allInv && (
            <div className="card-f">
              <Btn kind="ghost" size="sm" onClick={() => setAllInv(true)}>
                Show all {invoices.length} invoices
              </Btn>
            </div>
          )}
        </section>
      </div>
      {cardOpen && (
        <PlanCardModal
          payments={d.data.payments}
          title={b.card ? 'Update card' : 'Add card'}
          note={b.status === 'paused' ? `Saving starts your plan and charges ${usd2(b.amount)} now.` : failing && due ? `Saving pays the ${usd2(due)} that’s due.` : trial ? `Nothing is charged until your trial ends on ${longDate(b.trialEnd)}.` : 'Used for your next invoice.'}
          onClose={() => setCardOpen(false)}
          onSave={async (pm) => {
            const r = await api<{ error: string; status: string }>('POST', a('/billing/card'), pm);
            setCardOpen(false);
            if (r.error) toast(`Card saved, but ${r.error.charAt(0).toLowerCase()}${r.error.slice(1)}`, 'alert');
            else toast(b.status === 'paused' ? 'Card saved · your plan is active' : failing ? 'Card saved · paid' : 'Card saved');
            after();
          }}
        />
      )}
    </>
  );
}

/** The card for the Makana plan: Stripe's card field (Makana's own account), with the bank's 3D Secure check when asked. */
function PlanCardModal({ payments, title, note, onClose, onSave }: { payments: Billing['payments']; title: string; note: string; onClose: () => void; onSave: (pm: Record<string, unknown>) => Promise<void> }) {
  const card = useRef<CardHandle | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const go = async () => {
    setBusy(true);
    try {
      const pm = await card.current!.read();
      try {
        await onSave(pm);
      } catch (e) {
        const det = (e as ApiError).details as { action?: string; clientSecret?: string } | undefined;
        if (det?.action !== 'authenticate' || !det.clientSecret) throw e;
        await onSave({ setupIntent: await card.current!.confirmSetup(det.clientSecret) });
      }
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
    setBusy(false);
  };
  return (
    <Modal
      title={title}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="card" busy={busy} onClick={go}>
            Save card
          </Btn>
        </>
      }
    >
      <CardFields setup={{ payments: { kind: payments.kind, publishableKey: payments.publishableKey, status: 'enabled' } }} handle={card} />
      <p className="notice">{note}</p>
    </Modal>
  );
}

/* ================= Audit log ================= */

type AuditRow = { id: string; who: string; what: string; ip: string; at: string };

function Audit() {
  const { a, tz } = useAcct();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const d = useLoad((s) => get<AuditRow[]>(`${a('/audit')}?limit=300${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, s), [dq]);
  return (
    <>
      <Head title="Audit log" sub="Who changed what. Kept for 2 years and exportable for your accountant." />
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" value={q} placeholder="Person, action or record" onChange={(e) => setQ(e.target.value)} />
          </div>
          <span className="spacer" />
          <Btn size="sm" icon="download" onClick={() => download(`${a('/audit')}?format=csv${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, 'audit-log.csv').catch((e) => toast((e as Error).message, 'alert'))}>
            Export
          </Btn>
        </div>
        {!d.data ? (
          <Wait d={d} />
        ) : (
          <Table<AuditRow>
            id="audit"
            rows={d.data}
            sort={[0, 'desc']}
            empty={<p className="muted" style={{ padding: 16 }}>Nothing matches.</p>}
            cols={[
              { l: 'When', f: (r) => <span className="nowrap" title={stampIn(r.at, tz)}>{rel(r.at)}</span>, s: (r) => r.at, dt: true },
              { l: 'Who', f: (r) => <span className="who-cell"><Avatar name={r.who} cls="sm" /><b>{r.who}</b></span>, s: (r) => r.who },
              { l: 'Action', f: (r) => r.what, s: (r) => r.what },
              { l: 'IP', f: (r) => <code>{r.ip || '—'}</code>, ns: true }
            ]}
          />
        )}
      </section>
    </>
  );
}
