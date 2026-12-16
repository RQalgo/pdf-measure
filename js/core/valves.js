// Valves are switched off for now. A valve in a save file is kept in the data and written back on save, but it is not
// drawn, counted or clickable, and the load report says so. Everything that decides what is shown goes through this file,
// so switching valves back on starts here (and needs the placing UI that was removed from the fitting tool).

/** Whether valves are shown, counted and clickable. */
export const VALVES_ENABLED = false;

/** Whether this marker takes part in counts, drawing and clicks. @param {{ kind: string }} marker */
export const isActiveMarker = (marker) => marker.kind === 'tee' || (VALVES_ENABLED && marker.kind === 'valve');

/** The markers of a route that are shown and counted. @param {{ markers?: { kind: string }[] }} route */
export const activeMarkers = (route) => (route.markers ?? []).filter(isActiveMarker);

/** How many valves a document keeps hidden. Zero when valves are on. @param {{ pages: Record<string, { routes?: { markers?: { kind: string }[] }[] }> }} doc */
export function hiddenValveCount(doc) {
  if (VALVES_ENABLED) return 0;
  let n = 0;
  for (const page of Object.values(doc.pages ?? {})) {
    for (const route of page.routes ?? []) n += (route.markers ?? []).filter((m) => m.kind === 'valve').length;
  }
  return n;
}

/** The load report line about hidden valves, or null. @param {number} n */
export function hiddenValveNote(n) {
  return n > 0 ? `${n} ${n === 1 ? 'valve' : 'valves'} in this file ${n === 1 ? 'is' : 'are'} kept but not shown. Valves are switched off for now.` : null;
}
