import { useEffect, useState } from 'react';
import { Crumbs, useMe } from '../App.tsx';
import { api, download, get } from '../api.ts';
import { Check, Columns, Dl, HBar, Kpi, Sel, Steps, Table, ToggleRow, Two, compact, copyText, firstName, num, plural, rel, signedPct, usd, useQuery, useTick, type Bar } from '../kit.tsx';
import { Avatar, Btn, Callout, Card, Drawer, Empty, ErrorBox, Field, Icon, Link, Loading, Modal, PageHead, Pill, PopMenu, Tabs, ago, money, slugify, useAction, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';

/** One row of `GET /hq/accounts` (`accountStats` in services/api/src/routes/hq.ts). */
interface Acct {
  id: string;
  name: string;
  handle: string;
  kind: string;
  plan: string;
  planName: string;
  status: AcctStatus;
  stripe: 'Enabled' | 'Restricted' | 'Pending' | 'Not connected';
  stripeDue: string[];
  stripeReason: string;
  sites: number;
  liveSites: number;
  domains: string[];
  owner: string;
  ownerEmail: string;
  ownerSignInAt: string | null;
  createdAt: string;
  suspended: boolean;
  gmv: number;
  fees: number;
  orders30: number;
  monthly: number;
  mrr: number;
  billing: string;
  trialEnd: string | null;
  pendingPlan: string;
  coupon: string;
}
type AcctStatus = 'Active' | 'Onboarding' | 'Attention' | 'Suspended';

const STATUSES: AcctStatus[] = ['Active', 'Onboarding', 'Attention', 'Suspended'];
const statusTone = (s: string) => (s === 'Active' ? 'ok' : s === 'Attention' ? 'danger' : s === 'Suspended' ? 'mute' : 'info');
const stripeTone = (s: string) => (s === 'Enabled' ? 'ok' : s === 'Restricted' ? 'danger' : 'warn');
const monthYear = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '—');
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const kindLabel = (k: string) => KIND[k] ?? k;

/** The Makana plan subscription in a few words, for the account drawer. */
function subscriptionWords(a: Acct, plans: PlanInfo[]) {
  const name = (id: string) => plans.find((p) => p.id === id)?.name ?? id;
  const base =
    a.billing === 'trialing' ? `Free trial${a.trialEnd ? ` until ${longDate(a.trialEnd)}` : ''}`
    : a.billing === 'active' ? `${money(a.mrr)} a month`
    : a.billing === 'past_due' || a.billing === 'unpaid' ? 'Payment failing'
    : a.billing === 'paused' ? 'Paused · no card after the trial'
    : a.billing === 'none' ? 'Not started'
    : 'Ended';
  return [base, a.pendingPlan && `changes to ${name(a.pendingPlan)} at renewal`, a.coupon && `coupon ${a.coupon}`].filter(Boolean).join(' · ');
}

/** Makana staff: every business on Makana, and what staff can do for one. */
export function HqAccounts() {
  const { me } = useMe();
  const [qp, setQp] = useQuery();
  const list = useLoad((s) => get<Acct[]>('/hq/accounts', s), []);
  const plans = usePlans();
  const [prov, setProv] = useState<Provisioning | null>(null);
  const [q, setQ] = useState('');
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  const all = list.data ?? [];
  const status = STATUSES.find((s) => s === qp.get('status')) ?? null;
  const plan = qp.get('plan');
  const planName = (id: string) => plans.data?.find((p) => p.id === id)?.name ?? all.find((a) => a.plan === id)?.planName ?? id;
  const needle = q.trim().toLowerCase();
  const rows = all.filter((a) => (!status || a.status === status) && (!plan || a.plan === plan) && (!needle || [a.name, a.owner, a.ownerEmail, a.handle, ...a.domains].some((x) => x.toLowerCase().includes(needle))));
  const openId = qp.get('open');
  const cur = openId ? all.find((a) => a.id === openId) : undefined;
  const planIds = [...new Set([...(plans.data ?? []).map((p) => p.id), ...all.map((a) => a.plan)])];
  return (
    <>
      <Crumbs items={[[null, 'Accounts']]} />
      <PageHead title="Accounts" sub="Every business on Makana. Open one in support mode to see exactly what they see; each session is logged.">
        <Btn icon="plus" kind="primary" onClick={() => setQp({ new: '1' })}>
          Create account
        </Btn>
      </PageHead>
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" placeholder="Business, owner or domain" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search accounts" />
          </div>
          <PopMenu
            items={[{ label: 'Any status', on: !status, onClick: () => setQp({ status: null }) }, 'sep', ...STATUSES.map((s) => ({ label: s, on: status === s, onClick: () => setQp({ status: s }) }))]}
            trigger={({ toggle, ref, open }) => (
              <button ref={ref} type="button" className="chip" aria-expanded={open || undefined} onClick={toggle}>
                <Icon n="filter" cls="sm" />
                {status ?? 'Any status'}
              </button>
            )}
          />
          <PopMenu
            items={[{ label: 'Any plan', on: !plan, onClick: () => setQp({ plan: null }) }, 'sep', ...planIds.map((id) => ({ label: planName(id), on: plan === id, onClick: () => setQp({ plan: id }) }))]}
            trigger={({ toggle, ref, open }) => (
              <button ref={ref} type="button" className="chip" aria-expanded={open || undefined} onClick={toggle}>
                {plan ? planName(plan) : 'Any plan'}
              </button>
            )}
          />
        </div>
        {list.error && (
          <div className="card-b">
            <ErrorBox error={list.error} retry={list.reload} />
          </div>
        )}
        {!list.data && !list.error ? (
          <Loading />
        ) : (
          <Table<Acct>
            id="hq-accounts"
            rows={rows}
            onRow={(a) => setQp({ open: a.id })}
            empty={
              <Empty icon="building" title={all.length ? 'No accounts match' : 'No accounts yet'}>
                {all.length ? 'Try another name, owner or domain, or clear the filters.' : 'Approved access requests and accounts you create show up here.'}
              </Empty>
            }
            cols={[
              { l: 'Account', f: (a) => <Two a={a.name} b={`${a.owner || 'No owner'} · since ${monthYear(a.createdAt)}`} />, s: (a) => a.name },
              { l: 'Type', f: (a) => kindLabel(a.kind), s: (a) => kindLabel(a.kind) },
              { l: 'Plan', f: (a) => a.planName, s: (a) => a.monthly },
              { l: 'Stripe', f: (a) => <Pill tone={stripeTone(a.stripe)}>{a.stripe}</Pill>, s: (a) => a.stripe },
              { l: 'Status', f: (a) => <Pill tone={statusTone(a.status)}>{a.status}</Pill>, s: (a) => STATUSES.indexOf(a.status) },
              { l: 'Sites', r: true, k: 'sites' },
              { l: 'Bookings, 30 d', r: true, f: (a) => <b>{usd(a.gmv)}</b>, s: (a) => a.gmv }
            ]}
          />
        )}
      </section>
      {cur && !prov && <AccountDrawer key={cur.id} a={cur} plans={plans.data ?? []} onClose={() => setQp({ open: null })} onChange={list.reload} />}
      {qp.get('new') === '1' && !prov && (
        <NewAccountDrawer
          onClose={() => setQp({ new: null })}
          onCreate={(p) => {
            setProv(p);
            p.run.then(() => (setQp({ new: null }), list.reload()), () => {});
          }}
        />
      )}
      {prov && <ProvisionModal p={prov} onClose={() => setProv(null)} />}
    </>
  );
}

function AccountDrawer({ a, plans, onClose, onChange }: { a: Acct; plans: PlanInfo[]; onClose: () => void; onChange: () => void }) {
  const { go } = useRoute();
  const run = useAction();
  const confirm = useConfirm();
  const [modal, setModal] = useState<null | 'stripe' | 'plan' | 'suspend'>(null);
  const [busy, setBusy] = useState('');
  const owner = a.owner || a.ownerEmail;
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    const done = await run(fn, ok);
    setBusy('');
    return done !== undefined;
  };
  if (modal === 'stripe') return <StripeLinkModal a={a} onClose={() => setModal(null)} />;
  if (modal === 'plan') return <PlanModal a={a} onClose={() => setModal(null)} onDone={() => (onChange(), setModal(null))} />;
  if (modal === 'suspend') return <SuspendModal a={a} onClose={() => setModal(null)} onDone={() => (onChange(), setModal(null))} />;
  const stripeLine = [a.stripe, a.stripe !== 'Enabled' && a.stripeDue.length ? `needs ${a.stripeDue.join(', ')}` : ''].filter(Boolean).join(' · ');
  return (
    <Drawer title={a.name} onClose={onClose}>
      <div className="row tight">
        <Pill tone={statusTone(a.status)}>{a.status}</Pill>
        <Pill tone="hq">{a.planName}</Pill>
        <span className="pill t-mute plain">{kindLabel(a.kind)}</span>
      </div>
      <div className="kpis">
        <Kpi l="Bookings, 30 d" v={usd(a.gmv)} />
        <Kpi l="Platform fees" v={usd(a.fees)} />
        <Kpi l="Websites" v={a.sites} />
      </div>
      <Dl
        items={[
          ['Owner', a.ownerEmail ? `${a.owner && a.owner !== a.ownerEmail ? `${a.owner} · ` : ''}${a.ownerEmail}` : 'No owner'],
          ['Stripe', stripeLine],
          ['Last sign-in', a.ownerSignInAt ? ago(a.ownerSignInAt) : 'Never signed in'],
          ['Customer since', longDate(a.createdAt)],
          ['Subscription', subscriptionWords(a, plans)]
        ]}
      />
      {a.suspended ? (
        <Callout tone="danger" icon="ban">
          <b>Suspended.</b> Websites stay up but don’t take bookings, and the team can’t open the dashboard until you reactivate it.
        </Callout>
      ) : (
        a.stripe === 'Restricted' && (
          <Callout tone="danger" icon="alert">
            Payouts are paused until the owner {a.stripeDue.length ? `gives Stripe ${a.stripeDue.join(', ')}` : 'updates their details in Stripe'}. Send them a fresh onboarding link.
          </Callout>
        )
      )}
      <div className="stack sm">
        <Btn
          kind="primary"
          icon="eye"
          cls="block"
          busy={busy === 'support'}
          onClick={async () => {
            if (await act('support', () => api('POST', `/hq/accounts/${a.id}/support`), 'Support session started · logged')) go(`/a/${a.id}`);
          }}
        >
          Open in support mode
        </Btn>
        <Btn icon="card" cls="block" disabled={!a.ownerEmail} onClick={() => setModal('stripe')}>
          Send Stripe onboarding link
        </Btn>
        <Btn
          icon="mail"
          cls="block"
          busy={busy === 'invite'}
          disabled={!a.ownerEmail}
          onClick={async () => {
            const ok = await confirm({
              title: 'Resend the sign-in invite?',
              body: `${owner} gets an email, sent through SendGrid, with the address to sign in to ${a.name}. They sign in with a code we email them; there’s no password.`,
              ok: 'Resend invite'
            });
            if (ok) await act('invite', () => api('POST', `/hq/accounts/${a.id}/invite`), 'Invite resent');
          }}
        >
          Resend owner sign-in invite
        </Btn>
        <Btn icon="wallet" cls="block" onClick={() => setModal('plan')}>
          Change plan
        </Btn>
        {a.suspended ? (
          <Btn
            cls="block"
            icon="refresh"
            busy={busy === 'reactivate'}
            onClick={async () => {
              const ok = await confirm({ title: `Reactivate ${a.name}?`, body: 'The team can open the dashboard again and websites take bookings again.', ok: 'Reactivate' });
              if (ok && (await act('reactivate', () => api('PATCH', `/hq/accounts/${a.id}`, { status: 'active' }), `${a.name} reactivated`))) onChange();
            }}
          >
            Reactivate account
          </Btn>
        ) : (
          <Btn kind="danger" cls="block" onClick={() => setModal('suspend')}>
            Suspend account
          </Btn>
        )}
      </div>
    </Drawer>
  );
}

function StripeLinkModal({ a, onClose }: { a: Acct; onClose: () => void }) {
  const run = useAction();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const owner = a.owner || a.ownerEmail;
  return (
    <Modal
      title="Send Stripe onboarding link"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="send"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              const r = await run(() => api<{ to: string }>('POST', `/hq/accounts/${a.id}/stripe-link`));
              setBusy(false);
              if (r) {
                toast(`Stripe link emailed to ${r.to}`);
                onClose();
              }
            }}
          >
            Email link
          </Btn>
        </>
      }
    >
      <div className="stack">
        <p>
          {owner} gets an email with a link to finish verifying {a.name} with Stripe. The link opens Settings → Payments &amp; payouts after they sign in, which makes a fresh Stripe link each time, so it never expires.
        </p>
        {a.stripe === 'Not connected' && <p className="muted">{a.name} has no Stripe account yet. Sending the link creates its Express account first.</p>}
        <Check
          label={
            <>
              Also text the link to the owner <span className="tag">Planned</span>
            </>
          }
          on={false}
          onChange={() => {}}
          disabled
        />
      </div>
    </Modal>
  );
}

interface PlanFull extends PlanInfo {
  monthly: number;
  feePct: number;
}
interface CouponInfo {
  id: string;
  name: string;
  percentOff: number;
  months: number;
}

function PlanModal({ a, onClose, onDone }: { a: Acct; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const toast = useToast();
  const d = useLoad((s) => get<{ plans: PlanFull[]; coupons: CouponInfo[] }>('/hq/plans', s), []);
  const [plan, setPlan] = useState(a.plan);
  const [when, setWhen] = useState<'' | 'now' | 'renewal'>('');
  const [coupon, setCoupon] = useState(a.coupon);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const plans = d.data?.plans ?? [];
  const curPlan = plans.find((p) => p.id === a.plan);
  const next = plans.find((p) => p.id === plan);
  // The API's default: upgrades now (prorated), downgrades when the paid month ends.
  const whenNow = when || (next && curPlan && next.monthly > curPlan.monthly ? 'now' : 'renewal');
  const coupons: [string, string][] = [
    ['', 'None'],
    ['FIRSTMONTH', 'First month free'],
    ...(d.data?.coupons ?? []).map((c) => [c.id, `${c.name} · ${c.percentOff}% off${c.months ? ` for ${c.months} ${c.months === 1 ? 'month' : 'months'}` : ''}`] as [string, string])
  ];
  if (a.coupon && !coupons.some(([id]) => id === a.coupon)) coupons.push([a.coupon, a.coupon]);
  const changed = plan !== a.plan || coupon !== a.coupon;
  return (
    <Modal
      title={`Change plan · ${a.name}`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!changed}
            onClick={async () => {
              setBusy(true);
              const body = { ...(plan !== a.plan ? { plan, when: whenNow } : {}), ...(coupon !== a.coupon ? { coupon } : {}), note: note.trim() };
              const r = await run(() => api<{ billing: { pending: { plan: string; at: string } | null } }>('PATCH', `/hq/accounts/${a.id}`, body));
              setBusy(false);
              if (!r) return;
              toast(plan !== a.plan && r.billing.pending?.plan === plan ? `Plan change scheduled for ${longDate(r.billing.pending.at)} · synced to Stripe Billing` : 'Saved · synced to Stripe Billing');
              onDone();
            }}
          >
            Change plan
          </Btn>
        </>
      }
    >
      {d.error && <ErrorBox error={d.error} retry={d.reload} />}
      {!d.data && !d.error ? (
        <Loading />
      ) : (
        <div className="stack">
          <div className="stack sm">
            {plans.map((p) => (
              <label key={p.id} className={`opt ${p.id === plan ? 'on' : ''}`}>
                <input type="radio" name="ap" checked={p.id === plan} onChange={() => setPlan(p.id)} />
                <span>
                  <b>
                    {p.name}
                    {p.id === a.plan ? ' · current' : ''}
                  </b>
                  <span>
                    {money(p.monthly)} / month · {p.feePct}% per booking
                  </span>
                </span>
              </label>
            ))}
          </div>
          {plan !== a.plan && (
            <Field label="When" hint={a.billing === 'trialing' ? 'In the free trial nothing is charged either way; the new price applies when the trial ends.' : undefined}>
              <Sel
                value={whenNow}
                options={[
                  ['renewal', 'Next billing date'],
                  ['now', 'Now, prorated']
                ]}
                onChange={(v) => setWhen(v as 'now' | 'renewal')}
              />
            </Field>
          )}
          <Field label="Coupon">
            <Sel value={coupon} options={coupons} onChange={setCoupon} />
          </Field>
          <Field label="Note for the audit log">
            <input className="in" value={note} maxLength={400} placeholder="Why the change" onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

const SUSPEND_REASONS = ['Unpaid subscription', 'Terms of service', 'Fraud review', 'Owner request'];

function SuspendModal({ a, onClose, onDone }: { a: Acct; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [reason, setReason] = useState(SUSPEND_REASONS[0]);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Suspend ${a.name}?`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            cls="danger-solid"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await run(() => api('PATCH', `/hq/accounts/${a.id}`, { status: 'suspended', note: [reason, detail.trim()].filter(Boolean).join(' · ').slice(0, 400) }), `${a.name} suspended`);
              setBusy(false);
              if (ok) onDone();
            }}
          >
            Suspend account
          </Btn>
        </>
      }
    >
      <div className="stack">
        <Callout tone="danger" icon="alert">
          <b>Websites stay up but stop taking bookings.</b> The team can’t open the dashboard until you reactivate the account; Makana staff still can. Existing bookings still run, and payouts continue unless Stripe pauses them.
        </Callout>
        <Field label="Reason">
          <Sel value={reason} options={SUSPEND_REASONS} onChange={setReason} />
        </Field>
        <Field label="Details" hint="Kept in the HQ audit log with the reason.">
          <textarea className="ta" style={{ minHeight: 70 }} value={detail} maxLength={300} onChange={(e) => setDetail(e.target.value)} />
        </Field>
        <p className="notice">
          A message to the owner and a second Makana admin’s approval are <span className="tag">Planned</span>. Today the suspension starts at once and the owner sees “This account is suspended. Contact Makana support.”
        </p>
      </div>
    </Modal>
  );
}

/* ---------- platform overview ---------- */

/** `GET /hq/overview` (services/api/src/routes/hq.ts). */
interface HqOverviewData {
  accounts: number;
  active: number;
  gmv: number;
  gmvPrev: number;
  fees: number;
  feesPrev: number;
  mrr: number;
  paying: number;
  trials: number;
  liveSites: number;
  newLiveSites: number;
  certProblems: { host: string; account: string; problem: string | null }[];
  dnsWaiting: number;
  weeks: Bar[];
  funnel: [string, number][];
  byPlan: [string, number][];
  byKind: { operator: number; reseller: number; both: number };
  attention: { ic: string; tone: string; title: string; sub: string; href: string }[];
  openRequests: number;
  services: HqService[];
  /** The Cloud Run numbers are sample numbers (local development). */
  servicesSample: boolean;
}

/** What each onboarding step asks of a new account, for "Biggest drop: …". */
const FUNNEL_STEP: Record<string, string> = {
  Approved: 'getting approved',
  'Stripe connected': 'connecting Stripe',
  'First site live': 'publishing a first website',
  'Site on own domain': 'connecting a custom domain'
};
const change = (now: number, before: number) => (before > 0 ? (now - before) / before : null);
const dollars = (cents: number) => (cents >= 1e8 ? compact(cents) : usd(cents));

/** Makana staff: how the platform is doing, and what needs someone's attention. A port of the mockup's `#hq`. */
export function HqOverview() {
  const { me } = useMe();
  const d = useLoad((s) => get<HqOverviewData>('/hq/overview', s), []);
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  if (!d.data) return <Loading />;
  const o = d.data;
  const gmvChange = change(o.gmv, o.gmvPrev);
  const feeChange = change(o.fees, o.feesPrev);
  const top = o.funnel[0]?.[1] ?? 0;
  // The step that loses the most accounts from the one before it.
  const drop = o.funnel.slice(1).reduce<[string, number] | null>((best, [label, v], i) => {
    const lost = o.funnel[i]![1] - v;
    return lost > 0 && (!best || lost > best[1]) ? [label, lost] : best;
  }, null);
  const planMax = Math.max(1, ...o.byPlan.map(([, n]) => n));
  const kinds: [string, number][] = [
    ['Operators', o.byKind.operator],
    ['Resellers', o.byKind.reseller],
    ['Both', o.byKind.both]
  ];
  const kindTotal = kinds.reduce((s, [, n]) => s + n, 0);
  const cert = o.certProblems[0];
  return (
    <>
      <Crumbs items={[[null, 'Platform overview']]} />
      <PageHead
        title={`${plural(o.active, 'active account')} booked ${dollars(o.gmv)} in the last 30 days`}
        sub="Across every operator and reseller on Makana. Platform fees are what Makana earns on top of plan subscriptions."
      >
        <Link to="/hq/requests" cls="btn primary">
          <Icon n="inbox" />
          <span>{o.openRequests ? `Review requests · ${o.openRequests}` : 'Review requests'}</span>
        </Link>
      </PageHead>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi l="Gross bookings, 30 d" v={dollars(o.gmv)} d={signedPct(gmvChange)} up={(gmvChange ?? 0) >= 0} />
        <Kpi
          l={
            <span title="Each account’s plan percentage of its bookings. Cash sales and refunded fees aren’t taken off yet.">
              Platform fees, 30 d <span className="tag" style={{ fontSize: 11, lineHeight: '15px', padding: '0 6px' }}>Estimate</span>
            </span>
          }
          v={usd(o.fees)} d={signedPct(feeChange)} up={(feeChange ?? 0) >= 0} />
        <Kpi l="Subscriptions (MRR)" v={usd(o.mrr)} d={<span className="muted">{[`${num(o.paying)} paying`, o.trials ? `${num(o.trials)} in trial` : ''].filter(Boolean).join(' · ')}</span>} up />
        <Kpi l="Live websites" v={num(o.liveSites)} d={o.newLiveSites ? `+${num(o.newLiveSites)}` : undefined} up />
        <Kpi l="Certificate problems" v={num(o.certProblems.length)} d={cert ? (o.certProblems.length > 1 ? `${cert.host} and ${o.certProblems.length - 1} more` : cert.host) : undefined} up={false} />
      </div>
      <div className="grid g-main">
        <div className="stack">
          <section className="card">
            <div className="card-h">
              <h2>Gross bookings by week</h2>
            </div>
            <div className="card-b">
              <Columns data={o.weeks} label="Gross bookings by week" />
            </div>
          </section>
          <section className="card">
            <div className="card-h">
              <h2>Onboarding, last 90 days</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                Accounts reaching each step
              </span>
            </div>
            <div className="card-b">
              {o.funnel.map(([label, v]) => (
                <HBar key={label} name={label} v={v} max={top} label={num(v)} cls="hq" />
              ))}
              {(drop || o.dnsWaiting > 0) && (
                <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  {drop && `Biggest drop: ${FUNNEL_STEP[drop[0]] ?? drop[0].toLowerCase()}.`}
                  {drop && o.dnsWaiting > 0 && ' '}
                  {o.dnsWaiting > 0 && `${o.dnsWaiting === 1 ? '1 account has' : `${num(o.dnsWaiting)} accounts have`} DNS pending more than 3 days.`}
                </p>
              )}
            </div>
          </section>
          <section className="card">
            <div className="card-h">
              <h2>Services {o.servicesSample && <span className="tag" title="There’s no Cloud Monitoring locally, so the Cloud Run numbers are made up.">Sample</span>}</h2>
              <Link to="/hq/infra" cls="btn sm">
                <span>Details</span>
              </Link>
            </div>
            <div className="card-b">
              <div className="health">
                {o.services.map((s) => (
                  <div key={s.n} className="svc">
                    <b>
                      <Icon n={s.ok ? 'okc' : 'alert'} cls={s.ok ? 'sm up' : 'sm down'} />
                      {s.n}
                    </b>
                    <span>{s.k}</span>
                    <span>{s.p95 != null ? `p95 ${latency(s.p95)} · ${s.err ?? 0}% errors` : s.inst}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <div className="card-h">
              <h2>Needs attention</h2>
            </div>
            <div className="card-b flush">
              {o.attention.length ? (
                o.attention.map((x, i) => (
                  <Link key={i} to={x.href} cls="list-row">
                    <span className={`ico-tile t-${x.tone}`}>
                      <Icon n={x.ic} />
                    </span>
                    <span className="grow">
                      <b>{x.title}</b>
                      {x.sub && (
                        <span className="sub" style={{ display: 'block' }}>
                          {x.sub}
                        </span>
                      )}
                    </span>
                  </Link>
                ))
              ) : (
                <Empty icon="okc" title="Nothing needs attention">
                  Failing payments, Stripe problems, certificates, waiting requests and urgent tickets show up here.
                </Empty>
              )}
            </div>
          </section>
          <section className="card">
            <div className="card-h">
              <h2>Accounts by plan</h2>
            </div>
            <div className="card-b">
              {o.byPlan.length ? o.byPlan.map(([plan, n]) => <HBar key={plan} name={plan} v={n} max={planMax} label={num(n)} cls="hq" />) : <p className="muted">No accounts yet.</p>}
            </div>
          </section>
          <section className="card">
            <div className="card-h">
              <h2>Account types</h2>
            </div>
            <div className="card-b">
              <div className="segbar" role="img" aria-label={kinds.map(([l, n]) => `${l} ${n}`).join(', ')}>
                {kinds.map(([l, n], i) => (kindTotal && n ? <i key={l} className={`c${i + 1}`} style={{ width: `${(n / kindTotal) * 100}%` }} /> : null))}
              </div>
              <div className="legend" style={{ marginTop: 10 }}>
                {kinds.map(([l, n], i) => (
                  <span key={l}>
                    <i className={`c${i + 1}`} />
                    {l} {num(n)}
                  </span>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

/* ---------- domains and services ---------- */

/** One row of `GET /hq/domains` (`domainList` in services/api/src/routes/hq.ts). */
interface HqDomain {
  host: string;
  account: string;
  accountId: string;
  site: string;
  siteId: string;
  status: 'pending-dns' | 'issuing-certificate' | 'active' | 'error';
  managed: boolean;
  primary: boolean;
  problem: string | null;
  addedAt: string | null;
  checkedAt: string | null;
  liveAt: string | null;
  certExpiresAt: string | null;
}
/** One row of `GET /hq/services`. p95 and err are null where nothing is measured. */
interface HqService {
  n: string;
  k: string;
  p95: number | null;
  err: number | null;
  inst: string;
  health: 'Healthy' | 'Degraded' | 'Unknown' | 'Configured' | 'Not set up';
  ok: boolean;
}
interface HqServices {
  sample: boolean;
  region: string;
  error: string;
  certs: 'google' | 'local' | 'missing';
  services: HqService[];
}

const latency = (ms: number) => (ms > 5000 ? `${(ms / 1000).toFixed(1)} s` : `${num(ms)} ms`);
const HEALTH_TONE: Record<HqService['health'], string> = { Healthy: 'ok', Configured: 'ok', Degraded: 'warn', 'Not set up': 'danger', Unknown: 'mute' };
/** The certificate column, in the mockup's words. A live domain whose records broke keeps its certificate for now. */
function certWords(d: HqDomain): [string, string, number] {
  if (d.status === 'active') return ['Active', 'ok', 3];
  if (d.status === 'issuing-certificate') return ['Provisioning', 'warn', 2];
  if (d.status === 'error') return d.liveAt ? [`Problem: ${d.problem ?? 'records stopped pointing at Makana'}`, 'danger', 0] : [`Failed: ${d.problem ?? 'Google couldn’t issue the certificate'}`, 'danger', 0];
  return ['Waiting on DNS', 'warn', 1];
}

/** "How requests flow": Makana's real path for each kind of request (infra/terraform), drawn as the mockup's chips. */
const FLOWS: [string, string[]][] = [
  ['Guest opens a hosted site', ['Browser', 'Global HTTPS load balancer', 'Cloud CDN', 'Cloud Run · edge', 'Cloud Storage · published HTML']],
  ['Guest checks dates and books', ['Makana web components', 'API Gateway', 'Cloud Run · api, availability and checkout', 'Firestore']],
  ['Payment completes', ['Stripe', 'API Gateway', 'Cloud Run · api, webhooks', 'SendGrid and Twilio · confirmations']],
  ['Reminders and daily summaries', ['Cloud Scheduler · every 5 minutes', 'Cloud Run · api, jobs', 'SendGrid and Twilio']],
  ['Staff use the dashboard', ['Dashboard · static, Cloud Storage', 'API Gateway', 'Cloud Run · auth', 'SendGrid · 6-digit email code', 'API Gateway', 'Cloud Run · api']]
];
const Flow = ({ items }: { items: string[] }) => (
  <div className="row tight" style={{ flexWrap: 'wrap' }}>
    {items.map((x, i) => (
      <span key={i} style={{ display: 'contents' }}>
        {i > 0 && <Icon n="chevr" cls="sm" />}
        <span className="chip" style={{ height: 30 }}>
          {x}
        </span>
      </span>
    ))}
  </div>
);

/** Makana staff: customer domains and their certificates, and how Makana's services are doing. A port of the mockup's `#hq-infra`. */
export function HqInfra() {
  const { me } = useMe();
  const domains = useLoad((s) => get<HqDomain[]>('/hq/domains', s), []);
  const svc = useLoad((s) => get<HqServices>('/hq/services', s), []);
  const run = useAction();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  // Custom domains only: free *.makana.marketing addresses share one wildcard certificate.
  const custom = (domains.data ?? []).filter((d) => !d.managed).sort((a, b) => a.account.localeCompare(b.account) || a.host.localeCompare(b.host));
  const issued = custom.filter((d) => d.certExpiresAt).length;
  const retry = async (d: HqDomain) => {
    setBusy(d.host);
    const got = await run(() => api<HqDomain>('POST', '/hq/domains/check', { accountId: d.accountId, siteId: d.siteId, host: d.host }));
    setBusy('');
    if (got) {
      toast(`${d.host}: ${certWords({ ...d, ...got })[0]}`);
      domains.reload();
      svc.reload();
    }
  };
  const s = svc.data;
  return (
    <>
      <Crumbs items={[[null, 'Domains & services']]} />
      <PageHead title="Domains & services" sub="Customer domains and certificates, plus the Google Cloud services behind every booking.">
        <Btn icon="out" disabled title="A public status page at status.makanamarketing.com is planned">
          Status page <span className="tag">Planned</span>
        </Btn>
      </PageHead>
      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Custom domains</h2>
            <span className="muted" style={{ fontSize: 13 }}>
              {plural(issued, 'certificate')} · {s?.certs === 'local' ? 'simulated locally' : s?.certs === 'missing' ? 'Certificate Manager not set up' : 'Certificate Manager map'}
            </span>
          </div>
          <div className="card-b flush">
            {domains.error ? (
              <div className="card-b">
                <ErrorBox error={domains.error} retry={domains.reload} />
              </div>
            ) : !domains.data ? (
              <Loading />
            ) : (
              <Table<HqDomain>
                id="hq-domains"
                rows={custom}
                empty={
                  <Empty icon="globe" title="No custom domains yet">
                    Domains businesses connect in Websites → Domains & SSL show up here with their certificates.
                  </Empty>
                }
                cols={[
                  { l: 'Domain', f: (d) => <b>{d.host}</b>, s: (d) => d.host },
                  { l: 'Account', k: 'account' },
                  { l: 'Certificate', f: (d) => <Pill tone={certWords(d)[1]}>{certWords(d)[0]}</Pill>, s: (d) => certWords(d)[2] },
                  { l: 'Expires', f: (d) => (d.certExpiresAt ? longDate(d.certExpiresAt) : '—'), s: (d) => d.certExpiresAt ?? '', dt: true },
                  {
                    l: '',
                    r: true,
                    f: (d) =>
                      d.status === 'active' ? null : (
                        <Btn size="sm" icon="refresh" busy={busy === d.host} disabled={!!busy} title={`Check ${d.host}’s records now${d.status === 'error' && !d.liveAt ? ' and ask Google for a new certificate' : ''}`} onClick={() => retry(d)}>
                          Retry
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
            <h2>Services {s?.sample && <span className="tag">Sample</span>}</h2>
            <span className="muted" style={{ fontSize: 13 }}>
              {s?.sample ? 'Sample numbers · no Cloud Monitoring locally' : `${s?.region ? `${s.region} · ` : ''}last 1 hour`}
            </span>
          </div>
          <div className="card-b flush">
            {svc.error ? (
              <div className="card-b">
                <ErrorBox error={svc.error} retry={svc.reload} />
              </div>
            ) : !s ? (
              <Loading />
            ) : (
              <>
                {s.error && (
                  <div className="card-b">
                    <Callout tone="warn" icon="alert">
                      Couldn’t read Cloud Monitoring: {s.error}
                    </Callout>
                  </div>
                )}
                <Table<HqService>
                  id="hq-services"
                  rows={s.services}
                  sortable={false}
                  cols={[
                    { l: 'Service', f: (x) => <Two a={x.n} b={x.k} /> },
                    { l: 'Latency p95', r: true, f: (x) => (x.p95 != null ? latency(x.p95) : '—') },
                    { l: 'Errors', r: true, f: (x) => (x.err != null ? `${x.err}%` : '—') },
                    { l: 'Instances', r: true, f: (x) => x.inst },
                    { l: 'Health', f: (x) => <Pill tone={HEALTH_TONE[x.health]}>{x.health}</Pill> }
                  ]}
                />
              </>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-h">
            <h2>How requests flow</h2>
          </div>
          <div className="card-b">
            <div className="stack">
              {FLOWS.map(([title, items]) => (
                <div key={title}>
                  <b style={{ fontWeight: 600 }}>{title}</b>
                  <div style={{ marginTop: 6 }}>
                    <Flow items={items} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

/* ---------- support ---------- */

/** One `hqTickets` document (`SupportTicket` in packages/core/src/booking.ts). */
interface Ticket {
  id: string;
  number: number;
  subject: string;
  accountId: string;
  accountName: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'open' | 'waiting' | 'solved';
  assignee: string;
  email: string;
  messages: { by: string; text: string; at: string; internal: boolean; staff: boolean }[];
  createdAt: string;
  updatedAt: string;
}
interface SupportSession {
  uid: string;
  who: string;
  accountId: string;
  accountName: string;
  startedAt: string;
  lastSeenAt: string;
}
interface Staff {
  id: string;
  name: string;
  email: string;
}

const PRIORITY: Record<Ticket['priority'], [string, string]> = { low: ['Low', 'mute'], normal: ['Normal', 'info'], high: ['High', 'danger'], urgent: ['Urgent', 'danger'] };
const TICKET_STATUS: Record<Ticket['status'], [string, string]> = { open: ['Open', 'warn'], waiting: ['Waiting on customer', 'mute'], solved: ['Solved', 'ok'] };
const PRIORITIES = Object.keys(PRIORITY) as Ticket['priority'][];
const TICKET_STATUSES = Object.keys(TICKET_STATUS) as Ticket['status'][];
const PriorityPill = ({ p }: { p: Ticket['priority'] }) => <Pill tone={PRIORITY[p][1]}>{PRIORITY[p][0]}</Pill>;
const TicketPill = ({ s }: { s: Ticket['status'] }) => <Pill tone={TICKET_STATUS[s][1]}>{TICKET_STATUS[s][0]}</Pill>;
/** "2 hr", "1 d": the mockup's Age column. */
const age = (iso: string) => {
  const r = rel(iso).replace(/ ago$/, '');
  return r === 'just now' ? 'Just now' : r;
};
const sinceMin = (iso: string) => Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 6e4));
const useStaff = () => useLoad((s) => get<Staff[]>('/hq/staff', s), []);

/** Makana staff: support tickets from businesses, and who is in an account in support mode right now. */
export function HqSupport() {
  const { me } = useMe();
  const [qp, setQp] = useQuery();
  const list = useLoad((s) => get<Ticket[]>('/hq/tickets', s), []);
  const sessions = useLoad((s) => get<SupportSession[]>('/hq/support/sessions', s), []);
  useTick(sessions.reload, 60_000);
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  const all = list.data ?? [];
  const openId = qp.get('open');
  const cur = openId ? all.find((t) => t.id === openId) : undefined;
  const changed = (t: Ticket) => list.set((l) => l.map((x) => (x.id === t.id ? t : x)));
  return (
    <>
      <Crumbs items={[[null, 'Support']]} />
      <PageHead title="Support" sub="Tickets from customers, plus anyone on the team currently viewing an account in support mode.">
        <Btn icon="plus" kind="primary" onClick={() => setQp({ new: '1' })}>
          New ticket
        </Btn>
      </PageHead>
      <div className="grid g-main">
        <section className="card">
          {list.error && (
            <div className="card-b">
              <ErrorBox error={list.error} retry={list.reload} />
            </div>
          )}
          {!list.data && !list.error ? (
            <Loading />
          ) : (
            <Table<Ticket>
              id="hq-tickets"
              rows={all}
              onRow={(t) => setQp({ open: t.id })}
              empty={
                <Empty icon="buoy" title="No tickets yet">
                  Messages businesses send from Help &amp; support in their dashboard, and tickets you open here, show up here.
                </Empty>
              }
              cols={[
                { l: 'Ticket', f: (t) => <Two a={t.subject} b={`${t.id} · ${t.accountName || 'No account'}`} />, s: (t) => t.number, d: true },
                { l: 'Priority', f: (t) => <PriorityPill p={t.priority} />, s: (t) => PRIORITIES.indexOf(t.priority), d: true },
                { l: 'Status', f: (t) => <TicketPill s={t.status} />, s: (t) => TICKET_STATUSES.indexOf(t.status) },
                { l: 'Assignee', f: (t) => t.assignee || 'Unassigned', s: (t) => t.assignee || '~' },
                { l: 'Age', r: true, ns: true, f: (t) => age(t.createdAt) }
              ]}
            />
          )}
        </section>
        <div className="stack">
          <Card title="Active support sessions">
            {sessions.error ? (
              <ErrorBox error={sessions.error} retry={sessions.reload} />
            ) : !sessions.data ? (
              <Loading />
            ) : sessions.data.length ? (
              <div className="stack sm">
                {sessions.data.map((s) => (
                  <div className="list-row" style={{ padding: 0, border: 0 }} key={s.uid}>
                    <Avatar name={s.who} cls="sm" />
                    <span className="grow">
                      <b>{s.who}</b>
                      <span className="sub" style={{ display: 'block' }}>
                        Viewing {s.accountName} · {sinceMin(s.startedAt)} min
                      </span>
                    </span>
                    <Pill tone="mute">Admin access</Pill>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Nobody is viewing an account in support mode right now.</p>
            )}
          </Card>
          <Callout tone="info" icon="shield">
            <b>Support mode has Admin access today.</b> Read-only by default, with a reason asked before any change, is <span className="tag">Planned</span> (#40). Every session is in the business’s audit log and in HQ’s, and ends after 30 minutes without activity.
          </Callout>
        </div>
      </div>
      {cur && <TicketDrawer key={cur.id} t={cur} onClose={() => setQp({ open: null })} onChange={changed} />}
      {openId && list.data && !cur && <NotFoundTicket id={openId} onClose={() => setQp({ open: null })} />}
      {qp.get('new') === '1' && (
        <NewTicketModal
          onClose={() => setQp({ new: null })}
          onDone={(t) => {
            list.reload();
            setQp({ new: null, open: t.id });
          }}
        />
      )}
    </>
  );
}

function NotFoundTicket({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <Modal title="Ticket not found" onClose={onClose} foot={<Btn onClick={onClose}>Close</Btn>}>
      <p>There’s no ticket {id}. It may have been opened in another environment.</p>
    </Modal>
  );
}

function TicketDrawer({ t, onClose, onChange }: { t: Ticket; onClose: () => void; onChange: (t: Ticket) => void }) {
  const { go } = useRoute();
  const run = useAction();
  const toast = useToast();
  const staff = useStaff();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState('');
  const note = /^\/note\b/i.test(reply.trim());
  const patch = async (b: Partial<Pick<Ticket, 'status' | 'assignee'>>) => {
    setBusy('patch');
    const next = await run(() => api<Ticket>('PATCH', `/hq/tickets/${t.id}`, b), 'Ticket updated');
    setBusy('');
    if (next) onChange(next);
  };
  const send = async () => {
    setBusy('reply');
    const next = await run(() => api<Ticket & { emailed: string }>('POST', `/hq/tickets/${t.id}/reply`, { text: reply.trim() }));
    setBusy('');
    if (!next) return;
    toast(note ? 'Internal note added' : next.emailed ? `Reply emailed to ${next.emailed}` : 'Reply saved, but not emailed: this ticket has no email address');
    setReply('');
    const { emailed: _, ...rest } = next;
    onChange(rest);
  };
  const names = [...new Set([...(staff.data ?? []).map((s) => s.name), ...(t.assignee ? [t.assignee] : [])])];
  return (
    <Drawer
      title={`${t.id} · ${t.subject}`}
      onClose={onClose}
      wide
      foot={
        <>
          <Btn
            icon="eye"
            disabled={!t.accountId}
            busy={busy === 'support'}
            onClick={async () => {
              setBusy('support');
              const ok = await run(() => api('POST', `/hq/accounts/${t.accountId}/support`), 'Support session started · logged');
              setBusy('');
              if (ok) go(`/a/${t.accountId}`);
            }}
          >
            Open account in support mode
          </Btn>
          <span className="spacer" />
          <Btn kind="primary" icon="send" busy={busy === 'reply'} disabled={!reply.trim() || (note && !reply.trim().replace(/^\/note\s*/i, ''))} onClick={send}>
            {note ? 'Add note' : 'Send reply'}
          </Btn>
        </>
      }
    >
      <div className="row tight">
        <PriorityPill p={t.priority} />
        <TicketPill s={t.status} />
        {t.accountName && <span className="tag">{t.accountName}</span>}
      </div>
      <div className="fgrid">
        <Field label="Assignee">
          <Sel value={t.assignee} disabled={busy === 'patch'} options={[['', 'Unassigned'], ...names.map((n): [string, string] => [n, n])]} onChange={(v) => patch({ assignee: v })} />
        </Field>
        <Field label="Status">
          <Sel value={t.status} disabled={busy === 'patch'} options={TICKET_STATUSES.map((s): [Ticket['status'], string] => [s, TICKET_STATUS[s][0]])} onChange={(v) => patch({ status: v })} />
        </Field>
      </div>
      <div className="stack sm">
        {t.messages.length ? (
          t.messages.map((m, i) => (
            <div className="card pad" key={i} style={m.internal ? { background: 'var(--warn-soft, var(--panel-2))' } : undefined}>
              <div className="row between">
                <b>{m.internal ? 'Internal note' : m.by}</b>
                <span className="notice">{m.internal ? `${m.by} · ${ago(m.at)} · only Makana staff see this` : ago(m.at)}</span>
              </div>
              <p style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{m.text}</p>
            </div>
          ))
        ) : (
          <p className="muted">No messages yet.</p>
        )}
      </div>
      <Field
        label="Reply"
        hint={
          note ? (
            'Only Makana staff see internal notes. Nothing is emailed.'
          ) : t.email ? (
            <>
              Emailed to {t.email}. Answers by email don’t come back into this ticket yet <span className="tag">Planned</span>
            </>
          ) : (
            'This ticket has no email address, so replies are saved but not sent.'
          )
        }
      >
        <textarea className="ta" style={{ minHeight: 90 }} placeholder="Reply to the customer, or start with /note for an internal note" value={reply} onChange={(e) => setReply(e.target.value)} />
      </Field>
    </Drawer>
  );
}

function NewTicketModal({ onClose, onDone }: { onClose: () => void; onDone: (t: Ticket) => void }) {
  const { me } = useMe();
  const run = useAction();
  const toast = useToast();
  const accounts = useLoad((s) => get<Acct[]>('/hq/accounts', s), []);
  const staff = useStaff();
  const myName = me.user.name || me.user.email;
  const [v, setV] = useState({ accountId: '', subject: '', priority: 'normal' as Ticket['priority'], assignee: myName, details: '', email: true });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const list = [...(accounts.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const accountId = v.accountId || list[0]?.id || '';
  const acct = list.find((a) => a.id === accountId);
  const others = (staff.data ?? []).map((s) => s.name).filter((n) => n !== myName);
  return (
    <Modal
      title="New support ticket"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!accountId || !v.subject.trim()}
            onClick={async () => {
              setBusy(true);
              const t = await run(() => api<Ticket & { emailed: string }>('POST', '/hq/tickets', { ...v, accountId, subject: v.subject.trim() }));
              setBusy(false);
              if (!t) return;
              toast(v.email && t.emailed ? `Ticket ${t.id} created · copy emailed to ${t.emailed}` : `Ticket ${t.id} created`);
              onDone(t);
            }}
          >
            Create ticket
          </Btn>
        </>
      }
    >
      {accounts.error && <ErrorBox error={accounts.error} retry={accounts.reload} />}
      <div className="fgrid">
        <Field label="Account" cls="full">
          <Sel value={accountId} disabled={!list.length} options={list.length ? list.map((a): [string, string] => [a.id, a.name]) : [['', accounts.data ? 'No accounts yet' : 'Loading…']]} onChange={(id) => set({ accountId: id })} />
        </Field>
        <Field label="Subject" cls="full">
          <input className="in" placeholder="What’s going on?" value={v.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={200} />
        </Field>
        <Field label="Priority">
          <Sel value={v.priority} options={PRIORITIES.map((p): [Ticket['priority'], string] => [p, PRIORITY[p][0]])} onChange={(p) => set({ priority: p })} />
        </Field>
        <Field label="Assignee">
          <Sel value={v.assignee} options={[[myName, 'Me'], ...others.map((n): [string, string] => [n, n]), ['', 'Unassigned']]} onChange={(a) => set({ assignee: a })} />
        </Field>
        <Field label="Details" cls="full">
          <textarea className="ta" style={{ minHeight: 110 }} value={v.details} onChange={(e) => set({ details: e.target.value })} />
        </Field>
      </div>
      <Check label={acct?.ownerEmail ? `Email the account owner a copy (${acct.ownerEmail})` : 'Email the account owner a copy'} on={v.email && !!acct?.ownerEmail} disabled={!acct?.ownerEmail} onChange={(e) => set({ email: e })} />
    </Modal>
  );
}

/* ---------- plans & fees ---------- */

/** One plan from `GET /hq/plans`, with the accounts on it and their MRR. */
interface HqPlan {
  id: string;
  name: string;
  monthly: number;
  feePct: number;
  feeFixed: number;
  sites: number;
  seats: number;
  features: string[];
  accounts: number;
  trials: number;
  mrr: number;
}
interface FeeRules {
  resale: boolean;
  refundFee: boolean;
  minFee: boolean;
}
interface HqPlansData {
  plans: HqPlan[];
  rules: FeeRules;
  minFee: number;
  trialDays: number;
  coupons: (CouponInfo & { accounts: number })[];
}

/** 1000 or more websites or seats means no limit, as in `DEFAULT_PLANS` (services/api/src/connect.ts). */
const UNLIMITED = 1000;
const limWord = (n: number) => (n >= UNLIMITED ? '∞' : String(n));
const feeWords = (p: Pick<HqPlan, 'feePct' | 'feeFixed'>) => `${p.feePct.toFixed(1)}%${p.feeFixed ? ` + ${money(p.feeFixed)}` : ''}`;
const couponWords = (c: CouponInfo) => `${c.percentOff}% off ${c.months ? plural(c.months, 'month') : 'forever'}`;
/**
 * A plan's `features` are the lines on its card in Settings → Makana plan. The first lines say its limits; the
 * plan dialog writes them from the Websites and Team seats fields, so they always match the limits that apply.
 */
const LIMIT_LINE = /^(\d+|unlimited) (websites?|(team )?seats)$/i;
const limitLines = (sites: number, seats: number) => [sites >= UNLIMITED ? 'Unlimited websites' : plural(sites, 'website'), seats >= UNLIMITED ? 'Unlimited seats' : `${seats} team seats`];
/** The mockup's "Includes" list. These are words on the plan card; nothing is switched on or off by them. */
const PLAN_INCLUDES = ['Resale network', 'Text messages', 'API and webhooks', 'Custom domains', 'Priority support', 'AI features (when released)'];

/** Makana staff: the plans, the booking fee rules, the free trial and coupons. */
export function HqPlans() {
  const { me } = useMe();
  const [qp, setQp] = useQuery();
  const d = useLoad((s) => get<HqPlansData>('/hq/plans', s), []);
  const run = useAction();
  const confirm = useConfirm();
  const [saving, setSaving] = useState('');
  const [newCoupon, setNewCoupon] = useState(false);
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  const plans = d.data?.plans ?? [];
  const edit = qp.get('plan');
  const editing = edit === 'new' ? null : plans.find((p) => p.id === edit);
  const setRule = async (k: keyof FeeRules, on: boolean) => {
    if (!d.data) return;
    const rules = { ...d.data.rules, [k]: on };
    setSaving(k);
    const ok = await run(() => api<FeeRules>('PUT', '/hq/fee-rules', rules), 'Fee rule saved · applies from the next charge');
    setSaving('');
    if (ok) d.set((x) => ({ ...x, rules: ok }));
  };
  const removeCoupon = async (c: CouponInfo & { accounts: number }) => {
    const ok = await confirm({
      title: `Remove ${c.id}?`,
      body: `Staff can’t give ${c.id} to more accounts. ${c.accounts ? `The ${plural(c.accounts, 'subscription')} that ${c.accounts === 1 ? 'has' : 'have'} it keep${c.accounts === 1 ? 's' : ''} it until it runs out.` : 'No subscription has it now.'}`,
      ok: 'Remove coupon',
      danger: true
    });
    if (ok && (await run(() => api('DELETE', `/hq/coupons/${c.id}`), `${c.id} removed`))) d.reload();
  };
  return (
    <>
      <Crumbs items={[[null, 'Plans & fees']]} />
      <PageHead title="Plans & fees" sub="What each plan includes and the per-booking platform fee taken through Stripe Connect.">
        <Btn icon="plus" kind="primary" onClick={() => setQp({ plan: 'new' })}>
          New plan
        </Btn>
      </PageHead>
      {d.error ? (
        <ErrorBox error={d.error} retry={d.reload} />
      ) : !d.data ? (
        <Loading />
      ) : (
        <>
          <section className="card">
            <Table<HqPlan>
              id="hq-plans"
              rows={plans}
              stack={false}
              onRow={(p) => setQp({ plan: p.id })}
              cols={[
                { l: 'Plan', f: (p) => <b>{p.name}</b>, s: (p) => p.name },
                { l: 'Monthly', r: true, f: (p) => money(p.monthly), s: (p) => p.monthly },
                { l: 'Platform fee', r: true, f: (p) => feeWords(p), s: (p) => p.feePct },
                { l: 'Websites', r: true, f: (p) => limWord(p.sites), s: (p) => p.sites },
                { l: 'Seats', r: true, f: (p) => limWord(p.seats), s: (p) => p.seats },
                { l: 'Accounts', r: true, f: (p) => <span title={p.trials ? `${p.trials} in the free trial` : undefined}>{num(p.accounts)}</span>, s: (p) => p.accounts },
                { l: 'MRR', r: true, f: (p) => <b>{money(p.mrr)}</b>, s: (p) => p.mrr }
              ]}
            />
          </section>
          <div className="grid g2" style={{ marginTop: 16 }}>
            <Card title="Fee rules">
              <ToggleRow title="Charge platform fee on reseller sales" sub="Taken once, from the reseller’s side" on={d.data.rules.resale} disabled={!!saving} onChange={(v) => setRule('resale', v)} />
              <ToggleRow title="Refund platform fee with full refunds" sub="Recommended for guest goodwill" on={d.data.rules.refundFee} disabled={!!saving} onChange={(v) => setRule('refundFee', v)} />
              <ToggleRow title="Minimum fee per booking" sub={money(d.data.minFee)} on={d.data.rules.minFee} disabled={!!saving} onChange={(v) => setRule('minFee', v)} />
            </Card>
            <Card
              title="Trials and coupons"
              actions={
                <Btn size="sm" icon="plus" onClick={() => setNewCoupon(true)}>
                  New coupon
                </Btn>
              }
            >
              <Dl
                items={[
                  ['Free trial', `${d.data.trialDays} days, no card`],
                  [
                    'Active coupons',
                    d.data.coupons.length ? (
                      <div className="stack sm">
                        {d.data.coupons.map((c) => (
                          <span key={c.id} title={c.name}>
                            {c.id} · {couponWords(c)}
                            {c.accounts ? <span className="muted"> · {plural(c.accounts, 'account')}</span> : null}{' '}
                            <button type="button" className="a-link" style={{ fontSize: 12.5, marginLeft: 6 }} onClick={() => removeCoupon(c)}>
                              Remove
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      'None'
                    )
                  ]
                ]}
              />
              <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                First month free (FIRSTMONTH) is built in. Give coupons from an account’s Change plan.
              </p>
            </Card>
          </div>
        </>
      )}
      {edit && d.data && (edit === 'new' || editing) && (
        <PlanEditModal
          plan={editing ?? null}
          plans={plans}
          onClose={() => setQp({ plan: null })}
          onDone={() => {
            setQp({ plan: null });
            d.reload();
          }}
        />
      )}
      {newCoupon && (
        <CouponModal
          onClose={() => setNewCoupon(false)}
          onDone={() => {
            setNewCoupon(false);
            d.reload();
          }}
        />
      )}
    </>
  );
}

/** "$" or "%" inputs as numbers, with empty meaning not set. */
const numIn = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/[$,%\s]/g, '')));
/** Websites and Team seats: a number, or Unlimited (stored as 1000). */
const limitIn = (s: string) => (/^(unlimited|∞|)$/i.test(s.trim()) ? UNLIMITED : Number(s.trim()));

/** New plan and editing a plan, from the mockup's `plan-new` dialog. */
function PlanEditModal({ plan, plans, onClose, onDone }: { plan: HqPlan | null; plans: HqPlan[]; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [name, setName] = useState(plan?.name ?? '');
  const [monthly, setMonthly] = useState(plan ? String(plan.monthly / 100) : '799');
  const [fee, setFee] = useState(plan ? String(plan.feePct) : '0.8');
  const [sites, setSites] = useState(plan ? (plan.sites >= UNLIMITED ? 'Unlimited' : String(plan.sites)) : 'Unlimited');
  const [seats, setSeats] = useState(plan ? (plan.seats >= UNLIMITED ? 'Unlimited' : String(plan.seats)) : 'Unlimited');
  // The plan's own lines that aren't limits, after the mockup's list, so saving never drops one.
  const extra = (plan?.features ?? []).filter((x) => !LIMIT_LINE.test(x) && !PLAN_INCLUDES.includes(x));
  const options = [...PLAN_INCLUDES, ...extra];
  const [includes, setIncludes] = useState<string[]>(plan ? plan.features.filter((x) => !LIMIT_LINE.test(x)) : PLAN_INCLUDES);
  const [busy, setBusy] = useState(false);
  const price = numIn(monthly);
  const pct = numIn(fee);
  const nSites = limitIn(sites);
  const nSeats = limitIn(seats);
  const taken = plans.some((p) => p.id !== plan?.id && p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const problem = !name.trim()
    ? 'Give the plan a name'
    : taken
      ? `There’s already a plan called ${name.trim()}`
      : !(price >= 0)
        ? 'Enter a monthly price'
        : !(pct >= 0 && pct <= 20)
          ? 'The platform fee is between 0% and 20%'
          : ![nSites, nSeats].every((n) => Number.isInteger(n) && n >= 0 && n <= UNLIMITED)
            ? 'Websites and team seats are whole numbers, or Unlimited'
            : '';
  const save = async () => {
    let id = plan?.id ?? (slugify(name) || 'plan');
    if (!plan) for (let i = 2; plans.some((p) => p.id === id); i++) id = `${slugify(name) || 'plan'}-${i}`;
    const body = {
      id,
      name: name.trim(),
      monthly: Math.round(price * 100),
      feePct: Math.round(pct * 100) / 100,
      feeFixed: plan?.feeFixed ?? 0,
      sites: nSites,
      seats: nSeats,
      features: [...limitLines(nSites, nSeats), ...options.filter((x) => includes.includes(x))]
    };
    setBusy(true);
    const ok = await run(() => api('PUT', `/hq/plans/${id}`, body), plan ? `${body.name} saved` : `${body.name} created`);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <Modal
      wide
      title={plan ? `Edit ${plan.name}` : 'New plan'}
      onClose={onClose}
      foot={
        <>
          {problem && name && <span className="muted" style={{ marginRight: 'auto', fontSize: 13 }}>{problem}</span>}
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" busy={busy} disabled={!!problem} title={problem || undefined} onClick={save}>
            {plan ? 'Save plan' : 'Create plan'}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <div className="fgrid">
          <Field label="Name">
            <input className="in" value={name} maxLength={60} placeholder="e.g. Enterprise" onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="Monthly price">
            <div className="affix">
              <span>$</span>
              <input className="in" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} aria-label="Monthly price" />
            </div>
          </Field>
          <Field label="Platform fee per booking">
            <div className="affix">
              <input className="in" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} aria-label="Platform fee per booking" />
              <span className="after">%</span>
            </div>
          </Field>
          <Field
            label={
              <>
                Annual discount <span className="tag">Planned</span>
              </>
            }
          >
            <div className="affix">
              <input className="in" value="" placeholder="15" disabled aria-label="Annual discount" />
              <span className="after">%</span>
            </div>
          </Field>
          <Field label="Websites" hint="A number, or Unlimited">
            <input className="in" value={sites} onChange={(e) => setSites(e.target.value)} />
          </Field>
          <Field label="Team seats" hint="A number, or Unlimited">
            <input className="in" value={seats} onChange={(e) => setSeats(e.target.value)} />
          </Field>
        </div>
        {plan && plan.accounts > 0 && (
          <p className="notice">
            {plural(plan.accounts, 'account')} {plan.accounts === 1 ? 'is' : 'are'} on {plan.name}. A new price is for new subscriptions; subscribers keep {money(plan.monthly)} a month until they change plan. A new fee applies to all of them from their next charge.
          </p>
        )}
        <Field label="Includes" hint="Listed on the plan in Settings → Makana plan, after its limits.">
          <div className="grid g2" style={{ gap: 8 }}>
            {options.map((x) => (
              <Check key={x} label={x} on={includes.includes(x)} onChange={(v) => setIncludes((l) => (v ? [...l, x] : l.filter((y) => y !== x)))} />
            ))}
          </div>
        </Field>
        <ToggleRow
          title={
            <>
              Visible on the pricing page <span className="tag">Planned</span>
            </>
          }
          sub="There’s no public pricing page yet. Today only Makana staff assign plans."
          on={false}
          onChange={() => {}}
          disabled
        />
      </div>
    </Modal>
  );
}

/** A coupon staff can give from an account's Change plan (`POST /hq/coupons`, also made in Stripe Billing). */
function CouponModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [v, setV] = useState({ id: '', name: '', percentOff: '20', months: '3' });
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<typeof v>) => setV((o) => ({ ...o, ...x }));
  const pct = numIn(v.percentOff);
  const months = numIn(v.months || '0');
  const problem = !/^[A-Z0-9_-]{2,40}$/.test(v.id)
    ? 'Use 2 to 40 letters, numbers, dashes or underscores for the code'
    : !v.name.trim()
      ? 'Give the coupon a name'
      : !(pct >= 1 && pct <= 100)
        ? 'Percent off is 1 to 100'
        : !(Number.isInteger(months) && months >= 0 && months <= 36)
          ? 'Months is 0 (forever) to 36'
          : '';
  return (
    <Modal
      title="New coupon"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!!problem}
            title={problem || undefined}
            onClick={async () => {
              setBusy(true);
              const ok = await run(() => api('POST', '/hq/coupons', { id: v.id, name: v.name.trim(), percentOff: pct, months }), `${v.id} created · in Stripe Billing`);
              setBusy(false);
              if (ok) onDone();
            }}
          >
            Create coupon
          </Btn>
        </>
      }
    >
      <div className="fgrid">
        <Field label="Code">
          <input className="in" value={v.id} maxLength={40} placeholder="SPRING20" onChange={(e) => set({ id: e.target.value.toUpperCase().replace(/\s/g, '') })} autoFocus />
        </Field>
        <Field label="Name">
          <input className="in" value={v.name} maxLength={80} placeholder="Spring offer" onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Percent off">
          <div className="affix">
            <input className="in" inputMode="decimal" value={v.percentOff} onChange={(e) => set({ percentOff: e.target.value })} aria-label="Percent off" />
            <span className="after">%</span>
          </div>
        </Field>
        <Field label="For how many months" hint="0 is forever. A coupon given during the free trial starts with the first paid month.">
          <input className="in" inputMode="numeric" value={v.months} onChange={(e) => set({ months: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- audit log ---------- */

/** One line of `GET /hq/audit`: a staff action, or `System` for certificate events (`services/api/src/domains.ts`). */
type HqAuditRow = { id: string; who: string; what: string; at: string };

/** Makana staff: every staff action across accounts, searchable, with a CSV export of what the search finds. */
export function HqAudit() {
  const { me } = useMe();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const search = dq ? `&q=${encodeURIComponent(dq)}` : '';
  const d = useLoad((s) => get<HqAuditRow[]>(`/hq/audit?limit=500${search}`, s), [dq]);
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  return (
    <>
      <Crumbs items={[[null, 'Audit log']]} />
      <PageHead
        title="Audit log"
        sub={
          <>
            Every staff action across accounts. Nightly export to BigQuery <span className="tag">Planned</span>
          </>
        }
      >
        <Btn icon="download" onClick={() => download(`/hq/audit?format=csv${search}`, 'makana-hq-audit-log.csv').catch((e) => toast((e as Error).message, 'alert'))}>
          Export
        </Btn>
      </PageHead>
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon n="search" cls="sm" />
            <input className="in" value={q} placeholder="Person, action or account" aria-label="Search the audit log" onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {d.error ? (
          <ErrorBox error={d.error} retry={d.reload} />
        ) : !d.data ? (
          <Loading />
        ) : (
          <Table<HqAuditRow>
            id="hq-audit"
            rows={d.data}
            sort={[0, 'desc']}
            empty={
              <Empty icon="history" title={dq ? 'Nothing matches' : 'Nothing logged yet'}>
                {dq ? 'Try a name, an account or an action such as “Approved”.' : 'Staff actions show here as they happen.'}
              </Empty>
            }
            cols={[
              { l: 'When', f: (r) => <span className="nowrap" title={new Date(r.at).toLocaleString('en-US')}>{rel(r.at)}</span>, s: (r) => r.at, dt: true },
              {
                l: 'Who',
                f: (r) => (
                  <span className="who-cell">
                    <Avatar name={r.who} cls="sm" />
                    <b>{r.who}</b>
                  </span>
                ),
                s: (r) => r.who
              },
              { l: 'Action', f: (r) => r.what, s: (r) => r.what }
            ]}
          />
        )}
      </section>
    </>
  );
}

/** An /hq path with no page. */
export function HqNotFound() {
  return (
    <p className="muted">
      That page doesn’t exist.{' '}
      <Link to="/hq/accounts" cls="a-link">
        Go to Accounts
      </Link>
    </p>
  );
}

/* ---------- access requests ---------- */

type ReqStatus = 'new' | 'review' | 'info' | 'approved' | 'declined';
interface AccessReq {
  id: string;
  business: string;
  name: string;
  email: string;
  phone: string;
  type: 'operator' | 'reseller' | 'both';
  location: string;
  website: string;
  volume: string;
  current: string;
  sells: string;
  status: ReqStatus;
  checks: { website: boolean; email: boolean; phone: boolean; business: boolean };
  note: string;
  accountId: string;
  createdAt: string;
  updatedAt: string;
}
interface PlanInfo {
  id: string;
  name: string;
}

const REQ_STATUS: Record<ReqStatus, [string, string]> = { new: ['New', 'info'], review: ['In review', 'warn'], info: ['Needs info', 'mute'], approved: ['Approved', 'ok'], declined: ['Declined', 'danger'] };
const OPEN: ReqStatus[] = ['new', 'review', 'info'];
const KIND: Record<string, string> = { operator: 'Operator', reseller: 'Reseller', both: 'Operator + reseller' };
const checksOk = (r: AccessReq) => Object.values(r.checks).filter(Boolean).length;
const freeAddress = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
const usePlans = () => useLoad((s) => get<{ plans: PlanInfo[] }>('/hq/plans', s).then((r) => r.plans), []);

/** Makana staff: businesses that asked to join, and approving them. */
export function HqRequests() {
  const toast = useToast();
  const [qp, setQp] = useQuery();
  const list = useLoad((s) => get<AccessReq[]>('/hq/requests', s), []);
  const plans = usePlans();
  const [prov, setProv] = useState<Provisioning | null>(null);
  const tab = (['approved', 'all'].includes(qp.get('tab') ?? '') ? qp.get('tab') : 'open') as 'open' | 'approved' | 'all';
  const all = list.data ?? [];
  const rows = all.filter((r) => tab === 'all' || (tab === 'open' ? OPEN.includes(r.status) : r.status === 'approved'));
  const openId = qp.get('open');
  const cur = openId ? all.find((r) => r.id === openId) : undefined;
  const replace = (r: AccessReq) => list.set((d) => d.map((x) => (x.id === r.id ? r : x)));
  // Closing the drawer changes the address, which also refreshes the sidebar count.
  const close = () => setQp({ open: null });
  return (
    <>
      <Crumbs items={[[null, 'Access requests']]} />
      <PageHead title="Access requests" sub="Businesses that asked to join. Approving one creates their workspace, free website address and emails the owner how to sign in.">
        <Btn icon="link" onClick={() => copyText(`${location.origin}/request-access`, toast, 'Request form link copied')}>
          Share request form
        </Btn>
        <Btn icon="plus" kind="primary" onClick={() => setQp({ new: '1' })}>
          Create account manually
        </Btn>
      </PageHead>
      <section className="card">
        <Tabs
            style={{ padding: '0 8px', margin: 0 }}
            value={tab}
            onChange={(v) => setQp({ tab: v === 'open' ? null : v })}
            options={[
              ['open', 'Open', all.filter((r) => OPEN.includes(r.status)).length],
              ['approved', 'Approved'],
              ['all', 'All']
            ]}
          />
        {list.error && (
          <div className="card-b">
            <ErrorBox error={list.error} retry={list.reload} />
          </div>
        )}
        {!list.data && !list.error ? (
          <Loading />
        ) : (
          <Table<AccessReq>
            id="hq-requests"
            rows={rows}
            onRow={(r) => setQp({ open: r.id })}
            empty={
              <Empty icon="inbox" title={tab === 'open' ? 'No requests waiting' : 'No requests here'}>
                New requests from the request form show up here.
              </Empty>
            }
            cols={[
              { l: 'Business', f: (r) => <Two a={r.business} b={`${r.location || '—'} · ${r.website || '—'}`} />, s: (r) => r.business },
              { l: 'Contact', f: (r) => <Two bold={false} a={r.name} b={r.email} />, s: (r) => r.name },
              { l: 'Type', f: (r) => KIND[r.type], s: (r) => KIND[r.type] },
              { l: 'Volume', f: (r) => r.volume || '—', s: (r) => r.volume },
              { l: 'Checks', f: (r) => <span className="num">{checksOk(r)}/4</span>, s: checksOk, d: true },
              { l: 'Status', f: (r) => <Pill tone={REQ_STATUS[r.status][1]}>{REQ_STATUS[r.status][0]}</Pill>, s: (r) => Object.keys(REQ_STATUS).indexOf(r.status) },
              { l: 'Received', r: true, dt: true, f: (r) => rel(r.createdAt), s: (r) => r.createdAt }
            ]}
          />
        )}
      </section>
      {cur && !prov && (
        <RequestDrawer
          key={cur.id}
          r={cur}
          plans={plans.data ?? []}
          onClose={close}
          onChange={replace}
          onDone={() => (list.reload(), close())}
          onApprove={(p) => {
            setProv(p);
            p.run.then(() => (list.reload(), close()), () => {});
          }}
        />
      )}
      {qp.get('new') === '1' && !prov && (
        <NewAccountDrawer
          onClose={() => setQp({ new: null })}
          onCreate={(p) => {
            setProv(p);
            p.run.then(() => setQp({ new: null }), () => {});
          }}
        />
      )}
      {prov && <ProvisionModal p={prov} onClose={() => setProv(null)} />}
    </>
  );
}

function RequestDrawer({ r, plans, onClose, onChange, onDone, onApprove }: { r: AccessReq; plans: PlanInfo[]; onClose: () => void; onChange: (r: AccessReq) => void; onDone: () => void; onApprove: (p: Provisioning) => void }) {
  const { go } = useRoute();
  const run = useAction();
  const [plan, setPlan] = useState(r.volume.startsWith('1,000') ? 'pro' : 'growth');
  const [sub, setSub] = useState(() => slugify(r.business).slice(0, 30).replace(/-+$/, ''));
  const [note, setNote] = useState(r.note);
  const [mode, setMode] = useState<'view' | 'decline' | 'ask'>('view');
  const patch = (b: Partial<AccessReq>) => api<AccessReq>('PATCH', `/hq/requests/${r.id}`, b).then((x) => (onChange(x), x));
  // Opening a new request is what puts it "In review".
  useEffect(() => {
    if (r.status === 'new') patch({ status: 'review' }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);
  const saveNote = async () => {
    if (note !== r.note) await run(() => patch({ note }));
  };
  const planList = plans.length ? plans : [{ id: plan, name: plan }];
  const planOk = planList.some((p) => p.id === plan) ? plan : (planList.find((p) => p.id === 'growth') ?? planList[0]).id;
  const checks: [keyof AccessReq['checks'], string, string][] = [
    ['website', 'Website loads and mentions tours', `Fetched ${r.website}`],
    ['email', 'Email domain matches website', r.email.split('@')[1] ?? ''],
    ['phone', 'Phone number is valid', r.phone],
    ['business', 'Business found in state registry', 'Hawaii DCCA business search']
  ];
  if (mode === 'decline') return <DeclineModal r={r} onClose={() => setMode('view')} onDone={onDone} />;
  if (mode === 'ask') return <AskModal r={r} onClose={() => setMode('view')} onDone={onDone} />;
  const approved = r.status === 'approved';
  return (
    <Drawer
      title={r.business}
      onClose={onClose}
      foot={
        approved ? (
          <Btn kind="primary" icon="building" onClick={() => go(`/a/${r.accountId}`)} disabled={!r.accountId}>
            Open account
          </Btn>
        ) : (
          <>
            {r.status !== 'declined' && (
              <Btn kind="ghost danger" onClick={async () => (await saveNote(), setMode('decline'))}>
                Decline
              </Btn>
            )}
            <Btn onClick={async () => (await saveNote(), setMode('ask'))}>Ask for info</Btn>
            <Btn
              kind="primary"
              icon="check"
              disabled={sub.replace(/-/g, '').length < 2}
              onClick={async () => {
                await saveNote();
                onApprove({
                  title: `Creating ${r.business}`,
                  name: r.business,
                  run: api<{ account: { id: string }; steps: ProvisionStep[] }>('POST', `/hq/requests/${r.id}/approve`, { plan: planOk, siteHandle: sub }).then((x) => ({ accountId: x.account.id, steps: x.steps }))
                });
              }}
            >
              Approve and create account
            </Btn>
          </>
        )
      }
    >
      <div className="row tight">
        <Pill tone={REQ_STATUS[r.status][1]}>{REQ_STATUS[r.status][0]}</Pill>
        <span className="muted" style={{ fontSize: 13 }}>
          Received {rel(r.createdAt)} through the request form
        </span>
      </div>
      <Dl
        items={[
          ['Contact', `${r.name} · ${r.email}`],
          ['Phone', <span className="nowrap">{r.phone || '—'}</span>],
          ['Type', KIND[r.type]],
          ['Location', r.location || '—'],
          ['Sells', r.sells || '—'],
          ['Volume', r.volume || '—'],
          ['Uses today', r.current || '—'],
          ['Website', r.website || '—']
        ]}
      />
      <div>
        <h3 style={{ marginBottom: 6 }}>Automatic checks</h3>
        {checks.map(([k, label, detail]) => {
          const ok = r.checks[k];
          return (
            <div className="check" key={k}>
              <Icon n={ok ? 'okc' : 'alert'} cls={ok ? 'up' : ''} />
              <span>
                <b style={{ fontWeight: 600 }}>{label}</b>
                <span className="muted" style={{ display: 'block', fontSize: 12.5 }}>
                  {ok ? (
                    detail
                  ) : (
                    <>
                      Couldn’t confirm · review by hand
                      {!approved && (
                        <>
                          {' · '}
                          <button type="button" className="a-link" onClick={() => run(() => patch({ checks: { ...r.checks, [k]: true } }), 'Marked as checked')}>
                            Mark as checked
                          </button>
                        </>
                      )}
                    </>
                  )}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="fgrid">
        {!approved && (
          <>
            <Field label="Plan">
              <Sel value={planOk} options={planList.map((p) => [p.id, p.name] as [string, string])} onChange={setPlan} />
            </Field>
            <Field label="Free address">
              <div className="affix">
                <input className="in" value={sub} onChange={(e) => setSub(freeAddress(e.target.value))} aria-label="Free address" />
                <span className="after">.makana.marketing</span>
              </div>
            </Field>
          </>
        )}
        <Field label="Internal note" cls="full">
          <textarea className="ta" style={{ minHeight: 70 }} placeholder="Only Makana staff see this" value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} />
        </Field>
      </div>
    </Drawer>
  );
}

function DeclineModal({ r, onClose, onDone }: { r: AccessReq; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [reason, setReason] = useState('');
  const [email, setEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Decline ${r.business}?`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await run(() => api('POST', `/hq/requests/${r.id}/decline`, { reason: reason.trim(), email }), email ? `${r.business} declined · polite email sent` : `${r.business} declined`);
              setBusy(false);
              if (ok) onDone();
            }}
          >
            Decline request
          </Btn>
        </>
      }
    >
      <div className="stack">
        <Field label="Reason" hint={email ? `Added to the email to ${firstName(r.name)} and kept in the internal note.` : 'Kept in the internal note.'}>
          <input className="in" value={reason} maxLength={300} placeholder="Optional" onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <Check label={`Email ${r.email} that we can’t open an account`} on={email} onChange={setEmail} />
      </div>
    </Modal>
  );
}

function AskModal({ r, onClose, onDone }: { r: AccessReq; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [msg, setMsg] = useState(`Aloha ${firstName(r.name)},\n\nThanks for your request for ${r.business}. Before we set up your account, could you tell us `);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Ask ${r.name} for more information`}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            icon="send"
            busy={busy}
            disabled={!msg.trim()}
            onClick={async () => {
              setBusy(true);
              const ok = await run(() => api('POST', `/hq/requests/${r.id}/ask`, { message: msg.trim() }), `Asked ${r.name} for more information`);
              setBusy(false);
              if (ok) onDone();
            }}
          >
            Send email
          </Btn>
        </>
      }
    >
      <Field label={`Email to ${r.email}`} hint="We add a line asking them to reply to this email. The request moves to Needs info.">
        <textarea className="ta" style={{ minHeight: 160 }} value={msg} onChange={(e) => setMsg(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}

/* ---------- creating an account (manually or from a request) ---------- */

interface ProvisionStep {
  key: string;
  title: string;
  detail: string;
  state: 'done' | 'failed' | 'skipped' | 'planned';
}
/** A provisioning run in progress: the dialog shows it until the server says what each step did. */
interface Provisioning {
  title: string;
  name: string;
  run: Promise<{ accountId: string; steps: ProvisionStep[] }>;
}

function ProvisionModal({ p, onClose }: { p: Provisioning; onClose: () => void }) {
  const { go } = useRoute();
  const toast = useToast();
  const [res, setRes] = useState<{ accountId: string; steps: ProvisionStep[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    p.run.then(
      (x) => {
        if (!alive) return;
        setRes(x);
        toast(`${p.name} is ready${x.steps.some((s) => s.key === 'invite' && s.state === 'done') ? ' · invite sent' : ''}`);
      },
      (e) => alive && setErr((e as Error).message)
    );
    return () => {
      alive = false;
    };
  }, [p, toast]);
  const failed = res?.steps.filter((s) => s.state === 'failed').length ?? 0;
  return (
    <Modal
      title={p.title}
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>{err ? 'Back' : 'Close'}</Btn>
          {res && (
            <Btn kind="primary" icon="building" onClick={() => go(`/a/${res.accountId}`)}>
              Open account
            </Btn>
          )}
        </>
      }
    >
      {err ? (
        <Callout tone="danger" icon="alert">
          {err} Nothing was created.
        </Callout>
      ) : res ? (
        <div className="steps">
          {res.steps.map((s, i) => (
            <div key={s.key} className={`step ${s.state === 'done' ? 'done' : s.state === 'failed' ? 'fail' : ''}`}>
              <span className="b">{s.state === 'done' ? <Icon n="check" cls="sm" /> : s.state === 'failed' ? <Icon n="x" cls="sm" /> : i + 1}</span>
              <span className="x">
                <b>
                  {s.title} {s.state === 'planned' && <span className="tag">Planned</span>}
                  {s.state === 'skipped' && <span className="tag">Skipped</span>}
                </b>
                <span>{s.detail}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <Steps
          at={0}
          steps={[
            ['Create workspace', 'Account record, default roles, owner seat'],
            ['Create Stripe connected account', 'Express account · the owner finishes onboarding'],
            ['Create website', 'Free .makana.marketing address'],
            ['Load starter content', 'Email & SMS messages, Hawaii GET tax rate'],
            ['Email the owner how to sign in', '']
          ]}
        />
      )}
      {failed > 0 && (
        <Callout tone="warn" icon="alert">
          The account works. Finish the {failed === 1 ? 'step' : 'steps'} marked with a cross from inside it.
        </Callout>
      )}
      {!res && !err && (
        <p className="muted" style={{ fontSize: 12.5 }}>
          Runs on the server, so closing this doesn’t stop it.
        </p>
      )}
    </Modal>
  );
}

/** "Create account manually": the same workspace an approved request gets, for businesses staff talked to directly. */
function NewAccountDrawer({ onClose, onCreate }: { onClose: () => void; onCreate: (p: Provisioning) => void }) {
  const plans = usePlans();
  const [d, setD] = useState({ name: '', ownerName: '', ownerEmail: '', kind: 'operator', plan: 'growth', timezone: 'Pacific/Honolulu', invite: true, waiveFirstMonth: false });
  const planList = plans.data?.length ? plans.data : [{ id: 'growth', name: 'Growth' }];
  const ok = d.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.ownerEmail.trim());
  return (
    <Drawer
      title="Create account manually"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            disabled={!ok}
            onClick={() =>
              onCreate({
                title: `Creating ${d.name.trim()}`,
                name: d.name.trim(),
                run: api<{ id: string; steps: ProvisionStep[] }>('POST', '/hq/accounts', { ...d, name: d.name.trim(), ownerEmail: d.ownerEmail.trim(), ownerName: d.ownerName.trim(), site: true }).then((a) => ({ accountId: a.id, steps: a.steps }))
              })
            }
          >
            Create account
          </Btn>
        </>
      }
    >
      <p className="muted">For businesses you’ve talked to directly. Creates the same workspace as an approved request.</p>
      <div className="fgrid">
        <Field label="Business name" cls="full">
          <input className="in" value={d.name} placeholder="Hanalei Bay Paddle Co." autoFocus onChange={(e) => setD({ ...d, name: e.target.value })} />
        </Field>
        <Field label="Owner name">
          <input className="in" value={d.ownerName} onChange={(e) => setD({ ...d, ownerName: e.target.value })} />
        </Field>
        <Field label="Owner email">
          <input className="in" type="email" value={d.ownerEmail} onChange={(e) => setD({ ...d, ownerEmail: e.target.value })} />
        </Field>
        <Field label="Type">
          <Sel value={d.kind} options={Object.entries(KIND) as [string, string][]} onChange={(kind) => setD({ ...d, kind })} />
        </Field>
        <Field label="Plan">
          <Sel value={planList.some((p) => p.id === d.plan) ? d.plan : planList[0].id} options={planList.map((p) => [p.id, p.name] as [string, string])} onChange={(plan) => setD({ ...d, plan })} />
        </Field>
        <Field label="Time zone" cls="full">
          <Sel value={d.timezone} options={['Pacific/Honolulu', 'America/Los_Angeles']} onChange={(timezone) => setD({ ...d, timezone })} />
        </Field>
      </div>
      <ToggleRow title="Send the owner an invite now" sub="Otherwise you can send it later from Accounts" on={d.invite} onChange={(invite) => setD({ ...d, invite })} />
      <ToggleRow title="Waive the first month" sub="Applies a 100% coupon to the first paid month, after the 30-day trial" on={d.waiveFirstMonth} onChange={(waiveFirstMonth) => setD({ ...d, waiveFirstMonth })} />
    </Drawer>
  );
}
