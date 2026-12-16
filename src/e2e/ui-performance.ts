import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir, cpus, totalmem } from "node:os";
import { basename, join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright-core";
import { startFrameMeasurement, stopFrameMeasurement } from "./frame-performance.js";
import { cleanupOwnedApplication } from "./packaged-application-update-support.js";
import type { SliverDesktopAPI } from "../shared/contracts.js";

// An opt-in local benchmark, deliberately separate from timing-insensitive CI.
// Uses the production renderer/main with an in-process synthetic server only.
const repositoryRoot = resolve(import.meta.dirname, "../../..");
const option = (name: string, fallback: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? fallback;
const styles = option("styles", "eva,classic").split(",");
const durationMs = Number(option("duration-ms", "3000"));
const targetCount = Number(option("targets", "25"));
const output = resolve(option("output", "artifacts/ui-performance/latest.json"));
const filter = option("filter", "");
const last = option("last", "");
const from = option("from", "");
class BenchmarkComplete extends Error {}
const trace = option("trace", "false") === "true";
const cpuProfile = option("cpu-profile", "false") === "true";
const invalidation = option("invalidation", "false") === "true";
const experiment = option("experiment", "");
if (!styles.every((style) => style === "eva" || style === "classic") || !Number.isFinite(durationMs) || durationMs < 1000) {
  throw new Error("Use --styles=eva,classic and --duration-ms of at least 1000.");
}
const results: Array<Record<string, unknown>> = [];
const rendererErrors: string[] = [];
const metadata: Record<string, unknown> = {
  timestamp: new Date().toISOString(),
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim(),
  dirty: execFileSync("git", ["status", "--short"], { cwd: repositoryRoot, encoding: "utf8" }).trim(),
  cpu: cpus()[0]?.model, memoryGiB: totalmem() / 1024 ** 3,
  durationMs, targetCount, styles, filter, from, last, trace, cpuProfile, invalidation, experiment,
  renderer: await Promise.all((await readdir(join(repositoryRoot, "dist/renderer/assets")))
    .filter((name) => /^index-.*\.(js|css)$/u.test(name)).map(async (name) => ({
      name, sha256: createHash("sha256").update(await readFile(join(repositoryRoot, "dist/renderer/assets", name))).digest("hex"),
    }))),
};
await mkdir(resolve(output, ".."), { recursive: true });
const save = () => writeFile(output, JSON.stringify({ metadata, results, rendererErrors }, null, 2));

interface ScrollTarget {
  readonly x: number;
  readonly y: number;
  readonly range: number;
  readonly initial: number;
}

for (const style of styles) {
  let started = !from;
  let sampleCount = 0;
  const root = await mkdtemp(join(tmpdir(), "sliver-gui-performance-"));
  let application: ElectronApplication | undefined;
  try {
    await Promise.all(["saved", "managed", "client", "user-data"].map((name) => mkdir(join(root, name))));
    await writeFile(join(root, "client", "armories.json"), "[]", { mode: 0o600 });
    await writeFile(join(root, "saved", "performance.cfg"), JSON.stringify({
      operator: "performance-fixture", lhost: "127.0.0.1", lport: 31337,
      ca_certificate: "FAKE_CA_M0_DO_NOT_RENDER", certificate: "FAKE_CERT_M0_DO_NOT_RENDER",
      private_key: "FAKE_PRIVATE_KEY_M0_DO_NOT_RENDER", token: "FAKE_TOKEN_M0_DO_NOT_RENDER",
    }), { mode: 0o600 });
    application = await electron.launch({
      args: ["--enable-sandbox", ...(process.platform === "darwin" ? ["--password-store=basic", "--use-mock-keychain"] : []),
        join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"), `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${join(root, "saved")}`, `--managed-config-directory=${join(root, "managed")}`,
        `--console-client-root-directory=${join(root, "client")}`, `--user-data-directory=${join(root, "user-data")}`,
        `--performance-target-count=${targetCount}`, "--files-layout-fixture", "--preferred-system-languages=en"],
      cwd: repositoryRoot, env: { ...process.env, SLIVER_GUI_E2E_INTERFACE_STYLE: style },
      bypassCSP: false, timeout: 30_000,
    });
    const app = application;
    const page = await app.firstWindow();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (error) => rendererErrors.push(`${style}: ${error.message}`));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const window = await app.browserWindow(page);
    await window.evaluate((native) => { native.setSize(1440, 950); native.show(); native.focus(); });
    await page.bringToFront();
    metadata[`${style}Environment`] = await app.evaluate(async ({ app, screen }) => ({
      versions: process.versions, gpu: app.getGPUFeatureStatus(), gpuInfo: await app.getGPUInfo("basic"),
      displays: screen.getAllDisplays().map(({ size, scaleFactor, displayFrequency }) => ({ size, scaleFactor, displayFrequency })),
    }));
    const settle = (target = page) => target.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    async function sample(name: string, action?: () => Promise<unknown>, target = page, prepare?: () => Promise<void>) {
      if (!started) started = name === from;
      if (!started || (filter && !name.includes(filter))) {
        // Navigation and panel actions establish later fixtures. Pure gestures
        // that return to their starting state need not run for a filtered tour.
        const gesture = name.endsWith("-scroll") || name.endsWith("-idle")
          || ["saved-config-hover", "sidebar-collapse-expand", "overview-pan-zoom"].includes(name);
        if (action && !gesture) {
          await prepare?.();
          await action();
        }
        return;
      }
      const native = await app.browserWindow(target);
      await native.evaluate((owned) => { owned.show(); owned.focus(); });
      await target.bringToFront();
      await settle(target);
      if (prepare) {
        await prepare();
        await settle(target);
      }
      const tracePath = resolve(output, "..", `${basename(output, ".json")}-${style}-${name.replaceAll(/[^a-z0-9-]/giu, "-")}.trace.json`);
      const devtools = cpuProfile || trace ? await target.context().newCDPSession(target) : undefined;
      if (cpuProfile && devtools) { await devtools.send("Profiler.enable"); await devtools.send("Profiler.start"); }
      const traceComplete = trace && devtools ? new Promise<string>((accept, reject) => {
        devtools.once("Tracing.tracingComplete", (event) => event.stream ? accept(event.stream) : reject(new Error("Tracing returned no stream")));
      }) : undefined;
      if (trace && devtools) await devtools.send("Tracing.start", {
        categories: `devtools.timeline,viz,cc,gpu,toplevel,benchmark${invalidation ? ",disabled-by-default-devtools.timeline.invalidationTracking" : ""}`,
        transferMode: "ReturnAsStream", streamFormat: "json",
      });
      await startFrameMeasurement(target);
      const start = Date.now();
      let failure: string | undefined;
      let actionResult: unknown;
      try {
        actionResult = await action?.();
        await new Promise((accept) => setTimeout(accept, Math.max(0, durationMs - (Date.now() - start))));
      } catch (error) { failure = String(error); }
      await settle(target);
      const frames = await stopFrameMeasurement(target);
      if (!frames.visibleThroughout || !frames.focusedThroughout) failure ??= "Measurement lost window visibility or focus; repeat it in the foreground";
      if (cpuProfile && devtools) {
        const profile = await devtools.send("Profiler.stop");
        await writeFile(tracePath.replace(".trace.json", ".cpuprofile"), JSON.stringify(profile.profile));
      }
      if (traceComplete && devtools) {
        await devtools.send("Tracing.end");
        const handle = await traceComplete;
        let contents = "";
        while (true) {
          const chunk = await devtools.send("IO.read", { handle });
          contents += chunk.base64Encoded ? Buffer.from(chunk.data, "base64").toString("utf8") : chunk.data;
          if (chunk.eof) break;
        }
        await devtools.send("IO.close", { handle });
        await writeFile(tracePath, contents);
      }
      await devtools?.detach();
      const result = { style, name, ...frames, ...(actionResult ? { actionResult } : {}), ...(failure ? { failure } : {}), ...(trace ? { tracePath } : {}) };
      results.push(result);
      sampleCount += 1;
      console.log(JSON.stringify(result, (key, value) => key.endsWith("Ms") && Array.isArray(value) ? undefined : value));
      await save();
      if (failure) throw new Error(`${name}: ${failure}`);
      if (name === last) throw new BenchmarkComplete();
    }
    async function navigate(label: string) {
      if (label === "Settings") {
        await page.locator(".app-sidebar .connection-summary--trigger:visible").click();
        await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
      } else await page.locator(`[aria-label="${label}"]:visible`).first().click();
      const heading = label === "Generate" ? "Generate implant" : label === "Builds & profiles" ? "Builds and profiles" : label;
      await page.getByRole("heading", { name: heading, exact: true }).first().waitFor();
      await settle();
    }
    async function findScrollTarget(target = page): Promise<ScrollTarget | null> {
      // Discovering scrollable elements forces style/layout reads. Keep this
      // harness work outside the trace and frame measurement interval.
      return await target.evaluate(`(() => {
        document.querySelectorAll('[data-performance-scroll]').forEach(node => node.removeAttribute('data-performance-scroll'));
        const isScroller = node => {
          const style = getComputedStyle(node);
          return node.clientHeight > 60 && node.scrollHeight > node.clientHeight + 10 && /auto|scroll/.test(style.overflowY);
        };
        const candidates = Array.from(document.querySelectorAll('*')).filter(isScroller).map(node => {
          const box = node.getBoundingClientRect();
          const left = Math.max(0, box.left), right = Math.min(innerWidth, box.right);
          const top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom);
          return { node, left, top, width: right-left, height: bottom-top };
        }).filter(box => box.width > 30 && box.height > 30)
          .sort((a,b) => b.width*b.height - a.width*a.height);
        for (const box of candidates) {
          for (const horizontal of [.7, .5, .3]) {
            const x = box.left + box.width*horizontal, y = box.top + box.height*.5;
            const hit = document.elementFromPoint(x, y);
            if (!hit || !box.node.contains(hit)) continue;
            // Wheel input is consumed by the nearest overflowing ancestor, which
            // can be a nested table viewport rather than the larger candidate.
            let node = hit;
            while (node && !isScroller(node)) node = node.parentElement;
            if (!node) continue;
            node.scrollTop = 0;
            node.setAttribute('data-performance-scroll', 'true');
            return { x, y, range: node.scrollHeight-node.clientHeight, initial: node.scrollTop };
          }
        }
        return null;
      })()`) as ScrollTarget | null;
    }
    async function scroll(scroller: ScrollTarget | null, target = page) {
      // Wheel input exercises browser scrolling without adding a JS animation.
      if (!scroller) return { scrollable: false };
      await target.mouse.move(scroller.x, scroller.y);
      let moved = false;
      try {
        for (let index = 0; index < 18; index += 1) {
          await target.mouse.wheel(0, index < 9 ? 130 : -130);
          await new Promise((accept) => setTimeout(accept, 80));
          if (index === 8 || index === 17) {
            moved ||= await target.evaluate(`Math.abs((document.querySelector('[data-performance-scroll]')?.scrollTop ?? ${scroller.initial}) - ${scroller.initial}) > 1`);
          }
        }
        if (!moved) throw new Error(`Wheel input did not move the visible scroll target (range ${scroller.range}px)`);
        return { scrollable: true, range: scroller.range, moved };
      } finally {
        await target.evaluate("document.querySelector('[data-performance-scroll]')?.removeAttribute('data-performance-scroll')");
      }
    }
    async function sampleScroll(name: string, target = page) {
      let scroller: ScrollTarget | null = null;
      await sample(name, () => scroll(scroller, target), target, async () => {
        scroller = await findScrollTarget(target);
      });
    }
    async function measureTabs(prefix: string, target = page) {
      const list = target.getByRole("tablist").first();
      if (!await list.count()) return;
      const tabs = await list.getByRole("tab").all();
      for (const tab of tabs) {
        if (await tab.getAttribute("aria-selected") === "true" || await tab.isDisabled()) continue;
        const name = (await tab.innerText()).trim();
        await sample(`${prefix}-tab-${name}`, () => tab.click(), target);
        await sampleScroll(`${prefix}-tab-${name}-scroll`, target);
      }
    }
    await page.getByRole("dialog", { name: "Saved configurations" }).waitFor();
    await page.evaluate("document.fonts.ready");
    if (Boolean(await page.locator("body.eu-shell").count()) !== (style === "eva")) {
      throw new Error(`The requested ${style} interface style was not applied`);
    }
    if (experiment) {
      metadata[`${style}Experiment`] = await page.evaluate(`(() => {
        const removed = [];
        const walk = parent => {
          for (let i=parent.cssRules.length-1;i>=0;i--) {
            const rule = parent.cssRules[i];
            const matches = ${JSON.stringify(experiment)} === 'broad-has'
              ? rule.selectorText?.includes('td:has(') || (rule.selectorText?.includes('.card__header:has') && rule.selectorText?.includes(':first-child'))
              : ${JSON.stringify(experiment)} === 'slot-has'
                ? rule.selectorText?.includes(':has(') && rule.selectorText?.includes('[data-slot=')
              : rule.selectorText?.includes(${JSON.stringify(experiment)});
            if (matches) {
              removed.push(rule.selectorText); parent.deleteRule(i);
            } else if (rule.cssRules) walk(rule);
          }
        };
        for (const sheet of document.styleSheets) walk(sheet);
        return removed;
      })()`);
    }
    await sample("saved-config-hover", async () => {
      for (let index = 0; index < 10; index += 1) {
        await page.getByRole("option").first().hover();
        await page.mouse.move(30, 30);
      }
    });
    await page.getByRole("dialog", { name: "Saved configurations" }).getByRole("button", { name: "Connect", exact: true }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page.waitForFunction(async () => {
      const state = await (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.getSnapshot();
      return state.domains.sessions.status === "ready" && state.domains.beacons.status === "ready"
        && state.domains.jobs.status === "ready" && state.domains.operators.status === "ready";
    });
    await page.locator('[data-testid="topology-graph"][aria-busy="false"]').waitFor();
    await sample("overview-idle");
    await sample("overview-pan-zoom", async () => {
      await page.getByRole("button", { name: "Zoom in", exact: true }).click({ clickCount: 3 });
      const graph = await page.getByTestId("topology-graph").boundingBox();
      if (!graph) throw new Error("Missing topology graph");
      await page.mouse.move(graph.x + graph.width - 40, graph.y + graph.height - 40);
      await page.mouse.down();
      await page.mouse.move(graph.x + graph.width - 260, graph.y + graph.height - 160, { steps: 40 });
      await page.mouse.up();
      await page.getByRole("button", { name: "Fit view", exact: true }).click();
    });
    await sample("sidebar-collapse-expand", async () => {
      for (let index = 0; index < 3; index += 1) {
        await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
        await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
      }
    });
    for (const label of ["Settings", "Generate", "Builds & profiles", "Jobs & listeners", "Sessions", "Beacons", "Loot", "Credentials"]) {
      await sample(`navigate-${label}`, () => navigate(label));
      await sampleScroll(`${label}-scroll`);
      if (label === "Beacons" || label === "Settings") await sample(`${label}-idle`);
      if (["Settings", "Builds & profiles", "Jobs & listeners", "Credentials"].includes(label)) await measureTabs(label);
    }
    await sample("command-palette", async () => {
      for (let index = 0; index < 3; index += 1) {
        await page.locator('.app-header button[aria-label="Open command palette"]').click();
        await page.getByRole("dialog", { name: "Command palette", exact: true }).waitFor();
        const search = page.getByRole("searchbox", { name: "Search commands", exact: true });
        await search.focus();
        await page.keyboard.type("settings", { delay: 40 });
        // SearchField consumes Escape to clear a nonempty query first.
        await search.fill("");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog", { name: "Command palette", exact: true }).waitFor({ state: "hidden" });
      }
    });
    await navigate("Sessions");
    await sample("session-open", async () => {
      await page.getByRole("button", { name: "Interact with m1-session", exact: true }).click();
      await page.getByRole("heading", { name: "m1-session", exact: true }).waitFor();
    });
    for (const tab of ["Overview", "Files", "Processes", "Network", "Environment", "Registry", "Execution", "Activity", "Shell"]) {
      const item = page.getByRole("tab", { name: tab, exact: true });
      if (await item.count()) {
        await sample(`session-${tab}`, () => item.click());
        await sampleScroll(`session-${tab}-scroll`);
      } else results.push({ style, name: `session-${tab}`, skipped: "Tab is not part of this workspace" });
    }
    const newShell = page.getByRole("button", { name: "New shell", exact: true }).first();
    if (await newShell.count()) {
      await sample("session-terminal", async () => {
        await newShell.click();
        const terminal = page.getByRole("textbox", { name: "Interactive shell for m1-session", exact: true });
        await terminal.locator("canvas").waitFor();
        await terminal.click();
        await page.keyboard.type("echo performance-fixture", { delay: 25 });
        await page.keyboard.press("Enter");
      });
    }
    await navigate("Beacons");
    await sample("beacon-open", async () => {
      await page.getByRole("button", { name: "Interact with m1-beacon", exact: true }).click();
      await page.getByRole("heading", { name: "m1-beacon", exact: true }).waitFor();
    });
    await sample("beacon-workspace-idle");
    const ownerId = await window.evaluate((owned) => owned.id);
    for (const [id, name] of [["text-editor.new", "editor"], ["network.port-forward", "network"], ["rdp.open", "rdp"], ["armory.manage", "armory"], ["cloud.deployment", "deployment"]]) {
      const [auxiliary] = await Promise.all([
        app.waitForEvent("window", { timeout: 15_000 }),
        app.evaluate(({ BrowserWindow, Menu }, input) => {
          const item = Menu.getApplicationMenu()?.getMenuItemById(input.menuId!);
          const owner = BrowserWindow.fromId(input.ownerId);
          if (!item) throw new Error(`Missing menu action ${input.menuId}`);
          if (!owner) throw new Error("Benchmark owner window closed");
          Reflect.apply(item.click, item, [item, owner, {}]);
        }, { menuId: id, ownerId }),
      ]);
      auxiliary.setDefaultTimeout(10_000);
      auxiliary.on("pageerror", (error) => rendererErrors.push(`${style}/${name}: ${error.message}`));
      await auxiliary.waitForLoadState("domcontentloaded");
      await sampleScroll(`${name}-window`, auxiliary);
      await measureTabs(name!, auxiliary);
      if (name === "editor") {
        const editor = auxiliary.getByRole("textbox", { name: "Document text", exact: true });
        await editor.waitFor({ state: "attached" });
        await sample("editor-typing", async () => { await editor.focus(); await auxiliary.keyboard.type("const performanceCheck = 60;\n".repeat(8), { delay: 6 }); }, auxiliary);
      }
      // Closing an owned test window directly avoids unsaved-draft prompts.
      const native = await app.browserWindow(auxiliary);
      await native.evaluate((owned) => owned.destroy());
      await page.bringToFront();
    }
  } catch (error) {
    if (!(error instanceof BenchmarkComplete)) {
      results.push({ style, failure: String(error) });
      console.error(style, error);
    }
  } finally {
    if (sampleCount === 0) {
      const failure = "No performance samples were measured; check --from and --filter and any setup failures";
      results.push({ style, failure });
      console.error(`${style}: ${failure}`);
    }
    const cleanupFailures: unknown[] = [];
    if (application) await cleanupOwnedApplication(application, "UI performance", 5_000)
      .catch((error) => cleanupFailures.push(error));
    await rm(root, { recursive: true, force: true }).catch((error) => cleanupFailures.push(error));
    if (cleanupFailures.length) {
      results.push({ style, failure: `Performance cleanup failed: ${cleanupFailures.map(String).join("; ")}` });
    }
    await save();
    if (cleanupFailures.length) throw new AggregateError(cleanupFailures, "Performance benchmark cleanup failed");
  }
}
console.log(`Saved frame measurements to ${output}`);
if (results.some((result) => result["failure"]) || rendererErrors.length) process.exitCode = 1;
