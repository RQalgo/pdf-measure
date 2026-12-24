// Metres as the bars of the page show them: at most two decimals, none that say nothing.

import { roundHalf } from '../../core/format.js';
import { MAX_METRES } from '../pipe-list.js';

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

/**
 * Metres as typed in a box: `value` null for an empty one, or `error` with what to say.
 * @param {string} text @returns {{ value: number|null, error?: string }}
 */
export function parseLength(text) {
  const typed = text.trim();
  if (!typed) return { value: null };
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) {
    return { value: null, error: typed.includes(',') ? 'Use a point for decimals, for example 3.2.' : 'Enter a length in metres, for example 3.2.' };
  }
  return Number(typed) > MAX_METRES ? { value: null, error: `A length can be ${MAX_METRES} m at most.` } : { value: Number(typed) };
}
