import { parseReturnOrigin } from '../modules/identity/index.ts';

/**
 * The rule that says whether an `Origin` is a feature preview of the preview sign-in mode's domain, for the write guards
 * (preview-writes PVW-04, D-01). Undefined when the mode is off: the guards then trust the site's origin alone.
 */
export function previewOriginRule(domain: string | undefined): ((origin: string) => boolean) | undefined {
  return domain === undefined ? undefined : (origin) => parseReturnOrigin(origin, domain).ok;
}
