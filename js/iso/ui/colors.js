// The colour of each route's block, the same on the sheet and in the list of floors.

const SOFT = ['#1a73e8', '#0f9d77', '#c2529a', '#c98a00', '#7a5bd0', '#d4533f', '#2f9bb3', '#6b9a2a'];
export const RISER_COLOR = '#6b7280';

/** piece id -> colour; risers are grey. */
export function blockColors(state) {
  // In the order the routes were made, so joining and cutting don't move the colours about.
  const made = state.pieces.filter((p) => p.kind === 'route').map((p) => p.id).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return new Map(state.pieces.map((piece) => [piece.id, piece.kind === 'riser' ? RISER_COLOR : SOFT[made.indexOf(piece.id) % SOFT.length]]));
}
