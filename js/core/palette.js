// Route colours and default names. Six strong colours chosen to stay apart for colour-blind viewers (checked under
// protan, deutan and tritan simulation). The first ones are the least like the blue, magenta, cyan, red and black
// pipes of typical drawings, so the first routes on a page stand out best.

export const PALETTE = ['#00a152', '#ff6a00', '#a21caf', '#e6b800', '#4f46e5', '#92400e'];
export const PALETTE_NAMES = ['Green', 'Orange', 'Purple', 'Gold', 'Indigo', 'Brown'];

/**
 * Every route of a file, page after page, in the shape the two functions below take. New names and colours are chosen over
 * the whole file, so the list of a file's routes never has two the app named alike.
 * @param {{ pages: Record<string, { routes: any[] }> }} doc
 */
export const fileRoutes = (doc) => ({ routes: Object.values(doc.pages).flatMap((p) => p.routes) });

/**
 * The colour for the next route in a file (or page): the first palette colour no route uses, and once all are used,
 * the one that is used least (earliest on a tie).
 * @param {{ routes: { color: string }[] }} page anything with `routes`: a page or `fileRoutes(doc)`
 */
export function nextColor(page) {
  const uses = PALETTE.map((c) => page.routes.filter((r) => r.color?.toLowerCase() === c).length);
  return PALETTE[uses.indexOf(Math.min(...uses))];
}

/** "Route 1", "Route 2" ...: one more than the highest number in use, so a deleted number is not reused straight away. */
export function nextName(page) {
  let highest = 0;
  for (const r of page.routes) {
    const m = /^Route (\d+)$/.exec(r.name);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return `Route ${highest + 1}`;
}
