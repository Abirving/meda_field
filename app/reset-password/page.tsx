import {ResetPasswordForm} from '../auth-forms';
import {serverLang} from '../../lib/i18n-server.ts';

export const dynamic='force-dynamic';

// Reachable whether or not a session exists: redeeming a link works even for a
// user who is currently signed in (the reset then revokes every session).
export default async function Page(){
 const lang=await serverLang();
 return <ResetPasswordForm initialLang={lang}/>;
}
