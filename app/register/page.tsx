import {redirect} from 'next/navigation';
import {RegisterForm} from '../auth-forms';
import {currentUser} from '../../lib/session';
import {dashboardRoute} from '../../lib/domain.ts';

export const dynamic='force-dynamic';

export default async function Page(){ const user=await currentUser(); if(user)redirect(dashboardRoute(user.role)); return <RegisterForm/>; }
