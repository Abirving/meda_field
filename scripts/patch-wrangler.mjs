#!/usr/bin/env node
/**
 * Re-applies the deployment settings that `npm run build` overwrites.
 *
 * The vinext build regenerates `dist/server/wrangler.json` with a placeholder
 * D1 id and empty vars, which would point the worker at the wrong database and
 * drop sandbox mode. This script restores the real bindings and adds the cron
 * trigger, then writes the file back. Run it after every build:
 *
 *   npm.cmd run build
 *   node scripts/patch-wrangler.mjs
 */
import {readFileSync,writeFileSync} from 'node:fs';

const CONFIG='dist/server/wrangler.json';
const DATABASE_ID='04a32f27-9bdd-49a3-871a-316633ae7756';
const TURFPASS_MODE='sandbox';
/** Housekeeping (holds, no-shows, stale sessions) runs every five minutes. */
const CRON='*/5 * * * *';

const config=JSON.parse(readFileSync(CONFIG,'utf8'));

const database=(config.d1_databases??[]).find(db=>db.binding==='DB');
if(!database)throw new Error('No D1 binding named "DB" in '+CONFIG);
database.database_name='site-creator-d1';
database.database_id=DATABASE_ID;

config.vars={...config.vars,TURFPASS_MODE};
config.triggers={...config.triggers,crons:[CRON]};

writeFileSync(CONFIG,JSON.stringify(config));
console.log(`Patched ${CONFIG}: DB ${DATABASE_ID}, TURFPASS_MODE ${TURFPASS_MODE}, crons ["${CRON}"]`);
