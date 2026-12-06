import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { SliverDesktopAPI } from "../../../shared/contracts";
import type { CrackBenchmarkSummary, CrackStationSummary } from "../../../shared/crack-contracts";
import type { CredentialHashTypeOption, CredentialSummary } from "../../../shared/operator-data-contracts";
import { CrackWorkspace } from "./CrackWorkspace";

const ID = "8f45c4cd-8309-46de-88b8-1f08b92e9541";
const JOB_ID = "beb9e40b-dddc-489a-9c53-88db7325ca59";
const credential: CredentialSummary = {
  id: ID,
  username: "alice",
  collection: "assessment",
  originHostId: "",
  hashType: 0,
  hashTypeName: "MD5",
  hasHash: true,
  hasPlaintext: false,
  isCracked: false,
};

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class ResizeObserver { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] });
});

afterAll(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "sliver");
});

function installApi(overrides: Partial<SliverDesktopAPI> = {}): void {
  const api: Partial<SliverDesktopAPI> = {
    listCredentials: vi.fn().mockResolvedValue({ ok: true, value: { items: [], page: { limit: 100, total: 0, truncated: false }, collections: [], hashTypes: [] } }),
    listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [], currentDiskUsage: "0", maxDiskUsage: "1024" } }),
    listCrackBenchmarks: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    listCrackJobs: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    getCrackTop: vi.fn().mockResolvedValue({ ok: true, value: { observedAt: "", jobs: [], stations: [] } }),
    onCrackFileUploadProgress: vi.fn(() => vi.fn()),
    onCrackDataChanged: vi.fn(() => vi.fn()),
    ...overrides,
  };
  Object.defineProperty(window, "sliver", { configurable: true, value: api as SliverDesktopAPI });
}

function workspace(selected: readonly CredentialSummary[] = [credential], isActive = true, isConnected = true, hashTypes: readonly CredentialHashTypeOption[] = [{ value: 0, name: "MD5", label: "MD5" }]): React.JSX.Element {
  return <CrackWorkspace
    backendIdentity="server:epoch:1"
    collections={["assessment"]}
    hashTypes={hashTypes}
    isActive={isActive}
    isConnected={isConnected}
    selectedCredentials={selected}
    onClearSelection={vi.fn()}
    onSetCredentials={vi.fn()}
    onInventoryChanged={vi.fn()}
    onRemoveCredential={vi.fn()}
  />;
}

describe("CrackWorkspace", () => {
  it("warns on entering Crack with no connected stations and clears the warning when one connects", async () => {
    let stations: CrackStationSummary[] = [];
    const listeners: Array<Parameters<SliverDesktopAPI["onCrackDataChanged"]>[0]> = [];
    const listCrackStations = vi.fn(async () => ({ ok: true as const, value: stations }));
    installApi({
      listCrackStations,
      onCrackDataChanged: vi.fn((listener: Parameters<SliverDesktopAPI["onCrackDataChanged"]>[0]) => {
        listeners.push(listener);
        return () => { listeners.splice(listeners.indexOf(listener), 1); };
      }),
    });
    const { rerender } = render(workspace([], false));
    expect(listCrackStations).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(workspace([]));
    expect(await screen.findByRole("alert")).toHaveTextContent("No crackstations are connected to this server.");
    await userEvent.setup().click(screen.getByRole("tab", { name: "Jobs" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    stations = [{
      id: ID,
      name: "station",
      hostUuid: ID,
      operatorName: "operator",
      os: "linux",
      arch: "amd64",
      hashcatVersion: "6.2.6",
      state: "idle",
      currentCrackJobId: "",
      isSyncing: false,
      benchmarks: {},
      devices: [],
    }];
    act(() => { listeners.forEach((listener) => listener("stations")); });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());

    rerender(workspace([], false));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not mistake a station lookup failure for an empty station list", async () => {
    const listCrackStations = vi.fn().mockResolvedValue({ ok: false, error: "Station list unavailable" });
    installApi({ listCrackStations });
    render(workspace([]));
    await waitFor(() => expect(listCrackStations).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("loads Jobs and Resources when selected and preserves the New run draft", async () => {
    const user = userEvent.setup();
    const job = { id: JOB_ID, status: "completed" as const, createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "", error: "" };
    const file = { id: ID, kind: "wordlist" as const, name: "sample-wordlist.txt", sizeBytes: "12", sha256: "a".repeat(64), createdAt: "", lastModified: "" };
    const listCrackJobs = vi.fn().mockResolvedValue({ ok: true, value: [job] });
    const listCrackFiles = vi.fn().mockResolvedValue({ ok: true, value: { items: [file], currentDiskUsage: "12", maxDiskUsage: "1024" } });
    installApi({ listCrackJobs, listCrackFiles });
    render(workspace([]));

    const hashInput = screen.getByRole("textbox", { name: "Hash input" });
    await user.type(hashInput, "912ec803b2ce49e4a541068d495ab570");
    await user.click(screen.getByRole("tab", { name: "Jobs" }));
    const jobsPanel = screen.getByRole("tabpanel", { name: "Jobs" });
    expect(await within(jobsPanel).findByRole("button", { name: `Job details: ${JOB_ID}` })).toBeInTheDocument();
    expect(listCrackJobs).toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: "Resources" }));
    const resourcesPanel = screen.getByRole("tabpanel", { name: "Resources" });
    expect(await within(resourcesPanel).findByText("sample-wordlist.txt")).toBeInTheDocument();
    expect(listCrackFiles).toHaveBeenCalledWith("wordlist");

    await user.click(screen.getByRole("tab", { name: "New run" }));
    expect(screen.getByRole("textbox", { name: "Hash input" })).toHaveValue("912ec803b2ce49e4a541068d495ab570");
  });

  it("shows each crackstation's operating-system icon beside its name", async () => {
    const user = userEvent.setup();
    const stations: CrackStationSummary[] = ["darwin", "macos", "windows", "linux", "freebsd"].map((os, index) => ({
      id: "station-" + index,
      name: "station-" + os,
      hostUuid: "host-" + index,
      operatorName: "operator",
      os,
      arch: "arm64",
      hashcatVersion: "7.1.2",
      state: "idle",
      currentCrackJobId: "",
      isSyncing: false,
      benchmarks: {},
      devices: [],
    }));
    installApi({ listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: stations }) });
    render(workspace([]));

    await user.click(screen.getByRole("tab", { name: "Resources" }));
    const panel = screen.getByRole("tabpanel", { name: "Resources" });
    for (const [os, iconName] of [["darwin", "apple"], ["macos", "apple"], ["windows", "windows"], ["linux", "linux"], ["freebsd", "computer"]] as const) {
      const name = await within(panel).findByText("station-" + os);
      const heading = name.closest("div");
      expect(heading).not.toBeNull();
      const icon = heading?.querySelector('svg[data-icon="' + iconName + '"]');
      expect(icon).toBeInTheDocument();
      expect(icon).toHaveAttribute("aria-hidden", "true");
      if (os === "freebsd") {
        expect(heading?.querySelector('svg[data-icon="apple"], svg[data-icon="windows"], svg[data-icon="linux"]')).toBeNull();
      }
    }
  });

  it("shows readable hash modes and scaled rates in both benchmark views", async () => {
    const user = userEvent.setup();
    const modes = [
      { id: 0, name: "MD5", label: "MD5", speed: "27660300000", rate: "27.66 GH/s" },
      { id: 100, name: "SHA1", label: "SHA-1", speed: "11648000000", rate: "11.65 GH/s" },
      { id: 1000, name: "NTLM", label: "NTLM", speed: "38323300000", rate: "38.32 GH/s" },
      { id: 1400, name: "SHA2_256", label: "SHA-256", speed: "3932500000", rate: "3.93 GH/s" },
      { id: 3200, name: "BCRYPT_UNIX", label: "bcrypt", speed: "7920", rate: "7.92 kH/s" },
      { id: 22000, name: "WPA_PBKDF2_PMKID_EAPOL", label: "WPA-PBKDF2", speed: "213900", rate: "213.9 kH/s" },
    ] as const;
    const rates = Object.fromEntries(modes.map(({ id, speed }) => [String(id), speed]));
    const station: CrackStationSummary = {
      id: "benchmark-station",
      name: "benchmark-station",
      hostUuid: "benchmark-host",
      operatorName: "operator",
      os: "darwin",
      arch: "arm64",
      hashcatVersion: "7.1.2",
      state: "idle",
      currentCrackJobId: "",
      isSyncing: false,
      benchmarks: rates,
      devices: [],
    };
    const benchmark: CrackBenchmarkSummary = {
      name: station.name,
      hostUuid: station.hostUuid,
      hashcatVersion: station.hashcatVersion,
      benchmarkHashcatVersion: station.hashcatVersion,
      benchmarkedAt: "",
      online: true,
      fresh: true,
      benchmarks: rates,
    };
    installApi({
      listCrackStations: vi.fn().mockResolvedValue({ ok: true, value: [station] }),
      listCrackBenchmarks: vi.fn().mockResolvedValue({ ok: true, value: [benchmark] }),
    });
    render(workspace([], true, true, modes.map(({ id, name, label }) => ({ value: id, name, label }))));
    await user.click(screen.getByRole("tab", { name: "Resources" }));
    const panel = screen.getByRole("tabpanel", { name: "Resources" });
    await waitFor(() => expect(panel).toHaveTextContent("27.66 GH/s"));

    for (const { id, label, speed, rate } of modes) {
      const rates = panel.querySelectorAll('[title="' + speed + ' H/s"]');
      expect(rates).toHaveLength(1);
      expect(rates[0]?.parentElement).toHaveTextContent(label);
      expect(rates[0]?.parentElement).toHaveTextContent("Mode " + id);
      expect(rates[0]?.parentElement).toHaveTextContent(rate);
    }

    await user.click(within(panel).getByRole("checkbox", { name: "Show station benchmarks" }));
    await waitFor(() => expect(panel.querySelectorAll('[title="27660300000 H/s"]')).toHaveLength(2));
    for (const { speed } of modes) {
      expect(panel.querySelectorAll('[title="' + speed + ' H/s"]')).toHaveLength(2);
    }
  });

  it("uses H/s, MH/s, and TH/s while retaining IDs for unmapped modes", async () => {
    const rates = { "0": "999", "100": "1230000", "1400": "1230000000000", "999999": "0" };
    const benchmark: CrackBenchmarkSummary = {
      name: "unit-boundaries",
      hostUuid: "unit-boundaries-host",
      hashcatVersion: "7.1.2",
      benchmarkHashcatVersion: "7.1.2",
      benchmarkedAt: "",
      online: true,
      fresh: true,
      benchmarks: rates,
    };
    installApi({ listCrackBenchmarks: vi.fn().mockResolvedValue({ ok: true, value: [benchmark] }) });
    render(workspace([], true, true, [
      { value: 0, name: "MD5", label: "MD5" },
      { value: 100, name: "SHA1", label: "SHA-1" },
      { value: 1400, name: "SHA2_256", label: "SHA-256" },
    ]));
    await userEvent.setup().click(screen.getByRole("tab", { name: "Resources" }));
    const panel = screen.getByRole("tabpanel", { name: "Resources" });
    await waitFor(() => expect(panel).toHaveTextContent("999 H/s"));
    expect(panel).toHaveTextContent("1.23 MH/s");
    expect(panel).toHaveTextContent("1.23 TH/s");
    expect(panel).toHaveTextContent(/Unknown hash type.*Mode 999999|Mode 999999.*Unknown hash type/u);
    for (const speed of Object.values(rates)) {
      expect(panel.querySelector('[title="' + speed + ' H/s"]')).toBeInTheDocument();
    }
  });

  it("sends a backend-info query without selected credential IDs, attack settings, or station", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn().mockResolvedValue({ ok: true, value: { keyspace: "", query: { mode: "backend-info", crackstationHostUuid: "", crackstationName: "", hashcatVersion: "", value: "CUDA", stderr: "" } } });
    installApi({ executeCrack });
    render(workspace());

    await user.click(screen.getByRole("button", { name: "Run query" }));
    await waitFor(() => expect(executeCrack).toHaveBeenCalledWith({
      credentialIds: [],
      hashType: 0,
      options: { "backend-info": true },
    }));
    expect(await screen.findByText("CUDA")).toBeInTheDocument();
  });

  it("allows bare hash information across all modes and displays stderr alongside the result", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn().mockResolvedValue({ ok: true, value: {
      keyspace: "",
      query: { mode: "hash-info", crackstationHostUuid: "", crackstationName: "", hashcatVersion: "", value: "Hash modes", stderr: "Worker warning" },
    } });
    installApi({ executeCrack });
    render(workspace([]));

    await user.click(screen.getByLabelText("Query mode"));
    await user.click(screen.getByRole("option", { name: "Hash information" }));
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await waitFor(() => expect(executeCrack).toHaveBeenCalledWith({
      credentialIds: [],
      hashType: 9999,
      options: { "hash-info": true },
    }));
    expect(await screen.findByText("Hash modes")).toBeInTheDocument();
    expect(screen.getByText("Worker warning")).toBeInTheDocument();
  });

  it("requires review before cancelling a running crack job", async () => {
    const user = userEvent.setup();
    const job = { id: JOB_ID, status: "in-progress" as const, createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "", error: "" };
    const controlCrackJob = vi.fn().mockResolvedValue({ ok: true, value: { ...job, status: "cancelled" } });
    installApi({
      listCrackJobs: vi.fn().mockResolvedValue({ ok: true, value: [job] }),
      getCrackJob: vi.fn().mockResolvedValue({ ok: true, value: { ...job, tasks: [], results: [], hasCommand: true } }),
      controlCrackJob,
    });
    render(workspace([]));
    await user.click(screen.getByRole("tab", { name: "Jobs" }));
    await user.click(await screen.findByRole("button", { name: `Job details: ${JOB_ID}` }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(controlCrackJob).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog", { name: "Cancel this crack job?" });
    expect(within(dialog).getByText("Unfinished work is discarded.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel job" }));
    await waitFor(() => expect(controlCrackJob).toHaveBeenCalledWith({ id: JOB_ID, action: "cancel" }));
  });

  it("opens a dedicated live job view with progress and rate, then returns to the jobs list", async () => {
    const user = userEvent.setup();
    const listeners: Array<Parameters<SliverDesktopAPI["onCrackDataChanged"]>[0]> = [];
    const job = { id: JOB_ID, status: "in-progress" as const, createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "4096", error: "" };
    const task = {
      id: ID,
      hostUuid: "station-host",
      state: "running",
      kind: "mask",
      attempt: 1,
      createdAt: "",
      startedAt: "",
      completedAt: "",
      progressCurrent: "1024",
      progressTotal: "4096",
      speed: "8000000000",
      temperatureC: 62,
      estimatedStop: "",
      error: "",
      hasOutput: false,
    };
    let currentTask = task;
    let progressExact = true;
    const getCrackJob = vi.fn(async () => ({ ok: true as const, value: { ...job, tasks: [currentTask], results: [], hasCommand: true } }));
    const getCrackTop = vi.fn(async () => ({ ok: true as const, value: {
      observedAt: "",
      jobs: [{
        id: JOB_ID,
        status: "in-progress" as const,
        createdAt: "",
        updatedAt: "",
        completedAt: "",
        resultCount: "0",
        attackMode: 3,
        hashType: 0,
        tasks: [{
          id: ID,
          hostUuid: "station-host",
          state: "running",
          progressCurrent: currentTask.progressCurrent,
          progressTotal: currentTask.progressTotal,
          progressExact,
          devices: [],
        }],
      }],
      stations: [],
    } }));
    installApi({
      listCrackJobs: vi.fn().mockResolvedValue({ ok: true, value: [job] }),
      getCrackJob,
      getCrackTop,
      onCrackDataChanged: vi.fn((listener: Parameters<SliverDesktopAPI["onCrackDataChanged"]>[0]) => {
        listeners.push(listener);
        return () => { listeners.splice(listeners.indexOf(listener), 1); };
      }),
    });
    render(workspace([]));

    await user.click(screen.getByRole("tab", { name: "Jobs" }));
    await user.click(await screen.findByRole("button", { name: `Job details: ${JOB_ID}` }));
    expect(await screen.findByRole("button", { name: "Back to jobs" })).toBeInTheDocument();
    await waitFor(() => expect(getCrackJob).toHaveBeenCalledWith(JOB_ID, expect.any(Object)));
    expect(screen.queryByRole("button", { name: `Job details: ${JOB_ID}` })).not.toBeInTheDocument();
    expect(screen.getByText("Job progress")).toBeInTheDocument();
    expect(screen.getByText("Keyspace progress")).toBeInTheDocument();
    expect(screen.getByText("Hash rate")).toBeInTheDocument();
    expect(screen.getAllByText("8 GH/s").length).toBeGreaterThan(0);
    expect(screen.getByRole("progressbar", { name: "Keyspace progress" })).toHaveAttribute("aria-valuenow", "25");

    currentTask = { ...task, progressCurrent: "2048", speed: "12000000000" };
    act(() => { listeners.forEach((listener) => listener("jobs")); });
    await waitFor(() => expect(screen.getByRole("progressbar", { name: "Keyspace progress" })).toHaveAttribute("aria-valuenow", "50"));
    expect(screen.getAllByText("12 GH/s").length).toBeGreaterThan(0);

    progressExact = false;
    act(() => { listeners.forEach((listener) => listener("jobs")); });
    await waitFor(() => expect(screen.getByRole("progressbar", { name: "Keyspace progress" })).not.toHaveAttribute("aria-valuenow"));

    await user.click(screen.getByRole("button", { name: "Back to jobs" }));
    expect(await screen.findByRole("button", { name: `Job details: ${JOB_ID}` })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Keyspace progress" })).not.toBeInTheDocument();
  });

  it("reviews a manual MD5 mask run without exposing its hash or starting a job", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn();
    const hash = "912ec803b2ce49e4a541068d495ab570";
    installApi({ executeCrack });
    render(workspace([]));

    await user.click(screen.getByLabelText("Hash type"));
    await user.click(screen.getByRole("option", { name: /MD5.*Mode 0/u }));
    await user.type(screen.getByRole("textbox", { name: "Hash input" }), hash);
    await user.click(screen.getByLabelText("Attack mode"));
    await user.click(screen.getByRole("option", { name: "Mask / brute force" }));
    await user.type(screen.getByRole("textbox", { name: "Mask" }), "?l?l?l?l");
    await user.click(screen.getByRole("button", { name: "Review run" }));

    const dialog = await screen.findByRole("dialog", { name: "Review crack run" });
    expect(within(dialog).getByText("Eligible hashes")).toBeInTheDocument();
    expect(within(dialog).getAllByText("1").length).toBeGreaterThan(0);
    expect(dialog).toHaveTextContent(/1\s*entered manually/iu);
    expect(within(dialog).getByText("MD5")).toBeInTheDocument();
    expect(within(dialog).getByText("Mode 0")).toBeInTheDocument();
    expect(within(dialog).getByText("Mask / brute force")).toBeInTheDocument();
    expect(within(dialog).getByText("?l?l?l?l")).toBeInTheDocument();
    expect(within(dialog).getByText("Any available station")).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(hash);
    expect(executeCrack).not.toHaveBeenCalled();
  });

  it("finds hash types by name or Hashcat ID and submits the selected numeric mode", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn().mockResolvedValue({ ok: true, value: { job: { id: JOB_ID, status: "in-progress", createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "", error: "" }, keyspace: "" } });
    installApi({ executeCrack });
    render(workspace([], true, true, [
      { value: 0, name: "MD5", label: "MD5" },
      { value: 1400, name: "SHA2_256", label: "SHA-256" },
      { value: 22000, name: "WPA_PBKDF2_PMKID_EAPOL", label: "WPA-PBKDF2 PMKID+EAPOL" },
    ]));

    const hashType = screen.getByLabelText("Hash type");
    await user.click(hashType);
    let search = await screen.findByRole("searchbox", { name: "Search hash type or Hashcat ID" });
    await user.type(search, "sha-256");
    expect(await screen.findByRole("option", { name: /SHA-256.*Mode 1400/u })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /MD5.*Mode 0/u })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /SHA-256.*Mode 1400/u }));
    const trigger = document.querySelector('[data-slot="autocomplete-trigger"]');
    expect(trigger).toHaveTextContent(/SHA-256.*1400/u);

    await user.click(hashType);
    search = await screen.findByRole("searchbox", { name: "Search hash type or Hashcat ID" });
    await user.clear(search);
    await user.type(search, "does-not-exist");
    expect(screen.getByText("No matching hash types")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /MD5|SHA-256|WPA-PBKDF2/u })).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "22000");
    const wpa = await screen.findByRole("option", { name: /WPA-PBKDF2.*Mode 22000/u });
    expect(wpa).toHaveTextContent("WPA-PBKDF2 PMKID+EAPOL");
    await user.click(wpa);
    expect(trigger).toHaveTextContent(/WPA-PBKDF2.*22000/u);

    await user.type(screen.getByRole("textbox", { name: "Hash input" }), "912ec803b2ce49e4a541068d495ab570");
    await user.click(screen.getByRole("button", { name: "Review run" }));
    const dialog = await screen.findByRole("dialog", { name: "Review crack run" });
    expect(dialog).toHaveTextContent("WPA-PBKDF2 PMKID+EAPOL");
    expect(dialog).toHaveTextContent("Mode 22,000");
    await user.click(within(dialog).getByRole("button", { name: "Start crack run" }));
    await waitFor(() => expect(executeCrack).toHaveBeenCalledWith(expect.objectContaining({ hashType: 22000 })));
  });

  it("indicates an advanced positional input beyond the guided mask", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn();
    installApi({ executeCrack });
    render(workspace([]));

    await user.click(screen.getByLabelText("Hash type"));
    await user.click(screen.getByRole("option", { name: /MD5.*Mode 0/u }));
    await user.type(screen.getByRole("textbox", { name: "Hash input" }), "912ec803b2ce49e4a541068d495ab570");
    await user.click(screen.getByLabelText("Attack mode"));
    await user.click(screen.getByRole("option", { name: "Mask / brute force" }));
    await user.type(screen.getByRole("textbox", { name: "Mask" }), "?l?l?l?l");
    await user.click(screen.getByRole("button", { name: /Advanced options/u }));
    await user.type(screen.getByRole("searchbox", { name: "Search crack options" }), "input");
    await user.type(screen.getByRole("textbox", { name: "--input" }), "/tmp/extra-wordlist.txt");
    await user.click(screen.getByRole("button", { name: "Review run" }));

    const dialog = await screen.findByRole("dialog", { name: "Review crack run" });
    expect(within(dialog).getByText("?l?l?l?l")).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/(?:1\s*Additional inputs|Additional inputs\s*1)/iu);
    expect(executeCrack).not.toHaveBeenCalled();
  });

  it("shows eligible and excluded stored credential counts in the run review", async () => {
    const user = userEvent.setup();
    const previewCrackCredentials = vi.fn().mockResolvedValue({ ok: true, value: {
      requestedIds: 0,
      matchedCredentials: 3,
      eligibleCredentials: 1,
      excludedNoHash: 1,
      excludedAlreadyCracked: 1,
      mismatchedHashType: 0,
      missingIds: [],
    } });
    const executeCrack = vi.fn();
    installApi({ previewCrackCredentials, executeCrack });
    render(workspace([]));

    await user.click(screen.getByLabelText("Credential collection"));
    await user.click(screen.getByRole("option", { name: "assessment" }));
    await user.click(screen.getByLabelText("Hash type"));
    await user.click(screen.getByRole("option", { name: /MD5.*Mode 0/u }));
    await user.click(screen.getByRole("button", { name: "Review run" }));

    const dialog = await screen.findByRole("dialog", { name: "Review crack run" });
    expect(previewCrackCredentials).toHaveBeenCalledWith({
      credentialIds: [],
      credentialCollection: "assessment",
      hashType: 0,
      includeCracked: false,
    });
    expect(within(dialog).getByText("Eligible hashes")).toBeInTheDocument();
    expect(within(dialog).getAllByText("1").length).toBeGreaterThan(0);
    expect(dialog).toHaveTextContent(/1\s*from saved credentials/iu);
    expect(dialog).toHaveTextContent(/2\s*excluded/iu);
    expect(executeCrack).not.toHaveBeenCalled();
  });

  it("accepts an explicitly enabled numeric hash mode zero", async () => {
    const user = userEvent.setup();
    const executeCrack = vi.fn().mockResolvedValue({ ok: true, value: { job: { id: JOB_ID, status: "in-progress", createdAt: "", updatedAt: "", completedAt: "", resultCount: "0", keyspace: "", error: "" }, keyspace: "" } });
    installApi({ executeCrack });
    render(workspace([]));

    await user.type(screen.getByRole("textbox", { name: "Hash input" }), "5f4dcc3b5aa765d61d8327deb882cf99");
    await user.click(screen.getByRole("button", { name: /Advanced options/ }));
    await user.type(screen.getByRole("searchbox", { name: "Search crack options" }), "hash-mode");
    await user.type(screen.getByRole("textbox", { name: "--hash-mode" }), "0");
    await user.click(screen.getByRole("button", { name: "Review run" }));
    const dialog = await screen.findByRole("dialog", { name: "Review crack run" });
    await user.click(within(dialog).getByRole("button", { name: "Start crack run" }));
    await waitFor(() => expect(executeCrack).toHaveBeenCalledWith(expect.objectContaining({
      hashType: 0,
      options: expect.objectContaining({ "hash-mode": 0 }),
    })));
  });

  it("requires review before removing a managed wordlist", async () => {
    const user = userEvent.setup();
    const file = { id: ID, kind: "wordlist" as const, name: "wordlist.txt", sizeBytes: "12", sha256: "a".repeat(64), createdAt: "", lastModified: "" };
    const removeCrackFile = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    installApi({
      listCrackFiles: vi.fn().mockResolvedValue({ ok: true, value: { items: [file], currentDiskUsage: "12", maxDiskUsage: "1024" } }),
      removeCrackFile,
    });
    render(workspace([]));
    await user.click(screen.getByRole("tab", { name: "Resources" }));
    await user.click(await screen.findByRole("button", { name: "Remove file: wordlist.txt" }));
    expect(removeCrackFile).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog", { name: "Remove this crack file?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    await waitFor(() => expect(removeCrackFile).toHaveBeenCalledWith({ kind: "wordlist", id: ID }));
  });

  it("clears revealed plaintext when the Jobs tab becomes inactive", async () => {
    const user = userEvent.setup();
    const job = { id: JOB_ID, status: "completed" as const, createdAt: "", updatedAt: "", completedAt: "", resultCount: "1", keyspace: "", error: "" };
    const plaintext = new TextEncoder().encode("sensitive-answer");
    installApi({
      listCrackJobs: vi.fn().mockResolvedValue({ ok: true, value: [job] }),
      getCrackJob: vi.fn().mockResolvedValue({ ok: true, value: { ...job, tasks: [], results: [{ id: ID, credentialId: ID, hashFingerprint: "", taskId: "", createdAt: "", hasPlaintext: true }], hasCommand: true } }),
      revealCrackResult: vi.fn().mockResolvedValue({ ok: true, value: { resultId: ID, plaintext } }),
    });
    render(workspace([]));
    await user.click(screen.getByRole("tab", { name: "Jobs" }));
    await user.click(await screen.findByRole("button", { name: `Job details: ${JOB_ID}` }));
    await user.click(await screen.findByRole("button", { name: "Reveal" }));
    expect(await screen.findByText("sensitive-answer")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "New run" }));
    await waitFor(() => expect(screen.queryByText("sensitive-answer")).not.toBeInTheDocument());
    expect(plaintext.every((value) => value === 0)).toBe(true);
  });
});
