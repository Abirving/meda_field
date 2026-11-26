import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {TurfService} from '../lib/service.ts';
import {normalizePhone,validateSlot,addisDate,datePlus,kickoff,timeLabel,csvCell,AppError,slotHours} from '../lib/domain.ts';
import {hashPassword,verifyPassword,signSessionToken,readSignedToken,sessionSecret} from '../lib/auth.ts';

// Executes the real migration and service SQL using SQLite. The adapter mirrors
// D1 prepared statements and transactional batch semantics; no business mocks.
class LocalDB {
 raw:DatabaseSync;
 constructor(){this.raw=new DatabaseSync(':memory:');this.raw.exec('PRAGMA foreign_keys=ON;');for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())this.raw.exec(readFileSync('drizzle/'+name,'utf8'));}
 prepare(sql:string){return new LocalStatement(this,sql,[]);}
 async batch(items:LocalStatement[]){this.raw.exec('BEGIN');try{const result=items.map(s=>s.execute());this.raw.exec('COMMIT');return result;}catch(e){this.raw.exec('ROLLBACK');throw e;}}
}
class LocalStatement {
 db:LocalDB;sql:string;args:any[];
 constructor(db:LocalDB,sql:string,args:any[]){this.db=db;this.sql=sql;this.args=args;}
 bind(...args:any[]){return new LocalStatement(this.db,this.sql,args);}
 execute(){const results=this.db.raw.prepare(this.sql).all(...this.args);return {results,success:true,meta:{changes:0}};}
 async all(){return this.execute();}
 async run(){return this.execute();}
 async first(){return this.execute().results[0]??null;}
}
const NOW=Date.parse('2026-10-26T10:00:00+03:00');
const BOOTSTRAP={ADMIN_BOOTSTRAP_SECRET:'top-secret'};
async function setup(space='test',now=NOW){const local=new LocalDB();const s=new TurfService(local as unknown as D1Database,space,now);await s.init();return {s,local};}
const act=<T extends {id:string}>(s:TurfService,user:T)=>{s.actingUserId=user.id;return user;};
async function player(s:TurfService,n=1){return act(s,await s.register({name:'Player '+n,email:'player'+n+'@meda.test',phone:'09110000'+String(n).padStart(2,'0'),password:'supersecret',role:'player'}));}
async function owner(s:TurfService,n=1){return act(s,await s.register({name:'Owner '+n,email:'owner'+n+'@meda.test',phone:'09210000'+String(n).padStart(2,'0'),password:'supersecret',role:'owner'}));}
async function admin(s:TurfService){return act(s,await s.bootstrapAdmin({secret:BOOTSTRAP.ADMIN_BOOTSTRAP_SECRET,email:'admin@meda.test',phone:'0931000000',password:'adminsecret123',name:'Meda Admin'},BOOTSTRAP));}
async function adminUser(s:TurfService){const u=await s.one<any>('SELECT * FROM users WHERE space=? AND role=? LIMIT 1',s.space,'admin');s.actingUserId=u.id;return u;}
async function makePitch(s:TurfService,overrides:Record<string,unknown>={}){const {field}=await s.createPitch({name:'Bole Victory Turf',subcity:'Bole',woreda:'03',address:'Bole Road',description:'A well kept five-a-side pitch with bright floodlights.',format:'5-a-side',price:800,peak_price:1200,opens:8,closes:12,amenities:'Floodlights',...overrides});return field;}
async function livePitch(s:TurfService,overrides:Record<string,unknown>={}){await owner(s);const field=await makePitch(s,overrides);await admin(s);await s.reviewPitch(field.id,{action:'approve'});return field;}
const request=(fid:string,extra:Record<string,unknown>={})=>({field_id:fid,date:'2026-10-27',hour:9.25,team:'Test United',method:'telebirr',simulation:'success',idempotency_key:crypto.randomUUID(),...extra});
async function book(s:TurfService,fid:string,extra:Record<string,unknown>={}){const r=request(fid,extra);const h=await s.holdSlot(r);return s.createBooking({...r,hold_id:h.hold.id});}
const fails=(fn:()=>Promise<unknown>,status:number)=>assert.rejects(fn,(e:unknown)=>e instanceof AppError&&e.status===status);

test('75-minute cadence, final play hour, EAT and real calendar validation',()=>{assert.deepEqual(slotHours(8,12),[8,9.25,10.5]);assert.equal(timeLabel(9.25),'09:15');assert.equal(timeLabel(10.5),'10:30');assert.equal(addisDate(Date.parse('2026-10-26T22:00:00Z')),'2026-10-27');assert.throws(()=>validateSlot('2026-10-27',10,6,23,NOW),AppError);assert.throws(()=>validateSlot('2026-02-31',11,6,23,NOW),AppError);assert.equal(normalizePhone('0911 123 456'),'+251911123456');assert.equal(csvCell('+1'),'"\'+1"');});
test('session secret falls back to the bootstrap secret and signing rejects tampering',async()=>{assert.equal(sessionSecret({}),'');assert.equal(sessionSecret({ADMIN_BOOTSTRAP_SECRET:'x'}),'x');const signed=await signSessionToken('abc','secret');assert.equal(await readSignedToken(signed,'secret'),'abc');assert.equal(await readSignedToken(signed+'x','secret'),null);assert.equal(await readSignedToken('abc.def','secret'),null);});

test('schema init seeds only the shared space and exposes no accounts',async()=>{const {s}=await setup();await s.init();const boot=await s.bootstrap();assert.equal(boot.fields.length,0);assert.equal(boot.user,null);assert.equal((await s.all('SELECT * FROM users')).length,0);assert.equal((await s.all('SELECT * FROM spaces')).length,1);});
test('registration creates isolated accounts with hashed passwords and no public password field',async()=>{const {s}=await setup();const p=await player(s);const o=await owner(s);assert.equal(p.role,'player');assert.equal(o.role,'owner');assert.equal((p as any).password_hash,undefined);const row=(await s.one<{password_hash:string}>('SELECT password_hash FROM users WHERE id=?',p.id))!;assert.match(row.password_hash,/^pbkdf2\$100000\$/);assert.equal(await verifyPassword('supersecret',row.password_hash),true);await fails(()=>s.register({name:'Dup',email:'player1@meda.test',phone:'0911999999',password:'supersecret',role:'player'}),409);await fails(()=>s.register({name:'Bad',email:'x@y.z',phone:'0911999998',password:'short',role:'player'}),400);await fails(()=>s.register({name:'Bad Role',email:'z@y.z',phone:'0911999997',password:'supersecret',role:'admin'}),400);});
test('login verifies passwords against email or phone and never trusts a shared demo password',async()=>{const {s}=await setup();const p=await player(s);s.actingUserId=null;const byEmail=await s.login({identifier:'player1@meda.test',password:'supersecret'});assert.equal(byEmail.id,p.id);const byPhone=await s.login({identifier:'0911000001',password:'supersecret'});assert.equal(byPhone.id,p.id);await fails(()=>s.login({identifier:'player1@meda.test',password:'MedaDemo!2026'}),401);await fails(()=>s.login({identifier:'nobody@meda.test',password:'supersecret'}),401);});

test('sessions resolve to a user, expire, and end on logout',async()=>{const {s}=await setup();const p=await player(s);const token=await s.createSession(p.id);assert.equal((await s.sessionUser(token))?.id,p.id);assert.equal((await s.sessionUser('not-a-token')),null);await s.endSession(token);assert.equal(await s.sessionUser(token),null);const t2=await s.createSession(p.id);s.now+=31*24*60*60*1000;assert.equal(await s.sessionUser(t2),null);});

test('the first administrator is created once, only with the bootstrap secret',async()=>{const {s}=await setup();await fails(()=>s.bootstrapAdmin({secret:'wrong',email:'a@b.co',phone:'0931000000',password:'adminsecret123'},BOOTSTRAP),403);await fails(()=>s.bootstrapAdmin({secret:'top-secret',email:'a@b.co',phone:'0931000000',password:'adminsecret123'},{}),503);const a=await admin(s);assert.equal(a.role,'admin');assert.equal(await s.adminExists(),true);await fails(()=>s.bootstrapAdmin({secret:'top-secret',email:'b@b.co',phone:'0931000001',password:'adminsecret123'},BOOTSTRAP),409);await fails(()=>s.bootstrapAdmin({secret:'top-secret',email:'c@b.co',phone:'0931000002',password:'adminsecret123'},{ADMIN_BOOTSTRAP_SECRET:'other'}),403);});

test('new owner pitches stay private until an administrator approves them',async()=>{const {s}=await setup();const o=await owner(s);const field=await makePitch(s);assert.equal(field.approval_status,'pending_approval');assert.equal((await s.bootstrap()).fields.length,0);await fails(()=>s.availability(field.id,'2026-10-27'),404);assert.equal((await s.availability(field.id,'2026-10-27',o)).slots.length,3);await admin(s);await fails(()=>s.reviewPitch(field.id,{action:'reject',note:''}),400);await s.reviewPitch(field.id,{action:'approve'});assert.equal((await s.bootstrap()).fields.length,1);await fails(()=>s.reviewPitch(field.id,{action:'approve'}),409);assert.equal((await s.availability(field.id,'2026-10-27')).slots.length,3);});
test('rejected pitches keep the reviewer note and never reach public search',async()=>{const {s}=await setup();await owner(s);const field=await makePitch(s);await admin(s);await s.reviewPitch(field.id,{action:'reject',note:'Photos do not match the address.'});const stored=await s.field(field.id);assert.equal(stored.approval_status,'rejected');assert.equal(stored.review_note,'Photos do not match the address.');assert.equal((await s.bootstrap()).fields.length,0);});
test('owner dashboards are scoped to their own pitches',async()=>{const {s}=await setup();await owner(s,1);await makePitch(s,{name:'Owner One Ground'});await owner(s,2);await makePitch(s,{name:'Owner Two Ground'});const dash=await s.ownerDashboard();assert.equal(dash.fields.length,1);assert.equal(dash.fields[0].name,'Owner Two Ground');});

test('saved pitches are stored per user in the database',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);s.actingUserId=p.id;await s.setSaved(field.id,{action:'save'});assert.deepEqual((await s.bootstrap()).savedFieldIds,[field.id]);const p2=await player(s,2);assert.deepEqual((await s.bootstrap()).savedFieldIds,[]);await act(s,p);await s.setSaved(field.id,{action:'unsave'});assert.deepEqual((await s.bootstrap()).savedFieldIds,[]);await fails(()=>s.setSaved(field.id,{action:'nonsense'}),400);});

test('holds are exclusive, visible, and expire after five minutes',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);const h=await s.holdSlot(request(field.id));assert.equal(h.hold.expires_at,NOW+300000);assert.equal((await s.availability(field.id,'2026-10-27')).slots.find(x=>x.hour===9.25)?.status,'hold');await player(s,2);await fails(()=>s.holdSlot(request(field.id)),409);s.now+=300000;assert.notEqual((await s.holdSlot(request(field.id))).hold.id,h.hold.id);});
test('booking charges the server price, applies idempotency, and rejects foreign or expired holds',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);const h=await s.holdSlot(request(field.id));const payload={...request(field.id),hold_id:h.hold.id,amount:1};const [a,b]=await Promise.all([s.createBooking(payload),s.createBooking(payload)]);assert.equal(a.booking.id,b.booking.id);assert.equal(a.booking.amount,800);assert.equal(a.booking.commission,64);assert.equal((await s.createBooking(payload)).replayed,true);const h2=await s.holdSlot(request(field.id,{hour:10.5}));await player(s,2);await fails(()=>s.createBooking({...request(field.id,{hour:10.5}),hold_id:h2.hold.id}),409);await act(s,p);s.now+=300000;const h3=await s.holdSlot(request(field.id,{hour:10.5}));s.now+=300000;await fails(()=>s.createBooking({...request(field.id,{hour:10.5}),hold_id:h3.hold.id}),409);});
test('failed payment releases the hold without spending credit',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);await s.statement('UPDATE users SET store_credit=500 WHERE id=?',p.id).run();const b=await book(s,field.id,{simulation:'failed'});assert.equal(b.booking.status,'payment_failed');assert.equal((await s.user())?.store_credit,500);assert.equal((await s.availability(field.id,'2026-10-27')).slots.find(x=>x.hour===9.25)?.status,'available');});
test('cancellation issues one store credit that the next booking reuses',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);const b=(await book(s,field.id)).booking;await Promise.all([s.cancelBooking(b.id),s.cancelBooking(b.id)]);assert.equal((await s.user())?.store_credit,800);assert.equal((await s.all('SELECT * FROM credits WHERE booking_id=?',b.id)).length,1);assert.equal((await s.booking(b.id)).payment_status,'store_credit');const next=(await book(s,field.id,{hour:10.5})).booking;assert.equal(next.credit_used,800);assert.equal(next.paid_amount,0);assert.equal((await s.user())?.store_credit,0);});
test('cancellation refuses inside the two-hour boundary and for another player',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);const b=(await book(s,field.id)).booking;await player(s,2);await fails(()=>s.cancelBooking(b.id),403);await act(s,p);s.now=kickoff(b.date,b.hour)-7200000;await fails(()=>s.cancelBooking(b.id),400);});

test('owner-scoped check-in enforces field, paid status, exact time and single use',async()=>{const {s}=await setup();const field=await livePitch(s);const ownerUser=await owner(s,3);const owned=await makePitch(s,{name:'Ops Turf'});await adminUser(s);await s.reviewPitch(owned.id,{action:'approve'});await act(s,ownerUser);const p=await player(s);const b=(await book(s,owned.id)).booking;await act(s,ownerUser);await fails(()=>s.checkIn({token:b.token,field_id:field.id}),400);s.now=kickoff(b.date,b.hour);assert.equal((await s.checkIn({token:b.token,field_id:owned.id})).booking.status,'checked_in');await fails(()=>s.checkIn({token:b.token,field_id:owned.id}),400);});

test('role guards reject cross-role actions and unauthorised routes',async()=>{const {s}=await setup();const p=await player(s);await fails(()=>s.ownerDashboard(),403);await fails(()=>s.createPitch({name:'X Pitch',subcity:'Bole',woreda:'03',address:'Road',format:'5-a-side',price:500,peak_price:700,opens:8,closes:12}),403);await fails(()=>s.adminDashboard(),403);const o=await owner(s);await fails(()=>s.adminDashboard(),403);await fails(()=>s.holdSlot({field_id:'x',date:'2026-10-27',hour:9.25}),403);await admin(s);await fails(()=>s.createPitch({name:'X Pitch',subcity:'Bole',woreda:'03',address:'Road',format:'5-a-side',price:500,peak_price:700,opens:8,closes:12}),403);s.actingUserId=p.id;await fails(()=>s.user(true,['admin']),403);await fails(()=>s.adminDashboard(),403);s.actingUserId=null;await fails(()=>s.user(true),401);void o;});
test('rate limiting blocks bursts and resets after the window',async()=>{const {s}=await setup();for(let i=0;i<5;i++)await s.rateLimit('login','1.2.3.4',5,900000);await fails(()=>s.rateLimit('login','1.2.3.4',5,900000),429);s.now+=900001;await s.rateLimit('login','1.2.3.4',5,900000);assert.ok(true);});

test('dispute resolution records a single store credit and never cash',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);const b=(await book(s,field.id)).booking;await s.reportIssue(b.id,{reason:'Field was double-booked on arrival.'});await adminUser(s);const d=(await s.adminDashboard()).disputes.find(x=>x.booking_id===b.id)!;await s.resolveDispute(d.id,{action:'refunded',resolution:'Approved store credit.'});await fails(()=>s.resolveDispute(d.id,{action:'refunded',resolution:'Duplicate attempt.'}),409);assert.equal((await s.booking(b.id)).payment_status,'store_credit');await act(s,p);assert.equal((await s.user())?.store_credit,800);});
test('suspended accounts cannot sign in or act',async()=>{const {s}=await setup();const p=await player(s);await admin(s);await s.setUserStatus(p.id,{status:'suspended'});s.actingUserId=null;await fails(()=>s.login({identifier:'player1@meda.test',password:'supersecret'}),403);s.actingUserId=p.id;await fails(()=>s.user(true),403);});

test('admin can change commission, manage staff, and export a protected CSV',async()=>{const {s}=await setup();const field=await livePitch(s);const p=await player(s);await book(s,field.id,{team:'=HYPERLINK("bad")'});await adminUser(s);await s.setCommission({commission:7});assert.equal((await s.adminDashboard()).commission,7);const op=await s.createStaff({name:'Gate Op',email:'op@meda.test',phone:'0941000000',password:'opsecret123',role:'operator'});assert.equal(op.role,'operator');await fails(()=>s.createStaff({name:'Bad',email:'bad@meda.test',phone:'0941000001',password:'opsecret123',role:'player'}),400);const csv=await s.exportBookings('2026-10');assert.match(csv,/'=HYPERLINK/);assert.match(csv,/09:15/);await fails(()=>s.exportBookings('bad'),400);void p;});

test('Google sign-in creates an incomplete player that must finish its profile before booking',async()=>{const {s}=await setup();const field=await livePitch(s);const first=await s.googlePlayer({sub:'google-1',email:'newg@meda.test',name:'New G'});assert.equal(first.user.role,'player');assert.equal(first.user.phone,null);assert.equal(first.user.profile_completed,0);assert.equal(first.needsProfile,true);assert.equal((first.user as any).google_sub,undefined);assert.equal((first.user as any).password_hash,undefined);s.actingUserId=first.user.id;await fails(()=>s.holdSlot(request(field.id)),400);await fails(()=>s.createBooking(request(field.id)),400);const done=await s.completeProfile({name:'New G',phone:'0915000001',subcity:'Bole',woreda:'03',password:'supersecret'});assert.equal(done.user.phone,'+251915000001');assert.equal(done.user.profile_completed,1);assert.equal((await s.one<any>('SELECT google_sub FROM users WHERE id=?',first.user.id)).google_sub,'google-1');assert.equal((await s.googlePlayer({sub:'google-1',email:'newg@meda.test',name:'New G'})).needsProfile,false);s.actingUserId=null;assert.equal((await s.login({identifier:'newg@meda.test',password:'supersecret'})).id,first.user.id);s.actingUserId=first.user.id;const h=await s.holdSlot(request(field.id));assert.equal((await s.createBooking({...request(field.id),hold_id:h.hold.id})).booking.status,'confirmed');});

test('Google sign-in is refused for owners, operators, and admins',async()=>{const {s}=await setup();await owner(s);await fails(()=>s.googlePlayer({sub:'g-owner',email:'owner1@meda.test',name:'Owner One'}),403);await admin(s);await fails(()=>s.googlePlayer({sub:'g-admin',email:'admin@meda.test',name:'Meda Admin'}),403);await s.createStaff({name:'Gate Op',email:'op@meda.test',phone:'0941000000',password:'opsecret123',role:'operator'});await fails(()=>s.googlePlayer({sub:'g-op',email:'op@meda.test',name:'Gate Op'}),403);});

test('an existing player account links to Google without creating a duplicate',async()=>{const {s}=await setup();const p=await player(s);const res=await s.googlePlayer({sub:'g-link',email:'player1@meda.test',name:'Player One'});assert.equal(res.user.id,p.id);assert.equal(res.needsProfile,false);assert.equal((await s.all('SELECT * FROM users WHERE space=?',s.space)).length,1);assert.equal((await s.one<any>('SELECT google_sub FROM users WHERE id=?',p.id)).google_sub,'g-link');});

test('profile completion validates the Ethiopian phone and enforces per-space uniqueness',async()=>{const {s}=await setup();await player(s);const g=await s.googlePlayer({sub:'g-2',email:'g2@meda.test',name:'G Two'});s.actingUserId=g.user.id;await fails(()=>s.completeProfile({name:'G Two',phone:'123'}),400);await fails(()=>s.completeProfile({name:'G Two',phone:'0911000001'}),409);const done=await s.completeProfile({name:'G Two',phone:'0911000002'});assert.equal(done.user.profile_completed,1);assert.equal((await s.one<any>('SELECT password_hash FROM users WHERE id=?',g.user.id)).password_hash,null);});

test('owner pitch photos are validated and saved, and directory venues stay public',async()=>{const {s}=await setup();const o=await owner(s);const field=await makePitch(s,{image_url:'https://cdn.example.com/pitch.jpg'});const a=await admin(s);await s.reviewPitch(field.id,{action:'approve'});assert.equal((await s.field(field.id)).image_url,'https://cdn.example.com/pitch.jpg');assert.equal((await s.bootstrap()).fields[0].image_url,'https://cdn.example.com/pitch.jpg');await act(s,o);await fails(()=>s.editField(field.id,{name:'Bole Victory Turf',description:'A well kept five-a-side pitch with bright floodlights.',price:800,peak_price:1200,image_url:'not-a-link'}),400);await s.editField(field.id,{name:'Bole Victory Turf',description:'A well kept five-a-side pitch with bright floodlights.',price:800,peak_price:1200,image_url:''});assert.equal((await s.field(field.id)).image_url,null);await s.statement("INSERT INTO fields (id,space,owner_id,name,subcity,woreda,sport,operator_id,address,description,format,price,peak_price,peak_start,opens,closes,amenities,rating,reviews,art,verified,active,approval_status,listing_type) VALUES ('22-golagul',?,?,'22 Golagul','Bole','04','FOOTBALL',NULL,'Golagul','A neighbourhood five-a-side pitch in Golagul, Bole Woreda 04.','5-a-side',500,700,17,6,23,'Floodlights','0.0',0,2,1,1,'active','directory')",s.space,a.id).run();const boot=await s.bootstrap();assert.equal(boot.fields.find(f=>f.id==='22-golagul')?.listing_type,'directory');assert.equal(boot.fields.length,2);});

test('forgot-password stores a hashed one-time token without revealing whether an account exists',async()=>{const {s}=await setup();await player(s);const unknown=await s.requestPasswordReset({identifier:'nobody@meda.test'},{},'https://x.test');const known=await s.requestPasswordReset({identifier:'player1@meda.test'},{},'https://x.test');assert.deepEqual(unknown,known);assert.equal((await s.all('SELECT * FROM password_resets')).length,1);const row=await s.one<any>('SELECT * FROM password_resets');assert.equal(row.used_at,null);assert.equal(row.expires_at,NOW+30*60*1000);assert.ok(String(row.token_hash).length>=40);assert.notEqual(row.token_hash,'player1@meda.test');});

test('admin reset link sets a new password once, expires after thirty minutes, and revokes sessions',async()=>{const {s}=await setup();const p=await player(s);const session=await s.createSession(p.id);await admin(s);const {link}=await s.adminResetLink(p.id,'https://x.test');assert.match(link,/\/reset-password\?token=/);const token=new URL(link).searchParams.get('token')!;await fails(()=>s.resetPassword({token,password:'short'}),400);await s.resetPassword({token,password:'brandnewpass'});assert.equal(await s.sessionUser(session),null);assert.equal((await s.one<any>('SELECT used_at FROM password_resets')).used_at,NOW);assert.equal((await s.login({identifier:'player1@meda.test',password:'brandnewpass'})).id,p.id);await fails(()=>s.login({identifier:'player1@meda.test',password:'supersecret'}),401);await fails(()=>s.resetPassword({token,password:'anotherpass1'}),400);const fresh=(await s.adminResetLink(p.id,'https://x.test')).link;s.now+=30*60*1000;s.actingUserId=null;await fails(()=>s.resetPassword({token:new URL(fresh).searchParams.get('token')!,password:'anotherpass1'}),400);});

test('scheduled maintenance releases expired holds, closes past games, and prunes stale rows',async()=>{
  const {s}=await setup();
  const field=await livePitch(s);
  const p=await player(s);
  const hold=await s.holdSlot(request(field.id,{hour:8}));
  const attended=(await book(s,field.id,{hour:9.25})).booking;
  const missed=(await book(s,field.id,{hour:10.5})).booking;
  await s.statement("UPDATE bookings SET status='checked_in',checked_at=? WHERE id=?",NOW,attended.id).run();
  const live=await s.createSession(p.id);
  await s.statement('INSERT INTO sessions (id,space,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)','sess-old',s.space,p.id,'hash-old',NOW-1000,NOW).run();
  await s.statement('INSERT INTO password_resets (id,space,user_id,token_hash,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?)','pr-expired',s.space,p.id,'h1',NOW-1000,null,NOW).run();
  await s.statement('INSERT INTO password_resets (id,space,user_id,token_hash,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?)','pr-used',s.space,p.id,'h2',NOW+100000,NOW,NOW).run();
  await s.statement('INSERT INTO password_resets (id,space,user_id,token_hash,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?)','pr-live',s.space,p.id,'h3',NOW+10*24*60*60*1000,null,NOW).run();
  await s.statement('INSERT INTO rate_limits (bucket,key,count,expires_at) VALUES (?,?,?,?)','login','1.1.1.1',1,NOW-1000).run();
  // Advance past every kickoff + 75-minute play window.
  s.now=Date.parse('2026-10-27T18:00:00+03:00');
  const result=await s.runScheduledMaintenance();
  assert.deepEqual(result,{holds:1,completed:1,noShow:1});
  assert.equal((await s.all("SELECT * FROM slot_locks WHERE kind='hold'")).length,0);
  assert.equal(await s.one('SELECT id FROM slot_locks WHERE id=?',hold.hold.id),null);
  assert.equal((await s.booking(attended.id)).status,'completed');
  assert.equal((await s.booking(missed.id)).status,'no_show');
  assert.equal((await s.all('SELECT * FROM sessions')).length,1);
  assert.ok(await s.sessionUser(live));
  assert.deepEqual((await s.all<{id:string}>('SELECT id FROM password_resets')).map(r=>r.id),['pr-live']);
  assert.equal((await s.all('SELECT * FROM rate_limits')).length,0);
  // A second sweep finds nothing left to clean.
  assert.deepEqual(await s.runScheduledMaintenance(),{holds:0,completed:0,noShow:0});
});

test('admins create operators and assign them to pitches so gate staff can check players in',async()=>{
  const {s}=await setup();
  const field=await livePitch(s);
  await adminUser(s);
  const op=await s.createStaff({name:'Gate Op',email:'op@meda.test',phone:'0941000000',password:'opsecret123',role:'operator'});
  assert.equal(op.role,'operator');
  await fails(()=>s.assignOperator(field.id,{operator_id:'nobody'}),400);
  await s.assignOperator(field.id,{operator_id:op.id});
  assert.equal((await s.field(field.id)).operator_id,op.id);
  // The assigned operator can validate a booking at that gate.
  const p=await player(s,1);
  const b=(await book(s,field.id,{hour:8})).booking;
  s.actingUserId=op.id;
  s.now=kickoff(b.date,b.hour);
  assert.equal((await s.checkIn({token:b.token,field_id:field.id})).booking.status,'checked_in');
  // A player account is not a valid operator, and only admins may assign.
  await adminUser(s);
  await fails(()=>s.assignOperator(field.id,{operator_id:p.id}),400);
  await s.assignOperator(field.id,{operator_id:''});
  assert.equal((await s.field(field.id)).operator_id,null);
  s.actingUserId=p.id;
  await fails(()=>s.assignOperator(field.id,{operator_id:op.id}),403);
});
