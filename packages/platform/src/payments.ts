/**
 * Card payments and text messages.
 * Payments: Stripe in production (PaymentIntents on the operator's connected account); a fake
 * locally that accepts Stripe's test card numbers. Texts: Twilio in production; a console
 * sender locally that keeps what it sent.
 */
import { randomBytes } from 'node:crypto';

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
  /** The operator's connected Stripe account. */
  account?: string;
  /** Makana's fee in cents, taken as an application fee. */
  fee?: number;
  /** Staff typed the card in (phone sales). Off when the guest pays on the payment page. */
  moto?: boolean;
}
export interface ChargeResult {
  id: string;
  brand: string;
  last4: string;
}
export class PaymentError extends Error {
  status = 402;
}
export interface Payments {
  /** "fake" locally, "stripe" in production. */
  kind: 'fake' | 'stripe';
  charge(c: ChargeInput): Promise<ChargeResult>;
  refund(r: { payment: string; amount: number; account?: string }): Promise<{ id: string }>;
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

/** Accepts Stripe's test cards: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined. */
export class FakePayments implements Payments {
  kind = 'fake' as const;
  charges: (ChargeInput & ChargeResult)[] = [];
  refunds: { payment: string; amount: number; id: string }[] = [];
  async charge(c: ChargeInput): Promise<ChargeResult> {
    if (c.amount <= 0) throw new PaymentError('Nothing to charge');
    if (c.paymentMethod) {
      const r = { id: `pi_test_${randomBytes(8).toString('hex')}`, brand: 'Visa', last4: '4242' };
      this.charges.push({ ...c, ...r });
      return r;
    }
    const n = (c.card?.number ?? '').replace(/\D/g, '');
    if (!luhn(n)) throw new PaymentError('That card number isn’t valid. Check it and try again.');
    if (n === '4000000000000002') throw new PaymentError('The card was declined.');
    const [mm, yy] = (c.card?.exp ?? '').split('/').map((x) => Number(x.trim()));
    if (!mm || mm > 12 || yy === undefined || Number.isNaN(yy)) throw new PaymentError('Enter the expiry as MM / YY.');
    const exp = new Date(2000 + (yy % 100), mm, 1);
    if (exp.getTime() < Date.now()) throw new PaymentError('The card has expired.');
    if (!/^\d{3,4}$/.test(c.card?.cvc ?? '')) throw new PaymentError('Enter the 3 or 4 digit security code.');
    const r = { id: `pi_test_${randomBytes(8).toString('hex')}`, brand: brandOf(n), last4: n.slice(-4) };
    this.charges.push({ ...c, ...r });
    return r;
  }
  async refund(r: { payment: string; amount: number }) {
    const out = { ...r, id: `re_test_${randomBytes(8).toString('hex')}` };
    this.refunds.push(out);
    return { id: out.id };
  }
}

/** Stripe through its REST API. Card numbers never reach Makana: the dashboard collects them with Stripe Elements. */
export class StripePayments implements Payments {
  kind = 'stripe' as const;
  private key: string;
  constructor(key: string) {
    this.key = key;
  }
  private async call(path: string, form: Record<string, string>, account?: string) {
    const res = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/x-www-form-urlencoded', ...(account ? { 'stripe-account': account } : {}) },
      body: new URLSearchParams(form)
    });
    const json = (await res.json()) as any;
    if (!res.ok) throw new PaymentError(json?.error?.message ?? `Stripe error ${res.status}`);
    return json;
  }
  async charge(c: ChargeInput): Promise<ChargeResult> {
    if (!c.paymentMethod) throw new PaymentError('Card details must come from Stripe’s secure card field.');
    const pi = await this.call(
      'payment_intents',
      {
        amount: String(c.amount),
        currency: c.currency.toLowerCase(),
        description: c.description,
        payment_method: c.paymentMethod,
        confirm: 'true',
        'expand[0]': 'latest_charge',
        ...(c.moto ? { 'payment_method_options[card][moto]': 'true' } : {}),
        ...(c.fee ? { application_fee_amount: String(c.fee) } : {})
      },
      c.account
    );
    if (pi.status !== 'succeeded') throw new PaymentError('The payment didn’t go through.');
    const card = pi.latest_charge?.payment_method_details?.card ?? {};
    return { id: pi.id, brand: card.brand ?? 'card', last4: card.last4 ?? '' };
  }
  async refund(r: { payment: string; amount: number; account?: string }) {
    const re = await this.call('refunds', { payment_intent: r.payment, amount: String(r.amount) }, r.account);
    return { id: re.id };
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
