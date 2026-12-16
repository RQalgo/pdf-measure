// Everything a person can do to a page's scales, each as one undo step with a message saying what happened.
// The scale tool, the scale panel, the routes panel and carry-over all go through here, so a scale is never changed
// in two different ways. The maths and wording are in core/scale-ops.js.

import { formatPaperMm } from '../core/format.js';
import { createId } from '../core/model.js';
import {
  addScale, assignRouteScale, changeScale, describeCheck, nFieldText, previewReference, removeScale, replaceScaleFromReference,
  scaleText, sheetText, shortReferenceText, usage, usageText, useScale,
} from '../core/scale-ops.js';
import { ScaleError, parseLength, parseRatio, ptToMm } from '../core/scale.js';
import { openLiveDialog } from './scale-dialog.js';

const LENGTH_HINT = 'Examples: 8400 (millimetres), 8.4 m, 8,400 mm, 27\'6". With no unit, mm is assumed.';

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           dialogs: ReturnType<typeof import('./dialogs.js').createDialogs>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           snap: { status: string } }} deps
 */
export function createScaleActions({ store, toast, dialogs, tools, snap }) {
  /** Short notes shown under a scale in the panel, by scale id: for example that it was carried over and not checked yet. */
  const notes = new Map();

  /** Runs `fn(page)` as one undo step on the page that is active now. */
  function commitPage(label, fn) {
    const docId = store.activeDocId;
    const index = store.activePageIndex;
    let result;
    store.commit(docId, label, (doc) => {
      result = fn(doc.pages[index]);
    });
    return result;
  }

  function announceAdded({ scale, first, applied }, extra = '') {
    const what = `${scale.name} (${scaleText(scale.n)})`;
    if (first) {
      const already = applied.routes + applied.measures;
      toast.success(already
        ? `${what} set. It now applies to the ${usageText(applied)} already on this page.${extra}`
        : `${what} set for this page.${extra}`);
    } else {
      toast.success(`Added ${what}. It is now the active scale, so new routes use it.${extra}`);
    }
  }

  const actions = {
    notes,

    /** Adds a scale to the active page. @returns {string} the new scale's id */
    addScale({ n, method, ref = null, name, label = 'Set scale', note = null, announce = true }) {
      // The note is filed before the commit so the panel, which redraws on the commit, already has it.
      const id = createId('s');
      if (note) notes.set(id, note);
      const added = commitPage(label, (page) => addScale(page, { n, method, ref, name, id }));
      if (announce) announceAdded(added);
      return added.scale.id;
    },

    use(scaleId) {
      commitPage('Use scale', (page) => useScale(page, scaleId));
    },

    assignRoute(routeId, scaleId) {
      commitPage('Change route scale', (page) => assignRouteScale(page, routeId, scaleId));
    },

    /** Asks for a new name and N. */
    async edit(scaleId) {
      const page = store.activePage();
      const scale = page?.scales.find((s) => s.id === scaleId);
      if (!scale) return;
      const used = usage(page, scaleId);
      const lines = [used.total ? `Changing the scale updates the ${usageText(used)} on this page that use it.` : 'No routes or measurements use this scale yet.'];
      if (scale.method === 'reference') lines.push('A new value replaces the dimension it was measured from.');
      const prefill = nFieldText(scale.n);
      const values = await dialogs.prompt({
        title: `Edit ${scale.name}`,
        message: lines.join(' '),
        okLabel: 'Save',
        fields: [
          { name: 'name', label: 'Name', type: 'text', value: scale.name },
          {
            name: 'n', label: 'Scale 1 :', type: 'text', value: prefill, hint: 'Type the number after the colon, for example 100 for 1:100.',
            validate: (v) => {
              if (String(v) === prefill) return null;
              try {
                parseRatio(String(v));
                return null;
              } catch (err) {
                if (err instanceof ScaleError) return err.message;
                throw err;
              }
            },
          },
        ],
      });
      if (!values) return;
      // The field shows a rounded value, so an untouched field keeps the exact N.
      const n = String(values.n) === prefill ? scale.n : parseRatio(String(values.n));
      const result = commitPage('Change scale', (p) => changeScale(p, scaleId, { name: String(values.name), n }));
      if (result?.changed && n !== scale.n) {
        const after = scaleText(n);
        toast.success(result.affected.total
          ? `${values.name} is now ${after}. ${usageText(result.affected)} updated.`
          : `${values.name} is now ${after}.`);
      }
    },

    /** Deletes an unused scale, or explains why it cannot be. */
    async remove(scaleId) {
      const page = store.activePage();
      const probe = structuredClone(page);
      const verdict = removeScale(probe, scaleId);
      if (!verdict.ok) {
        await dialogs.alert({ title: 'This scale is in use', message: verdict.reason, okLabel: 'OK' });
        return;
      }
      commitPage('Delete scale', (p) => removeScale(p, scaleId));
    },

    /** Switches to the scale tool for picking two points. `purpose` is 'set' or 'check'. */
    startPick(purpose = 'set') {
      if (!tools.has('scale')) return;
      tools.use('scale');
      tools.active.begin?.(purpose);
    },

    /**
     * Called by the scale tool after the second click.
     * @returns {Promise<'done'|'again'|'cancel'>}
     */
    async finishPick({ purpose, a, b }) {
      return purpose === 'check' ? check(a, b) : setFromPoints(a, b);
    },
  };

  async function setFromPoints(a, b) {
    const page = store.activePage();
    const paper = ptToMm(Math.hypot(b.x - a.x, b.y - a.y));
    const adding = page.scales.length > 0;
    const answer = await openLiveDialog({
      title: adding ? 'Add a scale from a known dimension' : 'Set the scale from a known dimension',
      message: `The two points you picked are ${formatPaperMm(paper)} apart on the sheet (${sheetText(page)}).${adding ? ' This adds a new scale. Routes already drawn keep theirs.' : ''}`,
      label: 'Real length between the two points',
      hint: LENGTH_HINT,
      evaluate(text) {
        if (!text.trim()) return { tone: 'info', lines: ['Type the real length of the dimension you picked.'], actions: [] };
        const p = previewReference(a, b, text);
        if (p.error) return { tone: 'error', lines: [p.error], actions: [] };
        const lines = [`This gives ${p.text}.${p.nearest ? ` Closest standard scale 1:${p.nearest}.` : ''}`];
        if (p.shortReference) lines.push(shortReferenceText(a, b));
        const exact = { n: p.n, lengthMm: p.lengthMm, standard: false };
        const chosen = [];
        if (p.nearest) {
          chosen.push({ label: `Use standard 1:${p.nearest}`, value: { ...exact, n: p.nearest, standard: true } });
          chosen.push({ label: `Use ${p.text} as measured`, value: exact, primary: true });
        } else {
          chosen.push({ label: `Set scale ${p.text}`, value: exact, primary: true });
        }
        return { tone: p.shortReference ? 'warn' : 'ok', lines, actions: chosen, enter: exact };
      },
    });
    if (!answer) return 'cancel';
    const ref = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, lengthMm: answer.lengthMm };
    actions.addScale({
      n: answer.n, method: 'reference', ref,
      label: adding ? 'Add scale' : 'Set scale',
      note: answer.standard ? 'Rounded to the standard scale from your measurement.' : null,
    });
    return 'done';
  }

  async function check(a, b) {
    const page = store.activePage();
    const scale = page.scales.find((s) => s.id === page.activeScaleId);
    if (!scale) {
      toast.error('There is no scale to check yet. Set one first.');
      return 'cancel';
    }
    const answer = await openLiveDialog({
      title: 'Check the scale',
      message: `Checking ${scale.name} (${scaleText(scale.n)}) against the two points you picked.`,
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
        const r = describeCheck(a, b, expectedMm, scale.n, { scan: snap.status === 'none' });
        const lines = [r.text, ...(r.otherWay ? [r.otherWay] : [])];
        if (r.status === 'ok') {
          const done = { action: 'ok' };
          return { tone: 'ok', lines, actions: [{ label: 'Done', value: done, primary: true }], enter: done };
        }
        if (r.status === 'too-short') {
          const again = { action: 'again' };
          return { tone: 'warn', lines, actions: [{ label: 'Pick another dimension', value: again, primary: true }], enter: again };
        }
        const actionsOff = r.newN
          ? [{ label: `Set the scale from this dimension (${scaleText(r.newN)})`, value: { action: 'resize', n: r.newN, lengthMm: expectedMm }, primary: true }]
          : [];
        return { tone: 'warn', lines, actions: actionsOff };
      },
    });
    if (!answer) return 'cancel';
    if (answer.action === 'again') return 'again';
    if (answer.action === 'ok') {
      notes.delete(scale.id);
      toast.success(`${scale.name} (${scaleText(scale.n)}) matches the printed dimension.`);
      return 'done';
    }
    const ref = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, lengthMm: answer.lengthMm };
    const result = commitPage('Reset scale from dimension', (p) => replaceScaleFromReference(p, scale.id, { n: answer.n, ref }));
    if (result) {
      notes.delete(scale.id);
      toast.success(`${scale.name} is now ${scaleText(answer.n)} (was ${scaleText(result.before)}), measured from your dimension.${result.affected.total ? ` ${usageText(result.affected)} updated.` : ''}`);
    }
    return 'done';
  }

  return actions;
}

