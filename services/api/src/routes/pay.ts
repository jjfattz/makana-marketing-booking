/**
 * The page a guest opens from a payment link: their order, the seat-hold timer and a card form.
 * Locally it takes Stripe test card numbers; in production the card field is Stripe Elements.
 */
import { Hono } from 'hono';
import { fmtDay, fmtLong, money, nowIso, time12, type Account, type Booking, type Order, type Tour } from '@makana/core';
import { clientIp, type Platform } from '@makana/platform';
import { P, readToken } from '../lib.ts';
import { chargeCard, guestWords, manageKey, markPaid, maskCard, scopeOf, settingsOf } from '../booking.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const deviceOf = (ua: string) => (/iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /mac os/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : 'Browser');

function shell(title: string, body: string, extra = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;color:#18181b;background:#f4f4f5}
.w{max-width:520px;margin:0 auto;padding:28px 16px 48px}.brand{font-weight:700;font-size:17px;margin-bottom:18px}
.card{background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:18px;margin-bottom:14px}
h1{font-size:22px;margin:0 0 4px;letter-spacing:-.01em}.muted{color:#71717a}.sm{font-size:13px}
.ln{display:flex;justify-content:space-between;gap:12px;padding:3px 0}.ln b{font-weight:600}.tot{border-top:1px solid #e4e4e7;margin-top:8px;padding-top:8px;font-weight:700;font-size:16px}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 5px}input{width:100%;height:44px;border:1px solid #d4d4d8;border-radius:10px;padding:0 12px;font:inherit;background:#fff}
input:focus{outline:2px solid #3f3f46;outline-offset:-1px}.g{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
button{width:100%;height:48px;margin-top:16px;border:0;border-radius:10px;background:#27272a;color:#fff;font:600 16px/1 inherit;cursor:pointer}button[disabled]{opacity:.6;cursor:default}
.err{color:#b91c1c;font-size:13.5px;margin-top:10px;min-height:1em}.hold{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:14px}
.ok{width:52px;height:52px;border-radius:50%;background:#dcfce7;color:#15803d;display:grid;place-items:center;font-size:26px;margin-bottom:10px}
#card-el{border:1px solid #d4d4d8;border-radius:10px;padding:13px 12px}
</style>${extra}</head><body><div class="w">${body}<p class="muted sm" style="text-align:center;margin-top:18px">Secure payment · powered by Makana and Stripe</p></div></body></html>`;
}

function summary(o: Order) {
  const rows = o.lines
    .map(
      (l) => `<div style="margin-bottom:10px"><b>${esc(l.tourName)}</b><div class="muted sm">${esc(fmtDay(l.date))} · ${esc(time12(l.time))}</div>
      ${l.tickets
        .filter((t) => t.qty)
        .map((t) => `<div class="ln sm"><span>${t.qty} × ${esc(t.name)}</span><span>${money(t.qty * t.price, true)}</span></div>`)
        .join('')}${l.addons
        .filter((a) => a.qty)
        .map((a) => `<div class="ln sm"><span>${a.qty} × ${esc(a.name)}</span><span>${money(a.qty * a.price, true)}</span></div>`)
        .join('')}</div>`
    )
    .join('');
  const t = o.totals;
  const gift = (o.giftcards ?? []).reduce((s, g) => s + g.amount, 0);
  return `${rows}
    ${t.fees ? `<div class="ln sm muted"><span>Fees</span><span>${money(t.fees, true)}</span></div>` : ''}
    ${t.adjust ? `<div class="ln sm muted"><span>Adjustments</span><span>${money(t.adjust, true)}</span></div>` : ''}
    ${o.discounts?.length ? o.discounts.map((d) => `<div class="ln sm muted"><span>${esc(d.name)}</span><span>${money(-d.amount, true)}</span></div>`).join('') : t.discount ? `<div class="ln sm muted"><span>Discount</span><span>${money(-t.discount, true)}</span></div>` : ''}
    ${t.tax ? `<div class="ln sm muted"><span>Taxes</span><span>${money(t.tax, true)}</span></div>` : ''}
    ${(o.giftcards ?? []).map((g) => `<div class="ln sm muted"><span>Gift card ${esc(maskCard(g.code))}</span><span>${money(-g.amount, true)}</span></div>`).join('')}
    ${o.paid - gift ? `<div class="ln sm muted"><span>Already paid</span><span>${money(-(o.paid - gift), true)}</span></div>` : ''}
    <div class="ln tot"><span>Due now</span><span>${money(t.total - o.paid, true)}</span></div>`;
}

export function payRoutes(p: Platform) {
  const r = new Hono();
  const hits = new Map<string, { n: number; until: number }>();
  const limited = (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.until < now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { n: 1, until: now + 10 * 60_000 });
      return false;
    }
    return ++h.n > 8;
  };

  async function load(token: string) {
    if (!/^[\w-]{16,64}$/.test(token)) return null;
    const ref = await p.db.get<{ accountId: string; orderId: string }>(P.payLink(token));
    if (!ref) return null;
    const [acct, o] = await p.db.getMany<any>([P.account(ref.accountId), P.order(ref.accountId, ref.orderId)]);
    if (!acct || !o) return null;
    return { a: acct as Account, o: o as Order };
  }

  r.get('/pay/:token', async (c) => {
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex');
    c.header('referrer-policy', 'no-referrer');
    const x = await load(c.req.param('token'));
    if (!x) return c.html(shell('Payment link', `<div class="card"><h1>This link isn’t valid</h1><p class="muted">Check the link in your email or text, or contact the business you booked with.</p></div>`), 404);
    const { a, o } = x;
    const head = `<div class="brand">${esc(a.name)}</div>`;
    if (o.status === 'paid' || o.paid >= o.totals.total) return c.html(shell(`Paid · ${a.name}`, `${head}<div class="card"><div class="ok">✓</div><h1>You’re all paid</h1><p class="muted">Order #${esc(o.id)}. Your confirmation and tickets were emailed to ${esc(o.customer.email || 'you')}.</p></div><div class="card">${summary(o)}</div>`));
    if (o.status === 'cancelled' || (o.payLink && Date.parse(o.payLink.expiresAt) < Date.now())) return c.html(shell(`Expired · ${a.name}`, `${head}<div class="card"><h1>This payment link has expired</h1><p class="muted">Contact ${esc(a.name)}${a.contactEmail ? ` at ${esc(a.contactEmail)}` : ''} for a new link.</p></div>`), 410);
    if (o.payLink && !o.payLink.openedAt) {
      const at = nowIso();
      const device = deviceOf(c.req.header('user-agent') ?? '');
      await p.db.update(P.order(a.id, o.id), { payLink: { ...o.payLink, openedAt: at, device }, timeline: [...o.timeline, { ic: 'eye', text: `Payment link opened on ${device}`, at, by: '' }] });
    }
    const settings = await settingsOf(p, a.id);
    const hold = o.payLink?.holdUntil && Date.parse(o.payLink.holdUntil) > Date.now() ? o.payLink.holdUntil : null;
    const stripe = p.payments.kind === 'stripe';
    const pk = process.env.STRIPE_PUBLISHABLE_KEY ?? '';
    const cardFields = stripe
      ? `<label>Card</label><div id="card-el"></div>`
      : `<label for="n">Card number</label><input id="n" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242" required>
         <div class="g"><div><label for="e">Expiry</label><input id="e" autocomplete="cc-exp" placeholder="MM/YY" required></div><div><label for="v">CVC</label><input id="v" inputmode="numeric" autocomplete="cc-csc" placeholder="123" required></div><div><label for="z">ZIP</label><input id="z" autocomplete="postal-code" placeholder="96815"></div></div>
         <p class="muted sm" style="margin-top:8px">Test mode: use 4242 4242 4242 4242, any future date and any CVC.</p>`;
    const due = o.totals.total - o.paid;
    const body = `${head}
      <div class="card"><h1>Pay ${money(due, true)}</h1><p class="muted" style="margin:0">Order #${esc(o.id)} for ${esc(o.customer.name)}</p></div>
      ${hold ? `<div class="hold" id="hold" data-until="${esc(hold)}">Your seats are held for <b id="left">${settings.checkout.holdMinutes}:00</b>. Pay before then to keep them.</div>` : ''}
      <div class="card">${summary(o)}</div>
      <form class="card" id="f" novalidate>${cardFields}<button id="b" type="submit">Pay ${money(due, true)}</button><div class="err" id="err" role="alert"></div></form>`;
    const script = `<script${stripe ? ' src="https://js.stripe.com/v3/"' : ''}></script><script>
      (function(){
        var h=document.getElementById('hold');
        if(h){var u=Date.parse(h.dataset.until);var t=setInterval(function(){var s=Math.max(0,Math.round((u-Date.now())/1000));document.getElementById('left').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');if(!s){clearInterval(t);h.textContent='Your seat hold ended. You can still pay if seats are available.';}},1000);}
        var f=document.getElementById('f'),b=document.getElementById('b'),err=document.getElementById('err');
        ${stripe ? `var st=Stripe(${JSON.stringify(pk)});var el=st.elements().create('card',{hidePostalCode:false});el.mount('#card-el');` : ''}
        f.addEventListener('submit',async function(e){e.preventDefault();err.textContent='';b.disabled=true;b.textContent='Processing…';
          try{
            var payload;
            ${stripe ? `var pm=await st.createPaymentMethod({type:'card',card:el});if(pm.error)throw new Error(pm.error.message);payload={paymentMethod:pm.paymentMethod.id};` : `payload={card:{number:document.getElementById('n').value,exp:document.getElementById('e').value,cvc:document.getElementById('v').value,zip:document.getElementById('z').value}};`}
            var send=async function(x){var r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(x)});return{r:r,j:await r.json().catch(function(){return{}})};};
            var res=await send(payload);
            ${stripe ? `var act=res.j.error&&res.j.error.details;if(res.r.status===402&&act&&act.action==='authenticate'){var h3=await st.handleCardAction(act.clientSecret);if(h3.error)throw new Error(h3.error.message);res=await send({paymentIntent:h3.paymentIntent.id});}` : ''}
            if(!res.r.ok)throw new Error((res.j.error&&res.j.error.message)||'The payment didn’t go through.');
            location.reload();
          }catch(x){err.textContent=x.message;b.disabled=false;b.textContent=${JSON.stringify(`Pay ${money(due, true)}`)};}
        });
      })();</script>`;
    return c.html(shell(`Pay ${a.name}`, body + script));
  });

  r.post('/pay/:token', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (limited(`${ip}:${c.req.param('token')}`)) return c.json({ error: { message: 'Too many attempts. Wait a few minutes and try again.' } }, 429);
    const x = await load(c.req.param('token'));
    if (!x) return c.json({ error: { message: 'This link isn’t valid' } }, 404);
    const { a, o } = x;
    if (o.status === 'cancelled' || (o.payLink && Date.parse(o.payLink.expiresAt) < Date.now())) return c.json({ error: { message: 'This payment link has expired' } }, 410);
    if (o.paid >= o.totals.total) return c.json({ ok: true });
    const b = (await c.req.json().catch(() => ({}))) as { card?: { number: string; exp: string; cvc: string; zip?: string }; paymentMethod?: string; paymentIntent?: string };
    const due = o.totals.total - o.paid;
    const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 100) : undefined);
    const charge = await chargeCard(p, a.id, { amount: due, description: `${a.name} · order #${o.id}`, card: b.card, paymentMethod: str(b.paymentMethod), paymentIntent: str(b.paymentIntent), moto: false, scope: scopeOf(o) });
    await markPaid(p, a.id, o.id, { method: `${charge.brand[0]!.toUpperCase()}${charge.brand.slice(1)} ··${charge.last4} · payment link`, amount: due, paymentId: charge.id, record: charge.record, by: o.customer.name, device: deviceOf(c.req.header('user-agent') ?? '') });
    return c.json({ ok: true });
  });

  /** A guest's booking: when and where to go, who's coming, what's paid. Opened from the link in their emails. */
  r.get('/b/:token', async (c) => {
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex');
    c.header('referrer-policy', 'no-referrer');
    const ref = readToken<{ a: string; o: string }>(manageKey(p), c.req.param('token'));
    const [acct, o] = ref ? await p.db.getMany<any>([P.account(ref.a), P.order(ref.a, ref.o)]) : [null, null];
    if (!ref || !acct || !o) return c.html(shell('Your booking', `<div class="card"><h1>This link isn’t valid</h1><p class="muted">Check the link in your email, or contact the business you booked with.</p></div>`), 404);
    const a = acct as Account;
    const order = o as Order;
    const bookings = await p.db.list<Booking>(P.bookings(a.id), { where: [['orderId', '==', order.id]] });
    const tours = await p.db.getMany<Tour>([...new Set(order.lines.map((l) => l.tourId))].map((id) => P.tour(a.id, id)));
    const tourOf = (id: string) => tours.find((t) => t?.id === id) ?? null;
    const lines = order.lines
      .map((l, i) => {
        const b = bookings.find((x) => x.id === `${order.id}-${i + 1}`) ?? bookings.find((x) => x.tourId === l.tourId && x.date === l.date && x.time === l.time);
        const t = tourOf(l.tourId);
        const [h, m] = l.time.split(':').map(Number);
        const ci = Math.max(0, h! * 60 + m! - (t?.bookingRules.checkinMinutes ?? 30));
        const checkin = time12(`${String(Math.floor(ci / 60)).padStart(2, '0')}:${String(ci % 60).padStart(2, '0')}`);
        const cancelled = b?.status === 'cancelled';
        return `<div class="card"><div class="muted sm">Booking #${esc(b?.id ?? `${order.id}-${i + 1}`)}${cancelled ? ' · <b style="color:#b91c1c">Cancelled</b>' : ''}</div>
          <h1 style="margin-top:4px">${esc(l.tourName)}</h1>
          <p style="margin:0 0 10px"><b>${esc(fmtLong(l.date, true))}</b> at <b>${esc(time12(l.time))}</b> · ${esc(guestWords(l))}</p>
          ${t && !cancelled ? `<div style="background:#f4f4f5;border-radius:10px;padding:10px 12px"><b>Check in by ${esc(checkin)}</b><div class="sm">${esc(t.location.name || t.location.address)}</div>${t.location.address && t.location.name ? `<div class="muted sm">${esc(t.location.address)}</div>` : ''}${t.location.notes ? `<div class="muted sm" style="margin-top:4px">${esc(t.location.notes)}</div>` : ''}</div>` : ''}
        </div>`;
      })
      .join('');
    const due = order.totals.total - order.paid;
    const pay = due > 0 && order.status !== 'cancelled' && order.payLink && Date.parse(order.payLink.expiresAt) > Date.now() ? `<a href="${esc(order.payLink.url)}" style="display:block;text-align:center;text-decoration:none"><button type="button">Pay ${money(due, true)}</button></a>` : '';
    const contact = [a.contactEmail, a.phone].filter(Boolean).map((x) => esc(x)).join(' · ');
    return c.html(
      shell(
        `Your booking · ${a.name}`,
        `<div class="brand">${esc(a.name)}</div>
        <p class="muted" style="margin:-8px 0 14px">Order #${esc(order.id)} for ${esc(order.customer.name)}</p>
        ${lines}
        <div class="card">${summary(order).replace('Due now', due > 0 ? 'Still to pay' : 'Balance')}${pay}</div>
        <div class="card sm"><b>Need to change something?</b><p class="muted" style="margin:4px 0 0">Reply to your confirmation email${contact ? ` or contact ${contact}` : ''}. Quote order #${esc(order.id)}.</p></div>`
      ).replace('Secure payment · powered by Makana and Stripe', 'Powered by Makana')
    );
  });

  return r;
}
