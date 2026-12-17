// The names of the places the window can send the player to (AGW-10). The window passes a name; the Rust side owns the
// table that turns it into an address, so the window never holds or sends a URL.
export const SITE_TARGETS = ['pair', 'rooms', 'readyCheck', 'room', 'settings', 'terms', 'help'] as const;
export type SiteTarget = (typeof SITE_TARGETS)[number];
export type OpenSite = (target: SiteTarget) => void;
