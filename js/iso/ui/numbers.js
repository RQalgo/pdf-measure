// Metres as the bars of the page show them: at most two decimals, none that say nothing.

import { roundHalf } from '../../core/format.js';

export const short = (metres) => String(roundHalf(metres, 2));

/**
 * The metres of some pipes, "+ ?" when some are not known.
 * @param {{ id: string, length: number|null }[]} pipes @param {Map<string, number>} [found] automatic lengths by pipe id, which go first
 */
export function metresOf(pipes, found = new Map()) {
  const known = pipes.map((p) => found.get(p.id) ?? p.length).filter((n) => n !== null);
  if (!known.length) return '? m';
  return `${short(known.reduce((sum, n) => sum + n, 0))} m${known.length < pipes.length ? ' + ?' : ''}`;
}
