import { MemoryStore, FirestoreStore, type DocStore } from './db.ts';
import { LocalBlobStore, GcsBlobStore, type BlobStore } from './blob.ts';
import { DevTokens, FirebaseTokens, type TokenIssuer, type TokenVerifier } from './tokens.ts';
import { ConsoleMailer, SendGridMailer, type Mailer } from './mail.ts';
import { ConsoleSms, FakePayments, PaymentError, StripePayments, TwilioSms, type Payments, type Sms } from './payments.ts';

export * from './db.ts';
export * from './blob.ts';
export * from './tokens.ts';
export * from './mail.ts';
export * from './payments.ts';

export interface Config {
  env: 'dev' | 'test' | 'prod';
  /** Where the dashboard lives, for links in emails. */
  dashboardUrl: string;
  /** Public base URL of the API, for form actions and preview links. */
  apiUrl: string;
  /** Secret for signed preview links. */
  previewSecret: string;
  /** Public base URL for files in the content bucket (media, theme assets). */
  contentUrl: string;
  /** Free site addresses are <handle>.<siteDomain>. */
  siteDomain: string;
  /** Preview and published-site URLs in development: http://<handle>.localhost:<port> */
  devSitePort?: number;
}

export interface Platform {
  config: Config;
  db: DocStore;
  /** Theme files, media, uploads. */
  content: BlobStore;
  /** Published customer sites, served by the edge. */
  sites: BlobStore;
  issuer: TokenIssuer;
  verifier: TokenVerifier;
  mailer: Mailer;
  sms: Sms;
  payments: Payments;
}

const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`Missing environment variable ${k}`);
  return v;
};

/**
 * Builds the platform from environment variables.
 * Production: MAKANA_ENV=prod, GOOGLE_CLOUD_PROJECT, CONTENT_BUCKET, SITES_BUCKET, DASHBOARD_URL, API_URL, plus
 * SENDGRID_API_KEY and MAIL_FROM for services that send email and PREVIEW_SECRET for the API. Optional:
 * STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY for card payments, STRIPE_WEBHOOK_SECRET (the signing secrets of the
 * platform and Connect webhook endpoints, comma-separated) for Stripe's events, and TWILIO_ACCOUNT_SID,
 * TWILIO_AUTH_TOKEN, TWILIO_FROM for texts.
 * Development: MAKANA_ENV=dev (the default) keeps everything under DATA_DIR (.data).
 */
export async function platformFromEnv(): Promise<Platform> {
  const mode = env('MAKANA_ENV', 'dev') as Config['env'];
  if (mode === 'prod') {
    const { initializeApp, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const { getAuth } = await import('firebase-admin/auth');
    const { Storage } = await import('@google-cloud/storage');
    if (!getApps().length) initializeApp();
    const storage = new Storage();
    const firestore = getFirestore();
    firestore.settings({ ignoreUndefinedProperties: true });
    const tokens = new FirebaseTokens(getAuth());
    const contentBucket = env('CONTENT_BUCKET');
    return {
      config: {
        env: mode,
        dashboardUrl: env('DASHBOARD_URL'),
        apiUrl: env('API_URL'),
        // Only the API signs preview links; its entry point refuses to start without this.
        previewSecret: process.env.PREVIEW_SECRET ?? '',
        contentUrl: env('CONTENT_URL', `https://storage.googleapis.com/${contentBucket}`),
        siteDomain: env('SITE_DOMAIN', 'makana.marketing')
      },
      db: new FirestoreStore(firestore),
      content: new GcsBlobStore(storage.bucket(contentBucket)),
      sites: new GcsBlobStore(storage.bucket(env('SITES_BUCKET'))),
      issuer: tokens,
      verifier: tokens,
      // The edge never sends email, so it runs without the SendGrid key.
      mailer: process.env.SENDGRID_API_KEY
        ? new SendGridMailer(process.env.SENDGRID_API_KEY, { email: env('MAIL_FROM'), name: env('MAIL_FROM_NAME', 'Makana') })
        : { send: async () => { throw new Error('Email is not set up for this service (SENDGRID_API_KEY is missing)'); } },
      sms: process.env.TWILIO_ACCOUNT_SID
        ? new TwilioSms(env('TWILIO_ACCOUNT_SID'), env('TWILIO_AUTH_TOKEN'), env('TWILIO_FROM'))
        : { send: async () => { throw new Error('Text messages are not set up (TWILIO_ACCOUNT_SID is missing)'); } },
      payments: process.env.STRIPE_SECRET_KEY
        ? new StripePayments(process.env.STRIPE_SECRET_KEY, (process.env.STRIPE_WEBHOOK_SECRET ?? '').split(',').map((x) => x.trim()).filter(Boolean))
        : missingPayments()
    };
  }
  const dir = env('DATA_DIR', '.data');
  const port = Number(env('PORT', '8787'));
  const tokens = new DevTokens(env('DEV_TOKEN_SECRET', 'makana-local-development-secret'));
  return {
    config: {
      env: mode,
      dashboardUrl: env('DASHBOARD_URL', 'http://localhost:5173'),
      apiUrl: env('API_URL', `http://localhost:${port}`),
      previewSecret: env('PREVIEW_SECRET', 'makana-local-preview-secret'),
      contentUrl: env('CONTENT_URL', `http://localhost:${port}/content`),
      siteDomain: env('SITE_DOMAIN', 'makana.marketing'),
      devSitePort: port
    },
    db: new MemoryStore({ file: `${dir}/db.json` }),
    content: new LocalBlobStore(`${dir}/content`),
    sites: new LocalBlobStore(`${dir}/sites`),
    issuer: tokens,
    verifier: tokens,
    mailer: new ConsoleMailer(),
    sms: new ConsoleSms(),
    payments: new FakePayments()
  };
}

/** Production without STRIPE_SECRET_KEY: every payment call says so. */
function missingPayments(): Payments {
  const no = async (): Promise<never> => {
    throw new PaymentError('Payments are not set up on this server (STRIPE_SECRET_KEY is missing)');
  };
  return { kind: 'stripe', charge: no, refund: no, transfer: no, reverseTransfer: no, createAccount: no, accountLink: no, loginLink: no, getAccount: no, verifyEvent: () => null };
}

/**
 * The caller's IP for rate limits. Proxies append to X-Forwarded-For, so the leftmost entries can be forged by the
 * caller. TRUSTED_PROXY_HOPS is how many trailing entries our own proxies add (the Google load balancer adds its own
 * address after the client's, so 1 behind the load balancer); the entry before those is the real client.
 */
export function clientIp(xff: string | undefined, hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 0)): string {
  const list = (xff ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return 'local';
  return list[Math.max(0, list.length - 1 - hops)];
}

/** A fresh in-memory platform for tests. */
export function testPlatform(dir: string): Platform & { mailer: ConsoleMailer; sms: ConsoleSms; payments: FakePayments } {
  const tokens = new DevTokens('test-secret-test-secret');
  return {
    config: { env: 'test', dashboardUrl: 'http://dash.test', apiUrl: 'http://api.test', previewSecret: 'test-preview-secret', contentUrl: 'http://content.test', siteDomain: 'makana.marketing', devSitePort: 8787 },
    db: new MemoryStore(),
    content: new LocalBlobStore(`${dir}/content`),
    sites: new LocalBlobStore(`${dir}/sites`),
    issuer: tokens,
    verifier: tokens,
    mailer: new ConsoleMailer(true),
    sms: new ConsoleSms(true),
    payments: new FakePayments()
  };
}
