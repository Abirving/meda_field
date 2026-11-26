import type {Metadata} from 'next';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Support · Meda Pass',description:'Get help with a booking, claim your venue, or raise a dispute.'};

export default function Page(){
 return <main className="legal-page"><article className="legal-card">
  <p className="eyebrow">HELP · SUPPORT</p>
  <h1>We are on your side of the touchline.</h1>
  <p className="lede">Whether a booking went wrong, you run a pitch, or you want to claim a venue already listed, here is how to reach the right person.</p>

  <h2>Claim your venue</h2>
  <p>If you see your ground listed as a <strong>Directory · Pay at Venue</strong> pitch that you did not submit, you can claim it. Register as a pitch owner, then tell us the venue name and which email you registered with. Once an administrator confirms you, the listing is transferred to your account so you can set real rates, opening hours, and photos.</p>

  <h2>Report a problem with a booking</h2>
  <p>If a pitch was unavailable, the facilities did not match the listing, or a pass failed at the gate, open a dispute from the booking in your <a href="/bookings">bookings page</a>. Include the booking reference and a short description. An administrator reviews every dispute and can resolve it or return the amount as store credit.</p>

  <h2>Account and access help</h2>
  <ul>
   <li><strong>Forgot your password?</strong> Use the <a href="/forgot-password">reset link</a> on the sign-in page.</li>
   <li><strong>Cannot sign in with Google?</strong> Google sign-in is for players only; pitch owners and staff use email and password.</li>
   <li><strong>Number changed?</strong> Update your mobile number from your profile so gate staff can still reach you.</li>
  </ul>

  <h2>Still stuck?</h2>
  <p className="legal-contact">Email us at <a href="mailto:support@medapass.et">support@medapass.et</a> and include your account name and, where relevant, the booking reference. We reply during Addis Ababa working hours (UTC+3).</p>
 </article><nav className="legal-links" aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/">Back to Meda Pass</a></nav></main>;
}
