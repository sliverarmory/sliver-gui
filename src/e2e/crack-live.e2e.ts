import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { test } from "node:test";

import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
import { SliverClient, clientpb, parseConfig } from "sliver-script";

const ENABLED = process.env["SLIVER_GUI_CRACK_REAL_E2E"] === "1";
const CONFIG_PATH = process.env["SLIVER_GUI_E2E_CONFIG"]?.trim();
const MAX_CONFIG_BYTES = 4 * 1024 * 1024;
const READY_TIMEOUT_MS = 15 * 60_000;
const JOB_TIMEOUT_MS = Number(process.env["SLIVER_GUI_CRACK_JOB_TIMEOUT_MS"] ?? 5 * 60_000);

test("real Crack tab displays resources and jobs while recovering MD5 of asdf", {
  skip: ENABLED ? false : "Set SLIVER_GUI_CRACK_REAL_E2E=1 and SLIVER_GUI_E2E_CONFIG to a loopback operator profile",
  timeout: 23 * 60_000,
}, async () => {
  if (!CONFIG_PATH || !isAbsolute(CONFIG_PATH)) throw new Error("SLIVER_GUI_E2E_CONFIG must be an absolute operator config path");
  if (!Number.isSafeInteger(JOB_TIMEOUT_MS) || JOB_TIMEOUT_MS < 10_000 || JOB_TIMEOUT_MS > 30 * 60_000) {
    throw new Error("SLIVER_GUI_CRACK_JOB_TIMEOUT_MS must be 10000–1800000");
  }
  const configInfo = await lstat(CONFIG_PATH);
  if (!configInfo.isFile() || configInfo.isSymbolicLink() || configInfo.size < 1 || configInfo.size > MAX_CONFIG_BYTES) {
    throw new Error("SLIVER_GUI_E2E_CONFIG must name a bounded regular config file");
  }
  const configBytes = await readFile(CONFIG_PATH);
  const config = parseConfig(configBytes);
  configBytes.fill(0);
  if (config.lhost !== "127.0.0.1" && config.lhost !== "::1" && config.lhost !== "localhost") {
    throw new Error("Real Crack E2E accepts a loopback Sliver server only");
  }

  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const temporaryRoot = await mkdtemp(join(tmpdir(), "sliver-gui-crack-live-"));
  const isolatedClientRoot = join(temporaryRoot, "client-root");
  const savedConfigDirectory = join(isolatedClientRoot, "configs");
  const userDataDirectory = join(temporaryRoot, "user-data");
  const copiedConfigPath = join(savedConfigDirectory, "crack-real-operator.cfg");
  const wordlistPath = join(temporaryRoot, "wordlist.txt");
  const candidate = "asdf";
  const hash = createHash("md5").update(candidate).digest("hex");
  assert.equal(hash, "912ec803b2ce49e4a541068d495ab570");
  const marker = `gui-crack-e2e-${randomUUID()}`;
  const wordlistName = `e2e-${marker.slice(-12)}`;
  const client = new SliverClient(config);
  let connected = false;
  let baselineJobIds: Set<string> | undefined;
  let credentialId: string | undefined;
  let jobId: string | undefined;
  let fileId: string | undefined;
  let application: ElectronApplication | undefined;
  let primaryFailure: unknown;
  const cleanupFailures: unknown[] = [];

  try {
    await Promise.all([
      mkdir(savedConfigDirectory, { recursive: true, mode: 0o700 }),
      mkdir(userDataDirectory, { recursive: true, mode: 0o700 }),
    ]);
    const sourceBytes = await readFile(CONFIG_PATH);
    try { await writeFile(copiedConfigPath, sourceBytes, { mode: 0o600 }); }
    finally { sourceBytes.fill(0); }
    await writeFile(wordlistPath, `not-the-answer\n${candidate}\nanother-decoy\n`, { mode: 0o600 });

    await client.connect();
    connected = true;
    if (process.env["SLIVER_GUI_CRACK_WAIT_READY"] !== "0") await waitForReadyCrackstation(client);
    const existingCredentials = await client.credentialsAll();
    if (existingCredentials.some((item) => item.HashType === clientpb.HashType.MD5 && item.Hash.toLowerCase() === hash)) {
      throw new Error("MD5(asdf) already exists in the credential store; a live test could update an existing credential");
    }
    baselineJobIds = new Set((await client.rpc.crackJobs({})).Jobs.map((job) => job.ID));
    await client.credentialAdd(clientpb.Credential.create({
      Username: marker, Collection: marker, Hash: hash, HashType: clientpb.HashType.MD5,
    }));
    credentialId = (await client.credentialsAll()).find((item) => item.Username === marker && item.Collection === marker)?.ID;
    if (!credentialId) throw new Error("Disposable credential was not returned by Sliver");

    application = await electron.launch({
      args: ["--enable-sandbox", join(repositoryRoot, "dist/main/index.js"), `--user-data-dir=${userDataDirectory}`],
      bypassCSP: false,
      chromiumSandbox: true,
      cwd: repositoryRoot,
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
        SLIVER_CLIENT_ROOT_DIR: isolatedClientRoot,
      },
    } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });
    const page = await application.firstWindow();
    page.setDefaultTimeout(10_000);
    await connectSavedConfig(page);
    await page.locator('[aria-label="Credentials"]:visible').click();
    await page.getByRole("heading", { name: "Credentials", exact: true }).waitFor();

    await page.getByRole("tab", { name: "Crack", exact: true }).click();
    await page.getByRole("tab", { name: "Resources", exact: true }).click();
    const resources = page.getByRole("tabpanel", { name: "Resources", exact: true });
    await resources.getByText("Stations", { exact: true }).waitFor();
    await resources.getByText("Files", { exact: true }).waitFor();
    const station = (await client.rpc.crackstations({})).Crackstations[0];
    if (station) await resources.getByText(station.Name || station.HostUUID, { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Wordlist", exact: true }).click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(wordlistName);
    await application.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, wordlistPath);
    await page.getByRole("button", { name: "Add file", exact: true }).click();
    await resources.getByText(wordlistName, { exact: true }).waitFor({ timeout: 45_000 });
    fileId = (await client.rpc.crackFilesList({ Type: clientpb.CrackFileType.WORDLIST }))
      .Files.find((file) => file.Name === wordlistName)?.ID;
    if (!fileId) throw new Error("Disposable wordlist did not reach the Sliver server");

    await page.getByRole("tab", { name: "New run", exact: true }).click();
    const newRunPanel = page.getByRole("tabpanel", { name: "New run" });
    await newRunPanel.getByRole("searchbox", { name: "Search credentials" }).fill(marker);
    const row = page.getByRole("grid", { name: "Crack credential picker" }).getByRole("row").filter({ hasText: marker });
    await row.getByRole("checkbox").press("Space");
    await page.getByText("Selected credentials", { exact: true }).waitFor();
    await page.getByLabel("Wordlist", { exact: true }).click();
    await page.getByRole("option", { name: wordlistName, exact: true }).click();
    await page.getByRole("button", { name: "Review run", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review crack run" });
    await review.waitFor();
    await review.getByText(/1 eligible/i).waitFor();
    await review.getByRole("button", { name: "Start crack run" }).click();

    jobId = await waitForValue(async () => {
      const jobs = (await client.rpc.crackJobs({})).Jobs;
      for (const job of jobs) {
        if (baselineJobIds?.has(job.ID)) continue;
        const detail = await client.rpc.crackJobByID({ ID: job.ID });
        if (detail.Command?.CredentialIDs.includes(credentialId!)) return job.ID;
      }
      return undefined;
    }, 30_000);
    const jobsPanel = page.getByRole("tabpanel", { name: "Jobs", exact: true });
    await jobsPanel.getByText("Jobs", { exact: true }).first().waitFor();
    const details = jobsPanel.getByRole("button", { name: `Job details: ${jobId}` });
    await details.waitFor();
    await details.click();
    let finalJob: clientpb.CrackJob;
    try {
      finalJob = await waitForValue(async () => {
        const job = await client.rpc.crackJobByID({ ID: jobId! });
        return job.Status === clientpb.CrackJobStatus.IN_PROGRESS || job.Status === clientpb.CrackJobStatus.PAUSED
          ? undefined : job;
      }, JOB_TIMEOUT_MS);
    } catch (error) {
      const [job, stationList] = await Promise.all([
        client.rpc.crackJobByID({ ID: jobId }), client.rpc.crackstations({}),
      ]);
      const stationStates = stationList.Crackstations.map((station) => ({ state: station.Status?.State,
        benchmarkCount: Object.keys(station.Benchmarks).length }));
      throw new Error(`Disposable Crack GUI job did not finish within ${JOB_TIMEOUT_MS}ms; job status ${job.Status}, task states ${job.Tasks.map((task) => task.State).join(",")}, stations ${JSON.stringify(stationStates)}`, { cause: error });
    }
    if (finalJob.Status !== clientpb.CrackJobStatus.COMPLETED) {
      throw new Error(`Disposable crack job ended with status ${finalJob.Status}`);
    }
    const updated = await client.credentialById(credentialId);
    assert.ok(updated.IsCracked && updated.Plaintext === candidate, "The disposable credential was not recovered");
    await page.getByText("Recovered value redacted", { exact: true }).waitFor({ timeout: 20_000 });
    assert.equal((await page.locator("body").innerText()).includes(candidate), false);
    await page.getByRole("button", { name: "Reveal", exact: true }).click();
    await page.getByText(candidate, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Hide", exact: true }).click();
    await page.getByText(candidate, { exact: true }).waitFor({ state: "detached" });
    process.stdout.write("Real Crack GUI run recovered the disposable credential and kept the result redacted until reveal.\n");
  } catch (error) {
    primaryFailure = error;
  } finally {
    await application?.close().catch((error: unknown) => cleanupFailures.push(error));
    const disposableCredentialIds = new Set(credentialId ? [credentialId] : []);
    const disposableFileIds = new Set(fileId ? [fileId] : []);
    const disposableJobIds = new Set(jobId ? [jobId] : []);
    if (connected) {
      try {
        for (const credential of await client.credentialsAll()) {
          if (credential.Username === marker && credential.Collection === marker) disposableCredentialIds.add(credential.ID);
        }
        for (const file of (await client.rpc.crackFilesList({ Type: clientpb.CrackFileType.WORDLIST })).Files) {
          if (file.Name === wordlistName) disposableFileIds.add(file.ID);
        }
        if (baselineJobIds && disposableCredentialIds.size > 0) {
          for (const job of (await client.rpc.crackJobs({})).Jobs) {
            if (baselineJobIds.has(job.ID)) continue;
            const detail = await client.rpc.crackJobByID({ ID: job.ID });
            if (detail.Command?.CredentialIDs.some((id) => disposableCredentialIds.has(id))) disposableJobIds.add(job.ID);
          }
        }
      } catch (error) { cleanupFailures.push(error); }
    }
    for (const id of disposableJobIds) {
      try {
        const job = await client.rpc.crackJobByID({ ID: id });
        if (job.Status === clientpb.CrackJobStatus.IN_PROGRESS || job.Status === clientpb.CrackJobStatus.PAUSED) {
          await client.rpc.crackJobCancel({ ID: id });
          await waitForValue(async () => {
            const current = await client.rpc.crackJobByID({ ID: id });
            return current.Status === clientpb.CrackJobStatus.IN_PROGRESS ? undefined : true;
          }, 15_000);
        }
        await client.rpc.crackJobDelete({ ID: id });
      } catch (error) { cleanupFailures.push(error); }
    }
    for (const id of disposableFileIds) {
      try { await client.rpc.crackFileDelete({ ID: id, Type: clientpb.CrackFileType.WORDLIST }); }
      catch (error) { cleanupFailures.push(error); }
    }
    for (const id of disposableCredentialIds) {
      try { await client.credentialRemove(id); }
      catch (error) { cleanupFailures.push(error); }
    }
    if (connected) {
      try {
        const [jobs, credentials, files] = await Promise.all([
          client.rpc.crackJobs({}), client.credentialsAll(),
          client.rpc.crackFilesList({ Type: clientpb.CrackFileType.WORDLIST }),
        ]);
        assert.equal(jobs.Jobs.some((job) => disposableJobIds.has(job.ID)), false, "Disposable crack job remained after cleanup");
        assert.equal(credentials.some((credential) => credential.Username === marker && credential.Collection === marker), false,
          "Disposable credential remained after cleanup");
        assert.equal(files.Files.some((file) => file.Name === wordlistName), false, "Disposable wordlist remained after cleanup");
      } catch (error) { cleanupFailures.push(error); }
    }
    await client.disconnect().catch((error: unknown) => cleanupFailures.push(error));
    await rm(temporaryRoot, { recursive: true, force: true }).catch((error: unknown) => cleanupFailures.push(error));
  }
  if (primaryFailure && cleanupFailures.length) throw new AggregateError([primaryFailure, ...cleanupFailures], "Real Crack E2E failed and cleanup was incomplete");
  if (primaryFailure) throw primaryFailure;
  if (cleanupFailures.length) throw new AggregateError(cleanupFailures, "Real Crack E2E cleanup was incomplete");
});

async function waitForReadyCrackstation(client: SliverClient): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const stations = (await client.rpc.crackstations({})).Crackstations;
    if (stations.some((station) => station.Status?.State === clientpb.States.IDLE &&
      Object.keys(station.Benchmarks).length > 0)) return;
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error("No idle benchmarked Crackstation registered within 15 minutes");
}

async function connectSavedConfig(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog", { name: /saved configurations/iu });
  await dialog.waitFor();
  const option = dialog.getByRole("option", { name: /crack-real-operator/iu });
  await option.waitFor();
  const connectButton = dialog.getByRole("button", { name: /^connect$/iu });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await option.isEnabled()) {
      if ((await option.getAttribute("aria-selected")) !== "true") await option.click();
      if (await connectButton.isEnabled()) break;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  assert.equal(await connectButton.isEnabled(), true,
    `The isolated saved config is unavailable (option enabled=${await option.isEnabled()}, selected=${await option.getAttribute("aria-selected")})`);
  await connectButton.click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /^Current server:/iu }).waitFor({ timeout: 30_000 });
  const mismatch = page.getByRole("dialog", { name: "Server version mismatch" });
  if (await mismatch.isVisible()) await mismatch.getByRole("button", { name: "Continue" }).click();
}

async function waitForValue<T>(read: () => Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Expected Sliver state was not observed within ${timeoutMs}ms`);
}
