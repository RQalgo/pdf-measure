// Shared by the route end-to-end tests: drive the real mouse in page coordinates and read route data back.

import { readFile } from 'node:fs/promises';
import { readXlsx } from '../../js/core/xlsx.js';
import { rowsToCsv } from '../csv.mjs';
import { FIXTURES, appState } from './helpers.mjs';

export const fixtureRoute = (name, pageIndex = 0, routeIndex = 0) => FIXTURES[name].pages[pageIndex].routes[routeIndex];
export const metresIn = (text) => Number(/(\d[\d,]*\.\d+) m/.exec(text)[1].replace(',', ''));

/**
 * Presses Export with a real click and gives the downloaded workbook's name and sheets, and its pipe list as the lines
 * of a CSV file (with a byte order mark), lengths with the two decimals that their cells show.
 */
export async function exportList(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  const { sheets } = await readXlsx(await readFile(await download.path()));
  const [head] = sheets[0].rows;
  const cells = sheets[0].rows.map((row, i) => head.map((_, k) => (i && k === 4 && row[k] ? Number(row[k]).toFixed(2) : row[k] ?? '')));
  return { name: download.suggestedFilename(), sheets, text: rowsToCsv(cells) };
}

/** The lines of a downloaded table that has no quoted line breaks, without the byte order mark. */
export const csvLines = (text) => text.replace(/^\uFEFF/, '').split('\r\n').slice(0, -1);

/** @param {{ page: import('playwright').Page }} t */
export function driver(t) {
  const ev = (fn, arg) => t.page.evaluate(fn, arg);
  const routes = () => ev(() => JSON.parse(JSON.stringify(window.__app.store.activePage().routes)));
  const state = () => appState(t);

  /** Client coordinates of a page point. */
  async function at(p) {
    const box = await t.page.locator('#stage').boundingBox();
    const s = await ev((p) => window.__app.viewport.toScreen(p), p);
    return { x: box.x + s.x, y: box.y + s.y };
  }
  async function click(p, options) {
    const c = await at(p);
    await t.page.mouse.click(c.x, c.y, options);
  }
  /**
   * Places a tee with the fitting tool: one real click on the route to pin it, then a second real click `aim` screen pixels
   * away, which chooses the direction (below the pipe by default, so the branch leaves on the right of a pipe running east).
   */
  async function placeTee(p, aim = { x: 0, y: 40 }) {
    const c = await at(p);
    await t.page.mouse.click(c.x, c.y);
    await t.page.mouse.move(c.x + aim.x, c.y + aim.y, { steps: 3 });
    await t.page.mouse.click(c.x + aim.x, c.y + aim.y);
  }
  async function move(p) {
    const c = await at(p);
    await t.page.mouse.move(c.x, c.y, { steps: 3 });
  }
  async function dblclick(p) {
    const c = await at(p);
    await t.page.mouse.dblclick(c.x, c.y);
  }
  const press = (key) => t.page.keyboard.press(key);

  async function setScale(n, pageIndex = 0) {
    await ev(async ({ n, pageIndex }) => {
      const { createScale, applyFirstScale } = await import('./js/core/model.js');
      const { store } = window.__app;
      store.commit(store.activeDocId, 'Set scale', (d) => {
        const page = d.pages[pageIndex];
        const s = createScale({ name: `1:${n}`, n, method: 'ratio' });
        page.scales.push(s);
        page.activeScaleId = s.id;
        applyFirstScale(page, s.id);
      });
    }, { n, pageIndex });
  }

  /** Puts a finished route straight into the store, for tests that edit rather than trace. */
  async function addRoute(points, extra = {}) {
    return ev(async ({ points, extra }) => {
      const { createRoute, createRoutePt } = await import('./js/core/model.js');
      const { store } = window.__app;
      const page = store.activePage();
      const route = createRoute({
        name: extra.name ?? `Route ${page.routes.length + 1}`, color: extra.color ?? '#4f46e5', scaleId: page.activeScaleId,
        points: points.map((p, i) => createRoutePt({ id: `${extra.prefix ?? 'q'}${i}`, x: p.x, y: p.y })),
        markers: extra.markers ?? [],
      });
      store.commit(store.activeDocId, 'Add route', (d) => d.pages[store.activePageIndex].routes.push(route));
      return route.id;
    }, { points, extra });
  }

  const viewModes = {
    fit: () => ev(() => window.__app.viewport.fit()),
    route: (pts) => ev((pts) => {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      const pad = Math.max(w, h) * 0.12 + 10;
      window.__app.viewport.fitRect({ x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, width: w + 2 * pad, height: h + 2 * pad });
    }, pts),
    wide: async (pts) => {
      await viewModes.route(pts);
      await ev(() => { const { viewport } = window.__app; viewport.zoomAt({ x: viewport.stageWidth / 2, y: viewport.stageHeight / 2 }, 0.55); });
    },
  };

  const labelText = () => ev(() => {
    window.__app.overlay.flush();
    return [...document.querySelectorAll('[data-layer=routes] .label text')].map((n) => n.textContent);
  });
  return { ev, routes, state, at, click, placeTee, move, dblclick, press, setScale, addRoute, viewModes, labelText };
}
