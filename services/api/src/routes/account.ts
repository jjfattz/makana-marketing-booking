/** The signed-in user, accounts and team members. */
import { Hono } from 'hono';
import { Account, MemberInput, newId, patchOf, nowIso, permissionsFor, z, type Member, type User } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P, body, badRequest, conflict, forbidden, need, notFound, withAccount, type Env } from '../lib.ts';

/** Finds or creates the user record for an email address. */
export async function userForEmail(p: Platform, email: string, name = ''): Promise<User> {
  const e = email.trim().toLowerCase();
  const idx = await p.db.get<{ uid: string }>(P.userEmail(e));
  if (idx) {
    const u = await p.db.get<User>(P.user(idx.uid));
    if (u) return u;
  }
  const user: User = { id: newId(20), email: e, name, staff: false, accountIds: [], createdAt: nowIso() };
  await p.db.set(P.user(user.id), user);
  await p.db.set(P.userEmail(e), { uid: user.id });
  return user;
}

export async function addMember(p: Platform, accountId: string, email: string, name: string, role: Member['role']): Promise<Member> {
  const user = await userForEmail(p, email, name);
  const existing = await p.db.get<Member>(P.member(accountId, user.id));
  if (existing) throw conflict(`${user.email} is already on this team`);
  const member: Member = { uid: user.id, email: user.email, name: name || user.name, role, status: 'invited', createdAt: nowIso() };
  await p.db.set(P.member(accountId, user.id), member);
  await p.db.update(P.user(user.id), { accountIds: [...new Set([...user.accountIds, accountId])] });
  return member;
}

const AccountPatch = patchOf(Account.pick({ name: true, kind: true, timezone: true, currency: true, locale: true, contactEmail: true, phone: true }));
export function accountRoutes(p: Platform) {
  const r = new Hono<Env>();

  r.get('/me', async (c) => {
    const user = c.get('user');
    const accounts = (await p.db.getMany<Account>(user.accountIds.map(P.account))).filter(Boolean) as Account[];
    const roles = await p.db.getMany<Member>(accounts.map((a) => P.member(a.id, user.id)));
    return c.json({
      user: { id: user.id, email: user.email, name: user.name, phone: user.phone ?? '', staff: user.staff, createdAt: user.createdAt, lastSignInAt: user.lastSignInAt ?? null },
      accounts: accounts.map((a, i) => ({ id: a.id, name: a.name, handle: a.handle, kind: a.kind, role: roles[i]?.role ?? 'admin' }))
    });
  });

  r.patch('/me', async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().max(120), phone: z.string().trim().max(40).optional() }));
    const user = c.get('user');
    await p.db.update(P.user(user.id), { name: b.name, ...(b.phone !== undefined ? { phone: b.phone } : {}) });
    for (const a of user.accountIds) {
      const m = await p.db.get<Member>(P.member(a, user.id));
      if (m) await p.db.update(P.member(a, user.id), { name: b.name });
    }
    return c.json({ ok: true });
  });

  const a = new Hono<Env>();
  a.use('*', withAccount(p));

  a.get('/', (c) => c.json({ account: c.get('account'), role: c.get('role'), permissions: permissionsFor(c.get('role')) }));
  a.patch('/', need('account', 'full'), async (c) => {
    const b = await body(c, AccountPatch);
    const next = { ...c.get('account'), ...b, updatedAt: nowIso() };
    await p.db.set(P.account(next.id), next);
    return c.json(next);
  });

  a.get('/members', need('team'), async (c) => c.json(await p.db.list<Member>(P.members(c.get('account').id))));
  a.post('/members', need('team', 'full'), async (c) => {
    const b = await body(c, MemberInput);
    if (b.role === 'owner' && c.get('role') !== 'owner') throw forbidden('Only the owner can add another owner');
    const m = await addMember(p, c.get('account').id, b.email, b.name ?? '', b.role);
    await p.mailer.send({
      to: m.email,
      subject: `You're invited to ${c.get('account').name} on Makana`,
      text: `${c.get('user').name || c.get('user').email} added you to ${c.get('account').name} on Makana.\n\nSign in with this email address at ${p.config.dashboardUrl}. We'll email you a code; there's no password to set.`,
      category: 'team-invite'
    });
    return c.json(m, 201);
  });
  a.patch('/members/:uid', need('team', 'full'), async (c) => {
    const b = await body(c, MemberInput.pick({ role: true }));
    const aid = c.get('account').id;
    const m = await p.db.get<Member>(P.member(aid, c.req.param('uid')));
    if (!m) throw notFound('Member not found');
    if ((m.role === 'owner' || b.role === 'owner') && c.get('role') !== 'owner') throw forbidden('Only the owner can change owners');
    if (m.role === 'owner' && b.role !== 'owner') {
      const owners = (await p.db.list<Member>(P.members(aid))).filter((x) => x.role === 'owner');
      if (owners.length < 2) throw badRequest('An account needs at least one owner');
    }
    await p.db.update(P.member(aid, m.uid), { role: b.role });
    return c.json({ ...m, role: b.role });
  });
  a.delete('/members/:uid', need('team', 'full'), async (c) => {
    const aid = c.get('account').id;
    const m = await p.db.get<Member>(P.member(aid, c.req.param('uid')));
    if (!m) throw notFound('Member not found');
    if (m.role === 'owner') throw badRequest('Make someone else the owner before removing this person');
    await p.db.delete(P.member(aid, m.uid));
    const u = await p.db.get<User>(P.user(m.uid));
    if (u) await p.db.update(P.user(u.id), { accountIds: u.accountIds.filter((x) => x !== aid) });
    return c.json({ ok: true });
  });

  r.route('/accounts/:a', a);
  return r;
}
