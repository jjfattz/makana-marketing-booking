import { useEffect, useState } from 'react';
import { Crumbs, useMe } from '../App.tsx';
import { api, get } from '../api.ts';
import { Check, Dl, Sel, Steps, Table, ToggleRow, Two, copyText, firstName, rel, useQuery } from '../kit.tsx';
import { Avatar, Btn, Callout, Card, Drawer, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHead, Pill, Tabs, ago, slugify, useAction, useLoad, useRoute, useToast } from '../ui.tsx';

interface Acct {
  id: string;
  name: string;
  handle: string;
  kind: string;
  status: string;
  plan: string;
  contactEmail: string;
  createdAt: string;
}

/** Makana staff: every account, and creating new ones. */
export function Hq() {
  const { me } = useMe();
  const { go } = useRoute();
  const [qp, setQp] = useQuery();
  const list = useLoad((s) => get<Acct[]>('/hq/accounts', s), []);
  const [prov, setProv] = useState<Provisioning | null>(null);
  const [q, setQ] = useState('');
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  const rows = (list.data ?? []).filter((a) => !q || `${a.name} ${a.handle} ${a.contactEmail}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Crumbs items={[[null, 'Accounts']]} />
      <PageHead title="Accounts" sub="Every business on Makana. Opening one gives you support access, which is shown to you with a banner.">
        <Btn kind="primary" icon="plus" onClick={() => setQp({ new: '1' })}>New account</Btn>
      </PageHead>
      {list.error && <ErrorBox error={list.error} retry={list.reload} />}
      {!list.data && !list.error && <Loading />}
      {list.data && (
        <Card flush>
          <div style={{ padding: '0 16px 10px' }}>
            <input className="in" placeholder="Search accounts" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} aria-label="Search accounts" />
          </div>
          <div className="tw">
            <table className="tbl stk">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Plan</th>
                  <th className="r">Created</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="link" onClick={() => go(`/a/${a.id}`)}>
                    <td className="lead">
                      <div className="who-cell">
                        <Avatar name={a.name} />
                        <span>
                          <b>{a.name}</b>
                          <span>{a.contactEmail}</span>
                        </span>
                      </div>
                    </td>
                    <td data-l="Type">{a.kind === 'reseller' ? 'Reseller' : 'Operator'}</td>
                    <td data-l="Status">{a.status === 'active' ? <Pill tone="ok">Active</Pill> : <Pill tone="warn">{a.status}</Pill>}</td>
                    <td data-l="Plan" style={{ textTransform: 'capitalize' }}>{a.plan}</td>
                    <td data-l="Created" className="r muted">{ago(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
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
