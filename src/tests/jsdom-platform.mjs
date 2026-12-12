// jsdom has no layout engine. Deliver one initial visibility observation for
// each mounted target. Tests that simulate scrolling in and out of view install
// their own observer and drive the intersection changes explicitly.
if (globalThis.navigator?.userAgent.includes("jsdom")) {
  // jsdom hides [popover] in its UA stylesheet but has no showPopover().
  // Reflect the UI SDK's open state for the alert dialog in role queries.
  if (!HTMLElement.prototype.showPopover) {
    const style = document.createElement("style");
    style.textContent = '[data-slot="alert-dialog-content"][popover][data-open] { display: block; }';
    document.head.append(style);
  }

  if (typeof globalThis.IntersectionObserver === "undefined") {
    globalThis.IntersectionObserver = class {
      #callback;
      #observed = new Set();
      #pending = new Set();

      constructor(callback, options = {}) {
        this.#callback = callback;
        this.root = options.root ?? null;
        this.rootMargin = options.rootMargin ?? "0px";
        this.thresholds = [options.threshold ?? 0].flat().sort((left, right) => left - right);
      }

      observe(target) {
        if (this.#observed.has(target)) return;
        this.#observed.add(target);
        this.#pending.add(target);
        if (this.#pending.size === 1) queueMicrotask(() => {
          const entries = this.takeRecords();
          if (entries.length) this.#callback(entries, this);
        });
      }

      unobserve(target) {
        this.#observed.delete(target);
        this.#pending.delete(target);
      }

      disconnect() {
        this.#observed.clear();
        this.#pending.clear();
      }

      takeRecords() {
        const targets = [...this.#pending];
        this.#pending.clear();
        return targets.map((target) => {
          const rect = target.getBoundingClientRect();
          const isIntersecting = target.isConnected && !target.closest("[hidden]") &&
            (!this.root || this.root.contains(target));
          return {
            target, isIntersecting, time: performance.now(),
            boundingClientRect: rect,
            rootBounds: this.root?.getBoundingClientRect?.() ?? null,
            intersectionRatio: isIntersecting ? 1 : 0,
            intersectionRect: isIntersecting ? rect : new DOMRect(),
          };
        });
      }
    };
  }

  if (typeof Element.prototype.scrollTo === "undefined") {
    Object.defineProperty(Element.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value(x, y) {
        const options = x !== null && typeof x === "object" ? x : { left: x, top: y };
        const left = options.left ?? this.scrollLeft;
        const top = options.top ?? this.scrollTop;
        if (this.scrollLeft === left && this.scrollTop === top) return;
        this.scrollLeft = left;
        this.scrollTop = top;
        this.dispatchEvent(new Event("scroll"));
      },
    });
  }
}
