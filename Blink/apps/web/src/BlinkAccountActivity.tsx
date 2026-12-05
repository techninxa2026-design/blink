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
  const [items,setItems]=useState<RecordData[]>([]);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [unread,setUnread]=useState(0);
  const [cursor,setCursor]=useState('');
  const [onlyUnread,setOnlyUnread]=useState(false);
  async function request(path:string,method='GET'){
    const response=await fetch(props.apiBase+path,{method,headers:{Authorization:'Bearer '+props.accessToken},cache:'no-store'});
    if(!response.ok)throw Error('Blink service returned HTTP '+response.status);
    return record(await response.json());
  }
  async function load(more=false,silent=false){
    if(!silent)setBusy(true);
    setError('');
    try{
      const data=await request('/notifications'+(more&&cursor?'?before='+encodeURIComponent(cursor):''));
      const next=rows(data.items);
      setItems(previous=>more?[...previous,...next.filter(x=>!previous.some(y=>y.id===x.id))]:next);
      setUnread(Number(data.unreadCount||0));setCursor(txt(data.nextCursor));
    }catch(err){setError(err instanceof Error?err.message:'Unable to load notifications.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    void load();
    const timer=window.setInterval(()=>{if(!document.hidden)void load(false,true);},6000);
    return()=>window.clearInterval(timer);
  },[props.apiBase,props.accessToken]);
  function destination(item:RecordData){
    const id=encodeURIComponent(txt(item.entityId));
    switch(txt(item.target)){
      case 'chat': return id?'/inbox/'+id:'/inbox';
      case 'reel': return id?'/reels/'+id:'/reels';
      case 'exchange':case 'exchange-chat':return id?'/Exchange/'+id:'/Exchange';
      case 'task':return id?'/tasks/'+id:'/tasks';
      case 'task-reviews':return id?'/creator-dashboard/reviews/'+id:'/creator-dashboard';
      case 'heart':return '/hearts';
      case 'irl':case 'irl-chat':return '/irl';
      case 'checkins':return '/checkins';
      case 'secrets':return '/secrets';
      case 'friends':case 'friend-requests':return '/connections';
      case 'business':case 'business-chat':return '/business-match';
      case 'meetings':return '/business-dashboard';
      case 'inbox':return '/inbox';
      default:return '/home';
    }
  }
  async function open(item:RecordData){
    try{if(!item.readAt)await request('/notifications/'+encodeURIComponent(txt(item.id))+'/read','PATCH');}
    catch(err){setError(err instanceof Error?err.message:'Unable to mark read.');}
    props.onOpen(destination(item));
  }
  async function readAll(){
    try{await request('/notifications/read-all','PATCH');await load();}
    catch(err){setError(err instanceof Error?err.message:'Unable to mark read.');}
  }
  const visible=items.filter(x=>!onlyUnread||!x.readAt);
  return <PageShell {...props} title="Notifications" detail="Your activity, private conversations and updates in one place.">
    <div className="blink-account-section-head"><h2>{unread} unread</h2>
      <button onClick={()=>setOnlyUnread(v=>!v)} aria-pressed={onlyUnread}>{onlyUnread?'Show all':'Unread only'}</button>
      <button disabled={unread===0||busy} onClick={()=>void readAll()}>Mark all read</button>
      <button onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    {error&&<p role="alert" className="blink-account-error">{error}</p>}
    {busy&&!items.length&&<p className="blink-account-muted">Loading notifications…</p>}
    {!busy&&!visible.length&&!error&&<p className="blink-account-muted">All caught up.</p>}
    {visible.map(item=><button className="blink-account-item blink-account-link" onClick={()=>void open(item)} key={txt(item.id)}>
      <div><small>{txt(item.category).toUpperCase()}{item.readAt?'':' · NEW'}</small><h3>{txt(item.title)}</h3><p>{txt(item.detail)}</p><p>{date(txt(item.createdAt))}</p></div><span aria-hidden="true">→</span>
    </button>)}
    {cursor&&<button disabled={busy} onClick={()=>void load(true)}>Load older notifications</button>}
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
