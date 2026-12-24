// Passing routes from PDF Measure to the Isometric gen tab, with stand-ins for the two windows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSender, handOverData, listenForRoutes, tabName } from '../../js/iso/hand-over.js';

const ORIGIN = 'https://site.invalid';
const PAGE = `${ORIGIN}/app/isometric.html`;

/** A window that can be listened to and posted to. Messages arrive later, as in a browser. */
function fakeWindow(href) {
  const listeners = new Set();
  const win = {
    location: { href, origin: new URL(href, ORIGIN).origin, replaced: [], replace(url) { this.replaced.push(url); this.href = url; this.origin = new URL(url).origin; } },
    closed: false,
    focus() {},
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (timer) => clearInterval(timer),
    received: [],
    emit(event) { for (const fn of [...listeners]) fn(event); },
    listeners,
  };
  return win;
}

/** `from`'s view of `to`: posting delivers the message with `from`'s origin and, as its source, `to`'s view of `from`. */
function link(a, b) {
  const view = (to, from, back) => ({
    get closed() { return to.closed; },
    location: to.location,
    focus() {},
    postMessage(data, origin) {
      if (origin !== to.location.origin) return;
      setTimeout(() => { to.received.push(data.type); to.emit({ data: structuredClone(data), origin: from.location.origin, source: back() }); });
    },
  });
  const ab = view(b, a, () => ba);
  const ba = view(a, b, () => ab);
  return ab;
}

function setup({ tabAt = 'about:blank', blocked = false } = {}) {
  const app = fakeWindow(`${ORIGIN}/app/index.html`);
  const tab = fakeWindow(tabAt);
  const toTab = link(app, tab);
  const opened = [];
  app.open = (url, name) => { opened.push([url, name]); return blocked ? null : toTab; };
  return { app, tab, opened, send: createSender({ win: app, pageUrl: PAGE, every: 5, giveUpAfter: 100 }) };
}

/** The page in the tab starts to listen a little after the tab was opened. */
function pageLoads(tab) {
  const got = [];
  setTimeout(() => listenForRoutes(tab, (sources) => got.push(sources)), 20);
  return got;
}

const later = () => new Promise((r) => setTimeout(r, 40));

test('the tab is opened by a name with the folder, and the routes arrive once', async () => {
  const { app, tab, opened, send } = setup();
  const got = pageLoads(tab);
  assert.equal(await send([{ name: 'a', rows: [] }]), 'sent');
  await later();
  assert.deepEqual(opened, [['', 'isometric /app/']]);
  assert.notEqual(tabName(PAGE), tabName(`${ORIGIN}/app/dev/isometric.html`));
  assert.deepEqual(tab.location.replaced, [PAGE]);
  assert.deepEqual(got, [[{ name: 'a', rows: [] }]]);
  assert.equal(app.listeners.size, 0);
});

test('a tab that already shows the page is never loaded again', async () => {
  const { tab, send } = setup({ tabAt: PAGE });
  const got = pageLoads(tab);
  assert.equal(await send(['first']), 'sent');
  assert.equal(await send(['second']), 'sent');
  await later();
  assert.deepEqual(tab.location.replaced, []);
  assert.deepEqual(got, [['first'], ['second']]);
});

test('a second click takes over from the first', async () => {
  const { tab, send } = setup();
  const got = pageLoads(tab);
  const first = send(['first']);
  const second = send(['second']);
  assert.deepEqual(await Promise.all([first, second]), ['replaced', 'sent']);
  await later();
  assert.deepEqual(got, [['second']]);
});

test('a blocked tab and a tab that never answers are reported', async () => {
  assert.equal(await setup({ blocked: true }).send([]), 'blocked');
  assert.equal(await setup().send([]), 'no-answer');
});

test('messages from another origin or another window are ignored', async () => {
  const { app, tab, send } = setup();
  const sent = send(['a']);
  for (const event of [{ origin: 'https://other.invalid', source: {} }, { origin: ORIGIN, source: {} }]) {
    app.emit({ ...event, data: { type: 'isometric-ready' } });
  }
  assert.equal(await sent, 'no-answer');
  const got = [];
  listenForRoutes(tab, (s) => got.push(s));
  const replies = [];
  const source = { postMessage: (data) => replies.push(data.type) };
  const post = (type, extra = {}) => tab.emit({ origin: ORIGIN, source, data: { type, sources: ['x'] }, ...extra });
  tab.location.origin = ORIGIN;
  post('isometric-routes'); // no hello first
  post('isometric-hello', { origin: 'https://other.invalid' });
  assert.deepEqual([got, replies], [[], []]);
  post('isometric-hello');
  post('isometric-routes', { source: { postMessage() {} } });
  assert.deepEqual(got, []);
  post('isometric-routes');
  post('isometric-routes');
  assert.deepEqual(got, [['x']]);
});

test('one source per page of each open file, with the file\u2019s messages once', () => {
  const route = (name) => ({ id: name, name, color: '#000', scaleId: null, bends: {}, markers: [], points: [{ id: `${name}0`, x: 0, y: 0 }, { id: `${name}1`, x: 90, y: 0 }] });
  const page = (...routes) => ({ scales: [], measures: [], routes });
  const out = handOverData([{ name: 'P.pdf', pages: { 0: page(route('A')), 1: page(), 2: page(route('B')) } }, { name: 'Q.pdf', pages: {} }]);
  assert.deepEqual(out.map((s) => [s.name, s.rows.map((r) => r.route), s.messages.length]), [['P.pdf, page 1', ['A'], 1], ['P.pdf, page 3', ['B'], 0]]);
});

test('with picked routes, only those are sent, and a file or page without any gives no source', () => {
  const route = (id) => ({ id, name: id, color: '#000', scaleId: null, bends: {}, markers: [], points: [{ id: `${id}0`, x: 0, y: 0 }, { id: `${id}1`, x: 90, y: 0 }] });
  const page = (...routes) => ({ scales: [], measures: [], routes });
  const docs = [{ name: 'P.pdf', pages: { 0: page(route('A'), route('B')), 1: page(route('C')) } }, { name: 'Q.pdf', pages: { 0: page(route('D')) } }];
  const out = handOverData(docs, new Map([[docs[0], new Set(['B'])]]));
  assert.deepEqual(out.map((s) => [s.name, s.rows.map((r) => r.route)]), [['P.pdf, page 1', ['B']]]);
});
