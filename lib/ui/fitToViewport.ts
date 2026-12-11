/**
 * DataTable's fitToViewport: how tall the scroll box may be.
 *
 * The box's height is capped at the viewport height minus its top offset
 * on the page minus a small gap (CSS: `.dt-viewport` in globals.css, with
 * dvh and a vh fallback), so at first load its bottom edge, and so its
 * horizontal scrollbar, sits inside the screen. The box is then the only
 * scroller, and loading more rows inside it never changes its height.
 *
 * When that would leave less than the minimum (a table far down the
 * page, such as the Projector's under the player details, or the planner's
 * scores under the round cards), the cap falls back to the screen height
 * below the site header: the page scrolls to the table, and the whole box
 * then fits on screen.
 */

/** Smallest box (px) worth fitting above the fold. */
export const MIN_TABLE_HEIGHT = 320;

/** Space (px) kept under the box: `--dt-gap` in globals.css (0.75rem). */
export const TABLE_GAP = 12;

/**
 * The top offset (px) to size the box from, or null to use the site
 * header's height (the fallback for a table that starts low on the page).
 */
export function fitTopOffset({
  viewportHeight,
  boxTop,
  min = MIN_TABLE_HEIGHT,
  gap = TABLE_GAP,
}: {
  viewportHeight: number;
  /** The box's top edge, from the top of the page (not the screen). */
  boxTop: number;
  min?: number;
  gap?: number;
}): number | null {
  const available = viewportHeight - boxTop - gap;
  return available >= min ? Math.round(boxTop) : null;
}
