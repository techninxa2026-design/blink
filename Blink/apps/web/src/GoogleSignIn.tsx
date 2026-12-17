import './GoogleSignIn.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type GoogleApi = { accounts: { id: {
  initialize(options: { client_id: string; callback: (result: {credential?:string}) => void; auto_select: boolean }):void;
  renderButton(element: HTMLElement, options: {theme: string; size: string; text: string; width: number; shape: string}):void;
}}};
type GoogleSession = { accessToken: string; user: { id:string; name:string; email:string; phoneNumber?:string; avatarKey?:string|null } };
type Result = Partial<GoogleSession> & {next?:'phone'|'link'; email?:string; name?:string; message?:string|string[]};
const getGoogle = () => (window as Window & {google?:GoogleApi}).google;
let scriptPromise: Promise<GoogleApi> | undefined;
function loadGoogle() {
  if (getGoogle()) return Promise.resolve(getGoogle()!);
  if (!scriptPromise) {
    scriptPromise = new Promise<GoogleApi>((resolve,reject)=>{
      const script = document.createElement('script');
      script.src='https://accounts.google.com/gsi/client'; script.async=true;
      const timer=window.setTimeout(()=>fail(),12000);
      function fail(){window.clearTimeout(timer);script.remove();reject(new Error('Google sign-in could not load. Try again.'));}
      script.onload=()=>{window.clearTimeout(timer);const google=getGoogle();if(google) resolve(google);else fail();};
      script.onerror=fail;document.head.append(script);
    }).catch(error=>{scriptPromise=undefined;throw error;});
  }
  return scriptPromise;
}
export default function GoogleSignIn({apiBase,disabled,onAuthenticated}:{apiBase:string;disabled:boolean;onAuthenticated:(data:GoogleSession)=>void}) {
  const [clientId,setClientId]=useState('');
  const [started,setStarted]=useState(false);
  const [ready,setReady]=useState(false);
  const [credential,setCredential]=useState('');
  const [next,setNext]=useState<'phone'|'link'|null>(null);
  const [email,setEmail]=useState('');
  const [phone,setPhone]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const host=useRef<HTMLDivElement>(null);
  const active=useRef(true);
  const request=useRef(false);
  const callback=useRef(onAuthenticated);
  const disabledRef=useRef(disabled);
  useEffect(()=>{callback.current=onAuthenticated;disabledRef.current=disabled;},[onAuthenticated,disabled]);
  useEffect(()=>{
    active.current=true;
    const ctrl=new AbortController();
    fetch(apiBase+'/auth/google/config',{signal:ctrl.signal,cache:'no-store'}).then(r=>r.ok?r.json():null)
      .then((data:{clientId?:string}|null)=>{if(active.current && data?.clientId) setClientId(data.clientId);}).catch(()=>undefined);
    return ()=>{active.current=false;ctrl.abort();};
  },[apiBase]);
  async function submit(token:string,extra:{phoneNumber?:string;password?:string}={}) {
    if(request.current||disabledRef.current||!active.current)return;
    request.current=true;setBusy(true);setError('');
    try {
      const response=await fetch(apiBase+'/auth/google',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:token,...extra})});
      const data=await response.json() as Result;
      if(!active.current)return;
      if(!response.ok)throw new Error(Array.isArray(data.message)?data.message.join(', '):data.message||'Google sign-in failed.');
      if(data.next==='phone'||data.next==='link'){setCredential(token);setNext(data.next);setEmail(data.email||'');return;}
      if(!data.accessToken||!data.user)throw new Error('Invalid Blink session.');
      setCredential('');setPassword('');callback.current({accessToken:data.accessToken,user:data.user});
    }catch(e){if(active.current)setError(e instanceof Error?e.message:'Google sign-in failed.');}
    finally{request.current=false;if(active.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!started||!clientId||next)return;
    let cancelled=false;
    setReady(false);
    loadGoogle().then(google=>{
      if(cancelled||!host.current)return;
      host.current.replaceChildren();
      google.accounts.id.initialize({client_id:clientId,auto_select:false,callback:result=>{
        if(!cancelled&&result.credential)void submit(result.credential);
      }});
      google.accounts.id.renderButton(host.current,{theme:'outline',size:'large',text:'continue_with',shape:'rectangular',width:Math.min(360,Math.max(200,Math.floor(host.current.clientWidth)))});
      setReady(true);
    }).catch(e=>{if(!cancelled){setError(e.message);setStarted(false);}});
    return ()=>{cancelled=true;};
    // The GIS callback reads the current refs and the same API origin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[started,clientId,next,apiBase]);
  if(!clientId)return null;
  function finish(event:FormEvent<HTMLFormElement>){
    event.preventDefault();void submit(credential,next==='phone'?{phoneNumber:phone.trim()}:{password});
  }
  return <section className="google-auth" aria-label="Google authentication" aria-busy={busy}>
    {!next && !started && <button className="secondary-button" type="button" disabled={disabled||busy} onClick={()=>{setError('');setStarted(true);}}>Continue with Google</button>}
    {!next && started && <div className="google-auth-button" style={{pointerEvents:busy||disabled?'none':'auto'}}>
      {!ready&&<p role="status">Loading Google sign-in…</p>}<div ref={host}/>
    </div>}
    {next && <form onSubmit={finish} className="google-auth-completion">
      <p className="form-description">{next==='phone'?'Complete your Blink account for ':'Confirm your existing Blink account for '}{email}.</p>
      <div className="form-field">{next==='phone'?<><label htmlFor="google-phone">Phone number</label><input id="google-phone" type="tel" autoComplete="tel" required pattern="\\+?[0-9]{10,15}" value={phone} onChange={e=>setPhone(e.target.value)}/></>:<><label htmlFor="google-link-password">Current Blink password</label><input id="google-link-password" type="password" autoComplete="current-password" minLength={8} maxLength={72} required value={password} onChange={e=>setPassword(e.target.value)}/></>}</div>
      <button className="submit-button" disabled={busy||disabled} type="submit">{busy?'Please wait…':next==='phone'?'Create Blink account':'Link Google account'}</button>
      <button className="secondary-button" disabled={busy} type="button" onClick={()=>{setNext(null);setCredential('');setPassword('');setPhone('');setError('');setStarted(false);}}>Cancel</button>
    </form>}
    {busy&&!next&&<p role="status">Signing in…</p>}
    {error&&<p className="form-message form-error" role="alert">{error}</p>}
  </section>;
}
