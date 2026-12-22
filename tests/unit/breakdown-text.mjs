// A route breakdown as one line, so a test can compare the whole sequence of runs and fittings at once.

import { itemText } from '../../js/core/breakdown.js';
import { formatMetres, formatPaperMm } from '../../js/core/format.js';

export function breakdownText(b) {
  const total = b.scaleN == null ? `${formatPaperMm(b.paperMm)} on paper (no scale)` : `${formatMetres(b.total)} total`;
  return b.items.length ? `${total} = ${b.items.map((i) => itemText(i, b.scaleN != null)).join(' > ')}` : total;
}
