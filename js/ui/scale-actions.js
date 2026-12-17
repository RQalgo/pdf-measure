// Everything a person can do to a page's scale and to a route's own scale, each as one undo step with a message saying
// what happened. The scale tool, the scale panel, the route scale popover and carry-over all go through here, so a scale
// is never changed in two different ways. The maths and wording are in core/scale-ops.js.
//
// A dialog can stay open while the active file changes (a file finishes loading, a tab is clicked behind it), so
// anything that opens one remembers the file and page it started on and commits there. If that file was closed
// in the meantime nothing is changed and the person is told.

import { formatPaperMm } from '../core/format.js';
import {
  describeCheck, isBareNumber, metresMatch, metresReading, ownScaledRoutes, pageScaleOf, previewReference, scaleText, setPageScale,
  setRouteScale, sheetText, shortReferenceText, usage, usageText, usePageScale, ownScaleOf,
} from '../core/scale-ops.js';
import { ScaleError, parseLength, ptToMm } from '../core/scale.js';
import { openLiveDialog } from './scale-dialog.js';
import { toastWithUndo } from './undo-toast.js';

const LENGTH_HINT = 'Examples: 8400 (millimetres), 8.4 m, 8,400 mm, 27\'6". With no unit, mm is assumed.';
const FILE_CLOSED = 'That file was closed while you were working, so nothing was changed.';

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           snap: { status: string } }} deps
 */
export function createScaleActions({ store, toast, tools, snap }) {
  const here = () => ({ docId: store.activeDocId, pageIndex: store.activePageIndex });
  const pageAt = (target) => store.getDoc(target.docId)?.pages[target.pageIndex] ?? null;
  const isHere = (target) => target.docId === store.activeDocId && target.pageIndex === store.activePageIndex;

  /** Where a change lands, spoken: nothing for the page in front of the person, the file name for any other. */
  function where(target) {
    const doc = store.getDoc(target.docId);
    if (!doc || isHere(target)) return '';
    return ` on ${doc.pageCount > 1 ? `page ${target.pageIndex + 1} of ` : ''}${doc.name}`;
  }

  /** Runs `fn(page)` as one undo step on `target` (the active page by default). Says so, and changes nothing, if its file is gone. */
  function commitAt(target, label, fn) {
    if (!pageAt(target)) {
      toast.error(FILE_CLOSED);
      return undefined;
    }
    let result;
    store.commit(target.docId, label, (doc) => {
      result = fn(doc.pages[target.pageIndex]);
    });
    return result;
  }

  /** A message with Undo when the change is on the page in front of the person, a plain one otherwise. */
  function say(text, target) {
    if (isHere(target)) toastWithUndo({ toast, store, tools }, text);
    else toast.success(text);
  }

  /** Sets or changes the page scale and says what it did, with how many routes and measurements follow. */
  function applyPageScale({ n, method, ref = null, label, target = here(), from = '' }) {
    const r = commitAt(target, label, (page) => setPageScale(page, { n, method, ref }));
    if (!r) return false;
    const place = where(target);
    const used = usageText(r.affected);
    if (r.first) {
      say(`Scale ${scaleText(n)} set${place || ' for this page'}${from ? `, from ${from}` : ''}.${r.affected.total ? ` It applies to the ${used} already ${place ? 'there' : 'on this page'}.` : ''}`, target);
    } else if (!r.changed) {
      toast.info(`The scale is already ${scaleText(n)}${place}.`);
    } else {
      say(`Scale is now ${scaleText(n)}${place}${r.before === null ? '' : ` (was ${scaleText(r.before)})`}.${r.affected.total ? ` ${used} updated.` : ''}`, target);
    }
    return true;
  }

  /** Gives a route its own scale and says so. */
  function applyRouteScale(routeId, { n, method, ref = null, target = here() }) {
    const name = pageAt(target)?.routes.find((r) => r.id === routeId)?.name;
    if (pageAt(target) && !name) {
      toast.error('That route is gone, so nothing was changed.');
      return false;
    }
    const r = commitAt(target, 'Set route scale', (page) => setRouteScale(page, routeId, { n, method, ref }));
    if (!r) return false;
    say(`${name} now has its own scale, ${scaleText(n)}${where(target)}.`, target);
    return true;
  }

  const actions = {
    /** A ratio typed in the panel: the page scale. Everything on the page that uses the page scale follows. */
    setRatio(n) {
      return applyPageScale({ n, method: 'ratio', label: pageScaleOf(store.activePage()) ? 'Change scale' : 'Set scale' });
    },

    /** A scale lent by another page or file: a copy, so changing it later never changes the page it came from. */
    useScale(n, from) {
      return applyPageScale({ n, method: 'ratio', label: 'Use scale from another page', from });
    },

    /** A ratio typed in a route's scale popover. */
    setRouteRatio(routeId, n, pageIndex = store.activePageIndex, docId = store.activeDocId) {
      return applyRouteScale(routeId, { n, method: 'ratio', target: { docId, pageIndex } });
    },

    /** Takes a route back to the page scale. */
    useRoutePageScale(routeId, pageIndex = store.activePageIndex, docId = store.activeDocId) {
      const target = { docId, pageIndex };
      const name = pageAt(target)?.routes.find((r) => r.id === routeId)?.name;
      const changed = commitAt(target, 'Use page scale', (page) => usePageScale(page, routeId));
      if (changed && name) say(`${name} uses the page scale again.`, target);
    },

    /** Switches to the scale tool for picking two points. `purpose` is 'set', 'check' or 'route' (then `routeId` says which route). */
    startPick(purpose = 'set', routeId = null) {
      if (!tools.has('scale')) return;
      tools.use('scale');
      tools.active.begin?.(purpose, routeId);
    },

    /**
     * Called by the scale tool after the second click. `target` is the file and page the points were picked on.
     * @returns {Promise<'done'|'again'|'cancel'>}
     */
    async finishPick({ purpose, a, b, target, routeId }) {
      if (purpose === 'check') return check(a, b, target);
      return setFromPoints(a, b, target, purpose === 'route' ? routeId : null);
    },
  };

  // ---------------------------------------------------------------- setting from two points

  async function setFromPoints(a, b, target, routeId) {
    const page = pageAt(target);
    if (!page) {
      toast.error(FILE_CLOSED);
      return 'cancel';
    }
    const route = routeId ? page.routes.find((r) => r.id === routeId) : null;
    if (routeId && !route) {
      toast.error('That route is gone, so nothing was changed.');
      return 'cancel';
    }
    const paper = ptToMm(Math.hypot(b.x - a.x, b.y - a.y));
    // What a click would replace: the route's own scale, or the page scale. Counted when the buttons are drawn, because
    // routes can be added while the dialog is open.
    const replaced = () => {
      const now = pageAt(target) ?? page;
      return route ? ownScaleOf(now, now.routes.find((r) => r.id === routeId) ?? route) : pageScaleOf(now);
    };
    const replacing = !!replaced();
    const buttonLabel = () => {
      if (route) return `${replacing ? 'Change' : 'Set'} scale for ${route.name}`;
      if (!replacing) return 'Set scale';
      const used = usage(pageAt(target) ?? page, replaced().id);
      return `Change scale${used.total ? ` (updates ${usageText(used)})` : ''}`;
    };

    // Two questions, kept apart: which value (radio buttons, only when a standard one is suggested), and whether to go ahead
    // (the button). The value starts on what was measured, so a standard value is only used when the person picks it.
    const choices = (p, label) => {
      const exact = { n: p.n, lengthMm: p.lengthMm, standard: false };
      const std = p.nearest ? { n: p.nearest, lengthMm: p.lengthMm, standard: true } : null;
      const options = std
        ? { label: 'Value to use', selected: 'exact', items: [
          { key: `std${p.nearest}`, label: `Standard 1:${p.nearest}`, value: std },
          { key: 'exact', label: `Exactly as measured ${label}`, value: exact },
        ] }
        : undefined;
      // Replacing is never the default: with a scale in place, Enter does nothing.
      return { options, actions: [{ label: buttonLabel(), value: (value) => value ?? exact, primary: !replacing }] };
    };

    const answer = await openLiveDialog({
      title: route
        ? `Scale for ${route.name}, from a known dimension`
        : replacing ? 'Change the scale from a known dimension' : 'Set the scale from a known dimension',
      message: `The two points you picked are ${formatPaperMm(paper)} apart on the sheet (${sheetText(page)}).${route ? ` The result is for ${route.name} only.` : ''}`,
      label: 'Real length between the two points',
      hint: LENGTH_HINT,
      evaluate(text) {
        if (!text.trim()) return { tone: 'info', lines: ['Type the real length of the dimension you picked.'], actions: [] };
        const p = previewReference(a, b, text);
        if (p.error) return { tone: 'error', lines: [p.error], actions: [] };
        if (!p.plausible) {
          // Almost always a wrong unit. The reading as metres is offered; keeping this one takes a deliberate click, never Enter.
          const alt = metresReading(a, b, text);
          const reading = isBareNumber(text) ? `${text.trim()} was read as millimetres, which gives ${p.text}.` : `That length gives ${p.text}.`;
          const lines = [`${reading} That is unusual for a building drawing.${alt ? ` Did you mean ${alt.typed} m (${alt.preview.text})?` : ' Check the length and its unit.'}`];
          const metres = alt
            ? choices({ ...alt.preview, nearest: null }, alt.preview.text).actions.map((c) => ({ label: `${c.label} (${alt.preview.text}, read as ${alt.typed} m)`, value: c.value, primary: false }))
            : [];
          const keep = { label: `Use ${p.text} anyway`, value: { n: p.n, lengthMm: p.lengthMm, standard: false } };
          return { tone: 'warn', lines, actions: [...metres, keep] };
        }
        const lines = [`This gives ${p.text}.${p.nearest ? ` Closest standard scale 1:${p.nearest}.` : ''}`];
        if (p.shortReference) lines.push(shortReferenceText(a, b));
        const { options, actions: list } = choices(p, p.text);
        // With nothing to replace, Enter takes the value picked (what was measured, unless the person chose the standard one).
        return { tone: p.shortReference ? 'warn' : 'ok', lines, options, actions: list, enter: replacing ? undefined : list[0].value };
      },
    });
    if (!answer) return 'cancel';
    const ref = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, lengthMm: answer.lengthMm };
    const done = route
      ? applyRouteScale(routeId, { n: answer.n, method: 'reference', ref, target })
      : applyPageScale({ n: answer.n, method: 'reference', ref, target, label: replacing ? 'Reset scale from dimension' : 'Set scale' });
    return done ? 'done' : 'cancel';
  }

  // ---------------------------------------------------------------- checking

  async function check(a, b, target) {
    const page = pageAt(target);
    if (!page) {
      toast.error(FILE_CLOSED);
      return 'cancel';
    }
    const scale = pageScaleOf(page);
    if (!scale) {
      toast.error('There is no scale to check yet. Set one first.');
      return 'cancel';
    }
    const others = ownScaledRoutes(page).map(({ route, scale: own }) => ({ name: route.name, n: own.n }));
    const answer = await openLiveDialog({
      title: 'Check the scale',
      message: `Checking ${scaleText(scale.n)} against the two points you picked.`,
      label: 'Length printed on the drawing',
      hint: LENGTH_HINT,
      evaluate(text) {
        if (!text.trim()) return { tone: 'info', lines: ['Type the length that is printed for the dimension you picked.'], actions: [] };
        let expectedMm;
        try {
          expectedMm = parseLength(text, 'mm');
        } catch (err) {
          if (err instanceof ScaleError) return { tone: 'error', lines: [err.message], actions: [] };
          throw err;
        }
        const wrongUnit = metresMatch(a, b, text, scale.n, 'the scale');
        if (wrongUnit) return { tone: 'warn', lines: [wrongUnit], actions: [] };
        const r = describeCheck(a, b, expectedMm, scale.n, { scan: snap.status === 'none', others, ref: scale.ref });
        const lines = [r.text, ...(r.otherWay ? [r.otherWay] : [])];
        if (r.status === 'ok') {
          const done = { action: 'ok' };
          return { tone: 'ok', lines, actions: [{ label: 'Done', value: done, primary: true }], enter: done };
        }
        if (r.status === 'too-short' || r.status === 'same-dimension') {
          const again = { action: 'again' };
          return { tone: 'warn', lines, actions: [{ label: 'Pick another dimension', value: again, primary: true }], enter: again };
        }
        // Off. Whether the scale is wrong is the person's call, so nothing here is the default and Enter does nothing.
        const list = [];
        if (r.newN) {
          const used = usage(pageAt(target) ?? page, scale.id);
          list.push({
            label: `Change scale to ${scaleText(r.newN)}${used.total ? ` (updates ${usageText(used)})` : ''}`,
            value: { action: 'change', n: r.newN, lengthMm: expectedMm },
          });
        }
        return { tone: 'warn', lines, actions: list };
      },
    });
    if (!answer) return 'cancel';
    if (answer.action === 'again') return 'again';
    if (answer.action === 'ok') {
      toast.success(`The scale (${scaleText(scale.n)}) matches the printed dimension.`);
      return 'done';
    }
    const ref = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, lengthMm: answer.lengthMm };
    return applyPageScale({ n: answer.n, method: 'reference', ref, target, label: 'Reset scale from dimension' }) ? 'done' : 'cancel';
  }

  return actions;
}
