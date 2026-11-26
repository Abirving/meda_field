import AppClient from './app-client';
import {serverLang} from '../lib/i18n-server.ts';

// Reads the mp_lang cookie so the first paint matches the stored language.
export const dynamic='force-dynamic';

export default async function Page(){ const lang=await serverLang(); return <AppClient view="discover" initialLang={lang}/>; }
