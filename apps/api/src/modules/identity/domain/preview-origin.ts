import { err, ok, type Result } from '../../../shared-kernel/result.ts';

/** A return address that passed `parseReturnOrigin`: `https://<one label>.<allowed domain>`, nothing else. */
export type ReturnOrigin = string & { readonly __brand: 'ReturnOrigin' };

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
}

/**
 * The return address of a preview sign-in (PSI-02): the whole text must be `https://<label>.<allowed domain>`, one label
 * of lowercase letters, digits and inner hyphens (1 to 63 characters), with no port, user information, path, query,
 * fragment or trailing dot. The text is matched as typed: nothing is parsed as a URL or normalised first, so a form that
 * only becomes valid after normalisation is refused. The apex (the allowed domain without a label) never matches.
 */
export function parseReturnOrigin(text: string, allowedDomain: string): Result<ReturnOrigin, 'invalid'> {
  const pattern = new RegExp(`^https://${LABEL}\\.${escapeRegExp(allowedDomain)}$`);
  return pattern.test(text) ? ok(text as ReturnOrigin) : err('invalid');
}
