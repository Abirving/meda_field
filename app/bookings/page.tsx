import {redirect} from 'next/navigation';
import AppClient from '../app-client';
import {currentUser} from '../../lib/session';
import {serverLang} from '../../lib/i18n-server.ts';

// Per-session page: must never be statically prerendered, or the empty-cookie
// build-time render would be cached as a permanent redirect back to /login.
export const dynamic='force-dynamic';

export default async function Page(){ const user=await currentUser(); if(!user)redirect('/login?next=/bookings'); if(!user.phone||Number(user.profile_completed)!==1)redirect('/complete-profile'); const lang=await serverLang(); return <AppClient view="bookings" initialLang={lang}/>; }
