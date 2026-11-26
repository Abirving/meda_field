import { randomToken } from './domain.ts';

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 100_000;

function toB64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function fromB64url(value: string) {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function constantTimeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function constantTimeEqualString(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, base, 256);
  return new Uint8Array(bits);
}

/** PBKDF2-SHA256 password hash stored as `pbkdf2$iterations$salt$hash` (base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64url(salt)}$${toB64url(key)}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [scheme, iterations, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2' || !iterations || !salt || !hash) return false;
  const expected = await derive(password, fromB64url(salt), Number(iterations));
  return constantTimeEqual(expected, fromB64url(hash));
}

async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return toB64url(new Uint8Array(signature));
}

/** Cookie value carries the opaque session token plus an HMAC signature so tampering is rejected before any DB lookup. */
export async function signSessionToken(token: string, secret: string) {
  return `${token}.${await hmac(token, secret)}`;
}
export async function readSignedToken(signed: string | null | undefined, secret: string): Promise<string | null> {
  if (!signed) return null;
  const index = signed.lastIndexOf('.');
  if (index < 1) return null;
  const token = signed.slice(0, index), signature = signed.slice(index + 1);
  const expected = await hmac(token, secret);
  return constantTimeEqualString(expected, signature) ? token : null;
}

export const SESSION_COOKIE = 'mp_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function sessionCookie(signed: string, secure: boolean) {
  return `${SESSION_COOKIE}=${signed}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure ? '; Secure' : ''}`;
}
export function clearedSessionCookie(secure: boolean) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function parseCookies(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    out[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return out;
}

export function newSessionToken() {
  return randomToken(32);
}

// ---- Google OAuth (PKCE) ----
export const OAUTH_COOKIE = 'mp_oauth';
const OAUTH_TTL_MS = 10 * 60 * 1000;

/** Short-lived HttpOnly cookie holding the signed PKCE state + verifier for the round trip. */
export function oauthCookie(signed: string, secure: boolean) {
  return `${OAUTH_COOKIE}=${signed}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(OAUTH_TTL_MS / 1000)}${secure ? '; Secure' : ''}`;
}
export function clearedOauthCookie(secure: boolean) {
  return `${OAUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}
export function randomVerifier() {
  return randomToken(32);
}
/** S256 PKCE challenge: base64url(SHA-256(verifier)). */
export async function codeChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));
  return toB64url(new Uint8Array(digest));
}
/** Signs a `{state, verifier}` payload so the callback cannot be forged or replayed across sessions. */
export async function signOAuthState(state: string, verifier: string, secret: string) {
  const payload = toB64url(encoder.encode(JSON.stringify({ state, verifier })));
  return `${payload}.${await hmac(payload, secret)}`;
}
/** Verifies the signed state cookie matches the returned `state` and returns the PKCE verifier. */
export async function verifyOAuthState(signed: string | null | undefined, state: string, secret: string): Promise<string | null> {
  const payload = await readSignedToken(signed, secret);
  if (!payload) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (typeof data?.state !== 'string' || typeof data?.verifier !== 'string') return null;
    return constantTimeEqualString(data.state, state) ? data.verifier : null;
  } catch {
    return null;
  }
}

/** A session secret is always required; the bootstrap secret doubles as a fallback so a fresh deploy still signs cookies. Trimmed so a trailing newline from `wrangler secret put` piping never breaks signing. */
export function sessionSecret(env: { SESSION_SECRET?: string; ADMIN_BOOTSTRAP_SECRET?: string }) {
  return (env.SESSION_SECRET || env.ADMIN_BOOTSTRAP_SECRET || '').trim();
}
