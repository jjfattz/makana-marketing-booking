/**
 * Sign-in tokens. In production the auth service mints a Firebase custom token, the dashboard
 * exchanges it with signInWithCustomToken, and the API verifies Firebase ID tokens.
 * Locally there is no Firebase: the auth service signs a short-lived session token itself (HS256)
 * and the API verifies that.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SessionClaims {
  uid: string;
  email: string;
  staff?: boolean;
}

export interface TokenIssuer {
  /** kind "custom": exchange with Firebase first. kind "session": use as the bearer token. */
  issue(claims: SessionClaims): Promise<{ token: string; kind: 'custom' | 'session'; expiresIn: number }>;
}
export interface TokenVerifier {
  verify(token: string): Promise<SessionClaims>;
}

export class AuthError extends Error {
  status = 401;
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export class DevTokens implements TokenIssuer, TokenVerifier {
  private secret: string;
  private ttlSeconds: number;
  constructor(secret: string, ttlSeconds = 12 * 3600) {
    this.secret = secret;
    this.ttlSeconds = ttlSeconds;
    if (secret.length < 16) throw new Error('DEV_TOKEN_SECRET must be at least 16 characters');
  }
  private sign(data: string) {
    return createHmac('sha256', this.secret).update(data).digest();
  }
  async issue(c: SessionClaims) {
    const now = Math.floor(Date.now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64u(JSON.stringify({ sub: c.uid, email: c.email, staff: !!c.staff, iat: now, exp: now + this.ttlSeconds, iss: 'makana-dev' }));
    return { token: `${head}.${body}.${b64u(this.sign(`${head}.${body}`))}`, kind: 'session' as const, expiresIn: this.ttlSeconds };
  }
  async verify(token: string): Promise<SessionClaims> {
    const parts = token.split('.');
    if (parts.length !== 3) throw new AuthError('Malformed token');
    const [head, body, sig] = parts;
    const want = this.sign(`${head}.${body}`);
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new AuthError('Bad signature');
    let p: any;
    try {
      p = JSON.parse(Buffer.from(body, 'base64url').toString());
    } catch {
      throw new AuthError('Malformed token');
    }
    if (typeof p.exp !== 'number' || p.exp < Date.now() / 1000) throw new AuthError('Token expired');
    if (typeof p.sub !== 'string' || typeof p.email !== 'string') throw new AuthError('Malformed token');
    return { uid: p.sub, email: p.email, staff: !!p.staff };
  }
}

export class FirebaseTokens implements TokenIssuer, TokenVerifier {
  private auth: import('firebase-admin/auth').Auth;
  constructor(auth: import('firebase-admin/auth').Auth) {
    this.auth = auth;
  }
  async issue(c: SessionClaims) {
    // Make sure the Firebase user exists with this email, so ID tokens carry it.
    try {
      await this.auth.getUser(c.uid);
    } catch (e: any) {
      if (e?.code !== 'auth/user-not-found') throw e;
      await this.auth.createUser({ uid: c.uid, email: c.email, emailVerified: true });
    }
    const token = await this.auth.createCustomToken(c.uid, { staff: !!c.staff });
    return { token, kind: 'custom' as const, expiresIn: 3600 };
  }
  async verify(token: string): Promise<SessionClaims> {
    try {
      const d = await this.auth.verifyIdToken(token, true);
      return { uid: d.uid, email: d.email ?? '', staff: d.staff === true };
    } catch {
      throw new AuthError('Invalid or expired sign-in');
    }
  }
}
