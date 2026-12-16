// HeroUI 3.2.9's range boundary selectors have an unconstrained descendant
// after :has(). Chromium merges that invalidation set with other :has() rules,
// so pressing an unrelated button can restyle the entire application shell.
// The outer selector already requires .range-calendar__cell: naming it again
// inside :where() bounds invalidation without changing matches or specificity.
const TRUE_VALUE = String.raw`(?:"true"|'true'|true)`;
const RANGE_BOUNDARY_SELECTOR = new RegExp(
  String.raw`\.range-calendar__cell\[data-selected=${TRUE_VALUE}\]:is\(td:last-child\s*>\s*\*,\s*td:has\(\s*\+\s*\[aria-disabled\]\s*\)\s*>\s*\*\)(\[data-selection-end=${TRUE_VALUE}\])?(?=\s*\{)`,
  "gu",
);

/** Adapt only the two reviewed, expanded range-calendar boundary rules. */
export function narrowRangeCalendarSelectors(source) {
  const matches = [...source.matchAll(RANGE_BOUNDARY_SELECTOR)];
  if (matches.length !== 2 || matches.filter((match) => match[1] !== undefined).length !== 1) {
    throw new Error("HeroUI's range-calendar CSS changed; review the bounded invalidation adapter (expected two expanded boundary rules)");
  }
  return source.replace(RANGE_BOUNDARY_SELECTOR, (selector) =>
    selector.replaceAll("*", ":where(.range-calendar__cell)"));
}

// Chromium merges terminal slot attribute names into the :has() invalidation
// set, touching unrelated slots on row hover. These pinned components supply
// equivalent classes; the app supplies a class for HeroUI's unstyled input.
const SLOT_ADAPTERS = [
  ...["calendar", "range-calendar"].map((name) => ({
    name: `${name} year-picker grid`,
    pattern: new RegExp(
      String.raw`(\.${name}:has\(\.calendar-year-picker__year-grid(?:\[data-open=${TRUE_VALUE}\])?\)\s*>\s*)\[data-slot=(?:"${name}-grid"|'${name}-grid'|${name}-grid)\]`,
      "gu",
    ),
    expected: 14,
    replacement: `$1.${name}__grid`,
  })),
  {
    name: "accordion last trigger",
    pattern: new RegExp(
      String.raw`(\.accordion--surface\s+\.accordion__item:last-child:not\(:has\(\[data-slot=(?:"accordion-trigger"|'accordion-trigger'|accordion-trigger)\]\[aria-expanded=${TRUE_VALUE}\]\)\)\s+)\[data-slot=(?:"accordion-trigger"|'accordion-trigger'|accordion-trigger)\](?=\s*\{)`,
      "gu",
    ),
    expected: 1,
    replacement: "$1.accordion__trigger",
  },
  {
    name: "command input with prefix or suffix",
    pattern: new RegExp(
      String.raw`(\.command__input-group:has\(\[data-slot=(?:"command-input-group-(?:prefix|suffix)"|'command-input-group-(?:prefix|suffix)'|command-input-group-(?:prefix|suffix))\]\)\s+)\[data-slot=(?:"command-input-group-input"|'command-input-group-input'|command-input-group-input)\](?=\s*\{)`,
      "gu",
    ),
    expected: 2,
    replacement: "$1.app-command-palette-input",
  },
];

/** Replace only the terminal slots in nineteen reviewed expanded :has() rules. */
export function narrowSlotInvalidationSelectors(source) {
  for (const { name, pattern, expected, replacement } of SLOT_ADAPTERS) {
    if ([...source.matchAll(pattern)].length !== expected) {
      throw new Error(`HeroUI's ${name} CSS changed; review the bounded invalidation adapter (expected ${expected} expanded fragments)`);
    }
    source = source.replace(pattern, replacement);
  }
  return source;
}

export function isApplicationStylesheet(id) {
  return id.replaceAll("\\", "/").endsWith("/src/renderer/src/styles.css");
}

/** @returns {import("vite").Plugin} */
export function cssInvalidationPlugin() {
  return {
    name: "bounded-css-invalidation",
    // Tailwind expands imports in its pre transform. A normal transform sees
    // that CSS before Vite's cssPostPlugin extracts it; enforce: "post" is too late.
    transform(source, id) {
      if (!isApplicationStylesheet(id)) return null;
      return { code: narrowSlotInvalidationSelectors(narrowRangeCalendarSelectors(source)), map: null };
    },
  };
}
