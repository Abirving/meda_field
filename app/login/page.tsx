import {redirect} from 'next/navigation';
import {LoginForm} from '../auth-forms';
import {adminExists, currentUser} from '../../lib/session';
import {dashboardRoute} from '../../lib/domain.ts';
import {serverLang} from '../../lib/i18n-server.ts';

export const dynamic='force-dynamic';

export default async function Page(){
 const user=await currentUser();
 if(user)redirect(dashboardRoute(user.role));
 // First-time admin setup is only relevant until the first administrator exists.
 const adminPresent=await adminExists();
 const lang=await serverLang();
 return <LoginForm showAdminSetup={!adminPresent} initialLang={lang}/>;
}
