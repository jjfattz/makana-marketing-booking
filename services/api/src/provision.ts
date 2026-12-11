/**
 * Starter content every new account gets: guest message templates, the Hawaii GET tax rate,
 * cancellation policies, default policy wording and waivers.
 */
import { AccountSettings, nowIso, type EmailTemplate } from '@makana/core';
import type { Platform } from '@makana/platform';
import { P } from './lib.ts';

const T = (id: string, name: string, when: string, channel: EmailTemplate['channel'], subject: string, body: string, sms = '', on = true, system = false): EmailTemplate => ({ id, name, when, channel, subject, body, sms, on, system, updatedAt: nowIso() });

export function defaultTemplates(account: string): EmailTemplate[] {
  const sign = `Mahalo,\nThe ${account} crew`;
  return [
    T('confirm', 'Booking confirmation', 'Right after payment', 'email', 'You’re booked: {{tour.name}} on {{booking.date}}', `Aloha {{customer.first_name}},\n\nYou’re booked on {{tour.name}} on {{booking.date}} at {{booking.time}} for {{booking.guests}}.\n\nCheck in 30 minutes early at {{tour.meeting_point}}. Your booking details are in the link below.\n\n{{manage_booking_url}}\n\n${sign}`),
    T('paylink', 'Payment link', 'Sent from point of sale', 'both', 'Complete your booking with {{account.name}}', `Aloha {{customer.first_name}},\n\nHere’s your secure payment link for {{tour.name}} on {{booking.date}} at {{booking.time}} ({{order.total}}):\n\n{{payment.link}}\n\nWe’re holding your seats for 15 minutes.\n\n${sign}`, 'Aloha {{customer.first_name}}! Pay for {{tour.name}} on {{booking.date}} here: {{payment.link}} – {{account.name}}'),
    T('remind24', 'Reminder, 24 hours before', '24 h before departure', 'email', 'Tomorrow: {{tour.name}} at {{booking.time}}', `Aloha {{customer.first_name}},\n\nSee you tomorrow for {{tour.name}} at {{booking.time}}. Check in 30 minutes early.\n\n${sign}`),
    T('remind2', 'Reminder, 2 hours before', '2 h before departure', 'sms', 'See you at {{tour.meeting_point}} at {{booking.checkin_time}}', '', 'Aloha {{customer.first_name}}! See you at {{tour.meeting_point}} at {{booking.checkin_time}} for {{tour.name}}. Reply HELP for help. – {{account.name}}'),
    T('weather', 'Weather reschedule', 'Sent when you cancel a session', 'both', 'Change to your {{tour.name}} booking', `Aloha {{customer.first_name}},\n\nOcean conditions mean we’ve cancelled {{tour.name}} on {{booking.date}} at {{booking.time}}. Your refund is on its way, or reply to pick a new date.\n\n${sign}`, 'Aloha {{customer.first_name}}, we’ve cancelled {{tour.name}} on {{booking.date}} for weather. Full refund on its way; reply for a new date. – {{account.name}}'),
    T('cancel', 'Cancellation', 'Booking cancelled', 'email', 'Your booking {{order.number}} was cancelled', `Aloha {{customer.first_name}},\n\nYour booking {{order.number}} for {{tour.name}} on {{booking.date}} is cancelled. Any refund goes back to your original payment method.\n\n${sign}`),
    T('refund', 'Refund issued', 'Refund processed', 'email', 'Your refund of {{refund.amount}} is on the way', `Aloha {{customer.first_name}},\n\nWe’ve refunded {{refund.amount}} for order {{order.number}}. It shows on your statement in 5 to 10 business days.\n\n${sign}`),
    T('thanks', 'Thank you + review request', '3 h after the tour ends', 'email', 'Mahalo for sailing with us, {{customer.first_name}}', `Aloha {{customer.first_name}},\n\nThanks for joining {{tour.name}}! If you had a great time, a quick review helps us a lot.\n\n${sign}`, '', false),
    T('voucher', 'Reseller voucher', 'Reseller sale confirmed', 'email', 'Voucher {{order.number}} · {{tour.name}}', `Voucher {{order.number}}\n\n{{tour.name}} on {{booking.date}} at {{booking.time}} for {{booking.guests}}.\n\nShow this voucher at check-in.`),
    T('login', 'Dashboard sign-in code', 'System · cannot be turned off', 'email', 'Your Makana sign-in code is {{code}}', 'Your Makana sign-in code is {{code}}. It expires in 10 minutes.', '', true, true)
  ];
}

export function defaultSettings(name: string, email = ''): AccountSettings {
  return AccountSettings.parse({
    supportEmail: email,
    email: { fromName: name, replyTo: email },
    taxes: {
      rates: [
        { id: 'get', name: 'Hawaii GET (Oʻahu)', desc: 'General excise tax, passed on to guests', rate: 0.04712, applies: 'Tours & activities, add-ons, fees', on: true },
        { id: 'get-wholesale', name: 'Hawaii GET (wholesale)', desc: 'Reseller sales between businesses', rate: 0.005, applies: 'Reseller invoices', on: false }
      ]
    },
    policies: {
      cancel: [
        { id: 'standard', name: 'Standard', tiers: [{ hours: 24, pct: 100 }, { hours: 12, pct: 50 }, { hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: 'Cancel 24 hours or more before departure for a full refund. Between 12 and 24 hours we refund 50%. Within 12 hours there is no refund.' },
        { id: 'flexible', name: 'Flexible', tiers: [{ hours: 2, pct: 100 }, { hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: 'Cancel up to 2 hours before for a full refund.' },
        { id: 'charter', name: 'Charter', tiers: [{ hours: 168, pct: 100 }, { hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: 'The 25% deposit is non-refundable. The balance is refundable 7 days or more before the charter.' }
      ],
      defaultCancel: 'standard',
      disclaimer: { title: 'Ocean safety disclaimer', html: '<p>Ocean activities carry risks, including changing conditions, marine life and slippery decks. Guests take part at their own risk and must follow crew instructions at all times.</p>' },
      cancelText: { title: 'Cancellation policy', html: '<p>Cancel 24 hours or more before departure for a full refund. Between 12 and 24 hours we refund 50%. Within 12 hours, and for no-shows, there is no refund.</p><p>If we cancel for weather or safety you choose a new date or a full refund.</p>' },
      privacy: { title: 'Privacy policy', html: '<p>We use your details only to run your tour, send your tickets and reminders, and contact you about changes. We never sell your information.</p>' },
      waivers: [
        { id: 'ocean', name: 'Ocean activities release', version: 3, html: '<p><b>Release of liability.</b> I understand that ocean activities involve risks including drowning, injury from marine life, and slips on wet surfaces.</p><p>I confirm that I and the minors I sign for are in good health and able to take part.</p>', fields: { dob: true, emergency: true, medical: false, photo: true, initials: false, id: false }, scope: 'all', tourIds: [], signed: 0 },
        { id: 'hiking', name: 'Hiking release', version: 2, html: '<p><b>Release of liability.</b> I understand that hiking on uneven ground carries a risk of falls, heat illness and injury.</p>', fields: { dob: true, emergency: true, medical: true, photo: true, initials: false, id: false }, scope: 'all', tourIds: [], signed: 0 }
      ]
    }
  });
}

/** Writes starter content for a new account. Safe to run twice: it only fills what's missing. */
export async function provisionAccount(p: Platform, accountId: string, name: string, email = '') {
  if (!(await p.db.get(P.settings(accountId)))) await p.db.set(P.settings(accountId), defaultSettings(name, email));
  for (const t of defaultTemplates(name)) if (!(await p.db.get(P.template(accountId, t.id)))) await p.db.set(P.template(accountId, t.id), t);
  if (!(await p.db.get(P.counter(accountId, 'orders')))) await p.db.set(P.counter(accountId, 'orders'), { next: 1001 });
}
