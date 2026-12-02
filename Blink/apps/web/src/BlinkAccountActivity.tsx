import { useEffect, useState } from 'react';
import './BlinkAccountActivity.css';

type PageProps = {
  apiBase: string;
  accessToken: string;
  theme: 'light' | 'dark';
  onBack: () => void;
};
type NotificationProps = PageProps & { onOpen: (path: string) => void };
type SettingsProps = NotificationProps & { onToggleTheme: () => void; onLogout: () => void };
type RecordData = Record<string, unknown>;
type Notice = { title: string; description: string; route: string; category: string; time: string };

function record(value: unknown): RecordData {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordData : {};
}
function rows(value: unknown): RecordData[] {
  return Array.isArray(value) ? value.map(record) : [];
}
function txt(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}
function date(value: string): string {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : '';
}
function PageShell({ title, detail, theme, onBack, children }: PageProps & {
  title: string; detail: string; children: React.ReactNode;
}) {
  return <main className={'blink-account-page ' + theme}>
    <header className="blink-account-header">
      <button onClick={onBack} aria-label="Back to Blink Home">← Home</button>
      <a href="/home" onClick={event => { event.preventDefault(); onBack(); }}>
        <img src="/blink-logo.png" alt="Blink" />
      </a>
    </header>
    <section className="blink-account-content">
      <p className="blink-account-kicker">YOUR BLINK SPACE</p>
      <h1>{title}</h1>
      <p className="blink-account-intro">{detail}</p>
      {children}
    </section>
  </main>;
}
function useBlinkGet(apiBase: string, accessToken: string) {
  return async (path: string): Promise<unknown> => {
    const response = await fetch(apiBase + path, {
      headers: { Authorization: 'Bearer ' + accessToken },
      cache: 'no-store',
    });
    if (!response.ok) throw Error('Blink service returned HTTP ' + response.status);
    return response.json();
  };
}

export function BlinkWalletPage(props: PageProps) {
  const get = useBlinkGet(props.apiBase, props.accessToken);
  const [balance, setBalance] = useState<string | null>(null);
  const [history, setHistory] = useState<RecordData[]>([]);
  const [historyAvailable, setHistoryAvailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try {
      const profile = record(await get('/profile/me'));
      setBalance(profile.blinkPoints == null ? null : txt(profile.blinkPoints));
      try {
        const activity = record(await get('/profile/me/bp-activity'));
        setHistory(rows(activity.items));
        setHistoryAvailable(true);
      } catch {
        setHistory([]);
        setHistoryAvailable(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load your BP balance.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [props.accessToken, props.apiBase]);

  return <PageShell {...props} title="Your BP Wallet" detail="Real Blink Points earned through verified Blink activities.">
    <section className="blink-wallet-balance" aria-label="Current points">
      <span>✦ AVAILABLE BALANCE</span>
      <strong>{busy ? 'Loading…' : balance === null ? 'Unavailable' :
        Number.isFinite(Number(balance)) ? Number(balance).toLocaleString() + ' BP' : balance + ' BP'}</strong>
      <p>Balance comes directly from your Blink account.</p>
    </section>
    <div className="blink-account-section-head">
      <h2>Recorded rewards</h2>
      <button onClick={() => void load()} disabled={busy}>Refresh</button>
    </div>
    {error && <p className="blink-account-error" role="alert">{error}</p>}
    {!busy && !historyAvailable && <p className="blink-account-muted">
      The connected server does not support reward history yet. Your actual balance remains available.
    </p>}
    {historyAvailable && history.length === 0 && <p className="blink-account-muted">No recorded reward events yet.</p>}
    {history.map((item, index) => <article className="blink-account-item" key={txt(item.id, String(index))}>
      <div><small>{txt(item.type).replace(/_/g, ' ')}</small>
      <h3>{txt(item.description, 'Blink reward')}</h3>
      <p>{date(txt(item.createdAt))}</p></div>
      <strong>+{txt(item.amount, '0')} BP</strong>
    </article>)}
    <p className="blink-account-footnote">Wallet activity contains recorded task approvals, correct Secret guesses and Moment BP gifts. This is not a cash or withdrawal account.</p>
  </PageShell>;
}

export function BlinkNotificationsPage(props: NotificationProps) {
  const get = useBlinkGet(props.apiBase, props.accessToken);
  const [items, setItems] = useState<Notice[]>([]);
  const [unavailable, setUnavailable] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    const paths = ['/friends/requests/incoming','/inbox','/business-match/requests',
      '/business-match/meetings','/hearts/incoming','/irl/invitations'];
    const responses = await Promise.all(paths.map(async path => {
      try { return await get(path); } catch { return null; }
    }));
    const failures = responses.filter(x => x === null).length;
    setUnavailable(failures);
    if (failures === responses.length) {
      setItems([]);
      setError('Could not load Blink activity. Check your connection and sign in again.');
      setBusy(false);
      return;
    }

    const next: Notice[] = [];
    const push = (title: string, description: string, route: string, category: string, timestamp: unknown) =>
      next.push({ title, description, route, category, time: txt(timestamp) });
    for (const request of rows(responses[0])) {
      push(txt(record(request.sender).name, 'Someone') + ' sent a friend request',
        'Accept or decline your connection request.', '/connections', 'Friends', request.createdAt);
    }
    for (const chat of rows(responses[1])) {
      const unread = Number(chat.unreadCount ?? 0);
      if (!Number.isFinite(unread) || unread <= 0) continue;
      const author = chat.isGroup === true
        ? txt(chat.groupName, 'Group conversation') : txt(record(chat.otherUser).name, 'A friend');
      push(unread + ' unread message' + (unread === 1 ? '' : 's') + ' from ' + author,
        'Open Inbox to view and reply.', '/inbox', 'Inbox', chat.updatedAt);
    }
    for (const request of rows(responses[2])) {
      if (request.direction !== 'incoming') continue;
      push('Business connection request',
        txt(record(request.profile).name, 'A business') + ' wants to connect.',
        '/business-match', 'Business', request.createdAt);
    }
    for (const meeting of rows(responses[3])) {
      if (meeting.role !== 'attendee' || meeting.status !== 'PENDING') continue;
      push('Business meeting invitation', txt(meeting.title, 'Meeting') + ' · ' +
        txt(meeting.counterpartName, 'Business partner'),
        '/business-dashboard', 'Meeting', meeting.createdAt);
    }
    for (const heart of rows(responses[4])) {
      if (heart.status !== 'PENDING') continue;
      push('Someone sent you a Blink Heart', 'A private Heart is waiting for your response.',
        '/hearts', 'Hearts', heart.createdAt);
    }
    const now = Date.now();
    for (const invitation of rows(responses[5])) {
      const plan = record(invitation.plan);
      const start = Date.parse(txt(plan.startsAt));
      if (Number.isFinite(start) && start < now) continue;
      push('You are invited to an IRL plan', txt(plan.title, 'A Blink meetup') + ' · ' +
        txt(plan.place, 'Location to be confirmed'), '/irl', 'IRL', invitation.createdAt);
    }
    next.sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
    setItems(next);
    setBusy(false);
  }
  useEffect(() => { void load(); }, [props.accessToken, props.apiBase]);

  return <PageShell {...props} title="Notifications" detail="Live requests, unread conversations, invitations, Hearts and upcoming plans.">
    <div className="blink-account-section-head">
      <h2>Your updates {busy ? '' : '(' + items.length + ')'}</h2>
      <button onClick={() => void load()} disabled={busy}>Refresh</button>
    </div>
    {busy && <p className="blink-account-muted" role="status">Loading current activity…</p>}
    {error && <p className="blink-account-error" role="alert">{error}</p>}
    {unavailable > 0 && !busy && <p className="blink-account-muted">
      {unavailable} activity {unavailable === 1 ? 'source is' : 'sources are'} unavailable. Try refreshing.
    </p>}
    {!busy && !error && items.length === 0 &&
      <p className="blink-account-muted">All caught up — no new actionable updates.</p>}
    {items.map((item, index) => <button className="blink-account-item blink-account-link"
      onClick={() => props.onOpen(item.route)} key={item.category + item.time + index}>
      <div><small>{item.category.toUpperCase()}</small>
      <h3>{item.title}</h3>
      <p>{item.description}</p>
      <p>{date(item.time)}</p></div><span aria-hidden="true">→</span>
    </button>)}
    <p className="blink-account-footnote">These updates reflect live service data, not push notifications or a permanent read/unread event history.</p>
  </PageShell>;
}


export function BlinkSettingsPage(props: SettingsProps) {
  const options = [
    { icon: '👤', title: 'My profile', detail: 'Edit how people see you on Blink.', route: '/profile' },
    { icon: '🤝', title: 'Business profile', detail: 'Manage your Blink Business details.', route: '/business-match/settings' },
    { icon: '🎯', title: 'Creator dashboard', detail: 'Manage your published tasks and participant reviews.', route: '/creator-dashboard' },
    { icon: '🔔', title: 'Notifications', detail: 'View actionable requests, messages and invitations.', route: '/notifications' },
    { icon: '✦', title: 'BP Wallet', detail: 'See your actual Blink Points and recorded rewards.', route: '/wallet' },
  ];
  return <PageShell {...props} title="Settings" detail="Your account, appearance and Blink features — all in one place.">
    <div className="blink-account-section-head"><h2>Account & preferences</h2></div>
    {options.map(option => <button key={option.title}
      className="blink-account-item blink-account-link"
      onClick={() => props.onOpen(option.route)}>
      <span className="blink-settings-icon" aria-hidden="true">{option.icon}</span>
      <div><h3>{option.title}</h3><p>{option.detail}</p></div>
      <span aria-hidden="true">→</span>
    </button>)}
    <button className="blink-account-item blink-account-link" onClick={props.onToggleTheme}>
      <span className="blink-settings-icon" aria-hidden="true">🌓</span>
      <div><h3>Theme and appearance</h3>
      <p>Switch to {props.theme === 'light' ? 'dark' : 'light'} mode. Your choice is saved in this browser.</p></div>
      <span aria-hidden="true">→</span>
    </button>
    <button className="blink-account-item blink-account-link" onClick={props.onLogout}>
      <span className="blink-settings-icon" aria-hidden="true">↪</span>
      <div><h3>Log out</h3><p>End your Blink session on this browser.</p></div>
      <span aria-hidden="true">→</span>
    </button>
  </PageShell>;
}
