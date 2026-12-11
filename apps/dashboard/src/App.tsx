import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { addDays, fmtDay, time12 } from '@makana/core/calc';
import { api, get, onAuthChange, signOut, signedIn, type AccountInfo, type Me } from './api.ts';
import { Login } from './Login.tsx';
import { Avatar, Btn, ConfirmHost, Drawer, ErrorBox, Field, Icon, Link, Loading, Logo, Modal, Pill, PopMenu, Router, Thumb, Toasts, match, useLoad, useRoute, useToast, type MenuEntry } from './ui.tsx';
import { AcctContext, MeContext, SharedDialogs, useAcct, useMe, useShared, type AcctCtx } from './shared.tsx';
import type { Departure } from './kit.tsx';
import { usd2, num } from './kit.tsx';
import { Overview } from './pages/Overview.tsx';
import { Pos } from './pages/Pos.tsx';
import { OrderPage, Orders } from './pages/Orders.tsx';
import { BookingPage, Bookings } from './pages/Bookings.tsx';
import { Customers } from './pages/Customers.tsx';
import { Partners } from './pages/Partners.tsx';
import { Notifications, Promotions, Reports } from './pages/Grow.tsx';
import { RequestAccess, Welcome } from './pages/Onboard.tsx';
import { TourEditor, Tours } from './pages/Tours.tsx';
import { Categories } from './pages/Categories.tsx';
import { MediaLibrary } from './pages/Media.tsx';
import { SitePage, Websites } from './pages/Websites.tsx';
import { Settings } from './pages/Settings.tsx';
import { HqAccounts, HqAudit, HqInfra, HqNotFound, HqOverview, HqPlans, HqRequests, HqSupport } from './pages/Hq.tsx';
import { Editor } from './editor/Editor.tsx';

export { useMe } from './shared.tsx';
/** The current account, for pages. */
export const useAccount = () => useAcct();

export function App() {
  const [authed, setAuthed] = useState(signedIn());
  useEffect(() => onAuthChange(() => setAuthed(signedIn())), []);
  return (
    <Router>
      <Toasts>
        <ConfirmHost>
          <Root authed={authed} />
        </ConfirmHost>
      </Toasts>
    </Router>
  );
}

function Root({ authed }: { authed: boolean }) {
  const { path } = useRoute();
  if (path.startsWith('/request-access')) return <Bare title="Request access"><RequestAccess /></Bare>;
  if (!authed) return <Bare title="Sign in"><Login /></Bare>;
  return <SignedIn />;
}

/** Full-screen pages without the sidebar (sign-in, request access, new account setup). */
function Bare({ children, title }: { children: ReactNode; title: string }) {
  useEffect(() => {
    document.body.classList.add('bare');
    document.title = `${title} · Makana`;
    return () => document.body.classList.remove('bare');
  }, [title]);
  return <div id="bare">{children}</div>;
}

function SignedIn() {
  const me = useLoad(() => get<Me>('/me'), []);
  const { path, go } = useRoute();
  useEffect(() => {
    if (!me.data) return;
    if (path === '/' || path === '' || path.startsWith('/login')) {
      const first = me.data.accounts[0];
      go(first ? `/a/${first.id}` : me.data.user.staff ? '/hq' : '/no-access', true);
    }
  }, [me.data, path, go]);
  if (me.error) return <div style={{ padding: 40 }}><ErrorBox error={me.error} retry={me.reload} /></div>;
  if (!me.data) return <Loading />;
  const a = match('/a/:acct', path.split('?')[0].split('/').slice(0, 3).join('/'));
  return (
    <MeContext.Provider value={{ me: me.data, reload: me.reload }}>
      {a ? <AccountArea id={a.acct} /> : path.startsWith('/hq') && me.data.user.staff ? <HqArea /> : <Shell hq><NoAccess /></Shell>}
    </MeContext.Provider>
  );
}

function NoAccess() {
  const { me } = useMe();
  return (
    <div className="card" style={{ maxWidth: 520, margin: '40px auto', padding: 24, display: 'grid', gap: 10 }}>
      <h2>You’re not on a team yet</h2>
      <p className="muted">
        {me.user.email} isn’t a member of any business on Makana. Ask your account owner to invite you from Settings → Team & roles, or request a new business account.
      </p>
      <div className="row">
        <Link to="/request-access" cls="btn primary">
          Request a business account
        </Link>
        <Btn onClick={() => signOut()}>Sign out</Btn>
      </div>
    </div>
  );
}

/* ---------- account area and routes ---------- */

function AccountArea({ id }: { id: string }) {
  const { me, reload } = useMe();
  const acct = useLoad(() => get<AccountInfo>(`/accounts/${id}`), [id]);
  const [nav, setNav] = useState<{ attention: number; unread: number; image: string | null }>({ attention: 0, unread: 0, image: null });
  const loadNav = useCallback(() => {
    get<{ attention: number; unread: number; image: string | null }>(`/accounts/${id}/nav`).then(setNav, () => {});
  }, [id]);
  const { path } = useRoute();
  useEffect(loadNav, [loadNav, path]);
  const value = useMemo<AcctCtx | null>(() => {
    if (!acct.data) return null;
    const rank = { none: 0, view: 1, full: 2 };
    const info = acct.data;
    return {
      me,
      reloadMe: reload,
      acct: info,
      id,
      name: info.account.name,
      base: `/a/${id}`,
      tz: info.account.timezone,
      role: info.role,
      can: (area, need = 'view') => rank[info.permissions[area] ?? 'none'] >= rank[need],
      a: (p) => `/accounts/${id}${p}`,
      counts: { attention: nav.attention, unread: nav.unread },
      image: nav.image,
      refreshCounts: loadNav
    };
  }, [acct.data, me, reload, id, nav, loadNav]);
  if (acct.error) return <Shell><ErrorBox error={acct.error} retry={acct.reload} /></Shell>;
  if (!value) return <Loading />;
  const rest = path.split('?')[0].slice(`/a/${id}`.length).replace(/\/$/, '') || '/';
  const m = (p: string) => match(p, rest);
  let page: ReactNode;
  let r: Record<string, string> | null;
  const wrap = (node: ReactNode) => (
    <AcctContext.Provider value={value}>
      <SharedDialogs>{node}</SharedDialogs>
    </AcctContext.Provider>
  );
  if ((r = m('/websites/:site/themes/:theme/editor'))) return wrap(<Editor siteId={r.site} themeId={r.theme} />);
  if (rest === '/welcome') return wrap(<Bare title="Set up your account"><Welcome /></Bare>);
  if (rest === '/') page = <Overview />;
  else if (rest === '/pos') page = <Pos />;
  else if (rest === '/orders') page = <Orders />;
  else if ((r = m('/orders/:id'))) page = <OrderPage id={r.id} />;
  else if (rest === '/bookings') page = <Bookings />;
  else if ((r = m('/bookings/:id'))) page = <BookingPage id={r.id} />;
  else if (rest === '/customers') page = <Customers />;
  else if (rest === '/tours') page = <Tours />;
  else if (rest === '/tours/new') page = <Tours create />;
  else if ((r = m('/tours/:id'))) page = <TourEditor key={r.id} id={r.id} />;
  else if (rest === '/categories') page = <Categories />;
  else if (rest === '/partners') page = <Partners />;
  else if (rest === '/media') page = <MediaLibrary />;
  else if (rest === '/websites') page = <Websites />;
  else if ((r = m('/websites/:site'))) page = <SitePage siteId={r.site} />;
  else if (rest === '/promotions') page = <Promotions />;
  else if (rest === '/reports') page = <Reports />;
  else if (rest === '/notifications') page = <Notifications />;
  else if (rest === '/settings') page = <Settings />;
  else if ((r = m('/settings/:section'))) page = <Settings />;
  else page = <NotFound to={value.base} />;
  return wrap(<Shell>{page}</Shell>);
}
const NotFound = ({ to }: { to: string }) => (
  <p className="muted">
    That page doesn’t exist.{' '}
    <Link to={to} cls="a-link">
      Go to the overview
    </Link>
  </p>
);

function HqArea() {
  const { path } = useRoute();
  const here = path.split('?')[0].replace(/\/$/, '');
  return <Shell hq>{here === '/hq/requests' ? <HqRequests /> : here === '/hq/accounts' ? <HqAccounts /> : here === '/hq/infra' ? <HqInfra /> : here === '/hq/support' ? <HqSupport /> : here === '/hq/plans' ? <HqPlans /> : here === '/hq/audit' ? <HqAudit /> : here === '/hq' ? <HqOverview /> : <HqNotFound />}</Shell>;
}

/* ---------- shell ---------- */

type NavItem = [path: string, label: string, icon: string, area?: string, count?: 'attention' | 'unread' | 'requests' | 'tickets'];
const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [['', 'Overview', 'home']] },
  { label: 'Sell', items: [['/pos', 'Point of sale', 'headset', 'pos'], ['/orders', 'Orders', 'receipt', 'orders', 'attention'], ['/bookings', 'Bookings', 'calcheck', 'bookings'], ['/customers', 'Customers', 'users', 'customers']] },
  { label: 'Catalog', items: [['/tours', 'Tours', 'compass', 'catalog'], ['/categories', 'Categories', 'layers', 'catalog'], ['/partners', 'Partners & resale', 'share', 'catalog']] },
  { label: 'Grow', items: [['/websites', 'Websites', 'globe', 'websites'], ['/promotions', 'Promotions', 'gift', 'orders'], ['/reports', 'Reports', 'bars', 'reports']] },
  { label: 'Account', items: [['/notifications', 'Notifications', 'bell', '', 'unread'], ['/settings', 'Settings', 'sliders']] }
];
const HQ_NAV: NavItem[] = [
  ['', 'Platform overview', 'activity'],
  ['/requests', 'Access requests', 'inbox', '', 'requests'],
  ['/accounts', 'Accounts', 'building'],
  ['/infra', 'Domains & services', 'server'],
  ['/support', 'Support', 'buoy', '', 'tickets'],
  ['/plans', 'Plans & fees', 'wallet'],
  ['/audit', 'Audit log', 'history']
];
export const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', sales: 'Sales rep', captain: 'Captain', guide: 'Guide', accountant: 'Accountant', designer: 'Designer' };
const KIND_LABEL: Record<string, string> = { operator: 'Operator', reseller: 'Reseller', both: 'Operator + reseller' };

const railDefault = () => {
  try {
    const pref = localStorage.getItem('makana.sidebar');
    if (pref) return pref === 'rail';
  } catch {
    /* storage blocked */
  }
  return !matchMedia('(hover: none)').matches;
};

function Shell({ children, hq }: { children: ReactNode; hq?: boolean }) {
  const { me } = useMe();
  const ctx = useContext(AcctContext);
  const { path, go } = useRoute();
  const toast = useToast();
  const shared = useShared();
  const [rail, setRail] = useState(railDefault);
  const [overlay, setOverlay] = useState<null | 'cmd' | 'ai' | 'keys' | 'help'>(null);
  const [hqCounts, setHqCounts] = useState({ requests: 0, tickets: 0 });
  useEffect(() => {
    if (hq && me.user.staff) get<{ requests: number; tickets: number }>('/hq/nav').then(setHqCounts, () => {});
  }, [hq, me.user.staff, path]);
  useEffect(() => {
    document.body.classList.toggle('rail', rail);
    document.body.classList.toggle('hq-mode', !!hq);
  }, [rail, hq]);
  useEffect(() => document.body.classList.remove('nav-open'), [path]);
  // Pages open the AI panel with window.dispatchEvent(new Event('makana:ai')).
  useEffect(() => {
    const open = () => setOverlay('ai');
    addEventListener('makana:ai', open);
    return () => removeEventListener('makana:ai', open);
  }, []);
  const toggleRail = useCallback(() => {
    setRail((on) => {
      const next = !on;
      try {
        localStorage.setItem('makana.sidebar', next ? 'rail' : 'open');
      } catch {
        /* storage blocked */
      }
      (document.activeElement as HTMLElement | null)?.blur?.();
      toast(next ? 'Sidebar collapsed · hover the icons to open it' : 'Sidebar kept open', 'sidebar');
      return next;
    });
  }, [toast]);
  const base = ctx?.base ?? '';
  const canPos = !!ctx?.can('pos', 'full');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOverlay('cmd');
        return;
      }
      if (e.key === 'Escape') {
        document.body.classList.remove('nav-open');
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.layer')) return;
      if (e.key === '/') {
        e.preventDefault();
        setOverlay('cmd');
      } else if (e.key === '[') {
        e.preventDefault();
        toggleRail();
      } else if (e.key === '?') {
        e.preventDefault();
        setOverlay('keys');
      } else if (e.key.toLowerCase() === 'n' && !hq && canPos) {
        e.preventDefault();
        go(`${base}/pos`);
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [toggleRail, hq, canPos, base, go]);

  const here = path.split('?')[0];
  const hqActive = (k: string) => (k === '' ? here === '/hq' || here === '/hq/' : here.startsWith(`/hq${k}`));
  const active = (k: string) => (k === '' ? here === base || here === `${base}/` : here === base + k || here.startsWith(`${base + k}/`));
  const supportView = me.user.staff && ctx && !me.accounts.some((a) => a.id === ctx.id);
  const who = me.user.name || me.user.email;
  const roleLabel = hq ? 'Makana staff' : ctx ? ROLE_LABEL[ctx.role] : '';
  const countOf = (k?: NavItem[4]) => (!k ? 0 : k === 'attention' ? (ctx?.counts.attention ?? 0) : k === 'unread' ? (ctx?.counts.unread ?? 0) : hqCounts[k]);
  const navLink = (to: string, on: boolean, [, l, ic, , cnt]: NavItem) => {
    const n = countOf(cnt);
    return (
      <Link key={to} to={to} cls={on ? 'on' : ''}>
        <Icon n={ic} />
        <span className="lbl fade">{l}</span>
        {n > 0 && (
          <span className="count" aria-label={`${n} new`}>
            {n}
          </span>
        )}
      </Link>
    );
  };
  const tabs: [string, string, string, string?][] = hq
    ? [
        ['/hq', 'Overview', 'activity'],
        ['/hq/requests', 'Requests', 'inbox'],
        ['/hq/accounts', 'Accounts', 'building', 'mid'],
        ['/hq/support', 'Support', 'buoy']
      ]
    : [
        [base, 'Home', 'home'],
        [`${base}/bookings`, 'Bookings', 'calcheck'],
        [`${base}/pos`, 'Sell', 'plus', 'mid'],
        [`${base}/orders`, 'Orders', 'receipt']
      ];
  const exitSupport = async () => {
    go('/hq/accounts');
    try {
      await api('POST', '/hq/support/end');
      toast('Support session ended and logged');
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
  };
  return (
    <>
      <div className="app" id="app">
        <aside className="side" aria-label="Sidebar">
          <div className="side-head">
            <Link to={hq ? '/hq' : base || '/'} cls="brand">
              <Logo />
              {/* the white wordmark replaces the "Makana" text; it fades out with the labels when the sidebar is a rail */}
              <img className="brand-word fade" src="/brand/makana-wordmark-white.png" alt="Makana" draggable={false} />
            </Link>
            <button className="pin-btn fade hide-touch" type="button" onClick={toggleRail} title={`${rail ? 'Keep sidebar open' : 'Collapse sidebar'} ( [ )`} aria-label={rail ? 'Keep sidebar open' : 'Collapse sidebar'}>
              <Icon n={rail ? 'pin' : 'collapse'} />
            </button>
          </div>
          <nav className="nav" aria-label="Main">
            {hq ? (
              <>
                <div className="nav-group">
                  <div className="nav-label">Makana HQ</div>
                  {HQ_NAV.map((it) => navLink(`/hq${it[0]}`, hqActive(it[0]), it))}
                </div>
                {me.accounts.length > 0 && (
                  <div className="nav-group">
                    <div className="nav-label">Jump to an account</div>
                    {me.accounts.slice(0, 3).map((a) => navLink(`/a/${a.id}`, false, ['', a.name, 'swap']))}
                  </div>
                )}
              </>
            ) : (
              NAV.map((g, i) => {
                const items = g.items.filter(([, , , area]) => !area || ctx?.can(area));
                if (!items.length) return null;
                return (
                  <div className="nav-group" key={i}>
                    {g.label && <div className="nav-label">{g.label}</div>}
                    {items.map((it) => navLink(base + it[0], active(it[0]), it))}
                  </div>
                );
              })
            )}
          </nav>
          <div className="side-foot">
            <PopMenu
              items={[
                {
                  node: (
                    <div className="me-h">
                      <Avatar name={who} />
                      <span>
                        <b>{who}</b>
                        <span>{me.user.email}</span>
                      </span>
                    </div>
                  )
                },
                'sep',
                ...(ctx
                  ? ([
                      { label: 'Your profile', icon: 'user', onClick: () => go(`${base}/settings/profile`) },
                      { label: 'Your notification settings', icon: 'bell', onClick: () => go(`${base}/settings/alerts`) },
                      ...(ctx.can('team') ? [{ label: 'Team & roles', icon: 'users', onClick: () => go(`${base}/settings/team`) }] : [])
                    ] as MenuEntry[])
                  : []),
                ...(ctx ? (['sep'] as MenuEntry[]) : []),
                { label: rail ? 'Keep sidebar open' : 'Collapse sidebar', icon: 'sidebar', kbd: '[', cls: 'hide-touch', onClick: toggleRail },
                { label: 'Keyboard shortcuts', icon: 'keyboard', kbd: '?', onClick: () => setOverlay('keys') },
                ...(ctx ? [{ label: 'Help & support', icon: 'help', onClick: () => setOverlay('help') }] : []),
                { label: 'Add another business', icon: 'plus', onClick: () => go('/request-access') },
                'sep',
                { label: 'Sign out', icon: 'logout', onClick: () => signOut() }
              ]}
              trigger={({ toggle, ref, open }) => (
                <button className="me-btn" type="button" onClick={toggle} ref={ref} aria-haspopup="menu" aria-expanded={open || undefined}>
                  <Avatar name={who} cls="sm" />
                  <span className="who fade">
                    <b>{who}</b>
                    <span>{roleLabel}</span>
                  </span>
                  <Icon n="updown" cls="sm fade" />
                </button>
              )}
            />
          </div>
        </aside>
        <div className="main">
          {supportView && (
            <div className="banner">
              <Icon n="eye" cls="sm" />
              <span>
                Support mode: you are viewing <b>{ctx.name}</b> as Makana staff. Every action is recorded in the audit log.
              </span>
              <button type="button" onClick={exitSupport}>
                Exit
              </button>
            </div>
          )}
          <header className="top">
            <button className="icon-btn menu-btn" type="button" onClick={() => document.body.classList.add('nav-open')} aria-label="Open menu">
              <Icon n="menu" />
            </button>
            <div className="crumbs" id="crumbs" />
            <button className="search-btn" type="button" onClick={() => setOverlay('cmd')}>
              <Icon n="search" cls="sm" />
              <span className="lbl-t">Search or jump to…</span>
              <kbd>⌘K</kbd>
            </button>
            <button className="icon-btn ai-btn" type="button" onClick={() => setOverlay('ai')} title="Ask Makana AI" aria-label="Ask Makana AI">
              <Icon n="sparkle" />
            </button>
            <Link to={hq ? '/hq/support' : `${base}/notifications`} cls="icon-btn hide-sm" title="Notifications">
              <Icon n="bell" />
              {(hq ? hqCounts.tickets : (ctx?.counts.unread ?? 0)) > 0 && <span className="dot" />}
            </Link>
            <NewMenu hq={!!hq} />
            <PopMenu
              items={[
                { heading: 'Workspaces' },
                ...me.accounts.map((a) => ({
                  label: <b>{a.name}</b>,
                  sub: `${KIND_LABEL[a.kind] ?? a.kind} · ${ROLE_LABEL[a.role] ?? a.role}`,
                  lead: a.id === ctx?.id && ctx.image ? <Thumb src={ctx.image} cls="thumb ws-th" /> : <span className="ico-tile ws-th"><Icon n="building" cls="sm" /></span>,
                  on: !hq && a.id === ctx?.id,
                  onClick: () => go(`/a/${a.id}`)
                })),
                ...(me.user.staff
                  ? (['sep', { label: <b>Makana HQ</b>, sub: 'Platform admin · staff only', lead: <Logo />, cls: 'hq-i', on: !!hq, onClick: () => go('/hq') }] as MenuEntry[])
                  : []),
                'sep',
                { label: 'Request a new business account', icon: 'plus', onClick: () => go('/request-access') },
                { label: 'Sign out', icon: 'logout', onClick: () => signOut() }
              ]}
              trigger={({ toggle, ref, open }) => (
                <button className="ws-top" type="button" onClick={toggle} ref={ref} aria-haspopup="menu" aria-expanded={open || undefined} aria-label={`Switch workspace: ${hq || !ctx ? 'Makana HQ' : ctx.name}`} title="Switch workspace">
                  {hq || !ctx ? <Logo /> : <WsThumb />}
                  <span className="ws-name">{hq || !ctx ? 'Makana HQ' : ctx.name}</span>
                  <Icon n="updown" cls="sm" />
                </button>
              )}
            />
          </header>
          <main className="view">{children}</main>
        </div>
      </div>
      <nav className="tabbar" aria-label="Quick navigation">
        {tabs.map(([to, l, ic, cls]) => {
          const on = to === base || to === '/hq' ? here === to || here === `${to}/` : here.startsWith(to);
          return (
            <Link key={to} to={to} cls={`${cls ?? ''} ${on ? 'on' : ''}`.trim() || undefined}>
              <Icon n={ic} />
              <span>{l}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => document.body.classList.add('nav-open')}>
          <Icon n="menu" />
          <span>Menu</span>
        </button>
      </nav>
      <div className="scrim" aria-hidden="true" onClick={() => document.body.classList.remove('nav-open')} />
      {overlay === 'cmd' && <CommandPalette hq={!!hq} onClose={() => setOverlay(null)} openCustomer={(id) => shared.customer(id)} />}
      {overlay === 'ai' && <AiPanel hq={!!hq} onClose={() => setOverlay(null)} />}
      {overlay === 'keys' && <Shortcuts onClose={() => setOverlay(null)} />}
      {overlay === 'help' && <Help onClose={() => setOverlay(null)} />}
    </>
  );
}
/** The workspace thumbnail: the account's first tour photo. */
function WsThumb() {
  const ctx = useContext(AcctContext);
  return ctx?.image ? <Thumb src={ctx.image} cls="thumb" /> : <Avatar name={ctx?.name ?? 'M'} cls="thumb" />;
}

function NewMenu({ hq }: { hq: boolean }) {
  const ctx = useContext(AcctContext);
  const { go } = useRoute();
  const shared = useShared();
  let items: MenuEntry[] = [];
  if (hq) {
    items = [
      { label: 'Review access requests', icon: 'inbox', onClick: () => go('/hq/requests') },
      { label: 'Create account manually', icon: 'building', onClick: () => go('/hq/accounts?new=1') },
      { label: 'Open a support ticket', icon: 'buoy', onClick: () => go('/hq/support?new=1') }
    ];
  } else if (ctx) {
    const { base, can } = ctx;
    items = [
      ...(can('pos', 'full') ? [{ label: 'Phone booking', icon: 'headset', kbd: 'N', onClick: () => go(`${base}/pos`) }] : []),
      ...(can('catalog', 'full') ? [{ label: 'Tour', icon: 'compass', onClick: () => go(`${base}/tours/new`) }] : []),
      ...(can('availability', 'full') ? [{ label: 'Availability for a tour', icon: 'calplus', onClick: () => go(`${base}/tours?availability=1`) }] : []),
      ...(can('catalog', 'full') ? [{ label: 'Category', icon: 'layers', onClick: () => go(`${base}/categories?new=1`) }] : []),
      ...(can('customers', 'full') ? [{ label: 'Customer', icon: 'user', onClick: () => shared.customer('new') }] : []),
      ...(can('catalog', 'full') ? [{ label: 'Promo code', icon: 'tag', onClick: () => go(`${base}/promotions?new=promo`) }] : []),
      ...(can('orders', 'full') ? [{ label: 'Gift card', icon: 'gift', onClick: () => go(`${base}/promotions?new=giftcard`) }] : []),
      ...(can('websites', 'full') ? [{ label: 'Website', icon: 'globe', onClick: () => go(`${base}/websites?new=1`) }] : []),
      ...(can('team', 'full') ? [{ label: 'Invite teammate', icon: 'userplus', onClick: () => go(`${base}/settings/team?invite=1`) }] : [])
    ];
  }
  if (!items.length) return null;
  return (
    <PopMenu
      items={items}
      trigger={({ toggle, ref, open }) => (
        <button className="btn primary sm" type="button" onClick={toggle} ref={ref} aria-haspopup="menu" aria-expanded={open || undefined}>
          <Icon n="plus" cls="sm" />
          <span className="hide-sm">New</span>
        </button>
      )}
    />
  );
}

/* ---------- command palette ---------- */

interface CmdItem {
  l: string;
  ic: string;
  sec: string;
  s?: string;
  to?: string;
  run?: () => void;
}
function CommandPalette({ hq, onClose, openCustomer }: { hq: boolean; onClose: () => void; openCustomer: (id: string) => void }) {
  const ctx = useContext(AcctContext);
  const { me } = useMe();
  const { go } = useRoute();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [found, setFound] = useState<{ tours: { id: string; name: string; status: string }[]; orders: { id: string; name: string; status: string; source: string }[]; customers: { id: string; name: string; email: string }[] }>({ tours: [], orders: [], customers: [] });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    setTimeout(() => input.current?.focus(), 20);
    return () => {
      document.body.style.overflow = '';
    };
  }, []);
  useEffect(() => {
    if (!ctx) return;
    const ctl = new AbortController();
    const t = setTimeout(() => get<typeof found>(`${ctx.a('/search')}?q=${encodeURIComponent(q)}`, ctl.signal).then(setFound, () => {}), q ? 140 : 0);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, ctx?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const STATUS: Record<string, string> = { paid: 'Paid', awaiting: 'Awaiting payment', deposit: 'Deposit paid', refunded: 'Refunded', partial: 'Partially refunded', cancelled: 'Cancelled' };
  const all = useMemo<CmdItem[]>(() => {
    const b = ctx?.base ?? '';
    const can = ctx?.can ?? (() => false);
    const acts: CmdItem[] = hq
      ? [
          { l: 'Review access requests', ic: 'inbox', sec: 'Actions', to: '/hq/requests' },
          { l: 'Create an account', ic: 'building', sec: 'Actions', to: '/hq/accounts?new=1' },
          { l: 'Open a support ticket', ic: 'buoy', sec: 'Actions', to: '/hq/support?new=1' }
        ]
      : [
          ...(can('pos', 'full') ? [{ l: 'Take a phone booking', ic: 'headset', sec: 'Actions', to: `${b}/pos` }] : []),
          ...(can('catalog', 'full') ? [{ l: 'Create a tour', ic: 'plus', sec: 'Actions', to: `${b}/tours/new` }] : []),
          ...(can('websites', 'full') ? [{ l: 'Connect a domain', ic: 'globe', sec: 'Actions', to: `${b}/websites` }] : []),
          ...(can('team', 'full') ? [{ l: 'Invite a teammate', ic: 'userplus', sec: 'Actions', to: `${b}/settings/team?invite=1` }] : [])
        ];
    const pages: CmdItem[] = ctx
      ? NAV.flatMap((g) => g.items)
          .filter(([, , , area]) => !area || can(area))
          .map(([p, l, ic]) => ({ l, ic, sec: 'Pages', to: b + p }))
      : [];
    const more: CmdItem[] = ctx
      ? (
          [
            ['/settings/profile', 'Your profile', 'user', ''],
            ['/settings/team', 'Team & roles', 'users', 'team'],
            ['/settings/emails', 'Email & SMS templates', 'mail', 'account'],
            ['/settings/payments', 'Payments & payouts', 'card', 'payments'],
            ['/settings/taxes', 'Taxes & fees', 'percent', 'account'],
            ['/settings/developers', 'Developers & API', 'code', 'account'],
            ['/media', 'Photos & files', 'image', 'catalog']
          ] as const
        )
          .filter(([, , , area]) => !area || can(area))
          .map(([p, l, ic]) => ({ l, ic, sec: 'Pages', to: b + p }))
      : [];
    const hqPages: CmdItem[] = me.user.staff ? HQ_NAV.map(([p, l, ic]) => ({ l, ic, sec: 'Pages', s: 'Makana HQ', to: `/hq${p}` })) : [];
    const tours = found.tours.map((t) => ({ l: t.name, ic: 'compass', sec: 'Tours', s: t.status[0]!.toUpperCase() + t.status.slice(1), to: `${b}/tours/${t.id}` }));
    const ord = found.orders.map((o) => ({ l: `#${o.id} · ${o.name}`, ic: 'receipt', sec: 'Orders', s: `${STATUS[o.status] ?? o.status} · ${o.source.split(' · ').pop()}`, to: `${b}/orders/${o.id}` }));
    const cust = found.customers.map((c) => ({ l: c.name, ic: 'user', sec: 'Customers', s: c.email, run: () => openCustomer(c.id) }));
    const ql = q.toLowerCase().trim();
    const local = [...acts, ...pages, ...more, ...hqPages].filter((i) => !ql || `${i.l} ${i.s ?? ''}`.toLowerCase().includes(ql));
    return [...local, ...tours, ...ord, ...cust].slice(0, 40);
  }, [ctx, hq, me.user.staff, found, q, openCustomer]);
  const cur = Math.min(sel, Math.max(0, all.length - 1));
  const pick = (it?: CmdItem) => {
    onClose();
    if (!it) return;
    if (it.to) go(it.to);
    else it.run?.();
  };
  let sec = '';
  return createPortal(
    <div className="layer">
      <div className="bd" onClick={onClose} />
      <div className="cmd" role="dialog" aria-label="Search">
        <div className="cmd-in">
          <Icon n="search" />
          <input
            ref={input}
            placeholder="Search tours, orders, customers, pages…"
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                setSel(Math.min(cur + 1, all.length - 1));
                e.preventDefault();
              } else if (e.key === 'ArrowUp') {
                setSel(Math.max(cur - 1, 0));
                e.preventDefault();
              } else if (e.key === 'Enter') pick(all[cur]);
              else if (e.key === 'Escape') onClose();
            }}
          />
          <button className="btn sm ghost" type="button" onClick={onClose}>
            Esc
          </button>
        </div>
        <div className="cmd-list">
          {all.length ? (
            all.map((it, i) => {
              const head = it.sec !== sec ? <div className="cmd-sec">{(sec = it.sec)}</div> : null;
              return (
                <span key={i} style={{ display: 'contents' }}>
                  {head}
                  <button type="button" className={`cmd-item ${i === cur ? 'on' : ''}`} onClick={() => pick(it)} onMouseMove={() => i !== cur && setSel(i)}>
                    <Icon n={it.ic} cls="sm" />
                    <b style={{ fontWeight: 500 }}>{it.l}</b>
                    <span>{it.s ?? ''}</span>
                  </button>
                </span>
              );
            })
          ) : (
            <p className="muted" style={{ padding: 20 }}>
              Nothing matches “{q}”.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ---------- AI panel (a preview of a later feature) ---------- */

function AiPanel({ hq, onClose }: { hq: boolean; onClose: () => void }) {
  const ctx = useContext(AcctContext);
  const [log, setLog] = useState<{ me: boolean; node: ReactNode }[]>([]);
  const [q, setQ] = useState('');
  const say = async (question: string, answer: () => Promise<ReactNode>) => {
    setLog((l) => [...l, { me: true, node: question }, { me: false, node: null }]);
    let node: ReactNode;
    try {
      node = await answer();
    } catch (e) {
      node = (e as Error).message;
    }
    setLog((l) => [...l.slice(0, -1), { me: false, node }]);
  };
  const answers: [string, () => Promise<ReactNode>][] = hq
    ? [
        [
          'Which accounts need attention?',
          async () => {
            const o = await get<{ attention: { title: string; sub: string }[] }>('/hq/overview');
            return o.attention.length ? (
              <>
                From live platform data:
                <ul>
                  {o.attention.slice(0, 4).map((x, i) => (
                    <li key={i}>
                      <b>{x.title}</b>: {x.sub}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              'Nothing needs attention right now.'
            );
          }
        ]
      ]
    : ctx
      ? [
          [
            'Which departures this week have the most empty seats?',
            async () => {
              const today = (await get<{ today: string }>(`${ctx.a('/departures')}?date=${new Date().toISOString().slice(0, 10)}`)).today;
              const r = await get<{ departures: Departure[] }>(`${ctx.a('/departures')}?date=${addDays(today, 1)}&to=${addDays(today, 7)}`);
              const rows = r.departures.filter((d) => d.tour.source === 'own' && !d.tour.unit && d.cap > 1).map((d) => ({ d, free: d.cap - d.booked - d.held })).sort((x, y) => y.free - x.free);
              return rows.length ? (
                <>
                  These own departures in the next 7 days have the most open seats:
                  <ul>
                    {rows.slice(0, 4).map(({ d, free }) => (
                      <li key={d.key}>
                        <b>{d.tour.name}</b>, {fmtDay(d.date)} {time12(d.time)}: {free} of {d.cap} open
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                'No own departures are scheduled in the next 7 days.'
              );
            }
          ],
          ['Draft a description for one of my tours', async () => 'Drafting tour descriptions in your voice arrives with Makana AI in a later version. For now, open a tour and write it in the Details tab.'],
          [
            'Summarize the last 24 hours of sales',
            async () => {
              const o = await get<{ kpis: { sold24: number; openLinks: number; openLinksAmount: number }; activity: unknown[] }>(ctx.a('/overview'));
              return (
                <>
                  In the last 24 hours you sold <b>{usd2(o.kpis.sold24)}</b>.{' '}
                  {o.kpis.openLinks ? (
                    <>
                      {num(o.kpis.openLinks)} payment {o.kpis.openLinks === 1 ? 'link is' : 'links are'} still open ({usd2(o.kpis.openLinksAmount)}).
                    </>
                  ) : (
                    'No payment links are waiting.'
                  )}
                </>
              );
            }
          ]
        ]
      : [];
  return (
    <Drawer
      title={
        <>
          Makana AI <Pill tone="accent">Preview</Pill>
        </>
      }
      lead={
        <span className="ico-tile t-accent">
          <Icon n="sparkle" />
        </span>
      }
      onClose={onClose}
      foot={
        <form
          className="row"
          style={{ width: '100%' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!q.trim()) return;
            const text = q.trim();
            setQ('');
            say(text, async () => 'In the full version I’ll answer this from your live data. For now, try one of the suggested questions.');
          }}
        >
          <input className="in" placeholder="Ask about your bookings, tours or sales…" style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn primary" type="submit" aria-label="Send">
            <Icon n="send" cls="sm" />
          </button>
        </form>
      }
    >
      <p className="muted">AI is planned for a later version. This panel shows where it lives: one assistant that reads your live tours, availability and orders, and drafts content in your voice. The suggested questions below already answer from your live data.</p>
      <div className="stack sm">
        {log.map((m, i) => (
          <div key={i} className={`ai-msg ${m.me ? 'me' : 'bot'} ${m.node == null ? 'muted' : ''}`}>
            {m.node ?? 'Thinking…'}
          </div>
        ))}
      </div>
      <div className="ai-sugg">
        {answers.map(([text, fn]) => (
          <button key={text} type="button" onClick={() => say(text, fn)}>
            <Icon n="sparkle" cls="sm" />
            {text}
          </button>
        ))}
      </div>
    </Drawer>
  );
}

/* ---------- shortcuts and help ---------- */

function Shortcuts({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['Search and jump anywhere', '⌘ K'],
    ['Search (when not typing)', '/'],
    ['New phone booking', 'N'],
    ['Collapse or open the sidebar', '['],
    ['Show this list', '?'],
    ['Close a panel or dialog', 'Esc']
  ];
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} foot={<Btn onClick={onClose}>Close</Btn>}>
      <div className="keys">
        {rows.map(([a, k]) => (
          <span key={a} style={{ display: 'contents' }}>
            <span>{a}</span>
            <span>
              {k.split(' ').map((x, i) => (
                <span key={x}>
                  {i > 0 && ' '}
                  <kbd>{x}</kbd>
                </span>
              ))}
            </span>
          </span>
        ))}
      </div>
    </Modal>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  const ctx = useAcct();
  const toast = useToast();
  const [s, setS] = useState('');
  const [m, setM] = useState('');
  const [busy, setBusy] = useState(false);
  const opts: [string, string, string, () => void][] = [
    ['doc', 'Help center', 'Guides for tours, availability, websites and payments', () => window.open('https://makanamarketing.com/help', '_blank', 'noopener')],
    ['sms', 'Chat with Makana', 'Weekdays 6 AM – 6 PM Hawaii time', () => document.getElementById('hp-s')?.focus()],
    ['calendar', 'Book a setup call', '30 minutes with an onboarding specialist', () => setS('Book a setup call')],
    ['activity', 'System status', 'All systems working', () => toast('All systems working')]
  ];
  const send = async () => {
    setBusy(true);
    try {
      await api('POST', ctx.a('/help'), { subject: s, message: m });
      toast('Message sent · we usually reply within an hour');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'alert');
    }
    setBusy(false);
  };
  return (
    <Modal
      title="Help & support"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!s.trim() || !m.trim()} onClick={send}>
            Send message
          </Btn>
        </>
      }
    >
      <div className="grid g2">
        {opts.map(([ic, a, b, fn]) => (
          <button key={a} type="button" className="opt" style={{ textAlign: 'left', background: 'var(--panel)' }} onClick={fn}>
            <span className="ico-tile">
              <Icon n={ic} />
            </span>
            <span>
              <b>{a}</b>
              <span>{b}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="stack sm">
        <div className="lbl">Or send us a message</div>
        <Field>
          <input className="in" id="hp-s" placeholder="Subject" value={s} onChange={(e) => setS(e.target.value)} />
        </Field>
        <textarea className="ta" style={{ minHeight: 90 }} placeholder="What can we help with? Screenshots help." value={m} onChange={(e) => setM(e.target.value)} />
      </div>
    </Modal>
  );
}

/* ---------- breadcrumbs ---------- */

/** Puts breadcrumbs into the top bar from inside a page. */
export function Crumbs({ items }: { items: [string | null, string][] }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById('crumbs')), []);
  const last = items[items.length - 1]?.[1];
  useEffect(() => {
    if (last) document.title = `${last} · Makana`;
  }, [last]);
  if (!el) return null;
  return createPortal(
    <>
      {items.map(([to, l], i) =>
        i < items.length - 1 && to ? (
          <span key={i} style={{ display: 'contents' }}>
            <Link to={to}>{l}</Link>
            <Icon n="chevr" cls="sm" />
          </span>
        ) : (
          <b key={i}>{l}</b>
        )
      )}
    </>,
    el
  );
}
