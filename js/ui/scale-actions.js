// Everything a person can do to a page's scales, each as one undo step with a message saying what happened.
// The scale tool, the scale panel, the routes panel and carry-over all go through here, so a scale is never changed
// in two different ways. The maths and wording are in core/scale-ops.js.
//
// A dialog can stay open while the active file changes (a file finishes loading, a tab is clicked behind it), so
// anything that opens one remembers the file and page it started on and commits there. If that file was closed
// in the meantime nothing is changed and the person is told.

import { formatPaperMm } from '../core/format.js';
import { createId } from '../core/model.js';
import {
  addScale, assignRouteScale, changeScale, describeCheck, isBareNumber, metresMatch, metresReading, nFieldText,
  previewReference, removeScale, replaceScaleFromReference, scaleText, sheetText, shortReferenceText, usage, usageText, useScale,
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

  const here = () => ({ docId: store.activeDocId, pageIndex: store.activePageIndex });
  const pageAt = (target) => store.getDoc(target.docId)?.pages[target.pageIndex] ?? null;

  /** Where a change lands, spoken: nothing for the page in front of the person, the file name for any other. */
  function where(target) {
    const doc = store.getDoc(target.docId);
    const current = here();
    if (!doc || (target.docId === current.docId && target.pageIndex === current.pageIndex)) return '';
    return ` on ${doc.pageCount > 1 ? `page ${target.pageIndex + 1} of ` : ''}${doc.name}`;
  }

  /** Runs `fn(page)` as one undo step on `target` (the active page by default). Says so, and changes nothing, if its file is gone. */
  function commitAt(target, label, fn) {
    if (!pageAt(target)) {
      toast.error('That file was closed while you were working, so nothing was changed.');
      return undefined;
    }
    let result;
    store.commit(target.docId, label, (doc) => {
      result = fn(doc.pages[target.pageIndex]);
    });
    return result;
  }

  function announceAdded({ scale, first, applied }, target) {
    const what = `${scale.name} (${scaleText(scale.n)})`;
    const place = where(target);
    if (first) {
      const already = applied.routes + applied.measures;
      toast.success(already
        ? `${what} set${place}. It now applies to the ${usageText(applied)} already ${place ? 'there' : 'on this page'}.`
        : `${what} set${place || ' for this page'}.`);
    } else {
      toast.success(`Added ${what}${place}. It is now the active scale, so new routes use it.`);
    }
  }

  const actions = {
    notes,

    /** Adds a scale to a page (the active one by default). @returns {string|undefined} the new scale's id */
    addScale({ n, method, ref = null, name, label = 'Set scale', note = null, announce = true, target = here() }) {
      // The note is filed before the commit so the panel, which redraws on the commit, already has it.
      const id = createId('s');
      if (note) notes.set(id, note);
      const added = commitAt(target, label, (page) => addScale(page, { n, method, ref, name, id }));
      if (!added) {
        notes.delete(id);
        return undefined;
      }
      if (announce) announceAdded(added, target);
      return added.scale.id;
    },

    /** Gives an existing scale a value measured from a dimension; everything that uses it follows. */
    replaceFromReference(scaleId, { n, ref }, target = here(), label = 'Replace scale', note = null) {
      // Notes describe the old value; they change before the commit so the panel, which redraws on it, never shows a stale one.
      const old = notes.get(scaleId);
      if (note) notes.set(scaleId, note);
      else notes.delete(scaleId);
      const result = commitAt(target, label, (p) => replaceScaleFromReference(p, scaleId, { n, ref }));
      if (!result) {
        if (old) notes.set(scaleId, old);
        else notes.delete(scaleId);
        return;
      }
      const name = pageAt(target).scales.find((s) => s.id === scaleId).name;
      toast.success(`${name} is now ${scaleText(n)} (was ${scaleText(result.before)}), measured from your dimension${where(target)}.${result.affected.total ? ` ${usageText(result.affected)} updated.` : ''}`);
    },

    use(scaleId) {
      commitAt(here(), 'Use scale', (page) => useScale(page, scaleId));
    },

    assignRoute(routeId, scaleId) {
      commitAt(here(), 'Change route scale', (page) => assignRouteScale(page, routeId, scaleId));
    },

    /** Asks for a new name and N. */
    async edit(scaleId) {
      const target = here();
      const page = pageAt(target);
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
        focusField: 'n', // the number is what is usually corrected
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
      // A note such as "carried over, not checked" described the old value, so it goes before the panel redraws.
      const old = notes.get(scaleId);
      if (n !== scale.n) notes.delete(scaleId);
      const result = commitAt(target, 'Change scale', (p) => changeScale(p, scaleId, { name: String(values.name), n }));
      if (!result && old) notes.set(scaleId, old);
      if (result?.changed && n !== scale.n) {
        const after = scaleText(n);
        toast.success(result.affected.total
          ? `${values.name} is now ${after}${where(target)}. ${usageText(result.affected)} updated.`
          : `${values.name} is now ${after}${where(target)}.`);
      }
    },

    /** Deletes an unused scale, or explains why it cannot be. */
    async remove(scaleId) {
      const target = here();
      const probe = structuredClone(pageAt(target));
      const verdict = removeScale(probe, scaleId);
      if (!verdict.ok) {
        await dialogs.alert({ title: 'This scale is in use', message: verdict.reason, okLabel: 'OK' });
        return;
      }
      commitAt(target, 'Delete scale', (p) => removeScale(p, scaleId));
    },

    /** Switches to the scale tool for picking two points. `purpose` is 'set' or 'check'. */
    startPick(purpose = 'set') {
      if (!tools.has('scale')) return;
      tools.use('scale');
      tools.active.begin?.(purpose);
    },

    /**
     * Called by the scale tool after the second click. `target` is the file and page the points were picked on.
     * @returns {Promise<'done'|'again'|'cancel'>}
     */
    async finishPick({ purpose, a, b, target }) {
      return purpose === 'check' ? check(a, b, target) : setFromPoints(a, b, target);
    },
  };

  // ---------------------------------------------------------------- setting from two points

  const reference = (lengthMm, n, standard) => ({ n, lengthMm, standard });

  async function setFromPoints(a, b, target) {
    const page = pageAt(target);
    if (!page) {
      toast.error('That file was closed while you were working, so nothing was changed.');
      return 'cancel';
    }
    const paper = ptToMm(Math.hypot(b.x - a.x, b.y - a.y));
    const current = page.scales.find((s) => s.id === page.activeScaleId) ?? null;
    // Counted when the buttons are drawn: routes can be added while the dialog is open.
    const replaceLabel = () => {
      const used = usage(pageAt(target) ?? page, current.id);
      return `Replace ${current.name}${used.total ? ` (updates ${usageText(used)})` : ''}`;
    };

    // Two questions, kept apart: which value (radio buttons, only when a standard one is suggested), and what to do with it
    // (buttons). The value starts on what was measured, so a standard value is only used when the person picks it.
    const choices = (p, label) => {
      const exact = reference(p.lengthMm, p.n, false);
      const std = p.nearest ? reference(p.lengthMm, p.nearest, true) : null;
      const options = std
        ? { label: 'Value to use', selected: 'exact', items: [
          { key: `std${p.nearest}`, label: `Standard 1:${p.nearest}`, value: std },
          { key: 'exact', label: `Exactly as measured ${label}`, value: exact },
        ] }
        : undefined;
      const pick = (mode) => (value) => ({ mode, ...(value ?? exact) });
      // The page has a scale: whether this is another scale or a correction is the person's call, so there is no default.
      const actionList = current
        ? [{ label: 'Add as another scale', value: pick('add') }, { label: replaceLabel(), value: pick('replace') }]
        : [{ label: 'Set scale', value: pick('add'), primary: true }];
      return { options, actions: actionList };
    };

    const answer = await openLiveDialog({
      title: current ? 'Add or replace a scale from a known dimension' : 'Set the scale from a known dimension',
      message: `The two points you picked are ${formatPaperMm(paper)} apart on the sheet (${sheetText(page)}).${current ? ' Say whether this is another scale on the page, or a corrected value for the active one.' : ''}`,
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
          const alone = alt ? choices({ ...alt.preview, nearest: null }, alt.preview.text).actions : [];
          const list = alone.map((c) => ({ label: `${c.label} (${alt.preview.text}, read as ${alt.typed} m)`, value: c.value, primary: false }));
          const keep = { label: `Use ${p.text} anyway`, value: { mode: 'add', ...reference(p.lengthMm, p.n, false) } };
          return { tone: 'warn', lines, actions: [...list.slice(0, current ? 2 : 1), keep] };
        }
        const lines = [`This gives ${p.text}.${p.nearest ? ` Closest standard scale 1:${p.nearest}.` : ''}`];
        if (p.shortReference) lines.push(shortReferenceText(a, b));
        const { options, actions: list } = choices(p, p.text);
        // With no scale yet, Enter takes the value picked (what was measured, unless the person chose the standard one). With one, nothing is the default.
        return { tone: p.shortReference ? 'warn' : 'ok', lines, options, actions: list, enter: current ? undefined : list[0].value };
      },
    });
    if (!answer) return 'cancel';
    const ref = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, lengthMm: answer.lengthMm };
    if (answer.mode === 'replace') {
      actions.replaceFromReference(current.id, { n: answer.n, ref }, target, 'Replace scale', answer.standard ? 'Rounded to the standard scale from your measurement.' : null);
    } else {
      actions.addScale({
        n: answer.n, method: 'reference', ref, target,
        label: current ? 'Add scale' : 'Set scale',
        note: answer.standard ? 'Rounded to the standard scale from your measurement.' : null,
      });
    }
    return 'done';
  }

  // ---------------------------------------------------------------- checking

  async function check(a, b, target) {
    const page = pageAt(target);
    if (!page) {
      toast.error('That file was closed while you were working, so nothing was changed.');
      return 'cancel';
    }
    const scale = page.scales.find((s) => s.id === page.activeScaleId);
    if (!scale) {
      toast.error('There is no scale to check yet. Set one first.');
      return 'cancel';
    }
    const others = page.scales.filter((s) => s.id !== scale.id).map((s) => ({ name: s.name, n: s.n }));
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
        const wrongUnit = metresMatch(a, b, text, scale.n, scale.name);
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
        // Off. Which scale is wrong is the person's call, so nothing here is the default and Enter does nothing.
        const list = [];
        const used = usage(pageAt(target) ?? page, scale.id);
        if (r.newN) {
          const next = scaleText(r.newN);
          const value = { n: r.newN, lengthMm: expectedMm };
          if (r.kind === 'other-scale' && !r.fits) list.push({ label: `Add ${next} as another scale`, value: { action: 'add', ...value } });
          list.push({ label: `Change ${scale.name} to ${next}${used.total ? ` (updates ${usageText(used)})` : ''}`, value: { action: 'replace', ...value } });
        }
        return { tone: 'warn', lines, actions: list };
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
    if (answer.action === 'add') actions.addScale({ n: answer.n, method: 'reference', ref, target, label: 'Add scale' });
    else actions.replaceFromReference(scale.id, { n: answer.n, ref }, target, 'Reset scale from dimension');
    return 'done';
  }

  return actions;
}

