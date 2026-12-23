// Finds a piece of text in a delivered file however the build wrote it: a minifier picks whichever quotes are
// shortest ("…", '…' or `…`), may write characters as escapes, and puts large data inside a string of its own;
// a page holds it between tags.

const CONTROL = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
const ENTITY = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
const character = (code, written) => (code <= 0x10ffff ? String.fromCodePoint(code) : written);

const withoutEscapes = (text) => text.replace(/\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|\r?\n|([\s\S]))/g, (written, point, unit, byte, other) => {
  const code = point ?? unit ?? byte;
  if (code) return character(Number.parseInt(code, 16), written);
  return other === undefined ? '' : CONTROL[other] ?? other;
});
const withoutEntities = (text) => text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(quot|apos|lt|gt|amp));/gi, (written, hex, decimal, name) => (
  name ? ENTITY[name.toLowerCase()] : character(hex ? Number.parseInt(hex, 16) : Number(decimal), written)));

// The text as it stands, and as it reads: as a script (twice over, for data written inside a string), as a page, and
// as data that a page holds.
/** @param {string} text @returns {string[]} */
export function readingsOf(text) {
  const script = withoutEscapes(text);
  const page = withoutEntities(text);
  return [...new Set([text, script, withoutEscapes(script), page, withoutEscapes(page)])];
}

/** @type {(readings: string[], value: string) => boolean} */
export const holds = (readings, value) => readings.some((text) => text.includes(value));

// Only where the value is the whole of a string, or of what stands between two tags: a short one, such as a title
// of one common word, may well be part of something else.
/** @param {string[]} readings @param {string} value */
export function holdsWhole(readings, value) {
  const whole = new RegExp(`(["'\`])${RegExp.escape(value)}\\1|>\\s*${RegExp.escape(value)}\\s*<`, 'u');
  return readings.some((text) => text.includes(value) && whole.test(text));
}
