/** Outgoing email. SendGrid in production; a console mailer locally that also keeps what it sent. */

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** A SendGrid dynamic template, used instead of subject/text/html when set. */
  templateId?: string;
  data?: Record<string, unknown>;
  /** Groups messages in SendGrid stats, e.g. "sign-in-code". */
  category?: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export class ConsoleMailer implements Mailer {
  sent: Mail[] = [];
  private quiet: boolean;
  constructor(quiet = false) {
    this.quiet = quiet;
  }
  async send(mail: Mail) {
    this.sent.push(mail);
    if (!this.quiet) console.log(`\n[mail] to ${mail.to}: ${mail.subject}\n${mail.text}\n`);
  }
}

export class SendGridMailer implements Mailer {
  private apiKey: string;
  private from: { email: string; name?: string };
  constructor(apiKey: string, from: { email: string; name?: string }) {
    this.apiKey = apiKey;
    this.from = from;
  }
  async send(mail: Mail) {
    const body: Record<string, unknown> = {
      from: this.from,
      personalizations: [{ to: [{ email: mail.to }], ...(mail.templateId ? { dynamic_template_data: mail.data ?? {} } : {}) }],
      categories: mail.category ? [mail.category] : undefined,
      tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false } }
    };
    if (mail.templateId) body.template_id = mail.templateId;
    else {
      body.subject = mail.subject;
      body.content = [{ type: 'text/plain', value: mail.text }, ...(mail.html ? [{ type: 'text/html', value: mail.html }] : [])];
    }
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`SendGrid ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
