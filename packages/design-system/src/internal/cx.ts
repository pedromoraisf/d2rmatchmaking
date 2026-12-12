/** Joins the class names that are set (a CSS-module lookup may be undefined, a condition may be false). */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter((n): n is string => typeof n === 'string' && n.length > 0).join(' ');
}
