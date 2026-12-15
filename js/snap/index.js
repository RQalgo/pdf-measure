// Snapping. This is the null provider: it never snaps and reports 'none'.
// Task 7 replaces it with a spatial index over the page's line segments. The shape is fixed in
// docs/ARCHITECTURE.md, "Snapping".

/**
 * @typedef {{ x: number, y: number, kind: 'end'|'cross'|'mid'|'line' }} SnapHit
 */

export function createSnap() {
  return {
    /** 'loading' | 'ready' | 'none' (none = no usable lines, for example a scan) */
    status: 'none',
    /**
     * @param {{ x: number, y: number }} _pagePt
     * @param {number} _radiusPt search radius in page points
     * @param {{ enabled?: boolean }} [_opts]
     * @returns {SnapHit | null}
     */
    query(_pagePt, _radiusPt, _opts) {
      return null;
    },
  };
}
