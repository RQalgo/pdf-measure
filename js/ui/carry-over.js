// Carrying a scale from one page or file to another. Nothing here ever happens behind the user's back except one case,
// which they switched on: "Use this scale for new pages and files", and then only for a page of the same size that
// they have not looked at before. Every carried scale is a copy (a typed ratio, no reference line), so editing one page
// never changes another. A carry-over is one undo step of its own.

import {
  candidateFor, carryCandidates, carryDecision, nextScaleName, scaleText, sourceLabel,
} from '../core/scale-ops.js';

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions> }} deps
 */
export function createCarryOver({ store, toast, actions }) {
  /** How recently each scale was made or changed: `docId:scaleId` to { seq, n }. */
  const recency = new Map();
  let counter = 0;
  /** Pages the user has already had in front of them, `docId:pageIndex`. */
  const visited = new Set();
  /** @type {{ docId: string, scaleId: string } | null} the scale "use for new pages and files" hands out */
  let forward = null;

  function scan() {
    for (const doc of store.project.documents) {
      for (const page of Object.values(doc.pages)) {
        for (const scale of page.scales) {
          const key = `${doc.id}:${scale.id}`;
          const seen = recency.get(key);
          if (!seen) recency.set(key, { seq: ++counter, n: scale.n });
          else if (seen.n !== scale.n) recency.set(key, { seq: ++counter, n: scale.n });
        }
      }
    }
  }
  const seqOf = (docId, scaleId) => recency.get(`${docId}:${scaleId}`)?.seq ?? 0;

  /** The scale "use for new pages" points at, or null (and forgotten) when it or its file is gone. */
  function forwardSource() {
    if (!forward) return null;
    const doc = store.getDoc(forward.docId);
    for (const [key, page] of Object.entries(doc?.pages ?? {})) {
      const scale = page.scales.find((s) => s.id === forward.scaleId);
      if (scale) return { doc, pageIndex: Number(key), page, scale };
    }
    forward = null;
    return null;
  }

  /** Copies a scale onto the active page, which must have none. */
  function apply(candidate, { automatic = false } = {}) {
    const doc = store.activeDoc();
    const page = store.activePage();
    const from = sourceLabel(candidate, doc.id);
    const note = automatic
      ? `Carried over from ${from} because the sheet size is the same. Not checked on this page.`
      : `Carried over from ${from}. Not checked on this page.`;
    actions.addScale({
      n: candidate.n, method: 'ratio', ref: null, name: `${nextScaleName(page)} from ${from}`,
      label: `Carry scale over from ${from}`, note, announce: !automatic,
    });
    if (automatic) {
      toast.info(`Used ${candidate.text} from ${from} on this page, because the sheet is the same size. Check it against a known dimension. Ctrl+Z takes it back.`, { timeout: 7000 });
    }
  }

  function onActive() {
    const docId = store.activeDocId;
    if (docId === null) return;
    const key = `${docId}:${store.activePageIndex}`;
    const first = !visited.has(key);
    visited.add(key);
    const page = store.activePage();
    if (!first || !page || page.scales.length) return;
    const source = forwardSource();
    if (!source) return;
    const candidate = candidateFor(source.doc, source.pageIndex, source.scale, page);
    if (carryDecision(candidate, page).auto) apply(candidate, { automatic: true });
    else toast.info(`${candidate.text} was not applied to this page automatically, because its sheet size is different. See the Scale panel.`, { timeout: 7000 });
  }

  store.on('page', scan);
  store.on('documents', scan);
  store.on('active', () => {
    scan();
    onActive();
  });
  scan();

  return {
    /** What can be offered on the active page, which should have no scale: one entry per distinct scale, newest first. */
    offers() {
      const page = store.activePage();
      if (!page || page.scales.length) return [];
      const list = carryCandidates(store.project, { docId: store.activeDocId, pageIndex: store.activePageIndex }, seqOf);
      return list.map((candidate) => ({ candidate, label: sourceLabel(candidate, store.activeDocId), ...carryDecision(candidate, page) }));
    },
    apply: (candidate) => apply(candidate),

    /** Switches "use this scale for new pages and files" on for the active scale of the active page, or off. */
    setForward(on) {
      const page = store.activePage();
      forward = on && page?.activeScaleId ? { docId: store.activeDocId, scaleId: page.activeScaleId } : null;
    },
    /** Whether "use for new pages" is on for the active scale of the active page. */
    forwardsActive() {
      const page = store.activePage();
      return !!forward && forward.docId === store.activeDocId && !!page && forward.scaleId === page.activeScaleId;
    },
    /** A line about where "use for new pages" is currently pointing, when it is not at the active scale here. */
    forwardElsewhere() {
      const source = forwardSource();
      if (!source || this.forwardsActive()) return null;
      return `New pages currently get ${scaleText(source.scale.n)} from ${source.doc.name}.`;
    },
  };
}
