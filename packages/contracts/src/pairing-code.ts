// The pairing code as a player reads and types it (PCF-01..PCF-03). The API stores six digits; the agent window shows
// them in two groups of three. One module owns both directions, so the display and the lookup cannot drift apart.

const CODE_LENGTH = 6;
const CODE_GROUP = 3;
const NON_DIGITS = /\D/gu;

/** The six digits of what a player typed or pasted ("123 456", "123-456"), or `null` when it does not leave six. */
export function normalizePairingCode(raw: string): string | null {
  const digits = raw.replace(NON_DIGITS, '');
  return digits.length === CODE_LENGTH ? digits : null;
}

/** The code as the agent window shows it: two groups of three digits ("123456" becomes "123 456"). */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, CODE_GROUP)} ${code.slice(CODE_GROUP)}`;
}
