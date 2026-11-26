import {redirect} from 'next/navigation';
import AppClient from '../app-client';
import {currentUser} from '../../lib/session';
import {dashboardRoute} from '../../lib/domain.ts';

export const dynamic='force-dynamic';

export default async function Page(){
 const user=await currentUser();
 if(!user)redirect('/login?next=/owner');
 if(!['owner','admin'].includes(user.role))redirect(dashboardRoute(user.role));
 return <AppClient view="owner"/>;
}
