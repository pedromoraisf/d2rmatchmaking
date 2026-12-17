// The language the player chose on the profile (PRF-09). It lives in this browser only (`localStorage`), never on the
// account, and wins over the browser's preferred languages. Storage can be missing or throw (a private window, blocked
// site data): every read and write is wrapped, and the site then falls back to the browser's language.
import { siteLanguage, type SiteLanguage } from './language.ts';

export const LANGUAGE_KEY = 'd2rmm.language';
const CHOICES: readonly SiteLanguage[] = ['en', 'pt-BR'];

function isSiteLanguage(value: unknown): value is SiteLanguage {
  return CHOICES.includes(value as SiteLanguage);
}

/** The stored choice, or null when none was made, it is not one of the two languages, or storage refuses. */
export function readLanguageChoice(
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): SiteLanguage | null {
  try {
    const value = storage?.getItem(LANGUAGE_KEY);
    return isSiteLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

/** Keeps the choice for the next visit. Returns false when storage refused; the page still shows the new language. */
export function writeLanguageChoice(
  language: SiteLanguage,
  storage: Pick<Storage, 'setItem'> | undefined = safeStorage(),
): boolean {
  try {
    if (storage === undefined) {
      return false;
    }
    storage.setItem(LANGUAGE_KEY, language);
    return true;
  } catch {
    return false;
  }
}

/** The language of the site: the player's stored choice first, else the browser's first preferred language (AD-040). */
export function chosenLanguage(
  preferred: readonly string[] | undefined,
  stored: SiteLanguage | null = readLanguageChoice(),
): SiteLanguage {
  return stored ?? siteLanguage(preferred);
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
