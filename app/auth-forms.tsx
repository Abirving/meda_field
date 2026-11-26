'use client';
import {useEffect,useState} from 'react';
import {ArrowRight,ShieldCheck,LogIn,UserPlus,KeyRound} from 'lucide-react';
import {api,LangToggle} from './ui';
import {dashboardRoute} from '../lib/domain.ts';
import {LangProvider,useT,type Lang} from '../lib/i18n.ts';

function nextParam(){ if(typeof window==='undefined')return '/'; const raw=new URLSearchParams(window.location.search).get('next')||'/'; return raw.startsWith('/')&&!raw.startsWith('//')?raw:'/'; }
const goTo=(path:string)=>{window.location.href=path;};
function Shell({kicker,title,text,children}:{kicker:string;title:string;text:string;children:React.ReactNode}){
 return <div className="role-gate"><div className="auth-language-row"><LangToggle/></div><div className="gate-icon"><ShieldCheck size={42}/></div><p className="eyebrow">{kicker}</p><h1>{title}</h1><p>{text}</p><div className="auth-form">{children}</div></div>;
}

/** Shared legal and support links shown under every authentication screen. */
export function AuthLinks(){return <nav className="auth-links" aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></nav>;}

function GoogleMark(){return <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>;}

/** Players can sign in with Google; owners and staff keep email + password. */
function GoogleButton(){
 const {t}=useT();
 return <div><a className="button secondary full" href="/api/auth/google"><GoogleMark/>{t('auth.google')}</a><p className="muted small">{t('auth.googleHint')}</p></div>;
}

export function LoginForm({showAdminSetup=false,initialLang='en'}:{showAdminSetup?:boolean;initialLang?:Lang}){
 return <LangProvider initial={initialLang}><LoginFormInner showAdminSetup={showAdminSetup}/></LangProvider>;
}
function LoginFormInner({showAdminSetup=false}:{showAdminSetup?:boolean}){
 const {t}=useT();
 const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showAdmin,setShowAdmin]=useState(false);
 useEffect(()=>{const message=new URLSearchParams(window.location.search).get('error');if(message)setError(message);},[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{const d=await api('auth/login',{identifier,password});goTo(nextParam()==='/'?dashboardRoute(d.user.role):nextParam());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker={t('auth.welcomeKicker')} title={t('auth.loginTitle')} text={t('auth.loginText')}>
  <GoogleButton/>
  <form onSubmit={submit}><label className="form-label">{t('auth.emailOrPhone')}<input autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} required/></label><label className="form-label">{t('auth.password')}<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label><p className="muted small"><a href="/forgot-password">{t('auth.forgotLink')}</a></p>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?t('auth.signingIn'):t('common.signIn')}<LogIn size={17}/></button></form>
  <p className="muted small">{t('auth.newHere')} <a href="/register">{t('auth.createPlayerOwner')}</a>.</p>
  <AuthLinks/>
  {showAdminSetup&&<><button type="button" className="text-button" onClick={()=>setShowAdmin(!showAdmin)}><KeyRound size={14}/>{showAdmin?t('auth.hide'):t('auth.showAdminSetup')}</button>
  {showAdmin&&<AdminBootstrapForm/>}</>}
 </Shell>;
}

export function RegisterForm({initialLang='en'}:{initialLang?:Lang}){
 return <LangProvider initial={initialLang}><RegisterFormInner/></LangProvider>;
}
function RegisterFormInner(){
 const {t}=useT();
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[password,setPassword]=useState(''),[role,setRole]=useState('player'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{const d=await api('auth/register',{name,email,phone,password,role});goTo(nextParam()==='/'?dashboardRoute(d.user.role):nextParam());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker={t('auth.joinKicker')} title={t('auth.registerTitle')} text={t('auth.registerText')}>
  <GoogleButton/>
  <form onSubmit={submit}><label className="form-label">{t('auth.fullName')}<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={80} autoComplete="name" required/></label><label className="form-label">{t('auth.email')}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/></label><label className="form-label">{t('auth.mobile')}<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" autoComplete="tel" required/></label><label className="form-label">{t('auth.password')}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" required/></label><label className="form-label">{t('auth.registeringAs')}<select value={role} onChange={e=>setRole(e.target.value)}><option value="player">{t('auth.asPlayer')}</option><option value="owner">{t('auth.asOwner')}</option></select></label><p className="muted small">{t('auth.ownerNote')}</p>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?t('auth.creatingAccount'):t('auth.register')}<UserPlus size={17}/></button></form>
  <p className="muted small">{t('auth.alreadyRegistered')} <a href="/login">{t('common.signIn')}</a>.</p>
  <AuthLinks/>
 </Shell>;
}

/** Requests a reset link. The server never reveals whether an account exists. */
export function ForgotPasswordForm({initialLang='en'}:{initialLang?:Lang}){
 return <LangProvider initial={initialLang}><ForgotPasswordFormInner/></LangProvider>;
}
function ForgotPasswordFormInner(){
 const {t}=useT();
 const [identifier,setIdentifier]=useState(''),[sent,setSent]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{const d=await api('auth/forgot-password',{identifier});setSent(d.message||t('auth.resetSent'));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker={t('auth.resetKicker')} title={t('auth.forgotTitle')} text={t('auth.forgotText')}>
  {sent?<p className="notice small" role="status">{sent}</p>:<form onSubmit={submit}><label className="form-label">{t('auth.emailOrPhone')}<input autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?t('auth.sendingLink'):t('auth.sendResetLink')}<ArrowRight size={17}/></button></form>}
  <p className="muted small">{t('auth.remembered')} <a href="/login">{t('auth.backToSignIn')}</a>.</p>
  <AuthLinks/>
 </Shell>;
}

/** Redeems a one-time token to set a new password, then signs the user out everywhere. */
export function ResetPasswordForm({initialLang='en'}:{initialLang?:Lang}){
 return <LangProvider initial={initialLang}><ResetPasswordFormInner/></LangProvider>;
}
function ResetPasswordFormInner(){
 const {t}=useT();
 const [token,setToken]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{setToken(new URLSearchParams(window.location.search).get('token')||'');},[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('auth/reset-password',{token,password});goTo('/login');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker={t('auth.newPasswordKicker')} title={t('auth.resetTitle')} text={t('auth.resetText')}>
  {token?<form onSubmit={submit}><label className="form-label">{t('auth.newPassword')}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?t('auth.saving'):t('auth.setNewPassword')}<ArrowRight size={17}/></button></form>:<p className="notice small" role="alert">{t('auth.incompleteLink')}</p>}
  <p className="muted small"><a href="/login">{t('auth.backToSignIn')}</a></p>
  <AuthLinks/>
 </Shell>;
}

/** Mandatory onboarding after a Google sign-up: capture a phone (and optional password) before booking. */
export function CompleteProfileForm({name,initialLang='en'}:{name:string;initialLang?:Lang}){
 return <LangProvider initial={initialLang}><CompleteProfileFormInner name={name}/></LangProvider>;
}
function CompleteProfileFormInner({name}:{name:string}){
 const {t}=useT();
 const [fullName,setFullName]=useState(name),[phone,setPhone]=useState(''),[subcity,setSubcity]=useState(''),[woreda,setWoreda]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('auth/complete-profile',{name:fullName,phone,subcity,woreda,password});goTo('/bookings');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Shell kicker={t('auth.almostKicker')} title={t('auth.profileTitle')} text={t('auth.profileText')}>
  <form onSubmit={submit}><label className="form-label">{t('auth.fullName')}<input value={fullName} onChange={e=>setFullName(e.target.value)} minLength={2} maxLength={80} autoComplete="name" required/></label><label className="form-label">{t('auth.mobile')}<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" autoComplete="tel" required/></label><label className="form-label">{t('auth.subcityOptional')}<input value={subcity} onChange={e=>setSubcity(e.target.value)} maxLength={60} placeholder="Bole"/></label><label className="form-label">{t('auth.woredaOptional')}<input value={woreda} onChange={e=>setWoreda(e.target.value)} maxLength={10} placeholder="03"/></label><label className="form-label">{t('auth.backupPassword')}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" placeholder="At least 8 characters"/></label><p className="muted small">{t('auth.backupNote')}</p>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button primary full">{busy?t('auth.saving'):t('auth.saveContinue')}<ArrowRight size={17}/></button></form>
 </Shell>;
}

function AdminBootstrapForm(){
 const {t}=useT();
 const [secret,setSecret]=useState(''),[name,setName]=useState('Meda Operations'),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('auth/bootstrap-admin',{secret,name,email,phone,password});goTo('/admin');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <form className="admin-bootstrap" onSubmit={submit}><p className="notice small">{t('auth.bootstrapNotice')}</p><label className="form-label">{t('auth.bootstrapSecret')}<input type="password" value={secret} onChange={e=>setSecret(e.target.value)} autoComplete="off" required/></label><label className="form-label">{t('auth.name')}<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={80} required/></label><label className="form-label">{t('auth.email')}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label className="form-label">{t('auth.mobile')}<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="0911 123 456" required/></label><label className="form-label">{t('auth.adminPassword')}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={12} maxLength={200} required/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button disabled={busy} className="button secondary full">{busy?t('auth.creatingAdmin'):t('auth.createAdmin')}<ArrowRight size={16}/></button></form>;
}
