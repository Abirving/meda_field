import type {Metadata} from 'next';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Terms · Meda Pass',description:'The rules for holding slots, cancelling bookings, and booking directory pitches.'};

export default function Page(){
 return <main className="legal-page"><article className="legal-card">
  <p className="eyebrow">LEGAL · TERMS</p>
  <h1>Fair play, written down.</h1>
  <p className="lede">These terms cover how a slot is held, what happens when plans change, and how listings work on Meda Pass.</p>

  <h2>Five-minute slot holds</h2>
  <p>When you pick a time on a pitch, we reserve that hour for you for five minutes so you can complete checkout without another player taking it. If you do not finish within the hold window, the slot is released back to everyone automatically. Only one active hold is kept per player, per slot.</p>

  <h2>Cancellations and store credit</h2>
  <p>Plans change, so a confirmed booking can be cancelled more than two hours before kick-off. In that case the full amount is returned to you as store credit on your Meda Pass account, which you can spend on any future booking. Because we do not collect real money in this environment, this is recorded as credit rather than a cash reversal.</p>
  <ul>
   <li>Cancellations are accepted only more than two hours before the start of the booked hour.</li>
   <li>At or inside the two-hour boundary, a booking can no longer be cancelled.</li>
   <li>Blocked, in-progress, or already-used passes cannot be cancelled.</li>
  </ul>

  <h2>Directory pitches — “Pay at Venue”</h2>
  <p>Some venues are listed in our directory before their owner has claimed them. These are clearly marked with a <strong>Directory · Pay at Venue</strong> badge. For those listings, Meda Pass helps you find and plan the game, but payment is settled with the venue directly. Pricing and availability shown are indicative until the owner confirms.</p>

  <h2>Bookings and entry passes</h2>
  <p>Each confirmed booking produces a single-use entry pass that a gatekeeper checks in at the booked hour for the booked pitch. A pass cannot be reused, transferred, or checked in outside its play time.</p>

  <h2>Acceptable use</h2>
  <p>Accounts are personal. Do not share logins, attempt to bypass role restrictions, or submit false pitch or booking information. Accounts that break these rules may be suspended.</p>

  <h2>Questions</h2>
  <p className="legal-contact">Something unclear? Reach us from the <a href="/support">support page</a>.</p>
 </article><nav className="legal-links" aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/">Back to Meda Pass</a></nav></main>;
}
