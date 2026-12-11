/**
 * Sign-in with an emailed one-time code. Codes are 6 digits, valid for 10 minutes, single use,
 * stored only as a keyed hash, with 5 attempts per code and rate limits per email and per IP.
 * A correct code returns a Firebase custom token (production) or a session token (local).
 */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { z, nowIso, type Member, type User } from '@makana/core';
import { clientIp, type Platform } from '@makana/platform';

const CODE_TTL = 10 * 60_000;
const MAX_ATTEMPTS = 5;

const emailKey = (email: string) => createHash('sha256').update(email).digest('hex').slice(0, 40);

interface CodeDoc {
  hash: string;
  expiresAt: number;
  attempts: number;
  createdAt: string;
}

export interface AuthOptions {
  /** Keys the code hashes. */
  secret: string;
  origins?: string[];
  /** SendGrid dynamic template for the code email (optional). */
  templateId?: string;
  /** Per-email and per-IP limits on code requests in a 15-minute window. */
  limits?: { email: number; ip: number };
}

export function createAuth(p: Platform, o: AuthOptions) {
  const app = new Hono();
  const limits = o.limits ?? { email: 5, ip: 30 };
  const hashCode = (email: string, code: string) => createHmac('sha256', o.secret).update(`${email}:${code}`).digest('hex');

  /** Counts a request against a limit; false when over. Stored in the database so every instance shares it. */
  const allow = async (key: string, max: number) => {
    const path = `authLimits/${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
    return p.db.transaction(async (tx) => {
      const cur = await tx.get<{ n: number; until: number }>(path);
      const now = Date.now();
      if (!cur || cur.until < now) {
        tx.set(path, { n: 1, until: now + 15 * 60_000 });
        return true;
      }
      if (cur.n >= max) return false;
      tx.set(path, { n: cur.n + 1, until: cur.until });
      return true;
    });
  };

  app.onError((err, c) => {
    const status = (err as { status?: number }).status ?? 500;
    if (status >= 500) console.error(err);
    return c.json({ error: { message: status >= 500 ? 'Something went wrong. Try again in a moment.' : err.message } }, status as 400);
  });
  app.use('/v1/auth/*', cors({ origin: o.origins ?? [p.config.dashboardUrl], allowHeaders: ['content-type'], allowMethods: ['POST', 'OPTIONS'] }));
  app.get('/healthz', (c) => c.json({ ok: true }));

  const Email = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

  app.post('/v1/auth/start', async (c) => {
    const parsed = Email.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: { message: 'Enter a valid email address' } }, 400);
    const { email } = parsed.data;
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (!(await allow(`ip:${ip}`, limits.ip)) || !(await allow(`email:${email}`, limits.email))) {
      return c.json({ error: { message: 'Too many codes requested. Wait 15 minutes and try again.' } }, 429);
    }
    const idx = await p.db.get<{ uid: string }>(`userEmails/${emailKey(email)}`);
    const user = idx ? await p.db.get<User>(`users/${idx.uid}`) : null;
    // Same response either way, so the form can't be used to find out who has an account.
    let devCode: string | undefined;
    if (user && (user.staff || user.accountIds.length)) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const doc: CodeDoc = { hash: hashCode(email, code), expiresAt: Date.now() + CODE_TTL, attempts: 0, createdAt: nowIso() };
      // A new code replaces any earlier one.
      await p.db.set(`authCodes/${emailKey(email)}`, doc);
      await p.mailer.send({
        to: email,
        subject: `${code} is your Makana sign-in code`,
        text: `Your Makana sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
        templateId: o.templateId,
        data: { code, minutes: 10 },
        category: 'sign-in-code'
      });
      // Local development only: the dashboard shows the code so no inbox is needed.
      if (p.config.env === 'dev') devCode = code;
    }
    return c.json({ ok: true, ...(devCode ? { devCode } : {}) });
  });

  app.post('/v1/auth/verify', async (c) => {
    const parsed = Email.extend({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code') }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: { message: parsed.error.issues[0]?.message ?? 'Enter the 6-digit code' } }, 400);
    const { email, code } = parsed.data;
    const path = `authCodes/${emailKey(email)}`;
    const result = await p.db.transaction(async (tx) => {
      const doc = await tx.get<CodeDoc>(path);
      if (!doc || doc.expiresAt < Date.now()) {
        if (doc) tx.delete(path);
        return { ok: false as const, status: 400, message: 'That code has expired. Request a new one.' };
      }
      if (doc.attempts >= MAX_ATTEMPTS) {
        tx.delete(path);
        return { ok: false as const, status: 429, message: 'Too many tries. Request a new code.' };
      }
      const want = Buffer.from(doc.hash, 'hex');
      const got = Buffer.from(hashCode(email, code), 'hex');
      if (!timingSafeEqual(want, got)) {
        tx.set(path, { ...doc, attempts: doc.attempts + 1 });
        const left = MAX_ATTEMPTS - doc.attempts - 1;
        return { ok: false as const, status: 400, message: left > 0 ? `That code isn't right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many tries. Request a new code.' };
      }
      tx.delete(path);
      return { ok: true as const };
    });
    if (!result.ok) return c.json({ error: { message: result.message } }, result.status as 400);

    const idx = await p.db.get<{ uid: string }>(`userEmails/${emailKey(email)}`);
    const user = idx ? await p.db.get<User>(`users/${idx.uid}`) : null;
    if (!user) return c.json({ error: { message: 'That code has expired. Request a new one.' } }, 400);
    await p.db.update(`users/${user.id}`, { lastSignInAt: nowIso() });
    // First sign-in turns invitations into active memberships.
    for (const a of user.accountIds) {
      const m = await p.db.get<Member>(`accounts/${a}/members/${user.id}`);
      if (m?.status === 'invited') await p.db.update(`accounts/${a}/members/${user.id}`, { status: 'active' });
    }
    const tok = await p.issuer.issue({ uid: user.id, email: user.email, staff: user.staff });
    return c.json({ ...tok, user: { id: user.id, email: user.email, name: user.name } });
  });

  return app;
}
