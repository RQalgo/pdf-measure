// The behaviour of a small popover opened from a button in the route breakdown dialog: it sits by its button, closes on a
// press outside it, and owns Escape while it is open.

/**
 * Shows `pop` under `anchor` (above it when there is no room below).
 * @param {HTMLElement} anchor @param {HTMLElement} pop @param {() => void} [onClose] called once, however it closes
 * @returns {() => void} closes it
 */
export function openPopover(anchor, pop, onClose) {
  const onDown = (ev) => {
    if (!pop.contains(ev.target) && !anchor.contains(ev.target)) shut();
  };
  // Delete and Backspace outside a field must not reach the tools.
  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      shut();
      anchor.focus();
    } else if (!(ev.target instanceof HTMLInputElement) && (ev.key === 'Delete' || ev.key === 'Backspace')) ev.stopPropagation();
  };
  function shut() {
    if (!pop.isConnected) return;
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    pop.remove();
    onClose?.();
  }
  const rect = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(rect.right - 230, window.innerWidth - 238))}px`;
  document.body.appendChild(pop);
  const { height } = pop.getBoundingClientRect();
  pop.style.top = `${rect.bottom + 4 + height > window.innerHeight ? Math.max(8, rect.top - 4 - height) : rect.bottom + 4}px`;
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  return shut;
}
