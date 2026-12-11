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

  root.footynomicsLayoutCheck = check;
  root.footynomicsLayoutCheck.findOverlaps = findOverlaps;
  root.footynomicsLayoutCheck.overlapArea = overlapArea;
})(typeof window !== "undefined" ? window : globalThis);
