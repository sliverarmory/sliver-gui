import { resolve } from "node:path";
import { createHash } from "node:crypto";

// Monaco's generated layout markup is trusted package code, but its original
// inline style attributes are incompatible with strict CSP. Guard every source
// seam by its pinned 0.58.0 contents before adapting those attribute emitters.
export const MONACO_CSP_SOURCE_HASHES = {
  "base/browser/domStylesheets.js": "d75d479eba46e53fe9c230958a9fdafc871218d6879c79f95ba4a2a5aed760c5",
  "base/browser/ui/contextview/contextview.js": "40524ff48419eb70b1d69dd1b1f13cc14dd1fd92d439f31c963cb036a1d2eaf4",
  "editor/browser/view/viewLayer.js": "0e2dbbe5709ac78be210594d7b805552d5b2cda0e216417e09633dda8b226ddf",
  "editor/browser/view/viewOverlays.js": "d023b29d82137dcc717dec683877e7121b1ec363bbc461e6cdbe37c566de195f",
  "editor/browser/view/domLineBreaksComputer.js": "a669d4ca99cb8a118bc06bd6e46adc7bce8dea90b33308c03ad30e2546380d9c",
  "editor/browser/widget/diffEditor/components/diffEditorViewZones/renderLines.js": "0ecb1a8212ac192646562cf86f2cced74e18cd578565194c43389ee489b4c6e0",
  "editor/standalone/browser/colorizer.js": "42bc7a97dabddd0c27ebc90dbdd35ebcda04733d2547c190c7992aa1510b27e7",
  "editor/common/viewLayout/viewLineRenderer.js": "7e82050a3847694389c621a98c056d6c82abdb876e40a99f1c68a1fb5206d2d4",
  "editor/browser/viewParts/marginDecorations/marginDecorations.js": "2a5d690a6f0c53a51c68cf21ca7d0879c5c8c7417bfd9c28de05dd31d8470c53",
  "editor/browser/viewParts/currentLineHighlight/currentLineHighlight.js": "07e1c38201161e36c60d37e4070670d7236b9675b2ddb7073a7ea83adb82b3b6",
  "editor/browser/viewParts/selections/selections.js": "298ce597aa64ae51b88f3d133438c547117054b55cc38744dc54c97fa0f589e1",
  "editor/browser/viewParts/lineNumbers/lineNumbers.js": "e31f3a43774e73787102a936d9f17e8c0667ebd52dee968782716814a44557ef",
  "editor/browser/viewParts/viewLines/viewLine.js": "1877fdcbd8d4b6838767763ee7d9b0e30bb7d24cc8877008f5b5bc378b02b72d",
  "editor/browser/viewParts/indentGuides/indentGuides.js": "c276547e1ff2747580b4d2214c27ae09d4efa95bf43500441dfcbddaea39d0e0",
  "editor/browser/viewParts/whitespace/whitespace.js": "52460dde86e0e3069a5554e5e7374691c7967ad432c3e66567bf7d42ef31f526",
  "editor/browser/viewParts/linesDecorations/linesDecorations.js": "6d1d049a9f996ad7170b38e89a3cdf12430a68ba7f892040bb45bab55e017460",
  "editor/browser/viewParts/decorations/decorations.js": "b843de573e3bb03654e552a85c8b8420c5984fa3944a568cd8612d0e3653f4dd",
};

const STYLESHEET_CREATION = `    const style = document.createElement('style');
    style.type = 'text/css';
    style.media = 'screen';
    beforeAppend?.(style);
    container.appendChild(style);`;

const SHADOW_STYLESHEET_CREATION = `                const style = document.createElement('style');
                style.textContent = SHADOW_ROOT_CSS;
                this.shadowRoot.appendChild(style);`;

const POPOVER_STYLESHEET_CREATION = `        const style = owner.ownerDocument.createElement('style');
        style.textContent = POPOVER_RESET_CSS;
        shadowRoot.appendChild(style);`;

/**
 * Keep Monaco 0.58's trusted dynamic styles compatible with the existing CSP.
 * @returns {import("vite").Plugin}
 */
export function monacoCspPlugin() {
  const adapter = resolve("src/renderer/src/editor/monaco-csp-styles.ts");
  return {
    name: "monaco-strict-csp-styles",
    enforce: "pre",
    transform(source, id) {
      const path = id.replaceAll("\\", "/").split("?")[0];
      const prefix = "/monaco-editor/esm/vs/";
      const suffix = path?.includes(prefix) ? path.slice(path.indexOf(prefix) + prefix.length) : undefined;
      const expectedHash = suffix && MONACO_CSP_SOURCE_HASHES[suffix];
      if (!expectedHash) return null;
      if (createHash("sha256").update(source).digest("hex") !== expectedHash) {
        this.error("Monaco's stylesheet source changed; review its strict CSP adapter before upgrading");
      }
      let code = source;
      const replaceOnce = (expected, replacement) => {
        if (code.split(expected).length !== 2) this.error("Monaco's strict CSP adapter no longer matches its source");
        code = code.replace(expected, replacement);
      };
      if (suffix === "base/browser/domStylesheets.js") {
        replaceOnce(STYLESHEET_CREATION, `    const style = createMonacoStyleElement(container);
    beforeAppend?.(style);`);
        replaceOnce(`    const clone = globalStylesheet.cloneNode(true);
    targetWindow.document.head.appendChild(clone);`, `    const clone = createMonacoStyleElement(targetWindow.document.head);`);
        replaceOnce(`    disposables.add(sharedMutationObserver.observe(globalStylesheet, disposables, { childList: true, subtree: isFirefox, characterData: isFirefox })(() => {
        clone.textContent = globalStylesheet.textContent;
    }));`, `    disposables.add(observeMonacoStyle(globalStylesheet, clone));`);
      } else if (suffix === "base/browser/ui/contextview/contextview.js") {
        replaceOnce(SHADOW_STYLESHEET_CREATION, `                const style = createMonacoStyleElement(this.shadowRoot);
                style.textContent = SHADOW_ROOT_CSS;`);
        replaceOnce(POPOVER_STYLESHEET_CREATION, `        const style = createMonacoStyleElement(shadowRoot);
        style.textContent = POPOVER_RESET_CSS;`);
      } else {
        // Change only the reviewed package's literal attribute emitters. User
        // source is never rewritten, interpolated into code, or evaluated.
        code = code.replaceAll('style="', 'data-monaco-style="');
        if (suffix === "editor/browser/view/viewLayer.js") {
          replaceOnce("this._domNode.innerHTML = newLinesHTML;", "this._domNode.replaceChildren(createMonacoMarkupFragment(newLinesHTML));");
          replaceOnce("lastChild.insertAdjacentHTML('afterend', newLinesHTML);", "lastChild.after(createMonacoMarkupFragment(newLinesHTML));");
          replaceOnce("hugeDomNode.innerHTML = invalidLinesHTML;", "hugeDomNode.appendChild(createMonacoMarkupFragment(invalidLinesHTML));");
        } else if (suffix === "editor/browser/view/domLineBreaksComputer.js") {
          replaceOnce("containerDomNode.innerHTML = trustedhtml;", "containerDomNode.replaceChildren(createMonacoMarkupFragment(trustedhtml));");
        } else if (suffix === "editor/browser/widget/diffEditor/components/diffEditorViewZones/renderLines.js" || suffix === "editor/standalone/browser/colorizer.js") {
          replaceOnce("domNode.innerHTML = trustedhtml;", "domNode.replaceChildren(createMonacoMarkupFragment(trustedhtml));");
        }
      }
      return {
        code: `import { createMonacoStyleElement, createMonacoMarkupFragment, observeMonacoStyle } from ${JSON.stringify(adapter)};\n${code}`,
        map: null,
      };
    },
  };
}
