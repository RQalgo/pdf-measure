// The pipe sizes (DN) pipes are made in, and what a half-typed or odd number stands for. Pure.

export const DN_SIZES = [15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 225, 250, 300, 350, 375, 400, 450, 500, 600, 700, 800, 900, 1000, 1200];
/** Numbers outside this range are a slip, not a size to round. */
export const DN_TYPED_MIN = 10;
export const DN_TYPED_MAX = 1300;
/** What a first digit most likely starts, when nothing else is known. */
const USUAL = [100, 50, 25, 80, 65, 150, 40, 32, 200, 20, 125, 300, 250];

/** The size nearest to `n`; halfway between two, the larger. Null when `n` is no whole number in range. @param {number} n @returns {number|null} */
export function nearestDn(n) {
  if (!Number.isInteger(n) || n < DN_TYPED_MIN || n > DN_TYPED_MAX) return null;
  return DN_SIZES.reduce((a, b) => (Math.abs(b - n) <= Math.abs(a - n) ? b : a));
}

/**
 * The size that what was typed so far most likely becomes, or null when it is a size already or starts none. Sizes in `used`
 * (the route's own, likeliest first) go before the usual ones.
 * @param {string} text @param {number[]} [used] @returns {number|null}
 */
export function completeDn(text, used = []) {
  if (!/^[1-9]\d*$/.test(text) || DN_SIZES.includes(Number(text))) return null;
  return [...used, ...USUAL, ...DN_SIZES].find((dn) => String(dn).startsWith(text)) ?? null;
}

/**
 * Every blank in a list of sizes filled from the one above it, and those before the first size from that one.
 * @param {(number|null)[]} sizes @returns {(number|null)[]}
 */
export function fillBlanks(sizes) {
  let last = sizes.find((dn) => dn !== null) ?? null;
  return sizes.map((dn) => (last = dn ?? last));
}
