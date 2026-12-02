import { useState, type FormEvent } from 'react';
import './PasswordRecovery.css';

type Props = { apiBase: string; onBack: () => void };
type Step = 'request' | 'verify' | 'done';

export default function PasswordRecovery({ apiBase, onBack }: Props) {
  const [step, setStep] = useState<Step>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || step === 'done') return;
    setError('');
    if (step === 'verify' && (password.length < 8 || password.length > 72 || password !== confirmation)) {
      setError('Enter matching passwords between 8 and 72 characters.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(apiBase + (step === 'request' ? '/auth/password/request' : '/auth/password/reset'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(step === 'request'
          ? { email: email.trim().toLowerCase() }
          : { email: email.trim().toLowerCase(), code, newPassword: password }),
      });
      const body: { message?: string | string[] } = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(Array.isArray(body.message) ? body.message.join(', ') :
          body.message || 'Unable to complete password recovery.');
      }
      setStep(step === 'request' ? 'verify' : 'done');
      setCode('');
      setPassword('');
      setConfirmation('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not reach Blink. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="blink-recovery">
      <header className="blink-recovery-header">
        <a href="/login" onClick={event => { event.preventDefault(); onBack(); }} aria-label="Blink sign in">
          <img src="/blink-logo.png" alt="Blink" />
        </a>
      </header>
      <section className="blink-recovery-card" aria-labelledby="recovery-title">
        <div className="blink-recovery-icon" aria-hidden="true">✉</div>
        <p className="blink-recovery-eyebrow">ACCOUNT SECURITY</p>
        <h1 id="recovery-title">{step === 'done' ? 'Password changed' : 'Recover your Blink account'}</h1>
        <p className="blink-recovery-description">
          {step === 'request' && 'Enter your registered email. We will send an eight-digit recovery code.'}
          {step === 'verify' && 'If this email is registered, check your inbox for the eight-digit code. It expires after 15 minutes.'}
          {step === 'done' && 'Your password is updated. Sign in again on Web or Android with your new password.'}
        </p>
        {step !== 'done' && <form onSubmit={submit}>
          <label htmlFor="recovery-email">Email address</label>
          <input id="recovery-email" type="email" autoComplete="email" required maxLength={254}
            value={email} onChange={e => setEmail(e.target.value)} disabled={busy || step === 'verify'}
            placeholder="you@example.com" />
          {step === 'verify' && <>
            <label htmlFor="recovery-code">Recovery code</label>
            <input id="recovery-code" type="text" inputMode="numeric" autoComplete="one-time-code"
              required pattern="[0-9]{8}" minLength={8} maxLength={8}
              value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,8))}
              placeholder="8-digit code" />
            <label htmlFor="recovery-password">New password</label>
            <input id="recovery-password" type="password" autoComplete="new-password"
              required minLength={8} maxLength={72}
              value={password} onChange={e => setPassword(e.target.value)} />
            <label htmlFor="recovery-confirm">Confirm new password</label>
            <input id="recovery-confirm" type="password" autoComplete="new-password"
              required minLength={8} maxLength={72}
              value={confirmation} onChange={e => setConfirmation(e.target.value)} />
          </>}
          {error && <p className="blink-recovery-error" role="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : step === 'request' ? 'Email my recovery code' : 'Set new password'}
          </button>
        </form>}
        {step === 'verify' && <button className="blink-recovery-secondary" type="button"
          onClick={() => { setError(''); setStep('request'); }}>Request another code</button>}
        <button className="blink-recovery-back" type="button" onClick={onBack}>
          {step === 'done' ? 'Return to sign in' : 'Back to sign in'}
        </button>
      </section>
    </main>
  );
}
