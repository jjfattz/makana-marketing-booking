import { useState } from 'react';
import { Crumbs, useMe } from '../App.tsx';
import { api, get } from '../api.ts';
import { Avatar, Btn, Card, ErrorBox, Field, Loading, Modal, PageHead, Pill, ago, slugify, useAction, useLoad, useRoute } from '../ui.tsx';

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
  const list = useLoad((s) => get<Acct[]>('/hq/accounts', s), []);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  if (!me.user.staff) return <p className="muted">Only Makana staff can open HQ.</p>;
  const rows = (list.data ?? []).filter((a) => !q || `${a.name} ${a.handle} ${a.contactEmail}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Crumbs items={[[null, 'Accounts']]} />
      <PageHead title="Accounts" sub="Every business on Makana. Opening one gives you support access, which is shown to you with a banner.">
        <Btn kind="primary" icon="plus" onClick={() => setCreating(true)}>New account</Btn>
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
      {creating && <NewAccount onClose={() => setCreating(false)} onDone={(id) => go(`/a/${id}`)} />}
    </>
  );
}

function NewAccount({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const run = useAction();
  const [d, setD] = useState({ name: '', handle: '', kind: 'operator', ownerEmail: '', ownerName: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="New account"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            kind="primary"
            busy={busy}
            disabled={!d.name || !d.ownerEmail}
            onClick={async () => {
              setBusy(true);
              const a = await run(() => api<{ id: string }>('POST', '/hq/accounts', d), 'Account created and owner invited');
              setBusy(false);
              if (a) onDone(a.id);
            }}
          >
            Create account
          </Btn>
        </>
      }
    >
      <div className="stack">
        <div className="grid g2">
          <Field label="Business name">
            <input className="in" value={d.name} autoFocus onChange={(e) => setD({ ...d, name: e.target.value, handle: slugify(e.target.value).slice(0, 40) })} />
          </Field>
          <Field label="Handle">
            <input className="in" value={d.handle} onChange={(e) => setD({ ...d, handle: slugify(e.target.value).slice(0, 40) })} />
          </Field>
        </div>
        <Field label="Type">
          <select className="sel" value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value })}>
            <option value="operator">Tour operator</option>
            <option value="reseller">Reseller</option>
          </select>
        </Field>
        <div className="grid g2">
          <Field label="Owner email">
            <input className="in" type="email" value={d.ownerEmail} onChange={(e) => setD({ ...d, ownerEmail: e.target.value })} />
          </Field>
          <Field label="Owner name">
            <input className="in" value={d.ownerName} onChange={(e) => setD({ ...d, ownerName: e.target.value })} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
