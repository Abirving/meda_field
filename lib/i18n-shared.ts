/**
 * Server-safe language constants and types, shared by the client i18n module
 * (`lib/i18n.ts`) and the server language reader (`lib/i18n-server.ts`).
 *
 * This module MUST stay free of React hooks and browser globals: it is
 * evaluated inside the RSC / Cloudflare Worker server runtime, where importing
 * `react` resolves to the `react-server` build and `createContext` throws.
 */
export type Lang='en'|'am';
/** Label shown in the header toggle: `EN | አማርኛ`. */
export const LANGS:ReadonlyArray<{id:Lang;label:string}>=[{id:'en',label:'EN'},{id:'am',label:'አማርኛ'}];
export const LANG_COOKIE='mp_lang';
export const LANG_STORAGE='mp_lang';
/** One year, in seconds — long enough to feel permanent. */
export const LANG_MAX_AGE=60*60*24*365;
