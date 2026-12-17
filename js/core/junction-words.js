// The one-line toast that says what finishing or moving a route did to the junctions around it. Pure.

import { junctionKeys } from './junctions.js';
import { scaleText, sameScale } from './scale-ops.js';

const endWord = (end) => (end === 'start' ? 'starts' : 'ends');

/**
 * What changed between two states of a page for the junctions of one route, or null when nothing did. A junction is
 * "of" the route when it is the route passing through or the route that starts or ends there.
 * @param {{ routes: import('./model.js').Route[] }} before @param {{ routes: import('./model.js').Route[] }} after @param {string} routeId
 * @returns {string|null}
 */
export function junctionChange(before, after, routeId) {
  const was = junctionKeys(before);
  const now = junctionKeys(after);
  const of = (j) => j.passing.id === routeId || j.branch.routeId === routeId;
  const added = [...now].filter(([k, j]) => !was.has(k) && of(j)).map(([, j]) => j);
  const removed = [...was].filter(([k, j]) => !now.has(k) && of(j)).map(([, j]) => j);
  if (!added.length && !removed.length) return null;
  const name = (after.routes.find((r) => r.id === routeId) ?? before.routes.find((r) => r.id === routeId))?.name ?? 'this route';
  if (added.length === 1 && !removed.length) {
    const j = added[0];
    return `Tee (${j.kind}) added to ${j.passing.name} where ${j.branch.name} ${endWord(j.branch.end)}.`;
  }
  if (removed.length === 1 && !added.length) {
    const j = removed[0];
    return `Tee (${j.kind}) removed from ${j.passing.name}: ${j.branch.name} no longer ${endWord(j.branch.end)} on it.`;
  }
  const s = (n) => `${n} ${n === 1 ? 'tee' : 'tees'}`;
  if (!removed.length) return `${s(added.length)} added at junctions with ${name}.`;
  if (!added.length) return `${s(removed.length)} removed at junctions with ${name}.`;
  return `Tees at junctions with ${name} changed: ${added.length} added, ${removed.length} removed.`;
}

/**
 * Why an automatic tee is there, for the click on it: "Counted automatically because Route 2 starts here."
 * @param {{ branches: { name: string, end: 'start'|'end' }[] }} tee
 */
export function autoTeeNote(tee) {
  const [only, ...more] = tee.branches;
  if (!more.length) return `Counted automatically because ${only.name} ${endWord(only.end)} here.`;
  const names = tee.branches.map((b) => b.name);
  return `Counted automatically because ${names.slice(0, -1).join(', ')} and ${names.at(-1)} start or end here.`;
}

/** The toast for an end that stops just short of another route: "Route 5 stops just short of Route 1, so no tee is counted." */
export function nearMissNote(route, other) {
  return `${route.name} stops just short of ${other.name}, so no tee is counted.`;
}

/**
 * A route that has just been joined to a route at another scale: the first such new junction of `routeId`, or null.
 * `text` reads "Route 2 uses 1:200 but joins Route 1 at 1:75." and `label` is the button, "Use 1:75 for Route 2".
 * @param {import('./model.js').PageData} before @param {import('./model.js').PageData} after @param {string} routeId
 * @returns {{ otherId: string, text: string, label: string }|null}
 */
export function junctionScaleClash(before, after, routeId) {
  const was = junctionKeys(before);
  const route = after.routes.find((r) => r.id === routeId);
  if (!route) return null;
  for (const [k, j] of junctionKeys(after)) {
    if (was.has(k) || (j.passing.id !== routeId && j.branch.routeId !== routeId)) continue;
    const otherId = j.passing.id === routeId ? j.branch.routeId : j.passing.id;
    const other = after.routes.find((r) => r.id === otherId);
    const mine = after.scales.find((s) => s.id === route.scaleId);
    const theirs = after.scales.find((s) => s.id === other?.scaleId);
    if (!other || !mine || !theirs || sameScale(after, route, other)) continue;
    return {
      otherId,
      text: `${route.name} uses ${scaleText(mine.n)} but joins ${other.name} at ${scaleText(theirs.n)}.`,
      label: `Use ${scaleText(theirs.n)} for ${route.name}`,
    };
  }
  return null;
}
