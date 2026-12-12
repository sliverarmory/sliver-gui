import { cleanup, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import rendererHtml from "../../index.html?raw";

it("uses constructed stylesheets for Eva dialogs under the renderer CSP", async ({ onTestFinished }) => {
  const renderer = new DOMParser().parseFromString(rendererHtml, "text/html");
  const metadata = renderer.head.querySelectorAll("meta");
  const previousSheets = [...document.adoptedStyleSheets];
  onTestFinished(() => {
    cleanup();
    metadata.forEach((meta) => meta.remove());
    document.adoptedStyleSheets = previousSheets;
  });
  document.head.append(...metadata);

  // The SDK reads and caches the document's style configuration on first use.
  const { EvaAlertDialog } = await import("./EvaAlertDialog");
  render(
    <EvaAlertDialog
      isOpen
      isPending={false}
      variant="default"
      title="Discard changes?"
      description="Changes will be lost."
      cancelLabel="Cancel"
      confirmLabel="Discard"
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
    />,
  );

  expect(document.head.querySelector('style[id^="ui-sdk-"]')).toBeNull();
  const css = document.adoptedStyleSheets
    .flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText))
    .join("\n");
  expect(css).toContain("alert-dialog-content");
  expect(css).toContain("[hidden]");
});
