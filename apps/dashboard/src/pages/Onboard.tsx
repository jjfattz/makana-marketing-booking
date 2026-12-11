/** Public request-access form and the first-run setup checklist. Ports of the mockup's request-access and welcome screens. */
import { useState, type FormEvent } from 'react';
import type { AccountSettings, Site, Tour } from '@makana/core';
import { api, get } from '../api.ts';
import { Btn, Field, Icon, Link, Loading, Logo, useLoad, useRoute, useToast } from '../ui.tsx';
import { useAcct, useMe } from '../shared.tsx';
import { Meter } from '../kit.tsx';

/** Total of the tax rates that are on (core's taxRateOf, kept here so the browser bundle skips node-only modules). */
const taxRateOf = (s: Pick<AccountSettings, 'taxes'>) => s.taxes.rates.filter((r) => r.on).reduce((n, r) => n + r.rate, 0);

const TYPES: [string, string, string][] = [
  ['operator', 'Operator', 'I run my own tours'],
  ['reseller', 'Reseller', 'I sell others’ tours'],
  ['both', 'Operator + reseller', 'Both']
];

export function RequestAccess() {
  const toast = useToast();
  const [v, setV] = useState({ type: 'operator', business: '', name: '', email: '', phone: '', website: '', location: '', volume: '100–400', sells: '', current: 'Another booking platform' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const f = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.business.trim() || !v.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return toast('Add your business name, name and email', 'info');
    setBusy(true);
    try {
      await api('POST', '/request-access', { ...v, volume: `${v.volume} bookings / month`, business: v.business.trim(), name: v.name.trim(), email: v.email.trim() });
      setSent(true);
    } catch (err) {
      toast((err as Error).message, 'alert');
    } finally {
      setBusy(false);
    }
  };
  if (sent)
    return (
      <div className="req-wrap">
        <Link to="/login" cls="brand">
          <span className="row tight" style={{ marginBottom: 40 }}>
            <Logo />
            <span className="brand-name">Makana</span>
          </span>
        </Link>
        <div className="card pad stack" style={{ maxWidth: 520 }}>
          <span className="ico-tile t-ok" style={{ width: 48, height: 48 }}>
            <Icon n="okc" cls="lg" />
          </span>
          <h1>Thanks, we’ve got it</h1>
          <p className="muted">Someone from Makana will review your request within one business day. When it’s approved you’ll get an email with a sign-in code, and your workspace will be ready with a free website address.</p>
          <div className="row">
            <Link to="/login" cls="btn">
              <Icon n="chevl" />
              <span>Back to sign in</span>
            </Link>
          </div>
        </div>
      </div>
    );
  return (
    <div className="req-wrap">
      <Link to="/login" cls="brand">
        <span className="row tight" style={{ marginBottom: 32 }}>
          <Logo />
          <span className="brand-name">
            Makana<small>Booking & sites</small>
          </span>
        </span>
      </Link>
      <h1 style={{ fontSize: 'clamp(28px,3.4vw,40px)' }}>Request a Makana account</h1>
      <p className="muted" style={{ margin: '8px 0 24px', fontSize: 15.5, maxWidth: '60ch' }}>
        Tell us about your business. We set up every account by hand so your tours, payments and website are right from day one.
      </p>
      <form className="card pad stack" onSubmit={submit} noValidate>
        <div>
          <div className="lbl" style={{ marginBottom: 8 }}>
            You are
          </div>
          <div className="choice">
            {TYPES.map(([k, a, b]) => (
              <label key={k} className={`opt ${v.type === k ? 'on' : ''}`}>
                <input type="radio" name="rtype" value={k} checked={v.type === k} onChange={() => setV({ ...v, type: k })} />
                <span>
                  <b>{a}</b>
                  <span>{b}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="fgrid">
          <Field label="Business name" cls="full">
            <input className="in" required placeholder="Hanalei Bay Paddle Co." {...f('business')} />
          </Field>
          <Field label="Your name">
            <input className="in" required autoComplete="name" {...f('name')} />
          </Field>
          <Field label="Work email">
            <input className="in" type="email" required autoComplete="email" {...f('email')} />
          </Field>
          <Field label="Phone">
            <input className="in" type="tel" autoComplete="tel" {...f('phone')} />
          </Field>
          <Field label="Website">
            <input className="in" placeholder="Optional" {...f('website')} />
          </Field>
          <Field label="Where you operate">
            <input className="in" placeholder="Kauaʻi, HI" {...f('location')} />
          </Field>
          <Field label="Bookings per month">
            <select className="sel" {...f('volume')}>
              {['Under 100', '100–400', '400–1,000', '1,000+'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="What do you sell?" cls="full">
            <textarea className="ta" style={{ minHeight: 80 }} placeholder="Kayak tours, SUP rentals, sunset sails…" {...f('sells')} />
          </Field>
          <Field label="What do you use today?" cls="full">
            <select className="sel" {...f('current')}>
              {['Spreadsheets and phone', 'Another booking platform', 'Custom website plugin', 'Nothing yet'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="row between">
          <span className="muted" style={{ fontSize: 12.5 }}>
            We’ll only use this to review your request.
          </span>
          <Btn kind="primary" size="lg" type="submit" busy={busy}>
            Send request
          </Btn>
        </div>
      </form>
    </div>
  );
}

/* ---------- first-run setup ---------- */

export function Welcome() {
  const { a, base, name, role, can } = useAcct();
  const { me } = useMe();
  const { go } = useRoute();
  const toast = useToast();
  const st = useLoad((s) => get<{ settings: AccountSettings }>(a('/settings'), s), []);
  const tours = useLoad((s) => (can('catalog') ? get<Tour[]>(a('/tours'), s) : Promise.resolve([])), []);
  const sites = useLoad((s) => (can('websites') ? get<Site[]>(a('/sites'), s) : Promise.resolve([])), []);
  const team = useLoad((s) => (can('team') ? get<{ members: unknown[] }>(a('/team'), s) : Promise.resolve({ members: [] })), []);
  const [busy, setBusy] = useState(false);
  if (!st.data || !tours.data || !sites.data || !team.data) return <Loading />;
  const s = st.data.settings;
  const free = sites.data.flatMap((x) => x.domains).find((d) => d.managed)?.host;
  const connect = async () => {
    setBusy(true);
    try {
      // Stripe's onboarding, which sends the owner back to Settings → Payments & payouts.
      window.location.assign((await api<{ url: string }>('POST', a('/payments/connect'))).url);
    } catch (e) {
      toast((e as Error).message, 'alert');
      setBusy(false);
    }
  };
  const items: [string, string, string, boolean, React.ReactNode][] = [
    ['building', 'Confirm your business details', 'Name, time zone, currency and logo', !!(s.address || s.legalName), <Btn onClick={() => go(`${base}/settings/account`)}>Open business details</Btn>],
    [
      'card',
      'Connect Stripe to get paid',
      s.payments.status === 'restricted' ? 'Stripe paused payments or payouts until it gets more information.' : 'Takes about 5 minutes. Guests pay you directly; payouts go to your bank.',
      s.payments.status === 'enabled',
      role === 'owner' ? (
        <Btn kind="primary" busy={busy} onClick={connect}>
          {s.payments.status === 'restricted' ? 'Update in Stripe' : 'Connect with Stripe'}
        </Btn>
      ) : (
        <span className="muted">Only the owner can connect payments.</span>
      )
    ],
    [
      'compass',
      'Add your first tour',
      'Start from scratch, or import tours and availability from a spreadsheet.',
      tours.data.some((t) => t.status === 'active'),
      <>
        <Btn onClick={() => go(`${base}/tours/new`)}>Create tour</Btn>
        <Btn kind="ghost" icon="upload" onClick={() => go(`${base}/customers?import=1`)}>
          Import customers
        </Btn>
      </>
    ],
    ['percent', 'Check taxes and fees', taxRateOf(s) > 0 ? `${s.taxes.rates.filter((r) => r.on).map((r) => `${r.name} ${+(r.rate * 100).toFixed(3)}%`).join(', ')} is already set for you.` : 'Add the tax rates you collect.', taxRateOf(s) > 0, <Btn onClick={() => go(`${base}/settings/taxes`)}>Set taxes</Btn>],
    [
      'globe',
      'Launch your website',
      `Pick a template. It goes live on ${free ?? 'your free makana.marketing address'}; connect your own domain any time.`,
      sites.data.some((x) => x.status === 'live'),
      <Btn onClick={() => go(`${base}/websites`)}>Choose template</Btn>
    ],
    ['userplus', 'Invite your team', 'Reps, guides and your accountant each get their own role.', team.data.members.length > 1, <Btn kind="ghost" onClick={() => go(`${base}/settings/team`)}>Invite</Btn>]
  ];
  const done = items.filter((x) => x[3]).length;
  return (
    <div className="req-wrap" style={{ maxWidth: 820 }}>
      <div className="row between" style={{ marginBottom: 28 }}>
        <Link to={base} cls="brand">
          <span className="row tight">
            <Logo />
            <span className="brand-name">
              Makana<small>{name}</small>
            </span>
          </span>
        </Link>
        <Link to={base} cls="btn ghost">
          Skip to dashboard
        </Link>
      </div>
      <h1 style={{ fontSize: 'clamp(28px,3.4vw,40px)' }}>Aloha, {me.user.name.split(' ')[0] || 'there'}. Let’s get you taking bookings.</h1>
      <p className="muted" style={{ margin: '8px 0 20px', fontSize: 15.5 }}>
        Your account was approved by Makana. Most operators finish these steps in under an hour.
      </p>
      <div className="row" style={{ marginBottom: 16, flexWrap: 'nowrap' }}>
        <div style={{ flex: 1 }}>
          <Meter v={done / items.length} cls="ok tall" />
        </div>
        <b className="num">
          {done} of {items.length}
        </b>
      </div>
      <div className="card">
        {items.map(([ic, t, sub, d, act]) => (
          <div className="list-row" key={t} style={{ alignItems: 'flex-start', padding: 16 }}>
            <span className={`ico-tile ${d ? 't-ok' : ''}`}>
              <Icon n={d ? 'check' : ic} />
            </span>
            <span className="grow">
              <b style={d ? { color: 'var(--muted)', textDecoration: 'line-through' } : undefined}>{t}</b>
              <span className="sub" style={{ display: 'block', fontSize: 13.5, marginTop: 2 }}>
                {sub}
              </span>
              {!d && (
                <div className="row" style={{ marginTop: 10 }}>
                  {act}
                </div>
              )}
            </span>
          </div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 16, fontSize: 13.5 }}>
        Stuck? Reply to your welcome email or book a setup call. A real person at Makana answers.
      </p>
    </div>
  );
}
