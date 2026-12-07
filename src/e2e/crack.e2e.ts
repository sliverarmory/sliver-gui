import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";

const RECOVERED_SECRET = "FAKE_CRACK_COMPLETED_SECRET_DO_NOT_RENDER_BY_DEFAULT";
const RESULT_SECRET = "FAKE_CRACK_RESULT_SECRET_DO_NOT_RENDER_BY_DEFAULT";
const MD5_CREDENTIAL_ID = "9f84127a-ed9d-4316-afb0-50cd604410f2";
const SCREENSHOT_PATH = "/tmp/sliver-gui-crack-e2e.png";
const CREDENTIALS_LAYOUT_SCREENSHOT_PATH = "/tmp/sliver-gui-credentials-layout-e2e.png";
const CREDENTIALS_SCROLLED_SCREENSHOT_PATH = "/tmp/sliver-gui-credentials-crack-scroll-e2e.png";
const JOBS_SCREENSHOT_PATH = "/tmp/sliver-gui-crack-jobs-e2e.png";
const RESOURCES_SCREENSHOT_PATH = "/tmp/sliver-gui-crack-resources-e2e.png";

test("Crack tab selects credentials, reviews and controls a run, protects results, and manages all file kinds", {
  timeout: 120_000,
}, async () => {
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const temporaryRoot = await mkdtemp(join(tmpdir(), "sliver-gui-crack-e2e-"));
  const savedConfigDirectory = join(temporaryRoot, "saved-configs");
  const managedConfigDirectory = join(temporaryRoot, "managed-configs");
  const userDataDirectory = join(temporaryRoot, "user-data");
  const consoleClientRootDirectory = join(temporaryRoot, "client-root");
  const configPath = join(temporaryRoot, "crack-e2e.cfg");
  const fileKinds = [
    { button: "Wordlist", name: "e2e-wordlist", path: join(temporaryRoot, "words.txt") },
    { button: "Rules", name: "e2e-rules", path: join(temporaryRoot, "rules.rule") },
    { button: "Markov statistics", name: "e2e-hcstat2", path: join(temporaryRoot, "sample.hcstat2") },
  ] as const;
  await Promise.all([
    ...[savedConfigDirectory, managedConfigDirectory, userDataDirectory, consoleClientRootDirectory]
      .map((directory) => mkdir(directory, { recursive: true })),
    writeFile(configPath, fakeOperatorConfig(), { mode: 0o600 }),
    ...fileKinds.map(({ path }) => writeFile(path, "alpha\nbeta\n", { mode: 0o600 })),
  ]);

  let application: ElectronApplication | undefined;
  try {
    application = await electron.launch({
      args: [
        "--enable-sandbox",
        join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
        `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${savedConfigDirectory}`,
        `--managed-config-directory=${managedConfigDirectory}`,
        `--user-data-directory=${userDataDirectory}`,
        `--console-client-root-directory=${consoleClientRootDirectory}`,
        "--crack-fixture",
      ],
      bypassCSP: false,
      chromiumSandbox: true,
      cwd: repositoryRoot,
    } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });
    const page = await application.firstWindow();
    page.setDefaultTimeout(8_000);
    await page.getByRole("dialog", { name: "Saved configurations" }).waitFor();
    await application.evaluate(({ dialog }, selected) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] });
    }, configPath);
    await page.getByRole("button", { name: /choose.*file|open file|connect (?:from |external )file/i }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page.locator('[aria-label="Credentials"]:visible').click();
    await page.getByRole("heading", { name: "Credentials", exact: true }).waitFor();
    await assertCredentialsTabLayout(page, "Inventory", "Credential inventory");
    const inactiveCrackPanel = page.locator(".credentials-page__panel[inert]");
    assert.equal(await inactiveCrackPanel.count(), 1, "Force-mounted Crack panel must be inert on Inventory");
    assert.equal(await inactiveCrackPanel.isVisible(), false, "Crack content must be hidden on Inventory");
    await page.screenshot({ animations: "disabled", path: CREDENTIALS_LAYOUT_SCREENSHOT_PATH });

    const inventoryRow = page.getByRole("grid", { name: "Sliver credentials" }).getByRole("row").filter({ hasText: "svc-backup" });
    assert.equal(await inventoryRow.getByRole("button", { name: "Add to run" }).count(), 0);
    assert.equal(await inventoryRow.getByRole("checkbox").count(), 0);
    await page.getByRole("tab", { name: "Crack", exact: true }).click();
    assert.equal(await page.getByRole("grid", { name: "Sliver credentials" }).count(), 0,
      "Inventory content must be hidden on Crack");
    await assertCredentialsTabLayout(page, "Crack", "Crack", true);
    await assertCrackPanelVisible(page, "New run", "Selected credentials");
    await page.getByRole("tab", { name: "New run", exact: true }).click();
    const newRunPanel = page.getByRole("tabpanel", { name: "New run" });
    await newRunPanel.getByRole("searchbox", { name: "Search credentials" }).fill("svc-backup");
    const credential = page.getByRole("grid", { name: "Crack credential picker" }).getByRole("row").filter({ hasText: "svc-backup" });
    await credential.getByRole("checkbox").press("Space");
    await page.getByText("Selected credentials", { exact: true }).waitFor();
    await page.getByText("svc-backup", { exact: true }).last().waitFor();
    await page.getByRole("heading", { name: "Crack credential picker" }).scrollIntoViewIfNeeded();
    await page.screenshot({ animations: "disabled", path: "/tmp/sliver-gui-crack-picker-e2e.png" });

    const hashTypeTrigger = newRunPanel.locator('[data-slot="autocomplete-trigger"]');
    await hashTypeTrigger.scrollIntoViewIfNeeded();
    await hashTypeTrigger.click();
    const hashTypeSearch = page.getByRole("searchbox", { name: "Search hash type or Hashcat ID" });
    await hashTypeSearch.fill("1400");
    await page.getByRole("option").filter({ hasText: /Mode 1400\b/u }).waitFor();
    await hashTypeSearch.fill("0");
    assert.match(await page.getByRole("option").first().innerText(), /Mode 0\b/u,
      "An exact Hashcat ID match must lead the filtered options");
    await page.getByRole("option").first().click();

    await page.getByLabel("Attack mode", { exact: true }).click();
    await page.getByRole("option", { name: "Mask / brute force" }).click();
    await page.getByRole("textbox", { name: "Mask", exact: true }).fill("?d?d?d?d");
    await page.screenshot({ animations: "disabled", path: SCREENSHOT_PATH });
    assert.equal((await page.locator("body").innerText()).includes(RESULT_SECRET), false);
    await page.getByRole("button", { name: "Review run", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review crack run" });
    await review.waitFor();
    await review.getByText("Eligible hashes", { exact: true }).waitFor();
    await review.getByText("1", { exact: true }).first().waitFor();
    await review.screenshot({ animations: "disabled", path: "/tmp/sliver-gui-crack-review-e2e.png" });
    await review.getByRole("button", { name: "Start crack run" }).click();
    await page.getByRole("tab", { name: "Jobs", exact: true }).waitFor();
    await assertCrackPanelVisible(page, "Jobs", "Live dashboard");
    await page.screenshot({ animations: "disabled", path: JOBS_SCREENSHOT_PATH });

    const jobId = await waitForValue(async () => {
      const ids = await application!.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.crackJobIds);
      return ids.at(-1);
    });
    const createdRun = await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.crackRuns.at(-1));
    assert.deepEqual(createdRun?.credentialIds, [MD5_CREDENTIAL_ID]);
    assert.equal(createdRun?.hashType, 0);
    assert.equal(createdRun?.attackMode, 3);
    assert.deepEqual(createdRun?.positionalArguments, ["?d?d?d?d"]);

    await page.getByRole("button", { name: `Job details: ${jobId}` }).click();
    const jobDetails = page.getByRole("tabpanel", { name: "Jobs", exact: true });
    await jobDetails.getByRole("heading", { name: "Job details" }).waitFor();
    await jobDetails.getByRole("button", { name: "Back to jobs" }).waitFor();
    await jobDetails.getByText("Job progress", { exact: true }).waitFor();
    assert.equal(await jobDetails.getByRole("button", { name: `Job details: ${jobId}` }).count(), 0,
      "The job list must be replaced by the dedicated details view");
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Pause", exact: true }).click();
    await waitForMethod(application, "crackJobPause");
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await waitForMethod(application, "crackJobResume");
    await application.evaluate((_electron, id) => globalThis.__SLIVER_GUI_E2E_CONTROL__.completeCrackJob(id), jobId);
    await jobDetails.getByText("completed", { exact: true }).waitFor({ timeout: 15_000 });
    try { await page.getByText("Recovered value redacted", { exact: true }).waitFor(); }
    catch (error) {
      await page.screenshot({ animations: "disabled", path: "/tmp/sliver-gui-crack-job-debug.png" });
      const detail = await page.evaluate(async (id) => {
        const sliver = (globalThis as unknown as { sliver: { getCrackJob(id: string): Promise<{ ok: boolean; error?: string; value?: { results: unknown[] } }> } }).sliver;
        const result = await sliver.getCrackJob(id);
        return { ok: result.ok, error: result.error, results: result.value?.results.length };
      }, jobId);
      throw new Error(`Completed fake job details ${JSON.stringify(detail)}; debug screenshot /tmp/sliver-gui-crack-job-debug.png`, { cause: error });
    }
    assert.equal((await page.locator("body").innerText()).includes(RECOVERED_SECRET), false);
    await page.getByRole("button", { name: "Reveal", exact: true }).click();
    await page.getByText(RECOVERED_SECRET, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Hide", exact: true }).click();
    await page.getByText(RECOVERED_SECRET, { exact: true }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
    await waitForMethod(application, "crackJobRemove");

    await page.getByRole("tab", { name: "Resources", exact: true }).click();
    await assertCrackPanelVisible(page, "Resources", "Stations");
    await page.screenshot({ animations: "disabled", path: RESOURCES_SCREENSHOT_PATH });
    await page.getByRole("tabpanel", { name: "Resources", exact: true })
      .getByText("e2e-crackstation", { exact: true }).first().waitFor();
    for (const file of fileKinds) {
      await page.getByRole("button", { name: file.button, exact: true }).click();
      await page.getByRole("textbox", { name: "Name", exact: true }).fill(file.name);
      await application.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, file.path);
      await page.getByRole("button", { name: "Add file", exact: true }).click();
      await page.getByText(file.name, { exact: true }).waitFor();
      await page.getByRole("button", { name: `Remove file: ${file.name}` }).click();
      const removeFileDialog = page.getByRole("alertdialog", { name: "Remove this crack file?" });
      await removeFileDialog.getByRole("button", { name: "Remove file", exact: true }).click();
      await removeFileDialog.waitFor({ state: "detached" });
      await page.getByRole("tabpanel", { name: "Resources" }).getByText(file.name, { exact: true }).waitFor({ state: "detached" });
    }
    const methods = await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.methods);
    for (const method of ["crack", "crackJobs", "crackJobById", "crackTop", "crackstationBenchmarks", "crackFileCreate", "crackFileChunkUpload", "crackFileComplete", "crackFileDelete"]) {
      assert.ok(methods.includes(method), `Crack journey did not reach ${method}`);
    }
  } finally {
    await application?.close().catch(() => undefined);
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

async function assertCrackPanelVisible(page: Page, tabName: "New run" | "Jobs" | "Resources", contentName: string): Promise<void> {
  const panel = page.getByRole("tabpanel", { name: tabName, exact: true });
  const marker = panel.getByText(contentName, { exact: true }).first();
  await marker.waitFor();
  const markerBounds = await marker.boundingBox();
  const tabBounds = await page.getByRole("tablist", { name: "Crack" }).boundingBox();
  const viewportHeight = await page.evaluate(() => (globalThis as unknown as { innerHeight: number }).innerHeight);
  assert.ok(tabBounds && markerBounds && markerBounds.y >= tabBounds.y + tabBounds.height && markerBounds.y < viewportHeight,
    `${tabName} content must appear beneath the Crack tabs within the window`);
  const inactivePanels = page.locator('.crack-workspace__panel[inert]');
  assert.equal(await inactivePanels.count(), 2, "Inactive Crack panels must stay mounted to preserve their state");
  for (const inactivePanel of await inactivePanels.all()) {
    assert.equal(await inactivePanel.isVisible(), false, "Inactive Crack panels must be visually hidden");
  }
}

async function assertCredentialsTabLayout(
  page: Page,
  tabName: "Inventory" | "Crack",
  contentName: string,
  checkScrolling = false,
): Promise<void> {
  const tabList = page.getByRole("tablist", { name: "Credential views" });
  const panel = page.getByRole("tabpanel", { name: tabName, exact: true });
  const content = panel.getByRole("region", { name: contentName, exact: true });
  const heading = content.getByRole("heading", { name: "Credentials", exact: true });
  assert.equal(await content.getAttribute("data-slot"), "scroll-shadow", `${tabName} content must use ScrollShadow`);
  assert.equal(await content.getAttribute("data-orientation"), "vertical");
  const tabBounds = await tabList.boundingBox();
  const headingBounds = await heading.boundingBox();
  assert.ok(tabBounds && headingBounds && headingBounds.y >= tabBounds.y + tabBounds.height,
    `${tabName} heading must appear below the Inventory/Crack tabs`);
  if (!checkScrolling) return;

  const originalScrollTop = await content.evaluate((element) => element.scrollTop);
  try {
    const top = await content.evaluate((element) => ({
      overflow: element.scrollHeight > element.clientHeight,
      mask: element.ownerDocument.defaultView!.getComputedStyle(element).maskImage,
    }));
    assert.equal(top.overflow, true, `${tabName} content must overflow the Electron window`);
    assert.match(top.mask, /linear-gradient/u, `${tabName} content must fade at the bottom`);
    const scrollTop = await content.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event("scroll"));
      return element.scrollTop;
    });
    assert.ok(scrollTop > 0, `${tabName} content must scroll`);
    await panel.locator('.credentials-page__viewport[data-top-scroll="true"]').waitFor();
    const scrolledTabBounds = await tabList.boundingBox();
    const scrolledHeadingBounds = await heading.boundingBox();
    assert.ok(scrolledTabBounds && Math.abs(scrolledTabBounds.y - tabBounds.y) <= 1,
      "Inventory/Crack tabs must remain visible while content scrolls");
    assert.ok(scrolledHeadingBounds && scrolledHeadingBounds.y < headingBounds.y,
      "Credentials heading must scroll with the content");
    const scrolledMask = await content.evaluate((element) => element.ownerDocument.defaultView!.getComputedStyle(element).maskImage);
    assert.match(scrolledMask, /linear-gradient/u, `${tabName} content must fade below the tabs after scrolling`);
    assert.notEqual(scrolledMask, top.mask, `${tabName} shadow must follow the scroll position`);
    assert.equal(await page.locator(".app-content").evaluate((element) => element.scrollTop), 0,
      "Credentials content must scroll independently of the app shell");
    await page.screenshot({ animations: "disabled", path: CREDENTIALS_SCROLLED_SCREENSHOT_PATH });
  } finally {
    await content.evaluate((element, scrollTop) => {
      element.scrollTop = scrollTop;
      element.dispatchEvent(new Event("scroll"));
    }, originalScrollTop);
  }
}

async function waitForValue<T>(read: () => Promise<T | undefined>, timeoutMs = 8_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Expected fake Crack state was not observed");
}

async function waitForMethod(application: ElectronApplication, method: string): Promise<void> {
  try { await waitForValue(async () => {
    const methods = await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.methods);
    return methods.includes(method) ? true : undefined;
  }); } catch {
    const methods = await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.methods);
    throw new Error(`Fake backend did not receive ${method}; observed ${methods.slice(-12).join(", ")}`);
  }
}

function fakeOperatorConfig(): string {
  return JSON.stringify({
    operator: "crack-e2e-operator",
    lhost: "127.0.0.1",
    lport: 31337,
    ca_certificate: "FAKE_CRACK_CA_DO_NOT_RENDER",
    certificate: "FAKE_CRACK_CERT_DO_NOT_RENDER",
    private_key: "FAKE_CRACK_PRIVATE_KEY_DO_NOT_RENDER",
    token: "FAKE_TOKEN_M0_DO_NOT_RENDER",
  });
}
