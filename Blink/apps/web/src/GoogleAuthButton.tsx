import { useEffect, useRef, useState } from 'react';
import './GoogleAuthButton.css';

const clientId = '552668166392-rb8ri7neueob8vgcq1q9maldbbmn32a2.apps.googleusercontent.com';
type User = { id: string; name: string; email: string; phoneNumber?: string; avatarKey?: string | null };
type Session = { accessToken: string; refreshToken?: string; user: User };
type Result = Partial<Session> & { requiresPhone?: boolean; requiresPassword?: boolean; message?: string | string[] };
type GoogleId = {
  initialize: (options: { client_id: string; callback: (result: { credential?: string }) => void; auto_select: boolean }) => void;
  renderButton: (element: HTMLElement, options: { theme: string; size: string; text: string; shape: string; width: number }) => void;
};
function googleId() {
  return (window as Window & { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
}
let loading: Promise<GoogleId> | undefined;
function loadGoogle(): Promise<GoogleId> {
  const existing = googleId();
  if (existing) return Promise.resolve(existing);
  if (!loading) loading = new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => { const id = googleId(); if (id) resolve(id); else reject(new Error('Google sign-in is unavailable.')); };
    script.onerror = () => { script.remove(); reject(new Error('Unable to load Google sign-in.')); };
    document.head.appendChild(script);
  }).catch((error: unknown) => { loading = undefined; throw error; });
  return loading;
}

export default function GoogleAuthButton({ apiBase, disabled, dark, onAuthenticated }: {
  apiBase: string; disabled: boolean; dark: boolean; onAuthenticated: (session: Session) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const [credential, setCredential] = useState('');
  const [step, setStep] = useState<'phone' | 'password' | null>(null);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestActive = useRef(false);
  const active = useRef(true);

  async function exchange(value: string, extra: Record<string, unknown> = {}) {
    if (requestActive.current || disabled) return;
    requestActive.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(apiBase + '/auth/google', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: value, ...extra }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await response.json() as Result;
      if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Google sign-in failed.');
      if (!active.current) return;
      if (data.requiresPhone) { setCredential(value); setStep('phone'); return; }
      if (data.requiresPassword) { setCredential(value); setStep('password'); return; }
      if (!data.accessToken || !data.user?.id) throw new Error('Invalid Blink session.');
      setCredential(''); setPassword(''); setStep(null);
      onAuthenticated({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user });
    } catch (e) { if (active.current) setError(e instanceof Error ? e.message : 'Google sign-in failed.'); }
    finally { requestActive.current = false; if (active.current) setBusy(false); }
  }

  const exchangeRef = useRef(exchange);
  useEffect(() => { exchangeRef.current = exchange; });
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    let cancelled = false;
    if (step) return;
    loadGoogle().then(id => {
      if (cancelled || !mount.current) return;
      id.initialize({ client_id: clientId, auto_select: false, callback: result => {
        if (!cancelled && result.credential) void exchangeRef.current(result.credential);
      } });
      mount.current.replaceChildren();
      id.renderButton(mount.current, { theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width: Math.min(360, Math.max(200, mount.current.clientWidth)) });
    }).catch(() => { if (!cancelled) setError('Google sign-in could not load. Check your connection and reload.'); });
    return () => { cancelled = true; };
  }, [dark, step]);

  return <section className="blink-google-auth" aria-label="Google authentication">
    {!step && <div ref={mount} className={disabled || busy ? 'google-button-host is-busy' : 'google-button-host'} aria-disabled={disabled || busy} />}
    {step === 'phone' && <div className="google-completion">
      <strong>Complete your Blink profile</strong>
      <label>Phone number<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel" placeholder="+880..." /></label>
      <label className="google-terms"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /> <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>
      <button className="submit-button" type="button" disabled={busy || disabled || !accepted || !/^\+?[0-9]{10,15}$/.test(phone.trim())} onClick={() => void exchange(credential, { phoneNumber: phone.trim(), acceptTerms: true })}>Create Blink account</button>
    </div>}
    {step === 'password' && <div className="google-completion">
      <strong>Link your existing Blink account</strong>
      <p>Confirm your current Blink password. This prevents someone else from linking your account.</p>
      <label>Blink password<input type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} /></label>
      <button type="button" className="submit-button" disabled={busy || disabled || !password} onClick={() => void exchange(credential, { password })}>Link and sign in</button>
    </div>}
    {step && <button type="button" className="text-link" disabled={busy} onClick={() => { setCredential(''); setStep(null); setPassword(''); setPhone(''); setAccepted(false); setError(''); }}>Cancel Google sign-in</button>}
    {busy && <p role="status">Connecting to Blink…</p>}
    {error && <p className="form-message form-error" role="alert">{error}</p>}
  </section>;
}
