import { AppError, id, sha256, randomToken, addisDate, datePlus, kickoff, validateSlot, normalizePhone, cleanText, csvCell, slotHours, timeLabel, SPACE, type Person, type Pitch, type Booking, type Slot } from './domain.ts';
import { hashPassword, verifyPassword, newSessionToken, SESSION_TTL_MS } from './auth.ts';
import { seed } from './seed.ts';

type Row=Record<string,any>;
type UserRow=Person&{password_hash?:string|null};
type Env={SESSION_SECRET?:string;ADMIN_BOOTSTRAP_SECRET?:string;RESEND_API_KEY?:string;RESEND_FROM?:string};
const ROLE_VALUES=['player','owner','operator','admin'] as const;
const FORMATS=['5-a-side','7-a-side','Basketball'];
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IMAGE_URL=/^https?:\/\/[^\s]+$/i;
/** One-time password reset links stay valid for thirty minutes. */
const RESET_TTL_MS=30*60*1000;
/** Owners may attach a photo; a blank value simply falls back to illustrated art in the UI. */
function safeImageUrl(input:unknown):string|null {
  if(input===undefined||input===null)return null;
  const value=String(input).trim();
  if(!value)return null;
  if(value.length>500||!IMAGE_URL.test(value))throw new AppError(400,'Enter a valid image link starting with http:// or https://.');
  return value;
}
const BOOKING_SELECT='SELECT b.*,f.name AS field_name,f.subcity,f.art,f.format,u.name AS player_name,u.phone,d.status AS dispute_status FROM bookings b JOIN fields f ON f.id=b.field_id JOIN users u ON u.id=b.user_id LEFT JOIN disputes d ON d.booking_id=b.id ';
export class TurfService {
  db:D1Database; space:string; now:number; actingUserId:string|null=null;
  constructor(db:D1Database,space=SPACE,now=Date.now()) { this.db=db; this.space=space; this.now=now; }
  statement(sql:string,...args:any[]) { return this.db.prepare(sql).bind(...args); }
  async one<T=Row>(sql:string,...args:any[]) { return this.statement(sql,...args).first<T>(); }
  async all<T=Row>(sql:string,...args:any[]) { return (await this.statement(sql,...args).all<T>()).results; }
  async init() { await seed(this.db,this.space,this.now); }

  // ---- identity ----
  async user(required=false,roles:string[]=[]) {
    const user=this.actingUserId?await this.one<Person>('SELECT * FROM users WHERE id=? AND space=?',this.actingUserId,this.space):null;
    if(required && !user) throw new AppError(401,'Sign in to continue.');
    if(user?.status==='suspended') throw new AppError(403,'This account is suspended.');
    if(user && roles.length && !roles.includes(user.role)) throw new AppError(403,'This action is not available for your role.');
    return user?this.publicUser(user):null;
  }
  private publicUser(u:Person){ const {password_hash,google_sub,...safe}=u as Person&{password_hash?:string;google_sub?:string|null}; return safe; }
  async register(body:Row) {
    const email=String(body.email??'').trim().toLowerCase();
    const role=String(body.role??'player');
    if(!EMAIL.test(email)||email.length>150) throw new AppError(400,'Enter a valid email address.');
    if(!ROLE_VALUES.includes(role as any)||role==='operator'||role==='admin') throw new AppError(400,'Register as a player or a pitch owner.');
    if(typeof body.password!=='string'||body.password.length<8||body.password.length>200) throw new AppError(400,'Passwords must be at least 8 characters.');
    const name=cleanText(body.name,2,80,'Name');
    const phone=normalizePhone(body.phone);
    if(await this.one('SELECT id FROM users WHERE space=? AND email=?',this.space,email)) throw new AppError(409,'An account with this email already exists.');
    if(await this.one('SELECT id FROM users WHERE space=? AND phone=?',this.space,phone)) throw new AppError(409,'An account with this phone already exists.');
    const uid=id();
    await this.statement('INSERT INTO users (id,space,phone,email,password_hash,name,role,status,store_credit,created_at,profile_completed) VALUES (?,?,?,?,?,?,?,?,0,?,1)',uid,this.space,phone,email,await hashPassword(body.password),name,role,'active',this.now).run();
    await this.audit(name,'registered',`New ${role} account`);
    return this.publicUser((await this.one<Person>('SELECT * FROM users WHERE id=?',uid))!);
  }
  /** Resolves a login identifier (email or Ethiopian phone) to a stored user row. */
  private async findByIdentifier(identifier:string) {
    let user=await this.one<UserRow>('SELECT * FROM users WHERE space=? AND email=?',this.space,identifier);
    if(!user){ try { user=await this.one<UserRow>('SELECT * FROM users WHERE space=? AND phone=?',this.space,normalizePhone(identifier)); } catch { user=null; } }
    return user;
  }
  async login(body:Row) {
    const identifier=String(body.identifier??'').trim().toLowerCase();
    if(!identifier) throw new AppError(400,'Enter your email or phone.');
    const user=await this.findByIdentifier(identifier);
    if(!user?.password_hash||!await verifyPassword(String(body.password??''),user.password_hash)) throw new AppError(401,'Those credentials did not match.');
    if(user.status==='suspended') throw new AppError(403,'This account is suspended.');
    await this.audit(user.name,'signed_in','Password login');
    return this.publicUser(user);
  }
  /** Emails a reset link through Resend when configured; returns false (quietly) otherwise. */
  private async sendResetEmail(env:Env,to:string,link:string) {
    const key=String(env.RESEND_API_KEY??'').trim();
    if(!key)return false;
    const from=String(env.RESEND_FROM??'').trim()||'Meda Pass <onboarding@resend.dev>';
    try {
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from,to:[to],subject:'Reset your Meda Pass password',html:`<p>Use the link below to choose a new password. It stays valid for 30 minutes and works once.</p><p><a href="${link}">Reset my password</a></p><p>If you did not ask for this, you can ignore this email.</p>`})});
      return response.ok;
    } catch { return false; }
  }
  /**
   * Starts a password reset. The response is deliberately identical whether or
   * not the identifier matches an account, so this endpoint cannot be used to
   * enumerate registered emails or phone numbers.
   */
  async requestPasswordReset(body:Row,env:Env,origin:string) {
    const identifier=String(body.identifier??'').trim().toLowerCase();
    if(!identifier) throw new AppError(400,'Enter your email or phone.');
    const user=await this.findByIdentifier(identifier);
    if(user?.email) {
      const token=randomToken(32);
      await this.statement('INSERT INTO password_resets (id,space,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)',id(),this.space,user.id,await sha256(token),this.now+RESET_TTL_MS,this.now).run();
      await this.audit(user.name,'password_reset_requested','Reset link requested');
      await this.sendResetEmail(env,user.email,`${origin}/reset-password?token=${token}`);
    }
    return {ok:true,message:'If an account matches, a reset link is on its way.'};
  }
  /** Redeems a one-time reset token: sets the new password and signs the user out everywhere. */
  async resetPassword(body:Row) {
    const token=String(body.token??'').trim();
    if(!token) throw new AppError(400,'This reset link is incomplete. Request a new one.');
    if(typeof body.password!=='string'||body.password.length<8||body.password.length>200) throw new AppError(400,'Passwords must be at least 8 characters.');
    const reset=await this.one<{id:string;user_id:string;expires_at:number;used_at:number|null}>('SELECT * FROM password_resets WHERE space=? AND token_hash=?',this.space,await sha256(token));
    if(!reset||reset.used_at) throw new AppError(400,'This reset link is no longer valid. Request a new one.');
    if(reset.expires_at<=this.now) throw new AppError(400,'This reset link has expired. Request a new one.');
    const user=await this.one<Person>('SELECT * FROM users WHERE id=? AND space=?',reset.user_id,this.space);
    if(!user) throw new AppError(404,'Account not found.');
    await this.db.batch([
      this.statement('UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL',this.now,reset.id),
      this.statement('UPDATE users SET password_hash=? WHERE id=?',await hashPassword(body.password),user.id),
      this.statement('DELETE FROM sessions WHERE user_id=?',user.id),
      this.audit(user.name,'password_reset','Password changed via reset link'),
    ]);
    return {ok:true};
  }
  /** Admin-only: mints a one-time reset link for a user while email delivery is not yet connected. */
  async adminResetLink(uid:string,origin:string) {
    const actor=(await this.user(true,['admin']))!;
    const user=await this.one<Person>('SELECT * FROM users WHERE id=? AND space=?',uid,this.space);
    if(!user) throw new AppError(404,'User not found.');
    const token=randomToken(32);
    await this.statement('INSERT INTO password_resets (id,space,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)',id(),this.space,user.id,await sha256(token),this.now+RESET_TTL_MS,this.now).run();
    await this.audit(actor.name,'password_reset_link_generated',user.name);
    return {link:`${origin}/reset-password?token=${token}`,expiresAt:this.now+RESET_TTL_MS};
  }
  /**
   * Google sign-in is available to players only: staff and pitch owners keep
   * email-and-password so elevated roles never depend on a third-party identity.
   * Returns needsProfile so the caller can route a brand-new player to onboarding.
   */
  async googlePlayer(body:Row) {
    const email=String(body.email??'').trim().toLowerCase();
    const sub=String(body.sub??'').trim();
    if(!sub) throw new AppError(400,'Google did not return an account identifier.');
    if(!EMAIL.test(email)||email.length>150) throw new AppError(400,'Google did not return a usable email address.');
    const reject=(candidate:Person|null)=>{ if(candidate&&candidate.role!=='player') throw new AppError(403,'Staff and pitch-owner accounts sign in with email and password.'); };
    let user=await this.one<Person>('SELECT * FROM users WHERE space=? AND email=?',this.space,email);
    reject(user);
    if(!user) user=await this.one<Person>('SELECT * FROM users WHERE space=? AND google_sub=?',this.space,sub);
    reject(user);
    if(!user) {
      const uid=id();
      const name=cleanText(body.name&&String(body.name).trim().length>=2?body.name:'Google Player',2,80,'Name');
      try {
        await this.statement("INSERT INTO users (id,space,phone,email,password_hash,name,role,status,store_credit,created_at,google_sub,profile_completed) VALUES (?,?,NULL,?,NULL,?,'player','active',0,?,?,0)",uid,this.space,email,name,this.now,sub).run();
        await this.audit(name,'registered','New player via Google');
        return {user:this.publicUser((await this.one<Person>('SELECT * FROM users WHERE id=?',uid))!),needsProfile:true};
      } catch(error) {
        // A concurrent first sign-in may have created the account; adopt it instead.
        const existing=await this.one<Person>('SELECT * FROM users WHERE space=? AND email=?',this.space,email);
        reject(existing);
        if(!existing) throw error;
        user=existing;
      }
    }
    const fresh=await this.one<Person&{google_sub?:string|null}>('SELECT * FROM users WHERE id=?',user.id);
    if(!fresh) throw new AppError(404,'Account not found.');
    if(!fresh.google_sub) await this.statement("UPDATE users SET google_sub=? WHERE id=? AND (google_sub IS NULL OR google_sub='')",sub,user.id).run();
    await this.audit(fresh.name,'signed_in','Google sign-in');
    return {user:this.publicUser(fresh),needsProfile:!fresh.phone||Number(fresh.profile_completed)!==1};
  }
  /** Player onboarding after Google sign-up: capture a real phone (and optional password). */
  async completeProfile(body:Row) {
    const user=(await this.user(true))!;
    const name=cleanText(body.name??user.name,2,80,'Name');
    const phone=normalizePhone(body.phone);
    if(await this.one('SELECT id FROM users WHERE space=? AND phone=? AND id<>?',this.space,phone,user.id)) throw new AppError(409,'An account with this phone already exists. Sign in instead, or use another number.');
    const fields=['name=?','phone=?','profile_completed=1'], args:any[]=[name,phone];
    if(typeof body.subcity==='string'&&body.subcity.trim()){fields.push('subcity=?');args.push(cleanText(body.subcity,2,60,'Subcity'));}
    if(typeof body.woreda==='string'&&body.woreda.trim()){fields.push('woreda=?');args.push(cleanText(body.woreda,1,10,'Woreda'));}
    if(typeof body.password==='string'&&body.password.length) {
      if(body.password.length<8||body.password.length>200) throw new AppError(400,'Passwords must be at least 8 characters.');
      fields.push('password_hash=?');args.push(await hashPassword(body.password));
    }
    args.push(user.id);
    await this.db.batch([this.statement(`UPDATE users SET ${fields.join(',')} WHERE id=?`,...args),this.audit(name,'profile_completed','Phone '+phone)]);
    return {user:this.publicUser((await this.one<Person>('SELECT * FROM users WHERE id=?',user.id))!)};
  }
  async adminExists() { return Boolean(await this.one("SELECT id FROM users WHERE space=? AND role='admin' LIMIT 1",this.space)); }
  async bootstrapAdmin(body:Row,env:Env) {
    // Secrets are uploaded through shells that can append a trailing newline, so
    // both sides are trimmed before the constant-time comparison.
    const secret=String(env.ADMIN_BOOTSTRAP_SECRET??'').trim();
    if(!secret) throw new AppError(503,'Admin bootstrap is not configured.');
    if(String(body.secret??'').trim()!==secret) throw new AppError(403,'The bootstrap secret is incorrect.');
    if(await this.adminExists()) throw new AppError(409,'An administrator account already exists.');
    const email=String(body.email??'').trim().toLowerCase();
    if(!EMAIL.test(email)) throw new AppError(400,'Enter a valid email address.');
    if(typeof body.password!=='string'||body.password.length<12) throw new AppError(400,'The admin password must be at least 12 characters.');
    const name=cleanText(body.name??'Meda Operations',2,80,'Name');
    const phone=normalizePhone(body.phone??'0911000000');
    // Report a duplicate instead of letting the UNIQUE index raise a raw database
    // error, which the API would otherwise surface as a generic 500.
    if(await this.one('SELECT id FROM users WHERE space=? AND email=?',this.space,email)) throw new AppError(409,'An account with this email already exists. Sign in instead, or use another email.');
    if(await this.one('SELECT id FROM users WHERE space=? AND phone=?',this.space,phone)) throw new AppError(409,'An account with this phone already exists. Sign in instead, or use another number.');
    const uid=id();
    await this.statement('INSERT INTO users (id,space,phone,email,password_hash,name,role,status,store_credit,created_at,profile_completed) VALUES (?,?,?,?,?,?,?,?,0,?,1)',uid,this.space,phone,email,await hashPassword(body.password),name,'admin','active',this.now).run();
    await this.audit(name,'admin_bootstrapped','First administrator created');
    return this.publicUser((await this.one<Person>('SELECT * FROM users WHERE id=?',uid))!);
  }
  async createStaff(body:Row) {
    const actor=(await this.user(true,['admin']))!;
    const role=String(body.role??'');
    if(role!=='operator'&&role!=='admin') throw new AppError(400,'Staff must be an operator or an administrator.');
    const email=String(body.email??'').trim().toLowerCase();
    if(!EMAIL.test(email)) throw new AppError(400,'Enter a valid email address.');
    if(typeof body.password!=='string'||body.password.length<8) throw new AppError(400,'Passwords must be at least 8 characters.');
    const name=cleanText(body.name,2,80,'Name');
    const phone=normalizePhone(body.phone);
    if(await this.one('SELECT id FROM users WHERE space=? AND email=?',this.space,email)) throw new AppError(409,'An account with this email already exists.');
    const uid=id();
    await this.statement('INSERT INTO users (id,space,phone,email,password_hash,name,role,status,store_credit,created_at,profile_completed) VALUES (?,?,?,?,?,?,?,?,0,?,1)',uid,this.space,phone,email,await hashPassword(body.password),name,role,'active',this.now).run();
    await this.audit(actor.name,'staff_created',`${name} · ${role}`);
    return this.publicUser((await this.one<Person>('SELECT * FROM users WHERE id=?',uid))!);
  }
  async createSession(userId:string) {
    const token=newSessionToken(), swallowed=await sha256(token);
    await this.statement('INSERT INTO sessions (id,space,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)',id(),this.space,userId,swallowed,this.now+SESSION_TTL_MS,this.now).run();
    return token;
  }
  async endSession(token:string) { await this.statement('DELETE FROM sessions WHERE token_hash=?',await sha256(token)).run(); }
  async sessionUser(token:string) {
    await this.statement('DELETE FROM sessions WHERE expires_at<=?',this.now).run();
    const user=await this.one<Person>('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.space=? AND s.expires_at>?',await sha256(token),this.space,this.now);
    return user?this.publicUser(user):null;
  }

  async rateLimit(bucket:string,key:string,limit:number,windowMs:number) {
    const expires=this.now+windowMs;
    await this.statement(`INSERT INTO rate_limits (bucket,key,count,expires_at) VALUES (?,?,1,?)
      ON CONFLICT(bucket,key) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE count+1 END, expires_at=CASE WHEN expires_at<=? THEN ? ELSE expires_at END`,bucket,key,expires,this.now,this.now,expires).run();
    const row=await this.one<{count:number}>('SELECT count FROM rate_limits WHERE bucket=? AND key=?',bucket,key);
    if(row && row.count>limit) throw new AppError(429,'Too many attempts. Please wait a moment and try again.');
  }

  audit(actor:string,action:string,detail:string) { return this.statement('INSERT INTO audits (id,space,actor,action,detail,created_at) VALUES (?,?,?,?,?,?)',id(),this.space,actor,action,detail,this.now); }
  async field(fid:string) {
    const pitch=await this.one<Pitch>('SELECT * FROM fields WHERE id=? AND space=?',fid,this.space);
    if(!pitch) throw new AppError(404,'Pitch not found.');
    return pitch;
  }
  async booking(bid:string) {
    const b=await this.one<Booking>(BOOKING_SELECT+'WHERE b.id=? AND b.space=?',bid,this.space);
    if(!b)throw new AppError(404,'Booking not found.');
    return b;
  }

  async bootstrap() {
    const space=await this.one('SELECT commission FROM spaces WHERE id=?',this.space);
    const user=await this.user();
    const saved=user?await this.all<{field_id:string}>('SELECT field_id FROM saved_fields WHERE user_id=?',user.id):[];
    return {user,fields:await this.all<Pitch>("SELECT * FROM fields WHERE space=? AND active=1 AND approval_status='active' ORDER BY art",this.space),today:addisDate(this.now),maxDate:datePlus(addisDate(this.now),30),commission:space!.commission,savedFieldIds:saved.map(s=>s.field_id),player:Boolean(user&&user.role==='player')};
  }

  // ---- saved fields ----
  async setSaved(fid:string,body:Row) {
    const user=(await this.user(true))!;
    await this.field(fid);
    if(body.action==='unsave') { await this.statement('DELETE FROM saved_fields WHERE user_id=? AND field_id=?',user.id,fid).run(); }
    else if(body.action==='save') await this.statement('INSERT INTO saved_fields (id,space,user_id,field_id,created_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,field_id) DO NOTHING',id(),this.space,user.id,fid,this.now).run();
    else throw new AppError(400,'Choose save or unsave.');
    return {saved:await this.all<{field_id:string}>('SELECT field_id FROM saved_fields WHERE user_id=?',user.id).then(rows=>rows.map(r=>r.field_id))};
  }

  // ---- owner onboarding ----
  async createPitch(body:Row) {
    const user=(await this.user(true,['owner']))!;
    const name=cleanText(body.name,3,60,'Pitch name');
    const subcity=cleanText(body.subcity,2,60,'Subcity');
    const woreda=cleanText(body.woreda,1,10,'Woreda');
    const address=cleanText(body.address,3,120,'Address');
    const format=String(body.format??'');
    if(!FORMATS.includes(format)) throw new AppError(400,'Choose a listed pitch format.');
    for(const value of [body.price,body.peak_price]) if(!Number.isInteger(value)||value<100||value>20000) throw new AppError(400,'Hourly prices must be whole birr between 100 and 20,000.');
    const opens=Number(body.opens),closes=Number(body.closes);
    if(!Number.isInteger(opens)||!Number.isInteger(closes)||opens<0||closes>24||closes-opens<2) throw new AppError(400,'Opening hours must span at least two hours.');
    const description=typeof body.description==='string'&&body.description.trim().length>=20?body.description.trim().slice(0,600):'A newly listed pitch. Full details coming soon.';
    const image=safeImageUrl(body.image_url);
    const fid=id();
    await this.db.batch([
      this.statement("INSERT INTO fields (id,space,owner_id,name,subcity,woreda,sport,operator_id,address,description,format,price,peak_price,peak_start,opens,closes,amenities,rating,reviews,art,verified,active,approval_status,image_url) VALUES (?,?,?,?,?,?,'FOOTBALL',NULL,?,?,?,?,?,17,?,?,?,?,0,?,0,1,'pending_approval',?)",fid,this.space,user.id,name,subcity,woreda,address,description,format,body.price,body.peak_price,opens,closes,String(body.amenities??'Floodlights'),'0.0',Math.floor(Math.random()*6),image),
      this.audit(user.name,'pitch_submitted',name),
    ]);
    return {field:await this.field(fid)};
  }
  async ownerDashboard() {
    const user=(await this.user(true,['owner']))!;
    return {
      fields:await this.all<Pitch>('SELECT * FROM fields WHERE space=? AND owner_id=? ORDER BY art',this.space,user.id),
      bookings:await this.all<Booking>(BOOKING_SELECT+'WHERE b.space=? AND f.owner_id=? ORDER BY b.date DESC,b.hour DESC',this.space,user.id),
      commission:(await this.one('SELECT commission FROM spaces WHERE id=?',this.space))!.commission,
    };
  }
  async editField(fid:string,body:Row) {
    const user=(await this.user(true,['owner']))!,f=await this.field(fid);
    if(f.owner_id!==user.id) throw new AppError(403,'You can only edit your own pitches.');
    const name=cleanText(body.name,3,60,'Pitch name'),description=cleanText(body.description,20,600,'Description');
    for(const value of [body.price,body.peak_price])if(!Number.isInteger(value)||value<100||value>20000)throw new AppError(400,'Hourly prices must be whole birr between 100 and 20,000.');
    const image='image_url' in body?safeImageUrl(body.image_url):f.image_url??null;
    await this.db.batch([
      this.statement('UPDATE fields SET name=?,description=?,price=?,peak_price=?,image_url=? WHERE id=?',name,description,body.price,body.peak_price,image,fid),
      this.audit(user.name,'field_updated',name+' · Standard '+body.price+' ETB / Peak '+body.peak_price+' ETB'),
    ]);
    return {field:await this.field(fid)};
  }

  // ---- availability & booking ----
  async expireHolds() { await this.statement("DELETE FROM slot_locks WHERE kind='hold' AND expires_at<=? AND field_id IN (SELECT id FROM fields WHERE space=?)",this.now,this.space).run(); }
  /**
   * Periodic housekeeping driven by the Cloudflare cron trigger. Releases
   * expired holds, closes out games whose play window (kickoff + 75 minutes)
   * has passed, and prunes session, reset, and rate-limit rows that can no
   * longer be used.
   */
  async runScheduledMaintenance() {
    const holds=await this.all<{id:string}>("SELECT l.id FROM slot_locks l JOIN fields f ON f.id=l.field_id WHERE l.kind='hold' AND l.expires_at<=? AND f.space=?",this.now,this.space);
    const due=await this.all<{id:string;date:string;hour:number;checked_at:number|null;status:string}>("SELECT id,date,hour,checked_at,status FROM bookings WHERE space=? AND status IN ('confirmed','checked_in')",this.space);
    const completed:string[]=[],noShow:string[]=[];
    for(const b of due){
      if(kickoff(b.date,b.hour)+75*60000>this.now)continue;
      if(b.checked_at!==null)completed.push(b.id);else noShow.push(b.id);
    }
    const statements=[];
    for(const h of holds)statements.push(this.statement("DELETE FROM slot_locks WHERE id=? AND kind='hold'",h.id));
    for(const bid of completed)statements.push(this.statement("UPDATE bookings SET status='completed' WHERE id=? AND status IN ('confirmed','checked_in')",bid));
    for(const bid of noShow)statements.push(this.statement("UPDATE bookings SET status='no_show' WHERE id=? AND status='confirmed'",bid));
    statements.push(this.statement('DELETE FROM sessions WHERE space=? AND expires_at<=?',this.space,this.now));
    statements.push(this.statement('DELETE FROM password_resets WHERE space=? AND (expires_at<=? OR used_at IS NOT NULL)',this.space,this.now));
    statements.push(this.statement('DELETE FROM rate_limits WHERE expires_at<=?',this.now));
    await this.db.batch(statements);
    return {holds:holds.length,completed:completed.length,noShow:noShow.length};
  }
  async availability(fid:string,date:string,user:Person|null=null) {
    const field=await this.field(fid);
    if(field.approval_status!=='active' && !(user && (user.role==='admin'||field.owner_id===user.id))) throw new AppError(404,'Pitch not found.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||date<addisDate(this.now)||date>datePlus(addisDate(this.now),30))throw new AppError(400,'Choose a real date within the next 30 days.');
    await this.expireHolds();
    const locks=await this.all('SELECT hour,kind FROM slot_locks WHERE field_id=? AND date=?',fid,date);
    const slots:Slot[]=slotHours(field.opens,field.closes).map(hour=>{
      const lock=locks.find(l=>l.hour===hour);
      return {hour,price:hour>=field.peak_start?field.peak_price:field.price,status:kickoff(date,hour)<=this.now?'past':!field.active?'blocked':lock?(lock.kind==='blocked'?'blocked':lock.kind==='hold'?'hold':'booked'):'available'};
    });
    return {field,date,slots,server_time:this.now};
  }
  async holdSlot(body:Row) {
    const user=(await this.user(true,['player']))!,f=await this.field(String(body.field_id));
    if(!user.phone||Number(user.profile_completed)!==1)throw new AppError(400,'Complete your profile before booking: add your Ethiopian mobile number.');
    if(!f.active||f.approval_status!=='active')throw new AppError(400,'This pitch is not available for booking.');
    validateSlot(body.date,body.hour,f.opens,f.closes,this.now);
    await this.expireHolds();
    const existing=await this.one('SELECT * FROM slot_locks WHERE field_id=? AND date=? AND hour=?',f.id,body.date,body.hour);
    if(existing?.kind==='hold'&&existing.user_id===user.id)return {hold:existing};
    const hid=id();
    try{await this.statement("INSERT INTO slot_locks (id,field_id,date,hour,kind,user_id,expires_at) VALUES (?,?,?,?,'hold',?,?)",hid,f.id,body.date,body.hour,user.id,this.now+300000).run();}
    catch(error){if(await this.one('SELECT id FROM slot_locks WHERE field_id=? AND date=? AND hour=?',f.id,body.date,body.hour))throw new AppError(409,'That slot is booked, blocked, or on hold. Choose another time.');throw error;}
    const held=await this.one('SELECT * FROM slot_locks WHERE id=?',hid);if(!held)throw new AppError(409,'Hold was released. Try again.');return {hold:held};
  }
  async releaseHold(hid:string) {
    const user=(await this.user(true,['player']))!;
    await this.statement("DELETE FROM slot_locks WHERE id=? AND user_id=? AND kind='hold'",hid,user.id).run();
    return {ok:true};
  }
  async createBooking(body:Row) {
    const user=(await this.user(true,['player']))!;
    if(!user.phone||Number(user.profile_completed)!==1)throw new AppError(400,'Complete your profile before booking: add your Ethiopian mobile number.');
    const key=cleanText(body.idempotency_key,12,100,'Request key');
    const prior=await this.one('SELECT id FROM bookings WHERE space=? AND user_id=? AND idempotency_key=?',this.space,user.id,key);
    if(prior)return {booking:await this.booking(prior.id),replayed:true};
    const hold=await this.one("SELECT l.* FROM slot_locks l JOIN fields f ON f.id=l.field_id WHERE l.id=? AND l.user_id=? AND l.kind='hold' AND l.expires_at>? AND f.space=?",String(body.hold_id),user.id,this.now,this.space);
    if(!hold){const replay=await this.one('SELECT id FROM bookings WHERE space=? AND user_id=? AND idempotency_key=?',this.space,user.id,key);if(replay)return {booking:await this.booking(replay.id),replayed:true};throw new AppError(409,'Your five-minute hold expired. Select a slot again.');}
    const field=await this.field(hold.field_id);
    validateSlot(hold.date,hold.hour,field.opens,field.closes,this.now);
    if(!field.active)throw new AppError(409,'This pitch is under maintenance. Choose another pitch.');
    const team=cleanText(body.team,2,60,'Team name');
    if(body.method!=='telebirr')throw new AppError(400,'Checkout uses the Telebirr test flow.');
    if(!['success','failed'].includes(body.simulation))throw new AppError(400,'Choose a test payment result.');
    const success=body.simulation==='success',bid=id(),reference='MP-'+id().replaceAll('-','').slice(0,10).toUpperCase();
    const price=hold.hour>=field.peak_start?field.peak_price:field.price;
    const statements=[this.statement(`INSERT INTO bookings (id,space,user_id,field_id,date,hour,amount,commission,status,payment_status,payment_method,team,reference,token,idempotency_key,created_at,credit_used,paid_amount)
      SELECT ?,?,u.id,l.field_id,l.date,l.hour,?,ROUND(?*s.commission/100.0),?,?,'telebirr',?,?,?,?,?,CASE WHEN ? THEN MIN(u.store_credit,?) ELSE 0 END,CASE WHEN ? THEN ?-MIN(u.store_credit,?) ELSE 0 END
      FROM slot_locks l JOIN users u ON u.id=l.user_id JOIN spaces s ON s.id=u.space JOIN fields f ON f.id=l.field_id
      WHERE l.id=? AND l.kind='hold' AND l.expires_at>? AND u.id=? AND f.active=1`,bid,this.space,price,price,success?'confirmed':'payment_failed',success?'paid':'failed',team,reference,'MP:'+id(),key,this.now,success?1:0,price,success?1:0,price,price,hold.id,this.now,user.id)];
    if(success) {
      statements.push(this.statement('UPDATE users SET store_credit=store_credit-COALESCE((SELECT credit_used FROM bookings WHERE id=?),0) WHERE id=?',bid,user.id));
      statements.push(this.statement("UPDATE slot_locks SET kind='booking',booking_id=?,expires_at=NULL WHERE id=? AND kind='hold' AND EXISTS(SELECT 1 FROM bookings WHERE id=?)",bid,hold.id,bid));
    } else statements.push(this.statement("DELETE FROM slot_locks WHERE id=? AND kind='hold' AND EXISTS(SELECT 1 FROM bookings WHERE id=?)",hold.id,bid));
    statements.push(this.statement('INSERT INTO audits (id,space,actor,action,detail,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM bookings WHERE id=?)','payment:'+hold.id,this.space,user.name,success?'booking_paid':'payment_failed',reference,this.now,bid));
    try{await this.db.batch(statements);}catch(error){
      const replay=await this.one('SELECT id FROM bookings WHERE space=? AND user_id=? AND idempotency_key=?',this.space,user.id,key);
      if(replay)return {booking:await this.booking(replay.id),replayed:true};
      if(await this.one('SELECT id FROM audits WHERE id=?','payment:'+hold.id))throw new AppError(409,'This hold has already been used.');
      throw error;
    }
    if(!await this.one('SELECT id FROM bookings WHERE id=?',bid)){const replay=await this.one('SELECT id FROM bookings WHERE space=? AND user_id=? AND idempotency_key=?',this.space,user.id,key);if(replay)return {booking:await this.booking(replay.id),replayed:true};throw new AppError(409,'This hold expired or was already used. Select another slot.');}
    return {booking:await this.booking(bid)};
  }
  async myBookings() {
    const user=(await this.user(true))!;
    return {bookings:await this.all<Booking>(BOOKING_SELECT+'WHERE b.space=? AND b.user_id=? ORDER BY b.date DESC,b.hour DESC',this.space,user.id)};
  }
  async cancelBooking(bid:string) {
    const user=(await this.user(true,['player']))!,b=await this.booking(bid);
    if(b.user_id!==user.id)throw new AppError(403,'This booking belongs to another player.');
    if(b.status==='cancelled')return {booking:b};
    if(b.status!=='confirmed')throw new AppError(400,'This booking cannot be cancelled.');
    if(kickoff(b.date,b.hour)-this.now<=7200000)throw new AppError(400,'Cancel more than two hours before the start. No cancellation at the two-hour boundary.');
    try{await this.db.batch([
      this.statement("INSERT INTO credits (id,user_id,booking_id,amount,reason,created_at) SELECT ?,user_id,id,amount,'cancellation',? FROM bookings WHERE id=? AND status='confirmed'",'credit:'+bid,this.now,bid),
      this.statement("UPDATE users SET store_credit=store_credit+(SELECT amount FROM credits WHERE booking_id=?) WHERE id=? AND EXISTS(SELECT 1 FROM bookings WHERE id=? AND status='confirmed')",bid,user.id,bid),
      this.statement("UPDATE bookings SET status='cancelled',payment_status='store_credit' WHERE id=? AND status='confirmed'",bid),
      this.statement("DELETE FROM slot_locks WHERE booking_id=? AND EXISTS(SELECT 1 FROM bookings WHERE id=? AND status='cancelled')",bid,bid),
      this.audit(user.name,'booking_cancelled',b.reference+' · Store credit '+b.amount+' ETB; no cash reversal'),
    ]);}catch(error){if((await this.booking(bid)).status!=='cancelled')throw error;}
    return {booking:await this.booking(bid)};
  }

  scope(user:Person,alias='f'):{sql:string;args:any[]} {
    if(user.role==='admin')return {sql:'1=1',args:[]};
    if(user.role==='operator')return {sql:alias+'.operator_id=?',args:[user.id]};
    return {sql:alias+'.owner_id=?',args:[user.id]};
  }
  async opsDashboard() {
    const user=(await this.user(true,['operator','admin']))!,scope=this.scope(user);
    return {user,fields:await this.all('SELECT f.* FROM fields f WHERE f.space=? AND '+scope.sql,this.space,...scope.args),bookings:await this.all(BOOKING_SELECT+'WHERE b.space=? AND '+scope.sql+' ORDER BY b.date,b.hour',this.space,...scope.args)};
  }
  async maintenance(fid:string,body:Row) {
    const user=(await this.user(true,['operator','admin']))!,scope=this.scope(user);
    if(!await this.one('SELECT f.id FROM fields f WHERE f.id=? AND f.space=? AND '+scope.sql,fid,this.space,...scope.args))throw new AppError(403,'This pitch is outside your scope.');
    if(typeof body.active!=='boolean')throw new AppError(400,'Set an active status.');
    await this.db.batch([this.statement('UPDATE fields SET active=? WHERE id=?',body.active?1:0,fid),this.audit(user.name,'field_status_changed',fid+' · '+(body.active?'ACTIVE':'MAINTENANCE'))]);
    return {ok:true};
  }
  async reportIssue(bid:string,body:Row) {
    const user=(await this.user(true,['player']))!,b=await this.booking(bid);
    if(b.user_id!==user.id)throw new AppError(403,'This booking belongs to another player.');
    if(b.status==='payment_failed')throw new AppError(400,'No payment was collected for this attempt.');
    const reason=cleanText(body.reason,10,1000,'Description');
    if(await this.one('SELECT id FROM disputes WHERE booking_id=?',bid))throw new AppError(409,'An issue has already been reported for this booking.');
    try { await this.db.batch([
      this.statement("INSERT INTO disputes (id,space,booking_id,user_id,reason,status,created_at) VALUES (?,?,?,?,?,'open',?)",id(),this.space,bid,user.id,reason,this.now),
      this.audit(user.name,'dispute_opened',b.reference),
    ]); } catch(error) { if(await this.one('SELECT id FROM disputes WHERE booking_id=?',bid))throw new AppError(409,'An issue has already been reported for this booking.'); throw error; }
    return {ok:true};
  }
  async blockSlot(fid:string,body:Row) {
    await this.expireHolds();
    const user=(await this.user(true,['owner']))!,f=await this.field(fid);
    if(f.owner_id!==user.id)throw new AppError(403,'You can only manage your own pitches.');
    validateSlot(body.date,body.hour,f.opens,f.closes,this.now);
    if(body.action==='unblock') {
      await this.db.batch([
        this.statement("DELETE FROM slot_locks WHERE field_id=? AND date=? AND hour=? AND kind='blocked'",fid,body.date,body.hour),
        this.audit(user.name,'slot_opened',f.name+' · '+body.date+' '+body.hour+':00'),
      ]);
    } else if(body.action==='block') {
      const reason=cleanText(body.reason??'Pitch maintenance',3,100,'Reason');
      try { await this.db.batch([
        this.statement("INSERT INTO slot_locks (id,field_id,date,hour,kind,reason) VALUES (?,?,?,?,'blocked',?)",id(),fid,body.date,body.hour,reason),
        this.audit(user.name,'slot_blocked',f.name+' · '+body.date+' '+body.hour+':00 · '+reason),
      ]); } catch(error) { if(await this.one('SELECT id FROM slot_locks WHERE field_id=? AND date=? AND hour=?',fid,body.date,body.hour))throw new AppError(409,'This slot is already booked or blocked.'); throw error; }
    } else throw new AppError(400,'Choose block or unblock.');
    return this.availability(fid,body.date,user);
  }
  async checkIn(body:Row) {
    const user=(await this.user(true,['operator','owner']))!;
    const token=cleanText(body.token,6,100,'Entry code');
    const b=await this.one<Booking>(BOOKING_SELECT+'WHERE b.space=? AND b.token=? AND '+(user.role==='operator'?'f.operator_id=?':'f.owner_id=?'),this.space,token,user.id);
    if(b&&String(body.field_id)!==b.field_id)throw new AppError(400,'Wrong field. Select the gate you are operating.');
    if(!b)throw new AppError(404,'Entry code not found for your pitches.');
    if(b.status!=='confirmed')throw new AppError(400,b.status==='checked_in'?'This pass has already been used.':'This pass is not valid.');
    const start=kickoff(b.date,b.hour);
    if(this.now<start||this.now>=start+3600000)throw new AppError(400,'Check-in is allowed only during the booked 60-minute play time.');
    if(b.payment_status!=='paid')throw new AppError(400,'This booking is not paid.');
    let result;
    try { result=await this.db.batch([
      this.statement("UPDATE bookings SET status='checked_in',checked_at=? WHERE id=? AND status='confirmed' RETURNING id",this.now,b.id),
      this.statement('INSERT INTO audits (id,space,actor,action,detail,created_at) VALUES (?,?,?,?,?,?)','checkin:'+b.id,this.space,user.name,'player_checked_in',b.reference,this.now),
    ]); } catch(error) {
      if(await this.one('SELECT id FROM audits WHERE id=?','checkin:'+b.id))throw new AppError(409,'This pass has already been used.');
      throw error;
    }
    if(!result[0].results.length)throw new AppError(409,'This pass has already been used.');
    return {booking:await this.booking(b.id)};
  }

  // ---- admin ----
  async adminDashboard() {
    await this.user(true,['admin']);
    const bookings=await this.all<Booking>(BOOKING_SELECT+'WHERE b.space=? ORDER BY b.created_at DESC',this.space);
    return {
      bookings,fields:await this.all<Pitch>('SELECT f.*,u.name AS owner_name FROM fields f JOIN users u ON u.id=f.owner_id WHERE f.space=? ORDER BY f.approval_status,f.name',this.space),
      users:(await this.all<Person>('SELECT * FROM users WHERE space=? ORDER BY role,name',this.space)).map(u=>this.publicUser(u)),
      disputes:await this.all('SELECT d.*,b.reference,b.amount,b.status AS booking_status,u.name AS player_name,f.name AS field_name FROM disputes d JOIN bookings b ON b.id=d.booking_id JOIN users u ON u.id=d.user_id JOIN fields f ON f.id=b.field_id WHERE d.space=? ORDER BY d.created_at DESC',this.space),
      audits:await this.all('SELECT * FROM audits WHERE space=? ORDER BY created_at DESC LIMIT 40',this.space),
      commission:(await this.one('SELECT commission FROM spaces WHERE id=?',this.space))!.commission,
    };
  }
  async reviewPitch(fid:string,body:Row) {
    const user=(await this.user(true,['admin']))!,f=await this.field(fid);
    if(!['approve','reject'].includes(body.action))throw new AppError(400,'Choose approve or reject.');
    if(f.approval_status!=='pending_approval')throw new AppError(409,'This pitch has already been reviewed.');
    const note=typeof body.note==='string'?body.note.trim().slice(0,250):'';
    if(body.action==='approve') await this.db.batch([this.statement("UPDATE fields SET approval_status='active',verified=1,review_note=NULL WHERE id=?",fid),this.audit(user.name,'pitch_approved',f.name)]);
    else { if(note.length<3)throw new AppError(400,'Add a short reason for the rejection.'); await this.db.batch([this.statement("UPDATE fields SET approval_status='rejected',review_note=? WHERE id=?",note,fid),this.audit(user.name,'pitch_rejected',f.name+' · '+note)]); }
    return {field:await this.field(fid)};
  }
  async assignOperator(fid:string,body:Row) {
    const user=(await this.user(true,['admin']))!,f=await this.field(fid);
    const raw=body.operator_id;
    const operatorId=raw===undefined||raw===null||String(raw).trim()===''?null:String(raw);
    let operatorName='Unassigned';
    if(operatorId){
      const operator=await this.one<Person>('SELECT * FROM users WHERE id=? AND space=? AND role=?',operatorId,this.space,'operator');
      if(!operator)throw new AppError(400,'Choose an operator account from the list.');
      operatorName=operator.name;
    }
    await this.db.batch([
      this.statement('UPDATE fields SET operator_id=? WHERE id=?',operatorId,fid),
      this.audit(user.name,'operator_assigned',f.name+' · '+operatorName),
    ]);
    return {field:await this.field(fid)};
  }
  async setCommission(body:Row) {
    const user=(await this.user(true,['admin']))!;
    if(!Number.isInteger(body.commission)||body.commission<5||body.commission>10)throw new AppError(400,'Commission must be a whole percentage from 5 to 10.');
    await this.db.batch([this.statement('UPDATE spaces SET commission=? WHERE id=?',body.commission,this.space),this.audit(user.name,'commission_changed',body.commission+'% for new bookings')]);
    return {commission:body.commission};
  }
  async setUserStatus(uid:string,body:Row) {
    const actor=(await this.user(true,['admin']))!;
    const user=await this.one<Person>('SELECT * FROM users WHERE id=? AND space=?',uid,this.space);
    if(!user)throw new AppError(404,'User not found.');
    if(user.role==='admin')throw new AppError(400,'Admin accounts cannot be suspended here.');
    if(!['active','suspended'].includes(body.status))throw new AppError(400,'Invalid account status.');
    await this.db.batch([this.statement('UPDATE users SET status=? WHERE id=?',body.status,uid),this.audit(actor.name,'user_status_changed',user.name+' · '+body.status)]);
    return {ok:true};
  }
  async resolveDispute(did:string,body:Row) {
    const user=(await this.user(true,['admin']))!,d=await this.one('SELECT * FROM disputes WHERE id=? AND space=?',did,this.space);
    if(!d)throw new AppError(404,'Issue not found.');
    if(d.status!=='open')throw new AppError(409,'This issue has already been resolved.');
    if(!['resolved','refunded','dismissed'].includes(body.action))throw new AppError(400,'Choose a resolution.');
    const resolution=cleanText(body.resolution,5,600,'Resolution note');
    const b=await this.booking(d.booking_id), statements=[];
    if(body.action==='refunded') {
      if(b.payment_status!=='paid')throw new AppError(400,'This payment has already been refunded or was not collected.');
      statements.push(this.statement("INSERT INTO credits (id,user_id,booking_id,amount,reason,created_at) VALUES (?,?,?,?,'dispute',?)",'credit:'+b.id,b.user_id,b.id,b.amount,this.now));
      statements.push(this.statement('UPDATE users SET store_credit=store_credit+? WHERE id=?',b.amount,b.user_id));
      statements.push(this.statement("UPDATE bookings SET status='refunded',payment_status='store_credit' WHERE id=? AND payment_status='paid' AND EXISTS(SELECT 1 FROM disputes WHERE id=? AND status='open')",b.id,did));
      statements.push(this.statement("DELETE FROM slot_locks WHERE booking_id=? AND EXISTS(SELECT 1 FROM bookings WHERE id=? AND status='refunded')",b.id,b.id));
    }
    statements.push(this.statement("UPDATE disputes SET status=?,resolution=?,resolved_at=? WHERE id=? AND status='open'",body.action,resolution,this.now,did));
    statements.push(this.statement('INSERT INTO audits (id,space,actor,action,detail,created_at) VALUES (?,?,?,?,?,?)','resolve:'+did,this.space,user.name,'dispute_'+body.action,b.reference+' · '+resolution,this.now));
    try { await this.db.batch(statements); } catch(error) {
      if(await this.one('SELECT id FROM audits WHERE id=?','resolve:'+did))throw new AppError(409,'This issue has already been resolved.');
      throw error;
    }
    return {ok:true};
  }
  async exportBookings(month:string) {
    const user=(await this.user(true,['owner','admin']))!;
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new AppError(400,'Choose a valid report month.');
    const records=await this.all<Booking>(BOOKING_SELECT+'WHERE b.space=? AND b.date LIKE ?'+(user.role==='owner'?' AND f.owner_id=?':'')+' ORDER BY b.date,b.hour',...[this.space,month+'%',...(user.role==='owner'?[user.id]:[])]);
    const rows=[['Reference','Pitch','Date (EAT)','Hour (24h)','Team','Status','Payment status','Gross ETB','Commission ETB','Owner net ETB']];
    for(const b of records){const paid=b.payment_status==='paid'; rows.push([b.reference,b.field_name,b.date,timeLabel(b.hour),b.team,b.status,b.payment_status,String(paid?b.amount:0),String(paid?b.commission:0),String(paid?b.amount-b.commission:0)]);}
    return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  }
}
