import {redirect} from 'next/navigation';
import {LoginForm} from '../auth-forms';
import {adminExists, currentUser} from '../../lib/session';
import {dashboardRoute} from '../../lib/domain.ts';

export const dynamic='force-dynamic';

export default async function Page(){
 const user=await currentUser();
 if(user)redirect(dashboardRoute(user.role));
 // First-time admin setup is only relevant until the first administrator exists.
 const adminPresent=await adminExists();
 return <LoginForm showAdminSetup={!adminPresent}/>;
}
