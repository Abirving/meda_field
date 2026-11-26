import {redirect} from 'next/navigation';
import {ForgotPasswordForm} from '../auth-forms';
import {currentUser} from '../../lib/session';
import {dashboardRoute} from '../../lib/domain.ts';
import {serverLang} from '../../lib/i18n-server.ts';

export const dynamic='force-dynamic';

export default async function Page(){
 const user=await currentUser();
 if(user)redirect(dashboardRoute(user.role));
 const lang=await serverLang();
 return <ForgotPasswordForm initialLang={lang}/>;
}
