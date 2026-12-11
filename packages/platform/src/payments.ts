/**
 * Card payments and text messages.
 * Payments: Stripe Connect in production. Each business has a Stripe Express connected account; Makana charges on
 * its platform account and pays the business through Stripe: a destination charge with an application fee for a
 * direct sale, separate charges and transfers when a resale splits the money between a supplier and a reseller.
 * Locally a fake accepts Stripe's test card numbers and records charges, transfers and refunds.
 * Texts: Twilio in production; a console sender locally that keeps what it sent.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface CardInput {
  number: string;
  exp: string;
  cvc: string;
  zip?: string;
}
export interface ChargeInput {
  /** cents */
  amount: number;
  currency: string;
  description: string;
  /** Raw card details: only the local fake accepts these. */
  card?: CardInput;
  /** A Stripe PaymentMethod id from Stripe Elements. */
  paymentMethod?: string;
  /** A PaymentIntent the guest just authenticated (3D Secure): confirms it instead of starting a new one. */
  paymentIntent?: string;
  /**
   * Destination charge: the connected account that gets the money, less `fee`. It is also the merchant of record
   * (`on_behalf_of`), so the guest's statement shows the business they bought from.
   */
  destination?: string;
  /** Separate charges and transfers: the money stays on the platform until `transfer` moves it. */
  transferGroup?: string;
  /** With `transferGroup`: the business the guest bought from, as merchant of record. */
  onBehalfOf?: string;
  /** Makana's fee in cents (destination charges only; with transfers it's what the platform keeps). */
  fee?: number;
  /** Staff typed the card in (phone sales). Off when the guest pays on the payment page. */
  moto?: boolean;
  /** Ours, kept on the payment in Stripe: `account` (Makana account id) and `order` when known. */
  metadata?: Record<string, string>;
}
export interface ChargeResult {
  /** The PaymentIntent. */
  id: string;
  /** The Charge, for `source_transaction` on transfers. */
  charge: string;
  brand: string;
  last4: string;
}
export class PaymentError extends Error {
  status = 402;
  details?: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.details = details;
  }
}
/** The card needs 3D Secure: the browser runs `stripe.handleCardAction(clientSecret)` and sends the PaymentIntent back. */
export class AuthenticationRequired extends PaymentError {
  constructor(clientSecret: string) {
    super('Your bank wants to confirm this payment.', { action: 'authenticate', clientSecret });
  }
}

/** A connected account as Makana shows it. */
export interface ConnectedAccount {
  id: string;
  /** enabled: cards and payouts on; restricted: Stripe paused something and needs information; pending: onboarding not finished. */
  status: 'pending' | 'enabled' | 'restricted';
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  /** What Stripe still needs, in Stripe's words (requirement keys), empty when nothing. */
  due: string[];
  /** Stripe's reason when something is disabled, such as `requirements.past_due`. */
  disabledReason: string;
  bankLast4: string;
  payoutSchedule: 'daily' | 'weekly' | 'monthly' | '';
}
/** The status Makana shows for a connected account, from Stripe's account object. */
export function accountStatus(a: { charges_enabled?: boolean; payouts_enabled?: boolean; details_submitted?: boolean; requirements?: { disabled_reason?: string | null; past_due?: string[] | null } | null }): ConnectedAccount['status'] {
  if (a.charges_enabled && a.payouts_enabled) return 'enabled';
  if (!a.details_submitted) return 'pending';
  return a.requirements?.disabled_reason || a.requirements?.past_due?.length ? 'restricted' : 'pending';
}
/** Makana's view of Stripe's account object. */
export function toConnected(a: any): ConnectedAccount {
  const bank = (a.external_accounts?.data ?? []).find((x: any) => x.default_for_currency) ?? a.external_accounts?.data?.[0];
  const interval = a.settings?.payouts?.schedule?.interval;
  return {
    id: a.id,
    status: accountStatus(a),
    chargesEnabled: !!a.charges_enabled,
    payoutsEnabled: !!a.payouts_enabled,
    detailsSubmitted: !!a.details_submitted,
    due: [...(a.requirements?.past_due ?? []), ...(a.requirements?.currently_due ?? [])].filter((x, i, all) => all.indexOf(x) === i),
    disabledReason: a.requirements?.disabled_reason ?? '',
    bankLast4: bank?.last4 ?? '',
    payoutSchedule: interval === 'daily' || interval === 'weekly' || interval === 'monthly' ? interval : ''
  };
}

export interface Payments {
  /** "fake" locally, "stripe" in production. */
  kind: 'fake' | 'stripe';
  charge(c: ChargeInput): Promise<ChargeResult>;
  /**
   * Refunds part of a payment. For a destination charge, `reverseTransfer` takes the money back from the connected
   * account and `refundFee` gives back Makana's fee in proportion.
   */
  refund(r: { payment: string; amount: number; reverseTransfer?: boolean; refundFee?: boolean }): Promise<{ id: string }>;
  /** Pays part of a platform charge to a connected account. */
  transfer(t: { amount: number; destination: string; sourceCharge: string; group: string; description: string }): Promise<{ id: string }>;
  reverseTransfer(r: { transfer: string; amount: number }): Promise<{ id: string }>;
  /** A new Express account for a business. */
  createAccount(a: { business: string; email: string; account: string }): Promise<{ id: string }>;
  /** A one-time link to Stripe's onboarding for the account. Stripe expires it within minutes, so make one per visit. */
  accountLink(a: { account: string; refreshUrl: string; returnUrl: string }): Promise<{ url: string }>;
  /** A one-time sign-in link to the account's Stripe Express dashboard. */
  loginLink(account: string): Promise<{ url: string }>;
  getAccount(account: string): Promise<ConnectedAccount>;
  /** Checks a webhook's Stripe-Signature header and returns the event, or null when it isn't from Stripe. */
  verifyEvent(payload: string, signature: string): StripeEvent | null;
}
export interface StripeEvent {
  id: string;
  type: string;
  /** Set on events from connected accounts. */
  account?: string;
  /** Unix seconds. Stripe doesn't promise to deliver events in order. */
  created?: number;
  data: { object: any; previous_attributes?: any };
}

/** Checks a Stripe-Signature header (`t=…,v1=…`) against one or more endpoint secrets, allowing 5 minutes of clock skew. */
export function verifyStripeSignature(payload: string, header: string, secrets: string[], now = Date.now()): boolean {
  const parts = header.split(',').map((x) => x.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!t || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false;
  for (const secret of secrets) {
    const want = Buffer.from(createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'));
    if (sigs.some((s) => s.length === want.length && timingSafeEqual(Buffer.from(s), want))) return true;
  }
  return false;
}
/** Signs a payload the way Stripe does, for tests and local webhook calls. */
export function signStripePayload(payload: string, secret: string, now = Date.now()) {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;
}

const luhn = (n: string) => {
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i]);
    if (i % 2) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return n.length >= 12 && sum % 10 === 0;
};
const brandOf = (n: string) => (/^4/.test(n) ? 'Visa' : /^5[1-5]|^2[2-7]/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : /^6/.test(n) ? 'Discover' : 'Card');
const hex = () => randomBytes(8).toString('hex');

/** Checks raw card details the way Stripe's card field would (the local fakes only). Declines are up to the caller. */
export function testCard(card?: CardInput) {
  const n = (card?.number ?? '').replace(/\D/g, '');
  if (!luhn(n)) throw new PaymentError('That card number isn’t valid. Check it and try again.');
  const [mm, yy] = (card?.exp ?? '').split('/').map((x) => Number(x.trim()));
  if (!mm || mm > 12 || yy === undefined || Number.isNaN(yy)) throw new PaymentError('Enter the expiry as MM / YY.');
  const exp = new Date(2000 + (yy % 100), mm, 1);
  if (exp.getTime() < Date.now()) throw new PaymentError('The card has expired.');
  if (!/^\d{3,4}$/.test(card?.cvc ?? '')) throw new PaymentError('Enter the 3 or 4 digit security code.');
  return { number: n, brand: brandOf(n), last4: n.slice(-4), expMonth: mm, expYear: 2000 + (yy % 100) };
}

/**
 * Accepts Stripe's test cards: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined. The PaymentMethod
 * `pm_card_authenticationRequired` asks for 3D Secure, as Stripe's test card does. Connected accounts finish
 * onboarding as soon as their account link is made.
 */
export class FakePayments implements Payments {
  kind = 'fake' as const;
  /** Local webhook calls are signed with this. */
  webhookSecret = 'whsec_local_test';
  charges: (ChargeInput & ChargeResult)[] = [];
  refunds: { payment: string; amount: number; id: string; reverseTransfer?: boolean; refundFee?: boolean }[] = [];
  transfers: { id: string; amount: number; destination: string; sourceCharge: string; group: string; description: string }[] = [];
  reversals: { id: string; transfer: string; amount: number }[] = [];
  accounts = new Map<string, ConnectedAccount>();
  /** Set to make the next transfer fail, as a restricted account would. */
  failTransfers = false;
  private waiting = new Map<string, ChargeInput>();
  private ok(c: ChargeInput, brand: string, last4: string, id = `pi_test_${hex()}`): ChargeResult {
    const r = { id, charge: `ch_test_${hex()}`, brand, last4 };
    this.charges.push({ ...c, ...r });
    return r;
  }
  async charge(c: ChargeInput): Promise<ChargeResult> {
    if (c.amount <= 0) throw new PaymentError('Nothing to charge');
    if (c.paymentIntent) {
      const was = this.waiting.get(c.paymentIntent);
      if (!was || was.amount !== c.amount || was.metadata?.account !== c.metadata?.account) throw new PaymentError('That payment can’t be confirmed. Enter your card again.');
      this.waiting.delete(c.paymentIntent);
      return this.ok({ ...c, paymentMethod: was.paymentMethod }, 'Visa', '3184', c.paymentIntent);
    }
    if (c.paymentMethod) {
      if (c.paymentMethod === 'pm_card_authenticationRequired' && !c.moto) {
        const id = `pi_test_${hex()}`;
        this.waiting.set(id, c);
        throw new AuthenticationRequired(`${id}_secret_test`);
      }
      return this.ok(c, 'Visa', c.paymentMethod === 'pm_card_authenticationRequired' ? '3184' : '4242');
    }
    const t = testCard(c.card);
    if (t.number === '4000000000000002') throw new PaymentError('The card was declined.');
    return this.ok(c, t.brand, t.last4);
  }
  async refund(r: { payment: string; amount: number; reverseTransfer?: boolean; refundFee?: boolean }) {
    const out = { ...r, id: `re_test_${hex()}` };
    this.refunds.push(out);
    return { id: out.id };
  }
  async transfer(t: { amount: number; destination: string; sourceCharge: string; group: string; description: string }) {
    if (this.failTransfers) throw new PaymentError('Transfers to this account are paused until it finishes verification.');
    const out = { ...t, id: `tr_test_${hex()}` };
    this.transfers.push(out);
    return { id: out.id };
  }
  async reverseTransfer(r: { transfer: string; amount: number }) {
    const out = { ...r, id: `trr_test_${hex()}` };
    this.reversals.push(out);
    return { id: out.id };
  }
  async createAccount() {
    const id = `acct_test_${hex()}`;
    this.accounts.set(id, { id, status: 'pending', chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, due: ['external_account', 'individual.verification.document'], disabledReason: 'requirements.past_due', bankLast4: '', payoutSchedule: 'daily' });
    return { id };
  }
  async accountLink(a: { account: string; returnUrl: string }) {
    // Opening the link finishes onboarding straight away.
    this.accounts.set(a.account, { ...this.enabled(a.account), bankLast4: '4021' });
    return { url: a.returnUrl };
  }
  async loginLink(account: string) {
    return { url: `https://connect.stripe.com/express/test/${account}` };
  }
  async getAccount(account: string) {
    // Accounts made in another process (the seed) aren't known here; their saved status stands.
    const a = this.accounts.get(account);
    if (!a) throw new PaymentError(`No such account: ${account}`);
    return a;
  }
  private enabled(id: string): ConnectedAccount {
    return { id, status: 'enabled', chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true, due: [], disabledReason: '', bankLast4: '', payoutSchedule: 'daily' };
  }
  verifyEvent(payload: string, signature: string) {
    return verifyStripeSignature(payload, signature, [this.webhookSecret]) ? (JSON.parse(payload) as StripeEvent) : null;
  }
}

/** One call to Stripe's REST API (form-encoded). Stripe's error message becomes a PaymentError, with its code and HTTP status. */
export async function stripeCall(key: string, method: 'GET' | 'POST' | 'DELETE', path: string, form: Record<string, string> = {}, idempotency?: string) {
  const qs = new URLSearchParams(form).toString();
  const res = await fetch(`https://api.stripe.com/v1/${path}${method !== 'POST' && qs ? `?${qs}` : ''}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(idempotency ? { 'idempotency-key': idempotency } : {}) },
    body: method === 'POST' ? qs : undefined
  });
  const json = (await res.json()) as any;
  if (!res.ok) throw new PaymentError(json?.error?.message ?? `Stripe error ${res.status}`, { code: json?.error?.code ?? '', status: res.status });
  return json;
}

/** Stripe through its REST API. Card numbers never reach Makana: the dashboard and guest pages collect them with Stripe Elements. */
export class StripePayments implements Payments {
  kind = 'stripe' as const;
  private key: string;
  private secrets: string[];
  constructor(key: string, webhookSecrets: string[] = []) {
    this.key = key;
    this.secrets = webhookSecrets;
  }
  private call(method: 'GET' | 'POST', path: string, form: Record<string, string> = {}, idempotency?: string) {
    return stripeCall(this.key, method, path, form, idempotency);
  }
  async charge(c: ChargeInput): Promise<ChargeResult> {
    let pi: any;
    if (c.paymentIntent) {
      // The guest finished 3D Secure in the browser; make sure it's the payment we started, then confirm it.
      const cur = await this.call('GET', `payment_intents/${encodeURIComponent(c.paymentIntent)}`);
      if (cur.amount !== c.amount || cur.metadata?.account !== c.metadata?.account || cur.status !== 'requires_confirmation') throw new PaymentError('That payment can’t be confirmed. Enter your card again.');
      pi = await this.call('POST', `payment_intents/${cur.id}/confirm`, { 'expand[0]': 'latest_charge' });
    } else {
      if (!c.paymentMethod) throw new PaymentError('Card details must come from Stripe’s secure card field.');
      const form: Record<string, string> = {
        amount: String(c.amount),
        currency: c.currency.toLowerCase(),
        description: c.description,
        payment_method: c.paymentMethod,
        'payment_method_types[0]': 'card',
        // Manual confirmation: after a 3D Secure challenge the browser hands the payment back and the server confirms it.
        confirmation_method: 'manual',
        confirm: 'true',
        'expand[0]': 'latest_charge',
        ...(c.moto ? { 'payment_method_options[card][moto]': 'true' } : {})
      };
      for (const [k, v] of Object.entries(c.metadata ?? {})) form[`metadata[${k}]`] = v;
      if (c.destination) {
        form['transfer_data[destination]'] = c.destination;
        form.on_behalf_of = c.destination;
        if (c.fee) form.application_fee_amount = String(c.fee);
      } else if (c.transferGroup) {
        form.transfer_group = c.transferGroup;
        if (c.onBehalfOf) form.on_behalf_of = c.onBehalfOf;
      }
      pi = await this.call('POST', 'payment_intents', form);
    }
    if (pi.status === 'requires_action') throw new AuthenticationRequired(pi.client_secret);
    if (pi.status !== 'succeeded') throw new PaymentError(pi.last_payment_error?.message ?? 'The payment didn’t go through.');
    const card = pi.latest_charge?.payment_method_details?.card ?? {};
    return { id: pi.id, charge: pi.latest_charge?.id ?? '', brand: card.brand ?? 'card', last4: card.last4 ?? '' };
  }
  async refund(r: { payment: string; amount: number; reverseTransfer?: boolean; refundFee?: boolean }) {
    const re = await this.call('POST', 'refunds', { payment_intent: r.payment, amount: String(r.amount), ...(r.reverseTransfer ? { reverse_transfer: 'true' } : {}), ...(r.refundFee ? { refund_application_fee: 'true' } : {}) });
    return { id: re.id };
  }
  async transfer(t: { amount: number; destination: string; sourceCharge: string; group: string; description: string }) {
    // The same charge never pays the same account twice, even when a retry repeats the call.
    const tr = await this.call('POST', 'transfers', { amount: String(t.amount), currency: 'usd', destination: t.destination, source_transaction: t.sourceCharge, transfer_group: t.group, description: t.description }, `transfer-${t.sourceCharge}-${t.destination}`);
    return { id: tr.id };
  }
  async reverseTransfer(r: { transfer: string; amount: number }) {
    const x = await this.call('POST', `transfers/${encodeURIComponent(r.transfer)}/reversals`, { amount: String(r.amount) });
    return { id: x.id };
  }
  async createAccount(a: { business: string; email: string; account: string }) {
    const x = await this.call(
      'POST',
      'accounts',
      { type: 'express', email: a.email, 'business_profile[name]': a.business, 'capabilities[card_payments][requested]': 'true', 'capabilities[transfers][requested]': 'true', 'metadata[account]': a.account },
      `account-${a.account}`
    );
    return { id: x.id };
  }
  async accountLink(a: { account: string; refreshUrl: string; returnUrl: string }) {
    const x = await this.call('POST', 'account_links', { account: a.account, refresh_url: a.refreshUrl, return_url: a.returnUrl, type: 'account_onboarding' });
    return { url: x.url };
  }
  async loginLink(account: string) {
    const x = await this.call('POST', `accounts/${encodeURIComponent(account)}/login_links`);
    return { url: x.url };
  }
  async getAccount(account: string) {
    return toConnected(await this.call('GET', `accounts/${encodeURIComponent(account)}`));
  }
  verifyEvent(payload: string, signature: string) {
    return this.secrets.length && verifyStripeSignature(payload, signature, this.secrets) ? (JSON.parse(payload) as StripeEvent) : null;
  }
}

/* ---------- text messages ---------- */

export interface Sms {
  send(m: { to: string; text: string }): Promise<void>;
}
export class ConsoleSms implements Sms {
  sent: { to: string; text: string }[] = [];
  private quiet: boolean;
  constructor(quiet = false) {
    this.quiet = quiet;
  }
  async send(m: { to: string; text: string }) {
    this.sent.push(m);
    if (!this.quiet) console.log(`\n[sms] to ${m.to}: ${m.text}\n`);
  }
}
export class TwilioSms implements Sms {
  private sid: string;
  private token: string;
  private from: string;
  constructor(sid: string, token: string, from: string) {
    this.sid = sid;
    this.token = token;
    this.from = from;
  }
  async send(m: { to: string; text: string }) {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${this.sid}:${this.token}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: m.to, From: this.from, Body: m.text })
    });
    if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
