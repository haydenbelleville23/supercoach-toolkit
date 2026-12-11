/**
 * Layout check for a page's toolbar and top area: overlapping controls,
 * controls clipped off-screen, and horizontal page scroll.
 *
 * Use: open the page at the width to test, paste this file into the
 * browser console (or inject it), then run
 *
 *   footynomicsLayoutCheck()                 // the area above the first table
 *   footynomicsLayoutCheck({ maxTop: 2000 }) // a taller area
 *
 * It returns { width, scrollWidth, horizontalScroll, controls, overlaps,
 * clipped }. Controls are visible buttons, links, inputs, selects and
 * elements with a control role. Ignored: a control and its own ancestor or
 * descendant; controls in the same compound control (marked with
 * data-layout-group, e.g. a player picker's in-field price and clear
 * buttons); and controls inside a horizontally scrollable box (wide tables
 * and strips scroll on purpose). tests/site/layoutCheck.test.ts
 * tests the overlap maths.
 *
 * Table scrollbar check (DataTable's fitToViewport):
 *
 *   await footynomicsTableCheck()
 *
 * Measures the first table box on the page, at the top of the page: its
 * top and bottom, whether it was sized from its own top ("fit") or falls
 * back to the screen below the site header ("fallback": a table low on the
 * page), and whether its bottom edge, where the horizontal scrollbar is,
 * is inside the viewport. For "fallback" it also scrolls the page so the
 * box's top meets the site header and checks again. Then it scrolls the
 * box to its end, which loads more rows on paged tables, and checks the
 * box's height didn't change. The page is put back at the top.
 */
(function install(root) {
  /** Overlap area of two rectangles ({left, top, right, bottom}). */
  function overlapArea(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? w * h : 0;
  }

  /** Pairs of rectangles overlapping by more than minArea px² (nested pairs skipped by the caller). */
  function findOverlaps(items, minArea = 4) {
    const found = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (items[i].nested && items[i].nested(items[j])) continue;
        const area = overlapArea(items[i].rect, items[j].rect);
        if (area > minArea) found.push({ a: items[i].label, b: items[j].label, area: Math.round(area) });
      }
    }
    return found;
  }

  function check({ maxTop } = {}) {
    const doc = root.document;
    const width = doc.documentElement.clientWidth;
    const firstTable = doc.querySelector("main table");
    const limit = maxTop ?? (firstTable ? firstTable.getBoundingClientRect().top + root.scrollY : 1200);

    const inScroller = (el) => {
      for (let p = el.parentElement; p && p !== doc.body; p = p.parentElement) {
        const style = root.getComputedStyle(p);
        if ((style.overflowX === "auto" || style.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) return true;
      }
      return false;
    };
    const visible = (el, r) => {
      const style = root.getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
    };
    const label = (el) =>
      `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[role=${el.getAttribute("role")}]` : ""} "${(
        el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || ""
      ).trim().replace(/\s+/g, " ").slice(0, 40)}"`;

    const selector = 'button, a[href], input:not([type=hidden]), select, textarea, [role=switch], [role=tab], [role=combobox], [role=radio], summary';
    const controls = [...doc.querySelectorAll(selector)]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => visible(el, r) && r.top + root.scrollY < limit && !inScroller(el) && !el.closest("header, [aria-hidden=true]"))
      .map(({ el, r }) => ({
        el,
        label: label(el),
        rect: { left: r.left, top: r.top + root.scrollY, right: r.right, bottom: r.bottom + root.scrollY },
        nested: (other) => {
          const group = el.closest("[data-layout-group]");
          return el.contains(other.el) || other.el.contains(el) || (group !== null && group === other.el.closest("[data-layout-group]"));
        },
      }));

    const clipped = controls
      .filter(({ rect }) => rect.left < -1 || rect.right > width + 1)
      .map(({ label: l, rect }) => ({ control: l, left: Math.round(rect.left), right: Math.round(rect.right) }));

    return {
      width,
      scrollWidth: doc.documentElement.scrollWidth,
      horizontalScroll: doc.documentElement.scrollWidth > width + 1,
      controls: controls.length,
      overlaps: findOverlaps(controls),
      clipped,
    };
  }

  /** Is a box's bottom edge (its horizontal scrollbar) inside the viewport? */
  function scrollbarInViewport({ top, bottom, viewportHeight }) {
    return top >= 0 && bottom <= viewportHeight + 0.5;
  }

  const wait = (ms) => new Promise((resolve) => root.setTimeout(resolve, ms));

  async function tableCheck() {
    const doc = root.document;
    const box = doc.querySelector("main [data-testid=data-table-box]");
    if (!box) return { table: false };

    root.scrollTo(0, 0);
    await wait(150);
    const rect = () => box.getBoundingClientRect();
    const viewportHeight = root.innerHeight;
    const first = rect();
    const mode = box.style.getPropertyValue("--dt-top") ? "fit" : "fallback";

    const result = {
      table: true,
      viewport: `${root.innerWidth}x${viewportHeight}`,
      mode,
      top: Math.round(first.top),
      bottom: Math.round(first.bottom),
      height: Math.round(first.height),
      shareOfViewport: Math.round((first.height / viewportHeight) * 100),
      overflowsX: box.scrollWidth > box.clientWidth + 1,
      scrollbarInViewportAtLoad: scrollbarInViewport({ top: first.top, bottom: first.bottom, viewportHeight }),
    };

    if (mode === "fallback") {
      // The site header is sticky at the top of the screen once scrolled
      // (anything above it, like the debug banner, scrolls away).
      const header = doc.querySelector("header");
      const headerHeight = header ? header.getBoundingClientRect().height : 0;
      root.scrollTo(0, root.scrollY + first.top - headerHeight);
      await wait(150);
      const scrolled = rect();
      result.scrollbarInViewportAtTable = scrollbarInViewport({ top: scrolled.top, bottom: scrolled.bottom, viewportHeight });
      root.scrollTo(0, 0);
      await wait(150);
    }

    const rowsBefore = box.querySelectorAll("tbody tr").length;
    const heightBefore = rect().height;
    box.scrollTop = box.scrollHeight;
    await wait(600);
    result.rowsBefore = rowsBefore;
    result.rowsAfter = box.querySelectorAll("tbody tr").length;
    result.heightUnchangedAfterLoad = Math.abs(rect().height - heightBefore) < 0.5;
    box.scrollTop = 0;

    return result;
  }

  root.footynomicsTableCheck = tableCheck;
  root.footynomicsTableCheck.scrollbarInViewport = scrollbarInViewport;

  root.footynomicsLayoutCheck = check;
  root.footynomicsLayoutCheck.findOverlaps = findOverlaps;
  root.footynomicsLayoutCheck.overlapArea = overlapArea;
})(typeof window !== "undefined" ? window : globalThis);
