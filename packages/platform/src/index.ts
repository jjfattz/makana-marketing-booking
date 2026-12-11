import { MemoryStore, FirestoreStore, type DocStore } from './db.ts';
import { LocalBlobStore, GcsBlobStore, type BlobStore } from './blob.ts';
import { DevTokens, FirebaseTokens, type TokenIssuer, type TokenVerifier } from './tokens.ts';
import { ConsoleMailer, SendGridMailer, type Mailer } from './mail.ts';
import { ConsoleSms, FakePayments, PaymentError, StripePayments, TwilioSms, type Payments, type Sms } from './payments.ts';
import { FakeBilling, StripeBilling, missingBilling, type Billing } from './billing.ts';
import { GoogleCertificates, LocalCertificates, LocalDns, SystemDns, missingCertificates, type Certificates, type DnsResolver } from './domains.ts';
import { CloudMonitoring, SampleMonitoring, type Monitoring } from './monitoring.ts';

export * from './db.ts';
export * from './blob.ts';
export * from './tokens.ts';
export * from './mail.ts';
export * from './payments.ts';
export * from './billing.ts';
export * from './domains.ts';
export * from './monitoring.ts';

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
  /** Makana's own public website, where the bare site domain (makana.marketing) redirects. */
  websiteUrl: string;
  /** The load balancer's addresses, which custom domains' A and AAAA records point at. Empty when not known. */
  lbIpv4: string;
  lbIpv6: string;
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
  /** Makana's own plan subscriptions (Stripe Billing on the platform account). */
  billing: Billing;
  /** DNS lookups for custom domains. */
  dns: DnsResolver;
  /** Google-managed certificates for custom domains (Certificate Manager). */
  certs: Certificates;
  /** Latency, errors and instances of Makana's Cloud Run services (Cloud Monitoring; sample numbers locally). */
  monitoring: Monitoring;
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
 * TWILIO_AUTH_TOKEN, TWILIO_FROM for texts. Custom domains need LB_IPV4 and LB_IPV6 (the load balancer's addresses)
 * and CERT_MAP (its Certificate Manager map); WEBSITE_URL is Makana's own website (https://makanamarketing.com).
 * HQ's service health reads Cloud Monitoring in GOOGLE_CLOUD_PROJECT (roles/monitoring.viewer) and shows REGION.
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
        siteDomain: env('SITE_DOMAIN', 'makana.marketing'),
        websiteUrl: env('WEBSITE_URL', 'https://makanamarketing.com'),
        lbIpv4: env('LB_IPV4', ''),
        lbIpv6: env('LB_IPV6', '')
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
        : missingPayments(),
      billing: process.env.STRIPE_SECRET_KEY ? new StripeBilling(process.env.STRIPE_SECRET_KEY) : missingBilling(),
      dns: new SystemDns(),
      certs: process.env.CERT_MAP ? new GoogleCertificates(env('GOOGLE_CLOUD_PROJECT'), env('CERT_MAP')) : missingCertificates(),
      monitoring: new CloudMonitoring(env('GOOGLE_CLOUD_PROJECT'))
    };
  }
  const dir = env('DATA_DIR', '.data');
  const port = Number(env('PORT', '8787'));
  const tokens = new DevTokens(env('DEV_TOKEN_SECRET', 'makana-local-development-secret'));
  const db = new MemoryStore({ file: `${dir}/db.json` });
  return {
    config: {
      env: mode,
      dashboardUrl: env('DASHBOARD_URL', 'http://localhost:5173'),
      apiUrl: env('API_URL', `http://localhost:${port}`),
      previewSecret: env('PREVIEW_SECRET', 'makana-local-preview-secret'),
      contentUrl: env('CONTENT_URL', `http://localhost:${port}/content`),
      siteDomain: env('SITE_DOMAIN', 'makana.marketing'),
      devSitePort: port,
      websiteUrl: env('WEBSITE_URL', 'https://makanamarketing.com'),
      // Locally the "load balancer" is this machine.
      lbIpv4: env('LB_IPV4', '127.0.0.1'),
      lbIpv6: env('LB_IPV6', '::1')
    },
    db,
    content: new LocalBlobStore(`${dir}/content`),
    sites: new LocalBlobStore(`${dir}/sites`),
    issuer: tokens,
    verifier: tokens,
    mailer: new ConsoleMailer(),
    sms: new ConsoleSms(),
    payments: new FakePayments(),
    billing: new FakeBilling(db),
    // DEV_DNS=system looks up real DNS; otherwise answers come from devDns/<name> (see POST /dev/dns in scripts/dev.ts).
    dns: process.env.DEV_DNS === 'system' ? new SystemDns() : new LocalDns(db),
    certs: new LocalCertificates(db),
    monitoring: new SampleMonitoring()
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
export function testPlatform(dir: string): Platform & { mailer: ConsoleMailer; sms: ConsoleSms; payments: FakePayments; billing: FakeBilling; dns: LocalDns; certs: LocalCertificates; monitoring: SampleMonitoring } {
  const tokens = new DevTokens('test-secret-test-secret');
  const db = new MemoryStore();
  return {
    config: { env: 'test', dashboardUrl: 'http://dash.test', apiUrl: 'http://api.test', previewSecret: 'test-preview-secret', contentUrl: 'http://content.test', siteDomain: 'makana.marketing', devSitePort: 8787, websiteUrl: 'https://makanamarketing.com', lbIpv4: '192.0.2.80', lbIpv6: '2001:db8::80' },
    db,
    content: new LocalBlobStore(`${dir}/content`),
    sites: new LocalBlobStore(`${dir}/sites`),
    issuer: tokens,
    verifier: tokens,
    mailer: new ConsoleMailer(true),
    sms: new ConsoleSms(true),
    payments: new FakePayments(),
    billing: new FakeBilling(db),
    dns: new LocalDns(db),
    certs: new LocalCertificates(db, 0),
    monitoring: new SampleMonitoring()
  };
}
