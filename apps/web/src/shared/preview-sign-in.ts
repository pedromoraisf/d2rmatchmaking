// Sign-in on a feature preview (preview-sign-in PSI-01, PSI-09). A preview of the site is served on
// `https://<label>.d2rmatchmaking.pages.dev`; Battle.net cannot return there, so the sign-in starts with the preview's own
// address as the return address and comes back with a one-use code in the address fragment. The page removes the
// fragment before anything else reads the address, then sends the code once. The API checks every rule again: nothing
// here is trusted.

/** The Pages domain whose single-label subdomains are previews. The production site is the bare domain and never matches. */
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.d2rmatchmaking\.pages\.dev$/;
const FRAGMENT_KEY = '#preview-sign-in=';
/** A code is 32 random bytes in base64url. */
const CODE_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** Where the Battle.net sign-in starts: the Pages proxy forwards `/api/*` to the API (ADR 012). */
export const BNET_LOGIN_PATH = '/api/v1/auth/bnet/login';

/** Whether this origin is a feature preview of the site. */
export function isPreviewOrigin(origin: string): boolean {
  return PREVIEW_ORIGIN.test(origin);
}

/** The link that starts the Battle.net sign-in: on a preview it names the preview as the return address. */
export function bnetLoginHref(origin: string): string {
  return isPreviewOrigin(origin)
    ? `${BNET_LOGIN_PATH}?return=${encodeURIComponent(origin)}`
    : BNET_LOGIN_PATH;
}

/**
 * Takes the sign-in code out of the address. The fragment is removed from the address and the history entry whenever it
 * is ours, well formed or not, so a reload or a copied link never carries it; the other parts of the address stay. Returns
 * the code, or null when there is none or it is malformed.
 */
export function takeSignInCode(location: Location, history: History): string | null {
  if (!location.hash.startsWith(FRAGMENT_KEY)) {
    return null;
  }
  const code = location.hash.slice(FRAGMENT_KEY.length);
  history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  return CODE_SHAPE.test(code) ? code : null;
}

/** The code to exchange on this page: only a preview page sends one; anywhere else the code is dropped unsent. */
export function codeToExchange(origin: string, code: string | null): string | null {
  return code !== null && isPreviewOrigin(origin) ? code : null;
}
