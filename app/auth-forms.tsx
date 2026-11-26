'use client';
import {useEffect,useState} from 'react';
import {ArrowRight,ShieldCheck,LogIn,UserPlus,KeyRound} from 'lucide-react';
import {api} from './ui';
import {dashboardRoute} from '../lib/domain.ts';

function nextParam(){ if(typeof window==='undefined')return '/'; const raw=new URLSearchParams(window.location.search).get('next')||'/'; return raw.startsWith('/')&&!raw.startsWith('//')?raw:'/'; }
const goTo=(path:string)=>{window.location.href=path;};
function Shell({kicker,title,text,children}:{kicker:string;title:string;text:string;children:React.ReactNode}){
 return <div className="role-gate"><div className="gate-icon"><ShieldCheck size={42}/></div><p className="eyebrow">{kicker}</p><h1>{title}</h1><p>{text}</p><div className="auth-form">{children}</div></div>;
}

function GoogleMark(){return <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>;}

/** Players can sign in with Google; owners and staff keep email + password. */
function GoogleButton(){
 return <div><a className="button secondary full" href="/api/auth/google"><GoogleMark/>Continue with Google</a><p className="muted small">For players. Pitch owners and staff sign in with email and password.</p></div>;
}

export function LoginForm({showAdminSetup=false}:{showAdminSetup?:boolean}){
 const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showAdmin,setShowAdmin]=useState(false);
 useEffect(()=>{const message=new URLSearchParams(window.location.search).get('error');if(message)setError(message);},[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{const d=await api('auth/login',{identifier,password});goTo(nextParam()==='/'?dashboardRoute(d.user.role):nextParam());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker="WELCOME BACK" title="Your next game starts here." text="Sign in with your email or Ethiopian mobile number.">
  <GoogleButton/>
  <form onSubmit={submit}><label className="form-label">Email or phone<input autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} required/></label><label className="form-label">Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?'Signing in…':'Sign in'}<LogIn size={17}/></button></form>
  <p className="muted small">New to Meda Pass? <a href="/register">Create a player or owner account</a>.</p>
  {showAdminSetup&&<><button type="button" className="text-button" onClick={()=>setShowAdmin(!showAdmin)}><KeyRound size={14}/>{showAdmin?'Hide':'First-time admin setup'}</button>
  {showAdmin&&<AdminBootstrapForm/>}</>}
 </Shell>;
}

export function RegisterForm(){
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[password,setPassword]=useState(''),[role,setRole]=useState('player'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{const d=await api('auth/register',{name,email,phone,password,role});goTo(nextParam()==='/'?dashboardRoute(d.user.role):nextParam());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker="JOIN MEDA PASS" title="Make the game happen." text="Register as a player to book pitches, or as a pitch owner to list your ground for admin approval.">
  <GoogleButton/>
  <form onSubmit={submit}><label className="form-label">Full name<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={80} autoComplete="name" required/></label><label className="form-label">Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/></label><label className="form-label">Mobile number<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" autoComplete="tel" required/></label><label className="form-label">Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" required/></label><label className="form-label">I am registering as<select value={role} onChange={e=>setRole(e.target.value)}><option value="player">A player</option><option value="owner">A pitch owner</option></select></label><p className="muted small">Owner accounts submit a pitch that an administrator reviews before it appears in public search.</p>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?'Creating account…':'Create account'}<UserPlus size={17}/></button></form>
  <p className="muted small">Already registered? <a href="/login">Sign in</a>.</p>
 </Shell>;
}

/** Mandatory onboarding after a Google sign-up: capture a phone (and optional password) before booking. */
export function CompleteProfileForm({name}:{name:string}){
 const [fullName,setFullName]=useState(name),[phone,setPhone]=useState(''),[subcity,setSubcity]=useState(''),[woreda,setWoreda]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('auth/complete-profile',{name:fullName,phone,subcity,woreda,password});goTo('/bookings');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker="ALMOST THERE" title="Finish your player profile." text="Add your Ethiopian mobile number so gatekeepers and pitch owners can reach you. This is required before your first booking.">
  <form onSubmit={submit}><label className="form-label">Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} minLength={2} maxLength={80} autoComplete="name" required/></label><label className="form-label">Mobile number<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" autoComplete="tel" required/></label><label className="form-label">Subcity (optional)<input value={subcity} onChange={e=>setSubcity(e.target.value)} maxLength={60} placeholder="Bole"/></label><label className="form-label">Woreda (optional)<input value={woreda} onChange={e=>setWoreda(e.target.value)} maxLength={10} placeholder="03"/></label><label className="form-label">Backup password (optional)<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" placeholder="At least 8 characters"/></label><p className="muted small">Adding a password lets you sign in later with your email or phone as well as Google.</p>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?'Saving…':'Save and continue'}<ArrowRight size={17}/></button></form>
 </Shell>;
}

function AdminBootstrapForm(){
 const [secret,setSecret]=useState(''),[name,setName]=useState('Meda Operations'),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('auth/bootstrap-admin',{secret,name,email,phone,password});goTo('/admin');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <form className="admin-bootstrap" onSubmit={submit}><p className="notice small">The first administrator can be created once, using the server's ADMIN_BOOTSTRAP_SECRET. The password must be at least 12 characters.</p><label className="form-label">Bootstrap secret<input type="password" value={secret} onChange={e=>setSecret(e.target.value)} autoComplete="off" required/></label><label className="form-label">Name<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={80} required/></label><label className="form-label">Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label className="form-label">Mobile number<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" required/></label><label className="form-label">Admin password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={12} maxLength={200} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button secondary full">{busy?'Creating admin…':'Create administrator'}<ArrowRight size={16}/></button></form>;
}
