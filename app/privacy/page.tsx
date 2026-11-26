import type {Metadata} from 'next';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Privacy · Meda Pass',description:'How Meda Pass collects, uses, and protects your account details.'};

export default function Page(){
 return <main className="legal-page"><article className="legal-card">
  <p className="eyebrow">LEGAL · PRIVACY</p>
  <h1>Your data, kept to the minimum.</h1>
  <p className="lede">Meda Pass only asks for what a booking actually needs: who you are, how to reach you, and how to keep you signed in. This page explains that in plain language.</p>

  <h2>What we collect</h2>
  <ul>
   <li><strong>Account details</strong> — your name, email address, and Ethiopian mobile number, provided when you register or complete your profile.</li>
   <li><strong>Booking records</strong> — the pitch, date, time, and price of each reservation, plus its check-in pass.</li>
   <li><strong>Sign-in method</strong> — a password hash (never the password itself), or your Google account identifier if you use Google sign-in.</li>
  </ul>

  <h2>Signing in with Google</h2>
  <p>Google sign-in is offered to players only. When you choose it, Google shares your email address, your display name, and an account identifier with us. We use these to create or match your Meda Pass player account. We never receive your Google password, and we do not post anything on your behalf. If your Google account is already tied to a staff or pitch-owner account, Google sign-in is refused for security.</p>

  <h2>Your phone number</h2>
  <p>Your mobile number is required before your first booking so that pitch owners and gate staff can reach you about the game you booked. It is shown only to the owner and operators of the pitch you are actually playing at. If you signed up with Google, you are asked to confirm this number once, on the profile step.</p>

  <h2>Cookies and sessions</h2>
  <p>We set a single secure, HTTP-only session cookie (<code>mp_session</code>) that keeps you signed in. It is signed so it cannot be tampered with, and it is not readable by client-side scripts. During Google sign-in we set a short-lived cookie to protect the exchange, which is cleared as soon as sign-in finishes. We do not use advertising or third-party tracking cookies.</p>

  <h2>How we use and keep your data</h2>
  <p>Your details are used to operate bookings, issue entry passes, resolve disputes, and keep the platform secure. Access is limited by role, so a pitch owner sees only the bookings for their own pitches. Personal data is retained while your account is active; contact support to request removal.</p>

  <p className="legal-contact">Questions about your data? Reach us from the <a href="/support">support page</a>.</p>
 </article><nav className="legal-links" aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/">Back to Meda Pass</a></nav></main>;
}
