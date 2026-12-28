import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

/** Exercise the real hit targets, including the small triangles beside the caption controls. */
export async function verifyWindowEdges(page: Page, general: Locator) {
  const desktop = await page.locator(".sirc-desktop").boundingBox();
  const original = await general.boundingBox();
  assert.ok(desktop && original);
  assert.equal(await general.getAttribute("data-active"), "true");
  assert.equal(await general.locator("[data-resize-edge]").count(), 8);

  async function drag(edge: string, dx: number, dy: number) {
    const frame = await general.boundingBox();
    assert.ok(frame);
    const x = frame.x + (edge.includes("w") ? 2 : edge.includes("e") ? frame.width - 2 : frame.width / 2);
    const y = frame.y + (edge.includes("n") ? 2 : edge.includes("s") ? frame.height - 2 : frame.height / 2);
    const hit = await general.evaluate((node, point) =>
      node.ownerDocument.elementFromPoint(point.x, point.y)?.getAttribute("data-resize-edge"), { x, y });
    assert.equal(hit, edge, `Expected ${edge} resize handle at ${x},${y}`);
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + dx, y + dy, { steps: 3 });
    } finally {
      await page.mouse.up();
    }
    const next = await general.boundingBox();
    assert.ok(next);
    return next;
  }

  // Inset each edge, then expand by half at each adjoining corner. Directions
  // perpendicular to the moving axis must have no effect on a single edge.
  let frame = original;
  for (const [edge, dx, dy] of [
    ["n", 8, 10], ["e", -12, 8], ["s", 8, -10], ["w", 12, 8],
    ["nw", -6, -5], ["ne", 6, -5], ["sw", -6, 5], ["se", 6, 5],
  ] as const) {
    const next = await drag(edge, dx, dy);
    const left = edge.includes("w") ? dx : 0;
    const top = edge.includes("n") ? dy : 0;
    assert.deepEqual(next, {
      x: frame.x + left, y: frame.y + top,
      width: frame.width + (edge.includes("e") ? dx : 0) - left,
      height: frame.height + (edge.includes("s") ? dy : 0) - top,
    }, `Incorrect frame after dragging ${edge}`);
    frame = next;
  }
  assert.deepEqual(frame, original);

  const dx = original.x - desktop.x;
  const dy = original.y - desktop.y;
  const expanded = await drag("nw", -dx - 8, -dy - 8);
  assert.deepEqual(expanded, {
    x: desktop.x, y: desktop.y, width: original.width + dx, height: original.height + dy,
  });
  assert.deepEqual(await drag("nw", dx, dy), original);
  assert.deepEqual(await page.locator(".sirc-desktop").boundingBox(), desktop, "the tree splitter should not resize with a child");
}
