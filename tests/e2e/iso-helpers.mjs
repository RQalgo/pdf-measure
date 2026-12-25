// Shared by the Isometric gen end-to-end tests: opens the page, loads invented lists and works the sheet with the mouse.

import { launchApp } from './helpers.mjs';

export const HEADER = 'No.,Floor,Route,Direction,Length (m),DN,End,Branch,From';
export const csv = (name, rows) => ({ name, mimeType: 'text/csv', buffer: Buffer.from([HEADER, ...rows].join('\r\n')) });

/** A pump line with a branch on the ground floor, a loop one floor up, and a short run with no floor. */
export const GROUND = csv('ground.csv', [
  '1,Ground,Pump line,N,3,150,,,Pump', '2,Ground,Pump line,E,6,150,,,', '3,Ground,Pump line,E,4,100,Tee,,',
  '4,Ground,Pump line,N,5,100,,,', '5,Ground,Branch,E,4,80,Fitting,,3',
]);
export const FIRST = csv('first.csv', ['1,First,Upper loop,E,5,100,,,Start', '2,First,Upper loop,S,4,100,,,', '3,First,Upper loop,E,3,80,Fitting,,']);
export const SPARE = csv('spare.csv', ['1,,Spare run,N,2,50,,,Start', '2,,Spare run,W,3,50,,,']);

export async function openIso(viewport = { width: 1440, height: 900 }, options = {}) {
  const t = await launchApp({ viewport, ...options });
  await t.page.goto(`${t.server.url}isometric.html`);
  await t.page.waitForFunction(() => window.__iso);
  return t;
}

export async function loadCsv(page, ...files) {
  const before = await page.evaluate(() => window.__iso.store.state.pieces.length);
  await page.setInputFiles('#csv-input', files);
  await page.waitForFunction((n) => window.__iso.store.state.pieces.length > n, before);
}

/** Plain data of the sheet on screen. */
export const stateOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__iso.store.state)));
export const selectionOf = (page) => page.evaluate(() => window.__iso.store.selection);

/** The route with this name, or the riser at this place among the risers. */
export async function piece(page, name) {
  const { pieces, floors } = await stateOf(page);
  const found = typeof name === 'number' ? pieces.filter((p) => p.kind === 'riser')[name] : pieces.find((p) => p.name === name);
  if (!found) throw new Error(`There is no piece ${name}`);
  return { ...found, floorName: floors.find((f) => f.id === found.floor)?.name ?? null };
}

export async function centre(locator) {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export const handle = async (page, name, end) => centre(page.locator(`.handle[data-piece="${(await piece(page, name)).id}"][data-end="${end}"]`));

/** A point on the block of a piece: the middle of its pipe number `k`, or `t` of the way along it. */
export async function onBand(page, name, k = 0, t = 0.5) {
  const { id } = await piece(page, name);
  return page.evaluate(({ id, k, t }) => {
    const band = document.querySelector(`.band[data-piece="${id}"]`);
    const [x1, y1, x2, y2] = band.getAttribute('d').split('M')[k + 1].split(/[ L]/).map(Number);
    const at = new DOMPoint(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t).matrixTransform(band.getScreenCTM());
    return { x: at.x, y: at.y };
  }, { id, k, t });
}

/** The bars are drawn just after a change, so what they say is read once that is done. */
export const drawn = (page) => page.evaluate(() => new Promise((done) => { setTimeout(() => setTimeout(done, 0), 20); }));

export async function drag(page, from, to, { drop = true } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  // The page follows once per frame.
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  if (drop) await page.mouse.up();
}

export async function clickAt(page, point) {
  await page.mouse.click(point.x, point.y);
}

export const button = (page, name) => page.getByRole('button', { name, exact: true });
/** A route or riser in the list of floors. */
export const listRow = async (page, name) => page.locator(`.iso-left [data-piece="${(await piece(page, name)).id}"]`);
export const toastTexts = (page) => page.locator('#toasts .toast').allTextContents();
