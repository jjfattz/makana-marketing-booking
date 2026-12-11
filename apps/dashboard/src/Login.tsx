import { useRef, useState } from 'react';
import { placeholderSvg } from '@makana/themes/placeholders';
import { startSignIn, verifySignIn } from './api.ts';
import { Btn, Callout, Field, Icon, Link, Logo } from './ui.tsx';

export function Login() {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const send = async () => {
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter your work email address');
    setBusy(true);
    try {
      const r = await startSignIn(email.trim());
      setDevCode(r.devCode ?? null);
      setDigits(Array(6).fill(''));
      setStep('code');
      setTimeout(() => boxes.current[0]?.focus(), 30);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (code = digits.join('')) => {
    setError(null);
    if (code.length < 6) return setError('Enter all 6 digits');
    setBusy(true);
    try {
      await verifySignIn(email.trim(), code);
    } catch (e) {
      setError((e as Error).message);
      setDigits(Array(6).fill(''));
      setTimeout(() => boxes.current[0]?.focus(), 30);
    } finally {
      setBusy(false);
    }
  };
  const setDigit = (i: number, v: string) => {
    const clean = v.replace(/\D/g, '');
    if (clean.length > 1) {
      const all = clean.slice(0, 6).split('');
      const next = Array.from({ length: 6 }, (_, j) => all[j] ?? '');
      setDigits(next);
      if (all.length === 6) verify(next.join(''));
      else boxes.current[all.length]?.focus();
      return;
    }
    const next = [...digits];
    next[i] = clean;
    setDigits(next);
    if (clean && i < 5) boxes.current[i + 1]?.focus();
    if (next.every(Boolean)) verify(next.join(''));
  };

  return (
    <div className="auth">
      <div className="auth-art">
        <span dangerouslySetInnerHTML={{ __html: placeholderSvg('sunset', 'scene') }} style={{ display: 'contents' }} />
        <span className="brand" style={{ padding: 0 }}>
          <Logo />
          <span className="brand-name" style={{ color: '#fff' }}>
            Makana<small>Booking & sites</small>
          </span>
        </span>
        <p className="q">Tours, bookings and websites in one place.</p>
      </div>
      <div className="auth-form">
        <form
          className="auth-box"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            step === 'email' ? send() : verify();
          }}
        >
          {step === 'email' ? (
            <>
              <div>
                <h1>Sign in</h1>
                <p className="muted" style={{ marginTop: 6 }}>
                  We’ll email you a 6-digit code. There’s no password to remember.
                </p>
              </div>
              <Field label="Work email">
                <input className="in" type="email" autoComplete="email" placeholder="you@business.com" value={email} onChange={(e) => setEmail(e.target.value)} style={{ height: 46 }} autoFocus />
              </Field>
              {error && <Callout tone="danger" icon="alert">{error}</Callout>}
              <Btn kind="primary" size="lg" cls="block" type="submit" busy={busy}>
                Email me a code
              </Btn>
              <p className="muted" style={{ fontSize: 13.5, textAlign: 'center' }}>
                New to Makana?{' '}
                <Link to="/request-access">
                  <span style={{ color: 'var(--accent-text)', fontWeight: 600 }}>Request access</span>
                </Link>
              </p>
            </>
          ) : (
            <>
              <div>
                <h1>Check your email</h1>
                <p className="muted" style={{ marginTop: 6 }}>
                  If <b style={{ color: 'var(--ink)' }}>{email}</b> has a Makana account, we sent it a code. It works for 10 minutes.
                </p>
              </div>
              <div className="otp">
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      boxes.current[i] = el;
                    }}
                    inputMode="numeric"
                    maxLength={i === 0 ? 6 : 1}
                    aria-label={`Digit ${i + 1}`}
                    autoComplete={i ? 'off' : 'one-time-code'}
                    value={d}
                    onChange={(e) => setDigit(i, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !d && i > 0) boxes.current[i - 1]?.focus();
                    }}
                    onPaste={(e) => {
                      e.preventDefault();
                      setDigit(i, e.clipboardData.getData('text'));
                    }}
                  />
                ))}
              </div>
              {error && <Callout tone="danger" icon="alert">{error}</Callout>}
              <Btn kind="primary" size="lg" cls="block" type="submit" busy={busy}>
                Sign in
              </Btn>
              <div className="row between" style={{ fontSize: 13.5 }}>
                <a href="#" className="muted" onClick={(e) => (e.preventDefault(), setStep('email'), setError(null))}>
                  Use a different email
                </a>
                <a
                  href="#"
                  style={{ color: 'var(--accent-text)', fontWeight: 600 }}
                  onClick={async (e) => {
                    e.preventDefault();
                    await send();
                    setSent(true);
                  }}
                >
                  {sent ? 'Sent again' : 'Resend code'}
                </a>
              </div>
              {devCode && (
                <p className="sample-note">
                  <Icon n="info" cls="sm" />
                  Local development: your code is <b style={{ color: 'var(--ink)', letterSpacing: '.08em' }}>{devCode}</b>
                </p>
              )}
            </>
          )}
        </form>
      </div>
    </div>
  );
}
