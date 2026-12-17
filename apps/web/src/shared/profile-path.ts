// Where the profile lives (PRF-01). The site has no router: a page is chosen by the address, as the code-signing policy is
// (`signing-policy.ts`). The agent's "Settings" link opens the same address (`site_links.rs`, AGW-10).
export const PROFILE_PATH = '/profile';

/** Whether the address is the profile, with or without a trailing slash. */
export function isProfilePath(pathname: string): boolean {
  return pathname === PROFILE_PATH || pathname === `${PROFILE_PATH}/`;
}
