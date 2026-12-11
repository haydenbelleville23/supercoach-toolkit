import { vi } from "vitest";

/**
 * jsdom has no matchMedia, so components that choose their markup by screen
 * width (useMediaQuery) see a phone. This stubs matchMedia for a width:
 * min-width and max-width queries are answered for that width.
 */
export function setViewportWidth(width: number): void {
  const matches = (query: string) =>
    [...query.matchAll(/\((min|max)-width:\s*(\d+)px\)/g)].every(([, kind, px]) =>
      kind === "min" ? width >= Number(px) : width <= Number(px),
    );
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: matches(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}
