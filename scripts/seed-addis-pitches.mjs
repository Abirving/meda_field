#!/usr/bin/env node
/**
 * One-time seed — real Addis Ababa football / futsal venues.
 *
 * Pre-loads a set of known public grounds as `directory` listings owned by the
 * existing admin account, so players can discover venues while owners have not
 * yet claimed them online. Run MANUALLY against remote D1 (it is intentionally
 * NOT part of lib/seed.ts, which only initializes schema-level rows):
 *
 *   $env:CLOUDFLARE_API_TOKEN="<workers + d1 edit token>"
 *   node scripts/seed-addis-pitches.mjs
 *
 * The statements are idempotent: each row has a stable slug id and is inserted
 * with `ON CONFLICT(id) DO NOTHING`, so re-running never duplicates a venue.
 */
import {execFileSync} from 'node:child_process';
import {writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const CONFIG='dist/server/wrangler.json';
const WRANGLER='node_modules/wrangler/bin/wrangler.js';
const SPACE='meda-main';

// subcity / woreda / address / format / price per the Meda Pass venue survey.
// peak_price is the evening rate (two hours from 17:00 EAT).
const venues=[
  {id:'addis-sport-park',name:'Addis Sport Park',subcity:'Kirkos',woreda:'03',address:'St. Urael Church, Kirkos',format:'5-a-side',price:600,peak:900,art:0,image:'https://addissportpark.com/_next/image?url=%2Fapi%2Fhero-addis%2Fphoto_11_2026-04-06_13-02-34.jpg&w=3840&q=75',description:'A popular Kirkos ground by St. Urael Church hosting five-a-side games with seven-a-side fixtures available.'},
  {id:'seven-futsal',name:'Seven Futsal',subcity:'Bole',woreda:'03',address:'Gerji, in front of Unity University',format:'5-a-side',price:600,peak:900,art:1,image:null,description:'A well-known futsal court in Gerji, right in front of Unity University, booked for evening five-a-side matches.'},
  {id:'22-golagul',name:'22 Golagul',subcity:'Bole',woreda:'04',address:'Golagul, Woreda 04, Bole',format:'5-a-side',price:500,peak:700,art:2,image:null,description:'A neighbourhood five-a-side pitch in Golagul, Bole Woreda 04, popular for after-work games.'},
  {id:'rwanda-meda',name:'Rwanda Meda',subcity:'Bole',woreda:'02',address:'Woreda 02, Bole',format:'5-a-side',price:500,peak:700,art:3,image:null,description:'A community five-a-side ground in Bole Woreda 02, a short walk from the Rwanda area.'},
  {id:'24-meda',name:'24 Meda',subcity:'Bole',woreda:'05',address:'Woreda 05, Bole',format:'5-a-side',price:500,peak:700,art:4,image:null,description:'An open five-a-side field serving Bole Woreda 05 and the surrounding neighbourhoods.'},
  {id:'youth-center-futsal',name:'Youth Center Futsal',subcity:'Yeka',woreda:'07',address:'Woreda 07, Yeka',format:'5-a-side',price:400,peak:600,art:5,image:'https://www.addissport.gov.et/uploads/fields/Youth_Center_Futsal.jpg',description:'A youth-centre futsal court in Yeka Woreda 07 offering affordable five-a-side play.'},
  {id:'50-kebele-football-meda',name:'50 Kebele Football Meda',subcity:'Kirkos',woreda:'03',address:'Woreda 03, Kirkos',format:'7-a-side',price:500,peak:700,art:0,image:'https://addissport.gov.et/uploads/fields/50_Kebele_Football_Meda.jpg',description:'A seven-a-side neighbourhood field in Kirkos Woreda 03, used for weekend community leagues.'},
  {id:'addis-sefer-football-field',name:'Addis Sefer Football Field',subcity:'Nifas Silk',woreda:'09',address:'Woreda 09, Nifas Silk',format:'7-a-side',price:600,peak:900,art:1,image:'https://www.addissport.gov.et/uploads/fields/Addis_Sefer.jpg',description:'A seven-a-side pitch in Nifas Silk Woreda 09 serving the wider Addis Sefer community.'},
  {id:'george-nikola-meda',name:'George Nikola Meda',subcity:'Addis Ketema',woreda:'13',address:'Woreda 13, Addis Ketema',format:'7-a-side',price:600,peak:900,art:2,image:'https://addissport.gov.et/uploads/fields/George_Nikola.jpg',description:'A seven-a-side field in Addis Ketema Woreda 13, a familiar ground for local teams.'},
  {id:'juventus-sports-club',name:'Juventus Sports Club',subcity:'Kirkos',woreda:'03',address:'Meskel Square, Kirkos',format:'5-a-side',price:600,peak:900,art:3,image:null,description:'A five-a-side ground near Meskel Square in Kirkos, convenient for central-city kickoffs.'},
  {id:'15-meda',name:'15 Meda',subcity:'Arada',woreda:'03',address:'Kebena, Arada',format:'5-a-side',price:600,peak:900,art:4,image:null,description:'A five-a-side pitch in the Kebena area of Arada, serving players across the old city.'},
  {id:'28-meda',name:'28 Meda',subcity:'Yeka',woreda:'06',address:'Woreda 06, Yeka',format:'5-a-side',price:500,peak:700,art:5,image:null,description:'A neighbourhood five-a-side field in Yeka Woreda 06 with floodlit evening slots.'},
];

const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const lit=value=>value===null||value===undefined?'NULL':(typeof value==='number'?String(value):quote(value));

// owner_id resolves to the existing admin in the same space; the guard makes the
// whole statement a no-op when no admin exists yet.
const owner="(SELECT id FROM users WHERE space="+quote(SPACE)+" AND role='admin' ORDER BY created_at LIMIT 1)";
const guard="WHERE EXISTS (SELECT 1 FROM users WHERE space="+quote(SPACE)+" AND role='admin')";

const columns='(id,space,owner_id,name,subcity,woreda,sport,operator_id,address,description,format,price,peak_price,peak_start,opens,closes,amenities,rating,reviews,art,verified,active,approval_status,image_url,listing_type)';
const sql=venues.map(v=>[
  'INSERT INTO fields '+columns,
  'SELECT '+[lit(v.id),lit(SPACE),owner,lit(v.name),lit(v.subcity),lit(v.woreda),"'FOOTBALL'",'NULL',
    lit(v.address),lit(v.description),lit(v.format),lit(v.price),lit(v.peak),'17','6','23',
    lit('Floodlights'),lit('0.0'),'0',lit(v.art),'1','1',lit('active'),lit(v.image),lit('directory')].join(','),
  guard,'ON CONFLICT(id) DO NOTHING;',
].join('\n')).join('\n\n');

const file=join(tmpdir(),'seed-addis-pitches.sql');
writeFileSync(file,sql);
try {
  const wrangler=(...args)=>execFileSync(process.execPath,[WRANGLER,...args],{stdio:'inherit'});
  console.log('Seeding '+venues.length+' Addis Ababa venues into remote D1…');
  wrangler('d1','execute','DB','--remote','--config',CONFIG,'--file',file);
  console.log('\nVerifying directory listings…');
  wrangler('d1','execute','DB','--remote','--config',CONFIG,'--command',"SELECT COUNT(*) AS directory_venues FROM fields WHERE space='"+SPACE+"' AND listing_type='directory'");
} finally {
  rmSync(file,{force:true});
}
