// Which routes go to Isometric gen: the routes of the open files with a box each, and a box for every page and file
// that ticks its own.

import { lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';

/** The routes that can be sent: those that are a line at least. */
export function sendable(docs) {
  return docs.flatMap((doc) => Object.entries(doc.pages)
    .map(([key, page]) => ({ doc, number: Number(key) + 1, page, routes: page.routes.filter((r) => r.points.length >= 2) }))
    .filter((group) => group.routes.length)
    .sort((a, b) => a.number - b.number));
}

function row(cls, ...parts) {
  const label = document.createElement('label');
  label.className = `picker-row ${cls}`;
  const box = document.createElement('input');
  box.type = 'checkbox';
  label.append(box, ...parts);
  return { label, box };
}

function span(cls, text) {
  const node = document.createElement('span');
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A box that ticks its group, and shows when only some of it is ticked. */
function groupRow(cls, text, boxes) {
  const { label, box } = row(cls, span('picker-name', text));
  const show = () => {
    const ticked = boxes.filter((b) => b.checked).length;
    box.checked = ticked === boxes.length;
    box.indeterminate = ticked > 0 && ticked < boxes.length;
  };
  box.addEventListener('change', () => {
    for (const b of boxes) b.checked = box.checked;
  });
  return { label, show };
}

/**
 * Asks which routes to send.
 * @param {ReturnType<typeof import('./dialogs.js').createDialogs>} dialogs
 * @param {ReturnType<typeof sendable>} groups
 * @param {(route: { id: string }, doc: object) => boolean} ticked at first
 * @param {(picked: Map<object, Set<string>>) => void} send called from the button's own click
 */
export function pickRoutes(dialogs, groups, ticked, send) {
  const content = document.createElement('div');
  content.className = 'picker';
  const docs = [...new Set(groups.map((g) => g.doc))];
  const all = [];
  const heads = [];
  for (const doc of docs) {
    const ofDoc = [];
    const lines = [];
    for (const { number, page, routes } of groups.filter((g) => g.doc === doc)) {
      const items = routes.map((route) => {
        const swatch = span('picker-swatch');
        swatch.style.background = route.color;
        const name = span('picker-name', route.name);
        name.title = route.name;
        const item = row('picker-route', swatch, name, span('picker-length', lengthText(routeSummary(page, route), { compact: true })));
        item.box.checked = ticked(route, doc);
        all.push({ doc, id: route.id, box: item.box });
        return item;
      });
      const head = groupRow('picker-page', `Page ${number}`, items.map((i) => i.box));
      heads.push(head);
      ofDoc.push(...items.map((i) => i.box));
      lines.push(head.label, ...items.map((i) => i.label));
    }
    if (docs.length > 1) {
      const head = groupRow('picker-file', doc.name, ofDoc);
      heads.push(head);
      content.append(head.label);
    }
    content.append(...lines);
  }

  let ok = null;
  const update = () => {
    for (const head of heads) head.show();
    const n = all.filter((r) => r.box.checked).length;
    ok.textContent = `Send ${n} ${n === 1 ? 'route' : 'routes'}`;
    ok.disabled = !n;
  };
  content.addEventListener('change', update);

  return dialogs.confirm({
    title: 'Routes for Isometric gen', content, className: 'picker-dialog', focus: content.querySelector('input'),
    setup: (button) => {
      ok = button;
      update();
    },
    onSubmit: () => {
      const picked = new Map(docs.map((doc) => [doc, new Set()]));
      for (const r of all) if (r.box.checked) picked.get(r.doc).add(r.id);
      send(picked);
    },
  });
}
