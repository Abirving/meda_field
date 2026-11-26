import {redirect} from 'next/navigation';
import AppClient from '../app-client';
import {currentUser} from '../../lib/session';
import {serverLang} from '../../lib/i18n-server.ts';

export const dynamic='force-dynamic';

export default async function Page(){ const user=await currentUser(); if(!user)redirect('/login?next=/saved'); const lang=await serverLang(); return <AppClient view="saved" initialLang={lang}/>; }
