import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

import { cssInvalidationPlugin, isApplicationStylesheet, narrowRangeCalendarSelectors, narrowSlotInvalidationSelectors } from "./cssInvalidationPlugin.mjs";

const boundary = '.range-calendar__cell[data-selected="true"]:is(td:last-child > *, td:has(+ [aria-disabled]) > *)';
const selectors = [boundary, `${boundary}[data-selection-end="true"]`];
const expanded = selectors.map((selector, index) => `${selector} { border-end-end-radius: ${index + 1}rem; }`).join("\n");
const calendarNames = ["calendar", "range-calendar"];
const gridSelector = (name, open) => `.${name}:has(.calendar-year-picker__year-grid${open ? '[data-open="true"]' : ""}) > [data-slot="${name}-grid"]`;
const reducedMotion = ':is([data-reduce-motion="true"], [data-reduce-motion="true"] *)';
const slotSelectors = [
  ...[false, true].flatMap((open) => calendarNames.map((name) => gridSelector(name, open))),
  ...[false, true].flatMap((open) => [reducedMotion, `:not(${reducedMotion})`].flatMap((motion) =>
    ["", "::before", "::after"].map((pseudo) =>
      `:is(${calendarNames.map((name) => gridSelector(name, open)).join(", ")})${motion}${pseudo}`))),
  '.accordion--surface .accordion__item:last-child:not(:has([data-slot="accordion-trigger"][aria-expanded="true"])) [data-slot="accordion-trigger"]',
  ...["prefix", "suffix"].map((slot) => `.command__input-group:has([data-slot="command-input-group-${slot}"]) [data-slot="command-input-group-input"]`),
];
const expandedSlots = slotSelectors.map((selector, index) => `${selector} { padding: ${index}px; }`).join("\n");
const expandedApplication = `${expanded}\n${expandedSlots}`;

test("the reviewed package source and shipped compiled CSS still contain the two boundary rules", async () => {
  const source = await readFile(new URL("../node_modules/@heroui/styles/dist/components/range-calendar.css", import.meta.url), "utf8");
  assert.equal(source.split('&[data-selected="true"]:is(td:last-child > *, td:has(+ [aria-disabled]) > *)').length, 2);
  const compiled = await readFile(new URL("../node_modules/@heroui/styles/dist/heroui.min.css", import.meta.url), "utf8");
  const adapted = narrowRangeCalendarSelectors(compiled);
  assert.notEqual(adapted, compiled);
  assert.equal(adapted.split(":where(.range-calendar__cell)").length - compiled.split(":where(.range-calendar__cell)").length, 4);
});

test("only the reviewed cell boundary selectors are changed, including optimized CSS whitespace", () => {
  const unrelated = '.other:has(+ [aria-disabled]) > * { color: red; }\n.range-calendar__cell > * { color: blue; }';
  for (const css of [expanded, expanded.replaceAll('"true"', "true").replaceAll(" > ", ">").replaceAll("+ ", " + ")]) {
    const result = narrowRangeCalendarSelectors(`${unrelated}\n${css}`);
    assert.ok(result.startsWith(unrelated));
    assert.equal(result.match(/:where\(\.range-calendar__cell\)/gu)?.length, 4);
    // :where keeps each replacement at the universal selector's zero specificity.
    assert.equal(result.replaceAll(":where(.range-calendar__cell)", "*"), `${unrelated}\n${css}`);
  }
});

test("narrowed rules match the same calendar cells at week and disabled-date boundaries", () => {
  const window = new JSDOM(`<table><tbody>
    <tr>
      <td><div id="first" class="range-calendar__cell" data-selected="true"></div></td>
      <td><div id="middle" class="range-calendar__cell" data-selected="true"></div></td>
      <td><div id="before-disabled" class="range-calendar__cell" data-selected="true"></div></td>
      <td aria-disabled="true"><div id="disabled" class="range-calendar__cell"></div></td>
      <td><div id="week-end" class="range-calendar__cell" data-selected="true"></div></td>
    </tr>
    <tr>
      <td><div id="unselected" class="range-calendar__cell"></div></td>
      <td><div id="range-end" class="range-calendar__cell" data-selected="true" data-selection-end="true"></div>
        <span id="non-cell" data-selected="true" data-selection-end="true"></span>
        <div><span id="nested-cell" class="range-calendar__cell" data-selected="true"></span></div></td>
    </tr>
  </tbody></table>`).window;
  try {
    const narrowed = narrowRangeCalendarSelectors(expanded).split("\n").map((rule) => rule.split(" {")[0]);
    const ids = (selector) => [...window.document.querySelectorAll(selector)].map((element) => element.id);
    const expected = [["before-disabled", "week-end", "range-end"], ["range-end"]];
    for (let index = 0; index < selectors.length; index++) {
      assert.deepEqual(ids(selectors[index]), expected[index]);
      assert.deepEqual(ids(narrowed[index]), expected[index]);
    }
  } finally {
    window.close();
  }
});

test("unexpected upstream selector changes fail explicitly", () => {
  for (const css of ["", selectors[0] + " {}", `${expanded}\n${expanded}`, expanded.replaceAll("[aria-disabled]", '[aria-disabled="true"]')]) {
    assert.throws(() => narrowRangeCalendarSelectors(css), /expected two expanded boundary rules/u);
  }
});

test("the slot adapter changes only nineteen reviewed rules and preserves specificity", () => {
  assert.equal(slotSelectors.length, 19);
  const unrelated = '.other:has([data-slot="calendar-grid"]) [data-slot="calendar-grid"] { color: red; }';
  for (const css of [expandedSlots, expandedSlots.replaceAll('"', "").replaceAll(" > ", ">").replaceAll(", ", ",")]) {
    const source = `${unrelated}\n${css}`;
    const adapted = narrowSlotInvalidationSelectors(source);
    assert.ok(adapted.startsWith(unrelated));
    for (const [name, expected] of [["calendar__grid", 14], ["range-calendar__grid", 14], ["accordion__trigger", 1], ["app-command-palette-input", 2]]) {
      assert.equal(adapted.split(`.${name}`).length - 1, expected, name);
    }
    // Each changed token is an attribute selector -> class selector (both 0,1,0).
    // All :has/:is/:not arguments, combinators, pseudo-elements, and declarations
    // are otherwise byte-identical, so their specificity contributions are intact.
    const quote = css.includes('"') ? '"' : "";
    const restored = adapted
      .replaceAll(".calendar__grid", `[data-slot=${quote}calendar-grid${quote}]`)
      .replaceAll(".range-calendar__grid", `[data-slot=${quote}range-calendar-grid${quote}]`)
      .replaceAll(".accordion__trigger", `[data-slot=${quote}accordion-trigger${quote}]`)
      .replaceAll(".app-command-palette-input", `[data-slot=${quote}command-input-group-input${quote}]`);
    assert.equal(restored, source);
  }
});

test("slot replacements preserve matches for picker, motion, accordion, and input states", () => {
  const calendarFixtures = calendarNames.flatMap((name) => ["open", "closed", "missing"].flatMap((state) =>
    ["normal", "self", "ancestor"].map((motion) => {
      const id = `${name}-${state}-${motion}`;
      return `<section ${motion === "ancestor" ? 'data-reduce-motion="true"' : ""}>
        <div class="${name}">
          ${state === "missing" ? "" : `<div class="calendar-year-picker__year-grid" data-open="${state === "open"}"></div>`}
          <div id="${id}" class="${name}__grid" data-slot="${name}-grid" ${motion === "self" ? 'data-reduce-motion="true"' : ""}></div>
          <div><div id="${id}-nested" class="${name}__grid" data-slot="${name}-grid"></div></div>
        </div>
      </section>`;
    }))).join("\n");
  const accordionFixtures = [false, true].map((expanded) => `<section class="accordion--surface">
    <div class="accordion__item"><button id="earlier-${expanded}" class="accordion__trigger" data-slot="accordion-trigger" aria-expanded="false"></button></div>
    <div class="accordion__item"><button id="last-${expanded}" class="accordion__trigger" data-slot="accordion-trigger" aria-expanded="${expanded}"></button></div>
  </section>`).join("\n");
  const commandFixtures = ["prefix", "suffix", "both", "neither"].map((state) => `<div class="command__input-group">
    ${state === "prefix" || state === "both" ? '<span data-slot="command-input-group-prefix"></span>' : ""}
    <input id="input-${state}" class="app-command-palette-input" data-slot="command-input-group-input">
    ${state === "suffix" || state === "both" ? '<span data-slot="command-input-group-suffix"></span>' : ""}
  </div>`).join("\n");
  const window = new JSDOM(`${calendarFixtures}${accordionFixtures}${commandFixtures}`).window;
  try {
    const narrowed = narrowSlotInvalidationSelectors(expandedSlots).split("\n").map((rule) => rule.split(" {")[0]);
    // Pseudo-elements attach to the same originating element; compare that
    // element and verify the pseudo tokens are retained in the round-trip test.
    const ids = (selector) => [...window.document.querySelectorAll(selector.replace(/::(?:before|after)$/u, ""))].map((element) => element.id);
    for (let index = 0; index < slotSelectors.length; index++) {
      const original = ids(slotSelectors[index]);
      assert.ok(original.length > 0, slotSelectors[index]);
      assert.deepEqual(ids(narrowed[index]), original, slotSelectors[index]);
      assert.ok(original.every((id) => !id.includes("missing") && !id.endsWith("nested")));
    }
    for (const name of calendarNames) {
      assert.deepEqual(ids(gridSelector(name, true)), ["normal", "self", "ancestor"].map((motion) => `${name}-open-${motion}`));
      assert.equal(ids(gridSelector(name, false)).length, 6);
    }
    assert.deepEqual(ids(slotSelectors[16]), ["last-false"]);
    assert.deepEqual(ids(slotSelectors[17]), ["input-prefix", "input-both"]);
    assert.deepEqual(ids(slotSelectors[18]), ["input-suffix", "input-both"]);
    assert.equal(ids(slotSelectors[4]).length, 8);
    assert.equal(ids(slotSelectors[7]).length, 4);
  } finally {
    window.close();
  }
});

test("pinned components provide the equivalent classes and every app command input opts in", async () => {
  for (const name of calendarNames) {
    const styles = await readFile(new URL(`../node_modules/@heroui/styles/dist/components/${name}/${name}.styles.js`, import.meta.url), "utf8");
    const component = await readFile(new URL(`../node_modules/@heroui/react/dist/components/${name}/${name}.js`, import.meta.url), "utf8");
    assert.ok(styles.includes(`grid: "${name}__grid"`));
    assert.match(component, new RegExp(`"data-slot": "${name}-grid",[\\s\\S]*?className: composeSlotClassName\\(slots\\?\\.grid, className\\)`));
  }
  const accordionStyles = await readFile(new URL("../node_modules/@heroui/styles/dist/components/accordion/accordion.styles.js", import.meta.url), "utf8");
  const accordion = await readFile(new URL("../node_modules/@heroui/react/dist/components/accordion/accordion.js", import.meta.url), "utf8");
  assert.ok(accordionStyles.includes('trigger: "accordion__trigger"'));
  assert.match(accordion, /className: useResolvedClassName\(className, slots\?\.trigger\(\)\),\s*"data-slot": "accordion-trigger"/u);

  const renderer = new URL("../src/renderer/src/", import.meta.url);
  const files = (await readdir(renderer, { recursive: true })).filter((path) => path.endsWith(".tsx") && !/\.(?:test|spec)\.tsx$/u.test(path));
  const inputs = [];
  for (const file of files) {
    const source = await readFile(new URL(file, renderer), "utf8");
    for (const match of source.matchAll(/<Command\.InputGroup\.Input\b[^>]*>/gu)) inputs.push({ file, markup: match[0] });
  }
  assert.equal(inputs.length, 1, "Review the scoped command CSS adapter when adding another Command input");
  assert.equal(inputs[0].file, "components/AppCommandPalette.tsx");
  assert.match(inputs[0].markup, /className="app-command-palette-input"/u);
});

test("slot count or selector drift fails explicitly for each reviewed component", () => {
  for (const [token, expected] of [["calendar-grid", 14], ["range-calendar-grid", 14], ["accordion-trigger", 1], ["command-input-group-input", 2]]) {
    assert.throws(() => narrowSlotInvalidationSelectors(expandedSlots.replaceAll(`[data-slot="${token}"]`, `[data-slot="changed-${token}"]`)), new RegExp(`expected ${expected} expanded fragments`));
  }
  for (const source of ["", `${expandedSlots}\n${expandedSlots}`, expandedSlots.replaceAll("[data-open=\"true\"]", "[data-open=\"false\"]")]) {
    assert.throws(() => narrowSlotInvalidationSelectors(source), /review the bounded invalidation adapter/u);
  }
});

test("the Vite hook touches only expanded application CSS before CSS extraction", () => {
  const plugin = cssInvalidationPlugin();
  assert.equal(plugin.enforce, undefined);
  for (const id of ["/repo/src/renderer/src/styles.css", "C:\\repo\\src\\renderer\\src\\styles.css"]) {
    assert.equal(isApplicationStylesheet(id), true);
    assert.equal(plugin.transform(expandedApplication, id).code, narrowSlotInvalidationSelectors(narrowRangeCalendarSelectors(expandedApplication)));
  }
  for (const id of ["/repo/src/renderer/src/styles.css?raw", "/repo/src/renderer/src/eva/interface.css", "/repo/node_modules/other/styles.css", "/repo/src/renderer/src/styles.css.js"]) {
    assert.equal(isApplicationStylesheet(id), false);
    assert.equal(plugin.transform(expandedApplication, id), null);
  }
  assert.throws(() => plugin.transform('@import "@heroui/styles";', "/repo/src/renderer/src/styles.css"), /expected two expanded boundary rules/u);
});
