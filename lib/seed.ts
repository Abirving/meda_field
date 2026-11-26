/**
 * Production seed: schema-level initialization only. It guarantees the single
 * municipal space row exists so commission configuration has a home. No demo
 * accounts, pitches, bookings, or disputes are ever inserted — real users
 * register, real owners submit pitches for approval, and the first admin is
 * created through the ADMIN_BOOTSTRAP_SECRET flow.
 */
export async function seed(db:D1Database, space:string, now=Date.now()) {
  try { await db.prepare('INSERT INTO spaces (id,commission,created_at) VALUES (?,8,?)').bind(space,now).run(); }
  catch(error) { if(!await db.prepare('SELECT id FROM spaces WHERE id=?').bind(space).first()) throw error; }
}
