import {redirect} from 'next/navigation';
import AppClient from '../app-client';
import {currentUser} from '../../lib/session';

export const dynamic='force-dynamic';

export default async function Page(){ const user=await currentUser(); if(!user)redirect('/login?next=/saved'); return <AppClient view="saved"/>; }
