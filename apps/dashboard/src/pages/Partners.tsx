/** Partners & resale: suppliers whose tours you resell, resellers who sell yours. Port of the mockup's network page. */
import { useEffect, useState } from 'react';
import type { Partner, Tour } from '@makana/core';
import { Crumbs } from '../App.tsx';
import { api, get } from '../api.ts';
import { Btn, Callout, Card, ErrorBox, Field, Loading, Modal, PageHead, Pill, useLoad, useRoute } from '../ui.tsx';
import { useAcct } from '../shared.tsx';
import { Check, Dl, Kpi, Table, ToggleRow, num, signedPct, usd, usd2, useBusy, useQuery } from '../kit.tsx';

type Row = Partner & { sales30: number; prev30: number; orders30: number; owed: number; tourNames?: string[] };
/** When a reseller is next paid: weekly terms on Mondays, monthly on the 1st; net terms roll daily. */
const nextPayout = (terms: string, today: Date) => {
  if (terms === 'Weekly') return 'Monday';
  if (terms === 'Monthly') return new Date(today.getFullYear(), today.getMonth() + 1, 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return null;
};
const delta = (now: number, before: number) => (before > 0 ? signedPct((now - before) / before) : undefined);
const STATUS: Record<Partner['status'], [string, string]> = { active: ['Live', 'ok'], pending: ['Pending approval', 'warn'], requested: ['Request sent', 'warn'], paused: ['Paused', 'mute'] };

export function Partners() {
  const { a, can } = useAcct();
  const [qp, setQp] = useQuery();
  const d = useLoad((s) => get<Row[]>(a('/partners'), s), []);
  const tours = useLoad((s) => get<Tour[]>(a('/tours'), s), []);
  const [dlg, setDlg] = useState<null | 'invite' | 'supplier' | Row>(null);
  // Links like ?invite=reseller (from a tour's Resale tab) open the invite form.
  useEffect(() => {
    if (qp.get('invite')) {
      setDlg('invite');
      setQp({ invite: null });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = can('catalog', 'full');
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const rows = d.data ?? [];
  const sup = rows.filter((x) => x.kind === 'supplier');
  const res = rows.filter((x) => x.kind === 'reseller');
  const resold = sup.reduce((s, x) => s + x.sales30, 0);
  const resoldPrev = sup.reduce((s, x) => s + x.prev30, 0);
  const earned = sup.reduce((s, x) => s + Math.round((x.sales30 * x.commission) / 100), 0);
  const byRes = res.reduce((s, x) => s + x.sales30, 0);
  const byResPrev = res.reduce((s, x) => s + x.prev30, 0);
  const owed = res.reduce((s, x) => s + x.owed, 0);
  const due = res.filter((x) => x.owed > 0);
  const next = due.map((x) => nextPayout(x.terms, new Date())).find(Boolean);
  return (
    <>
      <Crumbs items={[[null, 'Partners & resale']]} />
      <PageHead title="Partners & resale" sub="Resell other operators’ tours with live availability, and let resellers sell yours. Commission is worked out on every booking.">
        {edit && (
          <Btn icon="userplus" onClick={() => setDlg('invite')}>
            Invite a reseller
          </Btn>
        )}
        {edit && (
          <Btn icon="search" kind="primary" onClick={() => setDlg('supplier')}>
            Find tours to resell
          </Btn>
        )}
      </PageHead>
      {!d.data ? (
        <Loading />
      ) : (
        <>
          <div className="kpis" style={{ marginBottom: 16 }}>
            <Kpi l="Resold revenue, 30 d" v={usd(resold)} d={delta(resold, resoldPrev)} up={resold >= resoldPrev} />
            <Kpi l="Commission earned" v={usd(earned)} />
            <Kpi l="Sold by your resellers" v={usd(byRes)} d={delta(byRes, byResPrev)} up={byRes >= byResPrev} />
            <Kpi l="Commission you owe" v={usd2(owed)} d={!owed ? 'All paid' : next ? `Next settlement ${next}` : `${due.length} resellers unpaid`} up={!owed} />
          </div>
          <div className="stack">
            <section className="card">
              <div className="card-h">
                <h2>Tours you resell</h2>
                <span className="muted" style={{ fontSize: 13 }}>
                  You are the reseller
                </span>
              </div>
              <div className="card-b flush">
                <Table<Row>
                  id="suppliers"
                  rows={sup}
                  onRow={(r) => setDlg(r)}
                  empty={<p className="muted" style={{ padding: 16 }}>You don’t resell anyone’s tours yet.</p>}
                  cols={[
                    { l: 'Supplier', f: (r) => <><b>{r.name}</b><span className="sub">{r.detail}</span></>, s: (r) => r.name },
                    { l: 'Tours', r: true, f: (r) => `${r.selling} of ${r.tours}`, s: (r) => r.selling },
                    { l: 'Your commission', r: true, f: (r) => `${r.commission}%`, s: (r) => r.commission },
                    { l: 'Availability', f: (r) => <Pill tone={STATUS[r.status][1]}>{r.status === 'active' ? 'Live' : STATUS[r.status][0]}</Pill>, s: (r) => r.status },
                    { l: 'Sales, 30 d', r: true, f: (r) => <b>{usd(r.sales30)}</b>, s: (r) => r.sales30 }
                  ]}
                />
              </div>
            </section>
            <section className="card">
              <div className="card-h">
                <h2>Who resells your tours</h2>
                <span className="muted" style={{ fontSize: 13 }}>
                  You are the supplier
                </span>
              </div>
              <div className="card-b flush">
                <Table<Row>
                  id="resellers"
                  rows={res}
                  onRow={(r) => setDlg(r)}
                  empty={<p className="muted" style={{ padding: 16 }}>No resellers yet. Invite a hotel desk or travel agent.</p>}
                  cols={[
                    { l: 'Reseller', f: (r) => <><b>{r.name}</b><span className="sub">{r.detail}</span></>, s: (r) => r.name },
                    { l: 'Tours', r: true, f: (r) => r.tourIds.length || r.tours, s: (r) => r.tourIds.length || r.tours },
                    { l: 'Commission', r: true, f: (r) => `${r.commission}%`, s: (r) => r.commission },
                    {
                      l: 'Settlement',
                      f: (r) =>
                        r.status === 'pending' ? (
                          <span className="row tight">
                            <Pill tone="warn">Pending approval</Pill>
                            {edit && (
                              <Btn size="sm" onClick={() => setDlg(r)}>
                                Review
                              </Btn>
                            )}
                          </span>
                        ) : r.status === 'paused' ? (
                          <Pill tone="mute">Paused</Pill>
                        ) : (
                          r.terms
                        ),
                      s: (r) => (r.status === 'pending' ? 'Pending' : r.terms)
                    },
                    { l: 'Sales, 30 d', r: true, f: (r) => usd(r.sales30), s: (r) => r.sales30 },
                    { l: 'Owed', r: true, f: (r) => <b>{usd2(r.owed)}</b>, s: (r) => r.owed }
                  ]}
                />
              </div>
            </section>
          </div>
        </>
      )}
      {dlg === 'invite' && <InviteModal tours={(tours.data ?? []).filter((t) => t.source === 'own' && t.status === 'active')} onClose={() => setDlg(null)} onDone={d.reload} />}
      {dlg === 'supplier' && <SupplierModal onClose={() => setDlg(null)} onDone={d.reload} />}
      {dlg && typeof dlg === 'object' && <PartnerModal p={dlg} tours={tours.data ?? []} onClose={() => setDlg(null)} onDone={d.reload} />}
    </>
  );
}

function InviteModal({ tours, onClose, onDone }: { tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const [v, setV] = useState({ name: '', email: '', contact: '', detail: 'Hotel concierge', commission: '15', terms: 'Weekly' });
  const [pick, setPick] = useState<Record<string, boolean>>(Object.fromEntries(tours.map((t) => [t.id, t.priceUnit !== 'group'])));
  const { busy, run } = useBusy();
  const ok = v.name.trim() && /.+@.+\..+/.test(v.email);
  const ids = tours.filter((t) => pick[t.id]).map((t) => t.id);
  const go = () =>
    run(async () => {
      await api('POST', a('/partners'), { kind: 'reseller', name: v.name.trim(), email: v.email.trim(), contact: v.contact.trim(), detail: v.detail, commission: Number(v.commission) || 0, terms: v.terms, status: 'pending', tours: ids.length, tourIds: ids });
      onDone();
      onClose();
    }, `Invite sent to ${v.email.trim()} · they’ll appear here once they join`);
  return (
    <Modal
      wide
      title="Invite a reseller"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="send" busy={busy} disabled={!ok} onClick={go}>
            Send invite
          </Btn>
        </>
      }
    >
      <p className="muted">Hotels, activity desks and travel agents can sell your tours with live availability. They join free as a reseller account.</p>
      <div className="fgrid">
        <Field label="Business name">
          <input className="in" value={v.name} placeholder="e.g. Halekai Hotel concierge" onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Contact email">
          <input className="in" type="email" value={v.email} placeholder="name@business.com" onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <Field label="Contact name">
          <input className="in" value={v.contact} placeholder="Optional" onChange={(e) => setV({ ...v, contact: e.target.value })} />
        </Field>
        <Field label="Type">
          <select className="sel" value={v.detail} onChange={(e) => setV({ ...v, detail: e.target.value })}>
            {['Hotel concierge', 'Activity desk', 'Beach kiosk', 'Online agency', 'Hotel (embed)'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Commission">
          <div className="affix">
            <input className="in" value={v.commission} inputMode="numeric" onChange={(e) => setV({ ...v, commission: e.target.value.replace(/[^\d.]/g, '') })} />
            <span className="after">%</span>
          </div>
        </Field>
        <Field label="Settlement" hint="How often you pay them their commission">
          <select className="sel" value={v.terms} onChange={(e) => setV({ ...v, terms: e.target.value })}>
            {['Weekly', 'Net 15', 'Monthly', 'Net 30'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="field">
        <label>Tours they can sell</label>
        <div className="grid g2" style={{ gap: 8 }}>
          {tours.map((t) => (
            <Check key={t.id} label={t.name} on={!!pick[t.id]} onChange={(x) => setPick({ ...pick, [t.id]: x })} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

function SupplierModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { a } = useAcct();
  const [v, setV] = useState({ name: '', email: '', contact: '', detail: 'Oʻahu', commission: '15', tours: '1' });
  const { busy, run } = useBusy();
  const ok = v.name.trim() && /.+@.+\..+/.test(v.email);
  const go = () =>
    run(async () => {
      await api('POST', a('/partners'), { kind: 'supplier', name: v.name.trim(), email: v.email.trim(), contact: v.contact.trim(), detail: v.detail, commission: Number(v.commission) || 0, terms: 'Monthly', status: 'requested', tours: Number(v.tours) || 1, tourIds: [] });
      onDone();
      onClose();
    }, `Request sent to ${v.name.trim()}`);
  return (
    <Modal
      title="Find tours to resell"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" icon="send" busy={busy} disabled={!ok} onClick={go}>
            Send request
          </Btn>
        </>
      }
    >
      <Callout tone="info" icon="search">
        A searchable directory of tours on the Makana network is planned. For now, ask an operator you already work with: we email them a request to share their tours with you.
      </Callout>
      <div className="fgrid">
        <Field label="Operator">
          <input className="in" value={v.name} placeholder="e.g. Kona Reef Co." onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Their email">
          <input className="in" type="email" value={v.email} placeholder="bookings@operator.com" onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <Field label="Island">
          <select className="sel" value={v.detail} onChange={(e) => setV({ ...v, detail: e.target.value })}>
            {['Oʻahu', 'Maui', 'Hawaiʻi Island', 'Kauaʻi', 'Molokaʻi', 'Lānaʻi'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Commission you’re asking for">
          <div className="affix">
            <input className="in" value={v.commission} inputMode="numeric" onChange={(e) => setV({ ...v, commission: e.target.value.replace(/[^\d.]/g, '') })} />
            <span className="after">%</span>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function PartnerModal({ p, tours, onClose, onDone }: { p: Row; tours: Tour[]; onClose: () => void; onDone: () => void }) {
  const { a, base, can } = useAcct();
  const { go } = useRoute();
  const { busy, run } = useBusy();
  const [comm, setComm] = useState(String(p.commission));
  const [terms, setTerms] = useState(p.terms);
  const [on, setOn] = useState(p.status === 'active');
  const edit = can('catalog', 'full');
  const reseller = p.kind === 'reseller';
  const names = reseller ? tours.filter((t) => p.tourIds.includes(t.id)).map((t) => t.name) : (p.tourNames ?? []);
  const patch = (b: Partial<Partner>, ok: string) =>
    run(async () => {
      await api('PATCH', a(`/partners/${p.id}`), b);
      onDone();
      onClose();
    }, ok);
  const settle = () =>
    run(async () => {
      await api('POST', a(`/partners/${p.id}/settle`));
      onDone();
      onClose();
    }, `Payout of ${usd2(p.owed)} recorded for ${p.name}`);
  const pending = p.status === 'pending' || p.status === 'requested';
  return (
    <Modal
      title={pending && reseller ? `Review ${p.name}` : p.name}
      onClose={onClose}
      foot={
        edit ? (
          pending && reseller ? (
            <>
              <Btn kind="ghost danger" onClick={() => patch({ status: 'paused' }, 'Request declined · they can’t sell your tours')}>
                Decline
              </Btn>
              <span className="spacer" />
              <Btn busy={busy} onClick={() => patch({ commission: Number(comm) || 0, terms }, `Counter-offer saved: ${comm}%, ${terms}`)}>
                Counter-offer
              </Btn>
              <Btn kind="primary" busy={busy} onClick={() => patch({ status: 'active', commission: Number(comm) || 0, terms }, 'Approved · they can start selling now')}>
                Approve
              </Btn>
            </>
          ) : (
            <>
              {reseller && p.owed > 0 && can('payments', 'full') && (
                <Btn busy={busy} onClick={settle}>
                  Record payout of {usd2(p.owed)}
                </Btn>
              )}
              <span className="spacer" />
              <Btn onClick={onClose}>Cancel</Btn>
              <Btn kind="primary" busy={busy} onClick={() => patch({ commission: Number(comm) || 0, terms, status: on ? 'active' : 'paused' }, 'Partner saved')}>
                Save
              </Btn>
            </>
          )
        ) : (
          <Btn onClick={onClose}>Close</Btn>
        )
      }
    >
      <Dl
        items={[
          ['Business', `${p.name}${p.detail ? ` · ${p.detail}` : ''}`],
          ['Contact', [p.contact, p.email].filter(Boolean).join(' · ') || '—'],
          [reseller ? 'Can sell' : 'Their tours you sell', names.length ? names.join(', ') : '—'],
          ['Sales, 30 d', `${usd(p.sales30)}${reseller ? ` · ${num(p.orders30)} orders` : ''}`],
          ...(reseller ? ([['Commission owed', usd2(p.owed)]] as [string, string][]) : [])
        ]}
      />
      {edit && (
        <div className="fgrid">
          <Field label={reseller ? 'Commission' : 'Your commission'}>
            <div className="affix">
              <input className="in" value={comm} inputMode="numeric" onChange={(e) => setComm(e.target.value.replace(/[^\d.]/g, ''))} />
              <span className="after">%</span>
            </div>
          </Field>
          {reseller && (
            <Field label="Settlement">
              <select className="sel" value={terms} onChange={(e) => setTerms(e.target.value)}>
                {[...new Set(['Weekly', 'Net 15', 'Monthly', 'Net 30', terms])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}
      {edit && !pending && <ToggleRow title={reseller ? 'Can sell your tours' : 'Selling their tours'} sub="Off pauses the partnership without losing history" on={on} onChange={setOn} />}
      {!reseller && names.length > 0 && (
        <Card title="Tours">
          {tours
            .filter((t) => t.source === 'resale' && t.resale.supplier === p.name)
            .map((t) => (
              <div className="item-row" key={t.id}>
                <span className="grow">{t.name}</span>
                <Btn size="sm" onClick={() => go(`${base}/tours/${t.id}?tab=resale`)}>
                  Open
                </Btn>
              </div>
            ))}
        </Card>
      )}
    </Modal>
  );
}
