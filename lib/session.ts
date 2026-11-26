import { env } from 'cloudflare:workers';
import { headers } from 'next/headers';
import { TurfService } from './service.ts';
import { parseCookies, readSignedToken, sessionSecret, SESSION_COOKIE } from './auth.ts';
import { SPACE, type Person } from './domain.ts';

type RuntimeEnv = { DB?: D1Database; SESSION_SECRET?: string; ADMIN_BOOTSTRAP_SECRET?: string };

/**
 * Resolves the signed-in user during server rendering so protected pages can
 * redirect before any UI ships. The signed cookie is verified first; only then
 * is the session looked up in D1. Returns null when there is no valid session.
 *
 * Wrapped defensively so a transient binding/header problem degrades to
 * "signed out" instead of throwing an error page (which would otherwise bounce
 * a signed-in user around the login flow).
 */
export async function currentUser(): Promise<Person|null> {
  try {
    const runtime = env as unknown as RuntimeEnv;
    if (!runtime?.DB) return null;
    const secret = sessionSecret(runtime);
    if (!secret) return null;
    const cookieHeader = (await headers()).get('cookie');
    const token = await readSignedToken(parseCookies(cookieHeader)[SESSION_COOKIE], secret);
    if (!token) return null;
    return new TurfService(runtime.DB, SPACE).sessionUser(token);
  } catch (error) {
    console.error('currentUser failed:', error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** True once any administrator account exists — used to hide first-run setup UI. */
export async function adminExists(): Promise<boolean> {
  try {
    const runtime = env as unknown as RuntimeEnv;
    if (!runtime?.DB) return false;
    return await new TurfService(runtime.DB, SPACE).adminExists();
  } catch {
    return false;
  }
}
