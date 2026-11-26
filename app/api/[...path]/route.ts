import { env } from 'cloudflare:workers';
import QRCode from 'qrcode';
import { TurfService } from '../../../lib/service.ts';
import { AppError, SPACE, randomToken, type Person } from '../../../lib/domain.ts';
import { parseCookies, readSignedToken, signSessionToken, sessionCookie, clearedSessionCookie, sessionSecret, SESSION_COOKIE, OAUTH_COOKIE, oauthCookie, clearedOauthCookie, randomVerifier, codeChallenge, signOAuthState, verifyOAuthState } from '../../../lib/auth.ts';

export const dynamic='force-dynamic';
type Env={DB?:D1Database;TURFPASS_MODE?:string;SESSION_SECRET?:string;ADMIN_BOOTSTRAP_SECRET?:string;GOOGLE_CLIENT_ID?:string;GOOGLE_CLIENT_SECRET?:string;RESEND_API_KEY?:string;RESEND_FROM?:string};
const json=(body:unknown,status=200,headers:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
async function handle(request:Request) {
  try {
    const runtime=env as unknown as Env;
    const url=new URL(request.url),parts=url.pathname.replace(/^\/api\/?/,'').split('/').filter(Boolean).map(decodeURIComponent);
    // Real Telebirr/Chapa keys are not configured yet, so the checkout step stays
    // in sandbox mode. Any other mode is refused rather than silently downgraded.
    if(runtime.TURFPASS_MODE && runtime.TURFPASS_MODE!=='sandbox')throw new AppError(503,'Live payment providers are not configured. This deployment runs in sandbox mode only.');
    if(!runtime.DB)throw new AppError(503,'The booking database is not connected.');
    let body:Record<string,any>={};
    if(request.method!=='GET') {
      if(request.headers.get('sec-fetch-site')==='cross-site')throw new AppError(403,'Cross-site requests are not allowed.');
      const origin=request.headers.get('origin');
      const hosts=[url.host,request.headers.get('host'),request.headers.get('x-forwarded-host')].filter(Boolean);
      if(origin&&!hosts.includes(new URL(origin).host))throw new AppError(403,'Request origin is not allowed.');
      if(!request.headers.get('content-type')?.includes('application/json'))throw new AppError(415,'Send JSON.');
      const raw=await request.text();
      if(raw.length>16384)throw new AppError(413,'Request is too large.');
      try { body=JSON.parse(raw||'{}'); } catch { throw new AppError(400,'Invalid JSON.'); }
      if(!body||typeof body!=='object'||Array.isArray(body))throw new AppError(400,'Expected a JSON object.');
    }
    const secure=url.protocol==='https:';
    const secret=sessionSecret(runtime);
    const service=new TurfService(runtime.DB,SPACE);
    await service.init();
    const cookies=parseCookies(request.headers.get('cookie'));
    let session:Person|null=null;
    if(secret){
      const token=await readSignedToken(cookies[SESSION_COOKIE],secret);
      if(token){ session=await service.sessionUser(token); if(session)service.actingUserId=session.id; }
    }
    const route=parts.join('/'),get=request.method==='GET';
    const ip=request.headers.get('cf-connecting-ip')??request.headers.get('x-forwarded-for')??'local';
    const requireSecret=()=>{ if(!secret)throw new AppError(503,'Authentication is not configured on this deployment.'); };

    // ---- auth ----
    if(get&&route==='auth/session')return json({user:session});
    if(!get&&route==='auth/register'){
      requireSecret();
      await service.rateLimit('register',ip,5,3600000);
      const user=await service.register(body);
      const token=await service.createSession(user.id);
      return json({user},201,{'Set-Cookie':sessionCookie(await signSessionToken(token,secret),secure)});
    }
    if(!get&&route==='auth/login'){
      requireSecret();
      await service.rateLimit('login',ip,10,900000);
      const user=await service.login(body);
      const token=await service.createSession(user.id);
      return json({user},200,{'Set-Cookie':sessionCookie(await signSessionToken(token,secret),secure)});
    }
    if(!get&&route==='auth/logout'){
      const token=secret?await readSignedToken(cookies[SESSION_COOKIE],secret):null;
      if(token)await service.endSession(token);
      return json({ok:true},200,{'Set-Cookie':clearedSessionCookie(secure)});
    }
    if(!get&&route==='auth/bootstrap-admin'){
      await service.rateLimit('bootstrap',ip,5,3600000);
      const user=await service.bootstrapAdmin(body,runtime);
      const token=await service.createSession(user.id);
      return json({user},201,{'Set-Cookie':sessionCookie(await signSessionToken(token,secret),secure)});
    }
    // Google sign-in is restricted to players; staff and pitch owners use passwords.
    if(get&&route==='auth/google'){
      requireSecret();
      const clientId=(runtime.GOOGLE_CLIENT_ID||'').trim();
      if(!clientId)throw new AppError(503,'Google sign-in is not configured on this deployment.');
      const state=randomToken(24),verifier=randomVerifier();
      const authorize=new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authorize.search=new URLSearchParams({client_id:clientId,redirect_uri:new URL('/api/auth/google/callback',url.origin).toString(),response_type:'code',scope:'openid email profile',state,code_challenge:await codeChallenge(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();
      return new Response(null,{status:302,headers:{Location:authorize.toString(),'Set-Cookie':oauthCookie(await signOAuthState(state,verifier,secret),secure),'Cache-Control':'no-store'}});
    }
    if(get&&route==='auth/google/callback'){
      requireSecret();
      const clientId=(runtime.GOOGLE_CLIENT_ID||'').trim(),clientSecret=(runtime.GOOGLE_CLIENT_SECRET||'').trim();
      // Always send the browser back to a real page and clear the transient PKCE cookie.
      const backTo=(pathname:string,error?:string)=>{ const target=new URL(pathname,url.origin); if(error)target.searchParams.set('error',error); const headers=new Headers({Location:target.toString(),'Cache-Control':'no-store'}); headers.append('Set-Cookie',clearedOauthCookie(secure)); return new Response(null,{status:302,headers}); };
      if(!clientId||!clientSecret)throw new AppError(503,'Google sign-in is not configured on this deployment.');
      const state=url.searchParams.get('state')??'',code=url.searchParams.get('code')??'';
      const verifier=await verifyOAuthState(cookies[OAUTH_COOKIE],state,secret);
      if(!verifier)return backTo('/login','Your Google sign-in could not be verified. Please try again.');
      if(!code)return backTo('/login','Google sign-in was cancelled.');
      const redirectUri=new URL('/api/auth/google/callback',url.origin).toString();
      let profile:{sub?:string;email?:string;name?:string;email_verified?:boolean};
      try {
        const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:verifier})});
        if(!tokenResponse.ok)return backTo('/login','We could not complete Google sign-in. Please try again.');
        const tokens=await tokenResponse.json() as {access_token?:string};
        if(!tokens.access_token)return backTo('/login','We could not complete Google sign-in. Please try again.');
        const profileResponse=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
        if(!profileResponse.ok)return backTo('/login','Google did not return your profile. Please try again.');
        profile=await profileResponse.json() as typeof profile;
      } catch { return backTo('/login','We could not reach Google. Please try again.'); }
      if(profile.email_verified===false)return backTo('/login','Your Google email address is not verified.');
      let result;
      try { result=await service.googlePlayer({sub:profile.sub,email:profile.email,name:profile.name}); }
      catch(error) { if(error instanceof AppError)return backTo('/login',error.message); throw error; }
      const sessionToken=await service.createSession(result.user.id);
      const headers=new Headers({Location:new URL(result.needsProfile?'/complete-profile':'/bookings',url.origin).toString(),'Cache-Control':'no-store'});
      headers.append('Set-Cookie',clearedOauthCookie(secure));
      headers.append('Set-Cookie',sessionCookie(await signSessionToken(sessionToken,secret),secure));
      return new Response(null,{status:302,headers});
    }
    if(!get&&route==='auth/complete-profile')return json(await service.completeProfile(body));
    // Password reset is rate-limited and never reveals whether an account exists.
    if(!get&&route==='auth/forgot-password'){ await service.rateLimit('forgot',ip,5,3600000); return json(await service.requestPasswordReset(body,runtime,url.origin)); }
    if(!get&&route==='auth/reset-password'){ await service.rateLimit('reset',ip,10,3600000); return json(await service.resetPassword(body)); }

    // ---- public browsing ----
    if(get&&route==='bootstrap')return json(await service.bootstrap());
    if(get&&parts[0]==='fields'&&parts[2]==='slots')return json(await service.availability(parts[1],url.searchParams.get('date')??'',session));
    if(!get&&parts[0]==='fields'&&parts[2]==='save')return json(await service.setSaved(parts[1],body));

    // ---- player booking ----
    if(!get&&route==='holds')return json(await service.holdSlot(body));
    if(!get&&parts[0]==='holds'&&parts[2]==='release')return json(await service.releaseHold(parts[1]));
    if(get&&route==='bookings')return json(await service.myBookings());
    if(!get&&route==='bookings'){ if(session)await service.rateLimit('booking',session.id,30,3600000); return json(await service.createBooking(body),201); }
    if(parts[0]==='bookings'&&parts[1]) {
      if(!get&&parts[2]==='cancel')return json(await service.cancelBooking(parts[1]));
      if(!get&&parts[2]==='dispute')return json(await service.reportIssue(parts[1],body));
      if(get&&parts[2]==='qr') {
        const user=(await service.user(true))!,booking=await service.booking(parts[1]),field=await service.field(booking.field_id);
        if(booking.user_id!==user.id&&user.role!=='admin'&&field.owner_id!==user.id)throw new AppError(403,'This pass belongs to another player.');
        if(!['confirmed','checked_in'].includes(booking.status))throw new AppError(400,'This pass is no longer valid.');
        const svg=await QRCode.toString(booking.token,{type:'svg',errorCorrectionLevel:'M',margin:3,color:{dark:'#173d2f',light:'#ffffff'}});
        return new Response(svg,{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','Content-Disposition':'inline; filename="'+booking.reference+'.svg"','X-Content-Type-Options':'nosniff'}});
      }
    }

    // ---- ops & gate ----
    if(get&&route==='ops')return json(await service.opsDashboard());
    if(!get&&route==='ops/check-in')return json(await service.checkIn(body));
    if(!get&&parts[0]==='ops'&&parts[1]==='fields')return json(await service.maintenance(parts[2],body));

    // ---- pitch owner ----
    if(get&&route==='owner')return json(await service.ownerDashboard());
    if(!get&&route==='owner/pitches')return json(await service.createPitch(body),201);
    if(!get&&route==='owner/check-in')return json(await service.checkIn(body));
    if(!get&&parts[0]==='owner'&&parts[1]==='fields') {
      if(parts[3]==='slots')return json(await service.blockSlot(parts[2],body));
      return json(await service.editField(parts[2],body));
    }

    // ---- admin ----
    if(get&&route==='admin')return json(await service.adminDashboard());
    if(!get&&route==='admin/commission')return json(await service.setCommission(body));
    if(!get&&route==='admin/staff')return json(await service.createStaff(body),201);
    if(!get&&parts[0]==='admin'&&parts[1]==='fields'&&parts[3]==='operator')return json(await service.assignOperator(parts[2],body));
    if(!get&&parts[0]==='admin'&&parts[1]==='fields')return json(await service.reviewPitch(parts[2],body));
    if(!get&&parts[0]==='admin'&&parts[1]==='users'&&parts[3]==='reset')return json(await service.adminResetLink(parts[2],url.origin));
    if(!get&&parts[0]==='admin'&&parts[1]==='users')return json(await service.setUserStatus(parts[2],body));
    if(!get&&parts[0]==='admin'&&parts[1]==='disputes')return json(await service.resolveDispute(parts[2],body));

    if(get&&route==='reports/bookings') {
      const month=url.searchParams.get('month')??'';
      return new Response(await service.exportBookings(month),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="meda-pass-'+month+'.csv"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    throw new AppError(404,'This endpoint was not found.');
  }catch(error){
    if(error instanceof AppError)return json({error:error.message},error.status);
    console.error('Meda Pass request failed:',error instanceof Error?`${error.name}: ${error.message}`:String(error));
    return json({error:'Something went wrong. Please try again.'},500);
  }
}
export const GET=handle;
export const POST=handle;
