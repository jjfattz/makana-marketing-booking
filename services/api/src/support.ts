/**
 * Makana support: tickets and support sessions.
 *
 * Tickets (`hqTickets/S-<n>`) are opened by a business (Help & support, closing the account) or by staff in HQ, and
 * answered from HQ's Support page. Staff replies are emailed to `ticket.email`; answers by email don't come back into
 * the ticket yet (they reach Makana's sending inbox), so the HQ page labels that Planned.
 *
 * A support session is a staff member viewing an account they aren't a member of. There is one per staff member
 * (`hqSupportSessions/{uid}`). `touchSession` runs in `withAccount` on each such request: it starts a session when
 * there's none for that account (so typing an account's URL is logged as much as HQ's button) and moves
 * `lastSeenAt` on, at most once a minute. A session ends when the staff member presses Exit, opens another account,
 * or makes no request to it for `IDLE_MS`; each end is logged in HQ's audit log with how long it lasted, and the start
 * is logged in the business's own audit log. Support mode has Admin access today: read-only by default is planned.
 */
import { ROLE_LABELS, newId, nowIso, type Account, type AuditEntry, type Member, type Role, type SupportSession, type SupportTicket, type User } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P } from './lib.ts';

/** A session with no request for this long has ended. */
export const IDLE_MS = 30 * 60_000;
/** `lastSeenAt` is written at most this often per staff member and account. */
const TOUCH_MS = 60_000;

export const staffName = (u: Pick<User, 'name' | 'email'>) => u.name || u.email;

/* ---------- tickets ---------- */

/** The next ticket number, taken in a transaction so two tickets never share one. Numbers start at 2300. */
async function nextTicketNumber(p: Platform): Promise<number> {
  return (await p.db.transaction(async (tx) => {
    const cur = await tx.get<{ next: number }>(P.hqCounter('tickets'));
    const n = cur?.next ?? 2300;
    tx.set(P.hqCounter('tickets'), { next: n + 1 });
    return n;
  })) as number;
}

/** The account owner's email, or the account's contact email. */
export async function ownerEmail(p: Platform, a: Pick<Account, 'id' | 'contactEmail'>) {
  const owner = (await p.db.list<Member>(P.members(a.id))).find((m) => m.role === 'owner' && m.email);
  return owner?.email ?? a.contactEmail ?? '';
}

/** How a business teammate is named on a ticket: "Leilani Kahale (owner)". */
export const memberLabel = (m: Pick<Member, 'name' | 'email' | 'role'>) => `${m.name || m.email} (${ROLE_LABELS[m.role as Role]?.toLowerCase() ?? m.role})`;

export async function createTicket(
  p: Platform,
  t: { account: Pick<Account, 'id' | 'name'>; subject: string; priority?: SupportTicket['priority']; assignee?: string; email: string; first?: { by: string; text: string; staff: boolean } }
): Promise<SupportTicket> {
  const n = await nextTicketNumber(p);
  const at = nowIso();
  const ticket: SupportTicket = {
    id: `S-${n}`,
    number: n,
    subject: t.subject,
    accountId: t.account.id,
    accountName: t.account.name,
    priority: t.priority ?? 'normal',
    status: 'open',
    assignee: t.assignee ?? '',
    email: t.email,
    messages: t.first?.text ? [{ by: t.first.by, text: t.first.text, at, internal: false, staff: t.first.staff }] : [],
    createdAt: at,
    updatedAt: at
  };
  await p.db.set(P.ticket(ticket.id), ticket);
  return ticket;
}

/* ---------- support sessions ---------- */

/** A line in HQ's staff audit log (`hqAudit`). */
export async function hqAudit(p: Platform, who: string, what: string) {
  const id = `${Date.now().toString(36)}${newId(6)}`;
  await p.db.set(P.hqAudit(id), { id, who, uid: '', what, ip: '', at: nowIso() });
}

const minutes = (s: SupportSession, end: number) => Math.max(1, Math.round((end - Date.parse(s.startedAt)) / 60_000));

/** Ends a session: HQ's audit log gets how long it lasted (to its last request when it went idle). */
async function finish(p: Platform, s: SupportSession, end: number, how: string) {
  await p.db.delete(P.supportSession(s.uid));
  await hqAudit(p, s.who, `Support mode · ${s.accountName} · ${minutes(s, end)} min · ${how}`);
}

/** Starts a session on `account` for `user`, ending any other one they had. */
export async function startSession(p: Platform, user: User, account: Pick<Account, 'id' | 'name'>): Promise<SupportSession> {
  const cur = await p.db.get<SupportSession>(P.supportSession(user.id));
  const now = Date.now();
  if (cur && cur.accountId === account.id && now - Date.parse(cur.lastSeenAt) < IDLE_MS) return cur;
  if (cur) await finish(p, cur, cur.accountId === account.id ? Date.parse(cur.lastSeenAt) : now, cur.accountId === account.id ? 'idle' : 'opened another account');
  const at = new Date(now).toISOString();
  const s: SupportSession = { uid: user.id, who: staffName(user), accountId: account.id, accountName: account.name, startedAt: at, lastSeenAt: at };
  await p.db.set(P.supportSession(user.id), s);
  const id = `${now.toString(36)}${newId(6)}`;
  await p.db.set(P.audit(account.id, id), { id, who: `${s.who} (Makana support)`, uid: user.id, what: 'Viewed account in support mode', ip: '', at } satisfies AuditEntry);
  await hqAudit(p, s.who, `Support mode · ${account.name} · started`);
  return s;
}

const touched = new Map<string, number>();

/** Called for every request a staff member makes to an account they aren't on. Cheap: once a minute at most. */
export async function touchSession(p: Platform, user: User, account: Pick<Account, 'id' | 'name'>) {
  const key = `${user.id}:${account.id}`;
  const now = Date.now();
  if (now - (touched.get(key) ?? 0) < TOUCH_MS) return;
  touched.set(key, now);
  if (touched.size > 5000) touched.clear();
  const cur = await p.db.get<SupportSession>(P.supportSession(user.id));
  if (cur && cur.accountId === account.id && now - Date.parse(cur.lastSeenAt) < IDLE_MS) await p.db.set(P.supportSession(user.id), { ...cur, lastSeenAt: new Date(now).toISOString() });
  else await startSession(p, user, account);
}

/** Exit: ends the caller's session, if any. */
export async function endSession(p: Platform, user: User): Promise<SupportSession | null> {
  const cur = await p.db.get<SupportSession>(P.supportSession(user.id));
  if (!cur) return null;
  const idle = Date.now() - Date.parse(cur.lastSeenAt) >= IDLE_MS;
  await finish(p, cur, idle ? Date.parse(cur.lastSeenAt) : Date.now(), idle ? 'idle' : 'ended');
  for (const k of touched.keys()) if (k.startsWith(`${user.id}:`)) touched.delete(k);
  return cur;
}

/** Sessions with a request in the last 30 minutes. Idle ones are ended and logged here. */
export async function activeSessions(p: Platform): Promise<SupportSession[]> {
  const all = await p.db.list<SupportSession>(P.supportSessions());
  const now = Date.now();
  const out: SupportSession[] = [];
  for (const s of all) {
    if (now - Date.parse(s.lastSeenAt) < IDLE_MS) out.push(s);
    else await finish(p, s, Date.parse(s.lastSeenAt), 'idle');
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
