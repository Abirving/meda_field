import {redirect} from 'next/navigation';
import {CompleteProfileForm} from '../auth-forms';
import {currentUser} from '../../lib/session';

// Per-session page: never statically prerendered, or the empty-cookie build-time
// render would be cached as a redirect back to /login.
export const dynamic='force-dynamic';

export default async function Page(){
  const user=await currentUser();
  if(!user)redirect('/login?next=/complete-profile');
  if(user.phone&&Number(user.profile_completed)===1)redirect('/bookings');
  return <CompleteProfileForm name={user.name}/>;
}
