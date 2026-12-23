// The Scale section of the side panel. A page has one scale.
//
// No scale yet: one short line, what other pages could lend (one click each), "Measure a dimension" and a typed ratio.
// A scale: one row, "1:100", with Edit, Measure again and Check. The heading shows the same summary when the section is
// folded, and the section opens by itself on a page without a scale and folds once there is one. If the person opens or
// folds it, it stays that way until they change page. All changes go through `actions`, so each is one undo step.

import { nFieldText, ownScaledRoutes, pageScaleOf, scaleText, sheetText } from '../core/scale-ops.js';
import { createRatioForm } from './ratio-form.js';

const SECTION = 'panel-scale';
const MAX_LINES = 3;

/** Small DOM helper: element with a class, optional text and children. Text always goes in as text, never as markup. */
function h(tag, className, text, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions>,
 *           carry: ReturnType<typeof import('./carry-over.js').createCarryOver>,
 *           sections: ReturnType<typeof import('./panel-sections.js').createPanelSections>,
 *           refLayer: { setShown: (on: boolean) => void } }} deps
 */
export function createScalePanel({ container, store, actions, carry, sections, refLayer }) {
  /** What has been typed or opened, kept across redraws and dropped when the page changes. */
  const draft = { ratio: '', editing: false, more: false, files: false, confirm: null, key: null };

  const textButton = (className, label, onClick) => {
    const b = h('button', className, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };

  // ---------------------------------------------------------------- ways to set a scale

  function ratioForm({ value, label, original = null }) {
    const form = createRatioForm({
      value,
      original,
      onSame: () => {
        draft.ratio = '';
        draft.editing = false;
        render();
      },
      onInput: (text) => { draft.ratio = text; },
      setLabel: label,
      onSet: (n) => {
        draft.ratio = '';
        draft.editing = false;
        actions.setRatio(n);
        render();
      },
    });
    return form.el;
  }

  const sheetNote = (page) => h('p', 'sc-small sc-sheet', `${sheetText(page)}. A ratio is only right at the original size.`);

  function waysBlock(page) {
    const wrap = h('div', 'sc-ways');
    wrap.append(
      textButton('btn btn-primary sc-measure', 'Measure a dimension', () => actions.startPick('set')),
      ratioForm({ value: draft.ratio, label: 'Set' }),
      sheetNote(page),
    );
    return wrap;
  }

  // ---------------------------------------------------------------- scales other pages could lend

  function line(s, key) {
    const risky = s.sizeDiffers;
    const asking = draft.confirm === key;
    const item = h('div', 'sc-sug');
    const use = textButton(`btn sc-use${asking ? ' btn-primary' : ''}`, asking ? `Confirm ${s.text}` : `Use ${s.text}`, () => {
      if (risky && !asking) {
        draft.confirm = key;
        render();
        return;
      }
      draft.confirm = null;
      carry.apply(s);
    });
    use.title = risky ? `Click twice to use ${s.text} on this page` : `Use ${s.text} on this page`;
    item.append(use, h('span', 'sc-small sc-pages', s.pagesText));
    if (risky) item.append(h('span', 'sc-small sc-differs', 'different sheet size, check it'));
    return item;
  }

  /** The heading of a fold. What is open is remembered on the click itself, so a redraw in between cannot close it. */
  function foldHeading(label, flip) {
    const summary = h('summary', '', label);
    summary.addEventListener('click', flip);
    return summary;
  }

  function suggestionsBlock() {
    const { here, others } = carry.suggestions();
    if (!here.length && !others.length) return null;
    const wrap = h('div', 'sc-suggestions');
    here.slice(0, MAX_LINES).forEach((s) => wrap.appendChild(line(s, `here|${s.n}`)));
    if (here.length > MAX_LINES) {
      const more = h('details', 'sc-fold');
      more.open = draft.more;
      more.append(foldHeading('More', () => { draft.more = !draft.more; }));
      here.slice(MAX_LINES).forEach((s) => more.appendChild(line(s, `here|${s.n}`)));
      wrap.appendChild(more);
    }
    if (others.length) {
      const files = h('details', 'sc-fold sc-files');
      files.open = draft.files;
      files.append(foldHeading('From other files', () => { draft.files = !draft.files; }));
      for (const file of others) {
        const group = h('div', 'sc-file');
        const name = h('p', 'sc-small sc-file-name', file.docName);
        name.title = file.docName;
        group.appendChild(name);
        file.groups.forEach((s) => group.appendChild(line(s, `${file.docId}|${s.n}`)));
        files.appendChild(group);
      }
      wrap.appendChild(files);
    }
    return wrap;
  }

  // ---------------------------------------------------------------- the scale

  function scaleBlock(page, scale) {
    const wrap = h('div', 'sc-set-block');
    if (draft.editing) {
      const form = ratioForm({ value: draft.ratio || nFieldText(scale.n), label: 'Set', original: nFieldText(scale.n) });
      const cancel = textButton('btn sc-cancel', 'Cancel', () => {
        draft.editing = false;
        draft.ratio = '';
        render();
      });
      form.querySelector('.sc-line').appendChild(cancel);
      wrap.append(form, sheetNote(page));
      return wrap;
    }
    const links = h('span', 'sc-links');
    const link = (label, title, onClick) => {
      const b = textButton('sc-link', label, onClick);
      b.title = title;
      return b;
    };
    links.append(
      link('Edit', 'Type a different ratio', () => {
        draft.editing = true;
        draft.ratio = nFieldText(scale.n);
        render();
        container.querySelector('[data-field=ratio]')?.select();
      }),
      link('Measure again', 'Measure a known dimension to set the scale again', () => actions.startPick('set')),
      link('Check', 'Check the scale against a second known dimension', () => actions.startPick('check')),
    );
    wrap.appendChild(h('div', 'sc-row', '', h('span', 'sc-value', scaleText(scale.n)), links));
    return wrap;
  }

  // ---------------------------------------------------------------- the heading and the section

  let shownKey = null;
  let hadScale = null;
  let manual = false;
  let shownN = null;

  function syncSection(page) {
    const scale = page && pageScaleOf(page);
    // An undo or redo that changes the scale closes the field that was being edited, so it never shows an old number.
    if (draft.editing && scale?.n !== shownN) Object.assign(draft, { ratio: '', editing: false });
    shownN = scale?.n ?? null;
    sections.setSummary(SECTION, !page ? '' : scale ? scaleText(scale.n) : 'not set', { warn: !!page && !scale });
    if (!page) return;
    const key = `${store.activeDocId}:${store.activePageIndex}`;
    if (key !== shownKey) {
      manual = false;
      Object.assign(draft, { ratio: '', editing: false, more: false, files: false, confirm: null, key });
      sections.setOpen(SECTION, !scale);
    } else if (!!scale !== hadScale && !manual) sections.setOpen(SECTION, !scale);
    shownKey = key;
    hadScale = !!scale;
    refLayer.setShown(sections.isOpen(SECTION));
  }
  sections.onToggle(SECTION, (open) => {
    manual = true;
    refLayer.setShown(open);
  });

  // ---------------------------------------------------------------- drawing the panel

  function render() {
    const focus = document.activeElement;
    const focused = container.contains(focus) && focus.dataset?.field ? { name: focus.dataset.field, at: focus.selectionStart } : null;
    container.replaceChildren();
    const page = store.activePage();
    container.dataset.empty = 'Open a PDF to set a scale.';
    syncSection(page);
    if (!page) return;
    const scale = pageScaleOf(page);
    if (scale) container.appendChild(scaleBlock(page, scale));
    else {
      container.appendChild(h('p', 'sc-intro', ownScaledRoutes(page).length ? 'Page scale not set. Other lengths show paper mm.' : 'No scale yet. Lengths show paper mm.'));
      const suggestions = suggestionsBlock();
      if (suggestions) container.appendChild(suggestions);
      container.appendChild(waysBlock(page));
    }
    if (focused) {
      const again = container.querySelector(`[data-field="${focused.name}"]`);
      if (again) {
        again.focus();
        if (focused.at !== null) again.setSelectionRange(focused.at, focused.at);
      }
    }
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  render();
  return { render };
}
