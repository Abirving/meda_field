import {headers} from 'next/headers';
import {parseCookies} from './auth.ts';
import {LANG_COOKIE,type Lang} from './i18n-shared.ts';

/**
 * Resolves the visitor's language during server rendering from the `mp_lang`
 * cookie, so the first paint already matches the stored choice (no flash).
 * Falls back to English when the cookie is missing or unreadable.
 */
export async function serverLang():Promise<Lang>{
  try{
    const value=parseCookies((await headers()).get('cookie'))[LANG_COOKIE];
    return value==='am'?'am':'en';
  }catch{return 'en';}
}
