// @vitest-environment node

import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { BrowserWindowConstructorOptions, IpcMainInvokeEvent, WebContents, WebFrameMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_APPLICATION_SETTINGS_STATE } from "../shared/application-settings-contracts.js";
import { DEFAULT_TEXT_EDITOR_SETTINGS_STATE } from "../shared/text-editor-settings-contracts.js";
import {
  TEXT_EDITOR_IPC, TEXT_EDITOR_MAX_BYTES, type TextEditorRemoteOverwriteRequest,
} from "../shared/text-editor-contracts.js";
import type { SessionDestructiveActionPlan } from "../shared/session-contracts.js";
import { WEBSITE_LIMITS } from "../shared/website-contracts.js";
import { RemoteTextEditorError, TextEditorWindows } from "./text-editor-windows.js";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>>(),
  windows: [] as MockWindow[],
  showOpenDialog: vi.fn(), showSaveDialog: vi.fn(), showMessageBox: vi.fn(), showMessageBoxSync: vi.fn(),
}));

interface MockWindow {
  readonly options: BrowserWindowConstructorOptions;
  destroyed: boolean;
  webContents: WebContents & { currentUrl: string; send: ReturnType<typeof vi.fn> };
  emit(event: string, ...args: unknown[]): boolean;
  isDestroyed(): boolean;
  destroy(): void;
  setTitle: ReturnType<typeof vi.fn>;
}

vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    BrowserWindow: class extends EventEmitter {
      destroyed = false;
      webContents = Object.assign(new EventEmitter(), {
        id: mocks.windows.length + 1,
        currentUrl: "",
        mainFrame: { processId: 10, frameToken: "main", url: "", isDestroyed: () => false },
        isDestroyed: () => this.destroyed,
        getURL: () => this.webContents.currentUrl,
        send: vi.fn(),
        setWindowOpenHandler: vi.fn(),
      });
      setTitle = vi.fn();
      setDocumentEdited = vi.fn();
      isMinimized = () => false;
      show = vi.fn();
      focus = vi.fn();
      constructor(readonly options: BrowserWindowConstructorOptions) { super(); mocks.windows.push(this as unknown as MockWindow); }
      isDestroyed(): boolean { return this.destroyed; }
      async loadURL(url: string): Promise<void> {
        this.webContents.currentUrl = url;
        this.webContents.mainFrame.url = url;
      }
      destroy(): void { this.destroyed = true; this.emit("closed"); }
    },
    dialog: { showOpenDialog: mocks.showOpenDialog, showSaveDialog: mocks.showSaveDialog,
      showMessageBox: mocks.showMessageBox, showMessageBoxSync: mocks.showMessageBoxSync },
    nativeTheme: { shouldUseDarkColors: true },
    ipcMain: {
      handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>) => mocks.handlers.set(channel, handler),
      removeHandler: (channel: string) => mocks.handlers.delete(channel),
    },
  };
});

const URL = "sliver://app/index.html?surface=text-editor";
let manager: TextEditorWindows;
let directory: string;
const updateEditorSettings = vi.fn(async () => ({ ok: true as const, value: DEFAULT_TEXT_EDITOR_SETTINGS_STATE }));

beforeEach(async () => {
  mocks.handlers.clear();
  mocks.windows.length = 0;
  mocks.showOpenDialog.mockReset().mockResolvedValue({ canceled: true, filePaths: [] });
  mocks.showSaveDialog.mockReset().mockResolvedValue({ canceled: true });
  mocks.showMessageBox.mockReset().mockResolvedValue({ response: 0 });
  mocks.showMessageBoxSync.mockReset().mockReturnValue(0);
  updateEditorSettings.mockReset().mockResolvedValue({ ok: true, value: DEFAULT_TEXT_EDITOR_SETTINGS_STATE });
  directory = await mkdtemp(join(tmpdir(), "text-editor-test-"));
  manager = new TextEditorWindows({ rendererUrl: URL, preloadPath: "/text-editor.cjs",
    getApplicationSettings: () => DEFAULT_APPLICATION_SETTINGS_STATE,
    getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
    updateEditorSettings,
    prepareWindow: vi.fn() });
  await manager.open();
});

afterEach(async () => { manager.dispose(); await rm(directory, { recursive: true, force: true }); });

function currentWindow(): MockWindow {
  const window = mocks.windows.at(-1);
  if (!window) throw new Error("Missing test editor window");
  return window;
}

function eventFor(window = currentWindow()): IpcMainInvokeEvent {
  return { sender: window.webContents, senderFrame: window.webContents.mainFrame } as unknown as IpcMainInvokeEvent;
}

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  return invokeFrom(eventFor(), channel, ...args);
}

async function invokeFrom(event: IpcMainInvokeEvent, channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = mocks.handlers.get(channel);
  if (!handler) throw new Error("Missing test IPC handler");
  return handler(event, ...args);
}

function cancelableEvent(): { preventDefault: ReturnType<typeof vi.fn> } { return { preventDefault: vi.fn() }; }

function remotePlan(
  oldDigest = "a".repeat(64),
  newDigest = "b".repeat(64),
  expiresAt = new Date(Date.now() + 60_000).toISOString(),
): SessionDestructiveActionPlan {
  return {
    token: "main-only-plan-token",
    expiresAt,
    payloadDigest: "c".repeat(64),
    action: {
      actionId: "session.filesystem.edit-text-overwrite",
      contentHandle: "main-only-content-handle",
      remotePath: "/opt/notes.txt",
      encoding: "utf-8",
      expectedSha256: oldDigest,
    },
    target: {
      backend: { id: "production", displayName: "Production" },
      sessionId: "session-1",
      fingerprint: "main-only-fingerprint",
      name: "payments",
      hostname: "host",
      os: "linux",
    },
    warning: "The upload is not atomic.",
    artifact: { suggestedBasename: "notes.txt", size: 6, sha256: newDigest },
  };
}

async function openRemoteEditor(plan = remotePlan()): Promise<{
  binding: object;
  load: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
}> {
  const source = currentWindow().webContents;
  manager.dispose();
  const binding = {};
  const load = vi.fn().mockResolvedValue({
    title: "notes.txt",
    text: "original",
    expectedSha256: plan.action.actionId === "session.filesystem.edit-text-overwrite"
      ? plan.action.expectedSha256 : "a".repeat(64),
    binding,
  });
  const save = vi.fn(async (_binding: unknown, _path: string, _digest: string, _text: string,
    confirm: (candidate: SessionDestructiveActionPlan) => Promise<boolean>) =>
    await confirm(plan) ? { expectedSha256: plan.artifact?.sha256 ?? "b".repeat(64) } : null);
  manager = new TextEditorWindows({
    rendererUrl: URL,
    preloadPath: "/text-editor.cjs",
    getApplicationSettings: () => DEFAULT_APPLICATION_SETTINGS_STATE,
    getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
    updateEditorSettings: vi.fn(async () => ({ ok: true as const, value: DEFAULT_TEXT_EDITOR_SETTINGS_STATE })),
    prepareWindow: vi.fn(),
    remote: { load, save },
  });
  await manager.openRemote(source, "/opt/notes.txt");
  return { binding, load, save };
}

async function openWebsiteEditor(text = "original") {
  const source = currentWindow().webContents;
  manager.dispose();
  const binding = { secret: "main-only-website-binding" };
  const load = vi.fn(async (): Promise<{ title: string; text: string; contentType?: string; binding: unknown }> =>
    ({ title: "public /index.html", text, binding }));
  const save = vi.fn(async (_binding: unknown, _text: string, confirm: () => Promise<boolean>) => confirm());
  manager = new TextEditorWindows({
    rendererUrl: URL, preloadPath: "/text-editor.cjs",
    getApplicationSettings: () => DEFAULT_APPLICATION_SETTINGS_STATE,
    getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
    updateEditorSettings, prepareWindow: vi.fn(), website: { load, save },
  });
  const input = { name: "public", path: "/index.html", mode: "edit" as const };
  await manager.openWebsite(source, input);
  return { source, input, binding, load, save };
}

const cloudDeploymentId = "12345678-1234-4123-8123-123456789abc";
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

async function openCloudConfigEditor(text = "listener: old\n") {
  manager.dispose();
  const load = vi.fn(async () => ({ text, expectedSha256: sha256(text) }));
  const save = vi.fn(async (_deploymentId: string, _expectedSha256: string, next: string) =>
    ({ expectedSha256: sha256(next) }));
  manager = new TextEditorWindows({
    rendererUrl: URL, preloadPath: "/text-editor.cjs",
    getApplicationSettings: () => DEFAULT_APPLICATION_SETTINGS_STATE,
    getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
    updateEditorSettings, prepareWindow: vi.fn(), cloudConfig: { load, save },
  });
  await manager.openCloudManagedConfig(cloudDeploymentId);
  return { load, save };
}

describe("standalone managed cloud config editor host", () => {
  it("rejects an unverified config before opening a window", async () => {
    manager.dispose();
    const load = vi.fn(async () => ({ text: "listener: old\n", expectedSha256: "0".repeat(64) }));
    manager = new TextEditorWindows({
      rendererUrl: URL, preloadPath: "/text-editor.cjs",
      getApplicationSettings: () => DEFAULT_APPLICATION_SETTINGS_STATE,
      getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
      updateEditorSettings, prepareWindow: vi.fn(),
      cloudConfig: { load, save: vi.fn() },
    });
    await expect(manager.openCloudManagedConfig("../other-server")).rejects.toThrow("Invalid managed cloud deployment");
    expect(load).not.toHaveBeenCalled();
    await expect(manager.openCloudManagedConfig(cloudDeploymentId)).rejects.toThrow("could not be verified");
    expect(mocks.windows).toHaveLength(1);
  });

  it("opens YAML with main-owned identity and no local file actions", async () => {
    const { load, save } = await openCloudConfigEditor();
    expect(load).toHaveBeenCalledExactlyOnceWith(cloudDeploymentId);
    const document = await invoke(TEXT_EDITOR_IPC.getDocument);
    expect(document).toMatchObject({ ok: true, value: {
      title: "server.yaml", text: "listener: old\n", language: "yaml", remote: true,
    } });
    expect(JSON.stringify(document)).not.toContain(cloudDeploymentId);
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({
      ok: false, error: "Opening local files is unavailable for managed server config",
    });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "listener: new\n", saveAs: true })).toMatchObject({
      ok: false, error: "Save As is unavailable for managed server config",
    });
    expect(mocks.showOpenDialog).not.toHaveBeenCalled();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    await manager.openCloudManagedConfig(cloudDeploymentId);
    expect(load).toHaveBeenCalledTimes(1);
    expect(mocks.windows).toHaveLength(2);
  });

  it("preserves BOM and line endings while advancing the compare-before-write digest", async () => {
    const initial = "\ufefflistener: old\r\n";
    const { save } = await openCloudConfigEditor(initial);
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({
      ok: true, value: { text: "listener: old\r\n" },
    });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "listener: new\n", saveAs: false })).toEqual({
      ok: true, value: { title: "server.yaml" },
    });
    const firstSaved = "\ufefflistener: new\r\n";
    expect(save).toHaveBeenLastCalledWith(cloudDeploymentId, sha256(initial), firstSaved);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "listener: newer\n", saveAs: false })).toEqual({
      ok: true, value: { title: "server.yaml" },
    });
    expect(save).toHaveBeenLastCalledWith(cloudDeploymentId, sha256(firstSaved), "\ufefflistener: newer\r\n");
  });

  it("retains unsaved edits and the original digest after a remote conflict", async () => {
    const { save } = await openCloudConfigEditor();
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    save.mockRejectedValueOnce(new RemoteTextEditorError("The server config changed outside the editor. Reopen it to review the latest version."));
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "listener: new\n", saveAs: false })).toMatchObject({
      ok: false, error: expect.stringContaining("changed outside the editor"),
    });
    expect(manager.allowQuit()).toBe(false);
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({
      ok: true, value: { text: "listener: old\n" },
    });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "listener: new\n", saveAs: false })).toEqual({
      ok: true, value: { title: "server.yaml" },
    });
    expect(save).toHaveBeenLastCalledWith(cloudDeploymentId, sha256("listener: old\n"), "listener: new\n");
  });
});

describe("standalone website text editor host", () => {
  it.each([
    ["/", "text/html; charset=utf-8", "html"],
    ["/api", "Application/JSON", "json"],
    ["/source.txt", "application/ld+json", "json"],
    ["/notes.md", "text/x-custom", "markdown"],
  ])("uses website MIME or filename syntax for %s (%s)", async (path, contentType, language) => {
    const { source, binding, load } = await openWebsiteEditor();
    load.mockResolvedValueOnce({ title: `public: ${path}`, text: "", contentType, binding });
    await manager.openWebsite(source, { name: "public", path, mode: "edit" });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { language, website: true } });
  });

  it("loads into the existing editor while keeping website bindings private and rejecting local file authority", async () => {
    const { source, input, load, save } = await openWebsiteEditor();
    expect(load).toHaveBeenCalledWith(source, input);
    const document = await invoke(TEXT_EDITOR_IPC.getDocument);
    expect(document).toMatchObject({ ok: true, value: {
      title: "public /index.html", text: "original", language: "html", readOnly: false, website: true,
    } });
    expect(JSON.stringify(document)).not.toContain("main-only-website-binding");
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({ ok: false, error: "Opening local files is unavailable for website content" });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: true })).toMatchObject({ ok: false, error: "Save As is unavailable for website content" });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false, website: { name: "other", path: "/" } })).toMatchObject({ ok: false });
    expect(mocks.showOpenDialog).not.toHaveBeenCalled();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("confirms overwrites in the editor window and preserves BOM, CRLF and the unsaved close guard", async () => {
    const { binding, save } = await openWebsiteEditor("\ufefffirst\r\nsecond\r\n");
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "first\r\nsecond\r\n" } });
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "edited\nsecond\n", saveAs: false })).toEqual({ ok: true, value: null });
    expect(save).toHaveBeenCalledWith(binding, "\ufeffedited\r\nsecond\r\n", expect.any(Function));
    expect(mocks.showMessageBox).toHaveBeenCalledWith(currentWindow(), expect.objectContaining({
      title: "Replace hosted content?", buttons: ["Cancel", "Replace content"], defaultId: 0, cancelId: 0,
    }));
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "first\r\nsecond\r\n" } });
    expect(manager.allowQuit()).toBe(false);
    mocks.showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "edited\nsecond\n", saveAs: false }))
      .toEqual({ ok: true, value: { title: "public /index.html" } });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "edited\nsecond\n" } });
    expect(manager.allowQuit()).toBe(false);
    await invoke(TEXT_EDITOR_IPC.setDirty, false);
    expect(manager.allowQuit()).toBe(true);
  });

  it("retains website edits and the close guard when the captured backend rejects saving", async () => {
    const { save } = await openWebsiteEditor();
    save.mockRejectedValueOnce(new RemoteTextEditorError("The backend connection changed; reopen the website editor"));
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "my draft", saveAs: false })).toEqual({
      ok: false, error: "The backend connection changed; reopen the website editor",
    });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "original", website: true } });
    const close = cancelableEvent();
    currentWindow().emit("close", close);
    expect(close.preventDefault).toHaveBeenCalledOnce();
    expect(mocks.showMessageBoxSync).toHaveBeenCalledWith(currentWindow(), expect.objectContaining({ title: "Unsaved changes" }));
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });

  it("enforces the website byte limit after restoring BOM and CRLF and before starting a save", async () => {
    const { source, input, binding, load, save } = await openWebsiteEditor("\ufeffa\r\n");
    load.mockResolvedValueOnce({ title: "large.html", text: "a".repeat(WEBSITE_LIMITS.previewBytes + 1), binding });
    await expect(manager.openWebsite(source, input)).rejects.toThrow("1 MiB");
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "a".repeat(WEBSITE_LIMITS.previewBytes - 4) + "\n", saveAs: false }))
      .toMatchObject({ ok: false, error: expect.stringContaining("1 MiB") });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "é".repeat(WEBSITE_LIMITS.previewBytes / 2 + 1), saveAs: false }))
      .toMatchObject({ ok: false, error: expect.stringContaining("1 MiB") });
    expect(save).not.toHaveBeenCalled();
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
  });

  it("rejects a native overwrite confirmation after the editor window is destroyed", async () => {
    await openWebsiteEditor();
    let resolve!: (result: { response: number }) => void;
    mocks.showMessageBox.mockImplementationOnce(() => new Promise<{ response: number }>((done) => { resolve = done; }));
    const save = invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false });
    await vi.waitFor(() => expect(mocks.showMessageBox).toHaveBeenCalledOnce());
    currentWindow().destroy();
    resolve({ response: 1 });
    expect(await save).toMatchObject({ ok: false, error: "The text editor request was rejected" });
  });

  it("opens a new website document and delegates saving without an unnecessary overwrite prompt", async () => {
    const { source, binding, load, save } = await openWebsiteEditor();
    load.mockResolvedValueOnce({ title: "public /new.html", text: "", binding });
    const input = { name: "public", path: "/new.html", mode: "create" as const, contentType: "text/html" };
    await manager.openWebsite(source, input);
    expect(load).toHaveBeenLastCalledWith(source, input);
    save.mockResolvedValueOnce(true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "<h1>New</h1>", saveAs: false }))
      .toEqual({ ok: true, value: { title: "public /new.html" } });
    expect(save).toHaveBeenLastCalledWith(binding, "<h1>New</h1>", expect.any(Function));
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });
});

describe("standalone local text editor host", () => {
  it.each([["eva", "#09090b"], ["classic", "#fafafa"]] as const)(
    "uses the %s editor palette for the initial native background in light mode", async (interfaceStyle, backgroundColor) => {
      manager.dispose();
      manager = new TextEditorWindows({
        rendererUrl: URL, preloadPath: "/text-editor.cjs",
        getApplicationSettings: () => ({ ...DEFAULT_APPLICATION_SETTINGS_STATE, interfaceStyle, theme: "light" }),
        getEditorSettings: () => DEFAULT_TEXT_EDITOR_SETTINGS_STATE,
        updateEditorSettings, prepareWindow: vi.fn(),
      });
      await manager.open();
      expect(currentWindow().options.backgroundColor).toBe(backgroundColor);
    },
  );

  it("validates, updates, and broadcasts standalone editor settings", async () => {
    expect(await invoke(TEXT_EDITOR_IPC.getEditorSettings)).toEqual(DEFAULT_TEXT_EDITOR_SETTINGS_STATE);
    const { v: _version, revision: _revision, ...settings } = DEFAULT_TEXT_EDITOR_SETTINGS_STATE;
    const next = { ...DEFAULT_TEXT_EDITOR_SETTINGS_STATE, revision: 1, fontSize: 16 };
    updateEditorSettings.mockResolvedValueOnce({ ok: true, value: next });

    expect(await invoke(TEXT_EDITOR_IPC.updateEditorSettings, {
      expectedRevision: 0,
      settings: { ...settings, fontSize: 16 },
    })).toEqual({ ok: true, value: next });
    expect(updateEditorSettings).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 0,
      settings: { ...settings, fontSize: 16 },
    });
    expect(currentWindow().webContents.send).toHaveBeenCalledWith(TEXT_EDITOR_IPC.editorSettingsChanged, next);

    updateEditorSettings.mockClear();
    expect(await invoke(TEXT_EDITOR_IPC.updateEditorSettings, {
      expectedRevision: 1,
      settings: { ...settings, path: "/tmp/hidden" },
    })).toMatchObject({ ok: false });
    expect(updateEditorSettings).not.toHaveBeenCalled();
  });

  it("requests a one-shot renderer confirmation before accepting the exact remote overwrite", async () => {
    const oldDigest = "a".repeat(64);
    const newDigest = "b".repeat(64);
    const source = currentWindow().webContents;
    const { binding, load, save } = await openRemoteEditor(remotePlan(oldDigest, newDigest));
    expect(load).toHaveBeenCalledWith(source, "/opt/notes.txt");
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: {
      title: "notes.txt", text: "original", remote: true,
    } });
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: true })).toMatchObject({ ok: false });
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();

    const canceledSave = invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false });
    const canceledRequest = currentWindow().webContents.send.mock.calls[0]?.[1] as TextEditorRemoteOverwriteRequest;
    expect(currentWindow().webContents.send).toHaveBeenCalledWith(TEXT_EDITOR_IPC.remoteOverwriteRequested, {
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      path: "/opt/notes.txt",
      target: {
        name: "payments",
        hostname: "host",
        sessionId: "session-1",
        backend: { id: "production", displayName: "Production" },
      },
      originalSha256: oldDigest,
      newSha256: newDigest,
      warning: "The upload is not atomic.",
    });
    expect(JSON.stringify(canceledRequest)).not.toMatch(/main-only|contentHandle|token|fingerprint/u);
    expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
      requestId: "11111111-1111-4111-8111-111111111111", confirmed: true,
    })).toMatchObject({ ok: false, error: expect.stringMatching(/no longer active/u) });
    expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
      requestId: canceledRequest.requestId, confirmed: false,
    })).toEqual({ ok: true });
    expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
      requestId: canceledRequest.requestId, confirmed: true,
    })).toMatchObject({ ok: false, error: expect.stringMatching(/no longer active/u) });
    expect(await canceledSave).toEqual({ ok: true, value: null });
    expect(save).toHaveBeenCalledWith(binding, "/opt/notes.txt", oldDigest, "edited", expect.any(Function));
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "original" } });

    const confirmedSave = invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false });
    const confirmedRequest = currentWindow().webContents.send.mock.calls[1]?.[1] as TextEditorRemoteOverwriteRequest;
    expect(confirmedRequest.requestId).not.toBe(canceledRequest.requestId);
    expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
      requestId: confirmedRequest.requestId, confirmed: true,
    })).toEqual({ ok: true });
    expect(await confirmedSave).toEqual({ ok: true, value: { title: "notes.txt" } });
    expect(mocks.showMessageBoxSync).not.toHaveBeenCalled();
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "edited" } });
    expect(save).toHaveBeenLastCalledWith(binding, "/opt/notes.txt", oldDigest, "edited", expect.any(Function));
  });

  it.each(["did-start-navigation", "render-process-gone", "destroyed"])(
    "cancels a pending remote overwrite when web contents emits %s",
    async (eventName) => {
      await openRemoteEditor();
      const save = invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false });
      const request = currentWindow().webContents.send.mock.calls[0]?.[1] as TextEditorRemoteOverwriteRequest;
      currentWindow().webContents.emit(eventName);
      expect(await save).toEqual({ ok: true, value: null });
      expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
        requestId: request.requestId, confirmed: true,
      })).toMatchObject({ ok: false });
    },
  );

  it("expires a pending remote overwrite and rejects a late response", async () => {
    vi.useFakeTimers();
    try {
      await openRemoteEditor(remotePlan("a".repeat(64), "b".repeat(64),
        new Date(Date.now() + 1_000).toISOString()));
      const save = invoke(TEXT_EDITOR_IPC.save, { text: "edited", saveAs: false });
      const request = currentWindow().webContents.send.mock.calls[0]?.[1] as TextEditorRemoteOverwriteRequest;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await save).toEqual({ ok: true, value: null });
      expect(await invoke(TEXT_EDITOR_IPC.respondToRemoteOverwrite, {
        requestId: request.requestId, confirmed: true,
      })).toMatchObject({ ok: false, error: expect.stringMatching(/no longer active/u) });
    } finally {
      vi.useRealTimers();
    }
  });

  it("exposes only display document data, with independent initial documents", async () => {
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toEqual({ ok: true, value: {
      id: expect.any(String), title: "Untitled", text: "", language: "plaintext", readOnly: false,
    } });
    await manager.open({ title: "notes.md", text: "# Notes", readOnly: true });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: {
      title: "notes.md", text: "# Notes", language: "markdown", readOnly: true,
    } });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "replacement", saveAs: true })).toMatchObject({ ok: false, error: "This document is read-only" });
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });

  it.each(["setup.sh", "deploy.bash", "interactive.zsh", ".bashrc", ".profile"])(
    "infers Bash highlighting for %s",
    async (title) => {
      await manager.open({ title, text: "echo ready\n" });
      expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({
        ok: true,
        value: { title, language: "shell" },
      });
    },
  );

  it.each(["setup.ps1", "module.psm1", "manifest.psd1", "UPPER.PS1"])(
    "infers PowerShell highlighting for %s",
    async (title) => {
      await manager.open({ title, text: "Get-Process | Where-Object CPU -gt 10\n" });
      expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({
        ok: true,
        value: { title, language: "powershell" },
      });
    },
  );

  it.each([
    ["binary bytes", Buffer.from([0x61, 0x00, 0x62]), /text files/u],
    ["invalid UTF-8", Buffer.from([0xff, 0x61]), /UTF-8/u],
    ["UTF-16", Buffer.from([0xff, 0xfe, 0x61, 0x00]), /UTF-8/u],
    ["oversized content", Buffer.alloc(TEXT_EDITOR_MAX_BYTES + 1, "x"), /2 MiB/u],
  ])("rejects %s regardless of the filename extension", async (_name, contents, error) => {
    const path = join(directory, "looks-like-text.txt");
    await writeFile(path, contents);
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] });
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { title: "Untitled", text: "" } });
  });

  it("accepts Unicode text without a known extension and keeps all native paths private", async () => {
    const path = join(directory, "notes.unrecognized");
    await writeFile(path, "A note 📝\n中文\n");
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] });
    const result = await invoke(TEXT_EDITOR_IPC.openFile);
    expect(result).toMatchObject({ ok: true, value: { title: "notes.unrecognized", language: "plaintext", text: "A note 📝\n中文\n" } });
    expect(JSON.stringify(result)).not.toContain(directory);
    expect(JSON.stringify(await invoke(TEXT_EDITOR_IPC.getDocument))).not.toContain(directory);
  });

  it("preserves a UTF-8 BOM and CRLF while saving atomically and retaining dirty state", async () => {
    const path = join(directory, "notes.xml");
    await writeFile(path, "\ufeff<a>\r\ntext\r\n</a>\r\n");
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] });
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({ ok: true, value: { language: "xml", text: "<a>\r\ntext\r\n</a>\r\n" } });
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "<a>\nnew text\n</a>\n", saveAs: false })).toEqual({ ok: true, value: { title: "notes.xml" } });
    expect(await readFile(path, "utf8")).toBe("\ufeff<a>\r\nnew text\r\n</a>\r\n");
    expect(await readdir(directory)).toEqual(["notes.xml"]);
    expect(manager.allowQuit()).toBe(false);
    await invoke(TEXT_EDITOR_IPC.setDirty, false);
    expect(manager.allowQuit()).toBe(true);
  });

  it("preserves the document and unsaved guard when Save As is canceled or fails", async () => {
    await manager.open({ title: "draft.txt", text: "original" });
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "new", saveAs: true })).toEqual({ ok: true, value: null });
    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(directory, "missing", "new.txt") });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "new", saveAs: true })).toMatchObject({ ok: false });
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { title: "draft.txt", text: "original" } });
    expect(manager.allowQuit()).toBe(false);
  });

  it("serializes native file operations while allowing new edits to remain dirty", async () => {
    let finishDialog!: (value: { canceled: boolean; filePath: string }) => void;
    mocks.showSaveDialog.mockImplementation(() => new Promise((resolve) => { finishDialog = resolve; }));
    const save = invoke(TEXT_EDITOR_IPC.save, { text: "saved snapshot", saveAs: true });
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({ ok: false, error: expect.stringMatching(/already in progress/u) });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "other", saveAs: false })).toMatchObject({ ok: false });
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    expect(manager.allowQuit()).toBe(false);
    finishDialog({ canceled: false, filePath: join(directory, "draft.txt") });
    expect(await save).toMatchObject({ ok: true });
    expect(manager.allowQuit()).toBe(false);
    expect(await readFile(join(directory, "draft.txt"), "utf8")).toBe("saved snapshot");
  });

  it("rejects foreign, child, stale, and wrong-document IPC frames", async () => {
    const event = eventFor();
    const child = { ...event, senderFrame: { ...event.senderFrame, frameToken: "child" } } as IpcMainInvokeEvent;
    expect(await invokeFrom(child, TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: false });
    const foreign = { ...event, sender: { ...event.sender, id: 999 } } as IpcMainInvokeEvent;
    expect(await invokeFrom(foreign, TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: false });
    const stale = { ...event, senderFrame: { ...event.senderFrame, processId: 99 } } as IpcMainInvokeEvent;
    expect(await invokeFrom(stale, TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: false });
    currentWindow().webContents.currentUrl = "sliver://app/index.html";
    expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: false });
  });

  it("revokes pending file dialogs when the sending frame changes", async () => {
    let finishDialog!: (value: { canceled: boolean; filePath: string }) => void;
    mocks.showSaveDialog.mockImplementation(() => new Promise((resolve) => { finishDialog = resolve; }));
    const save = invoke(TEXT_EDITOR_IPC.save, { text: "must not write", saveAs: true });
    Object.defineProperty(currentWindow().webContents, "mainFrame", { configurable: true,
      value: { ...currentWindow().webContents.mainFrame, frameToken: "replacement" } as WebFrameMain });
    finishDialog({ canceled: false, filePath: join(directory, "draft.txt") });
    expect(await save).toMatchObject({ ok: false });
    expect(await readdir(directory)).toEqual([]);
  });

  it("rejects renderer-supplied paths and malformed state without opening native dialogs", async () => {
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "hello", saveAs: false, path: "/tmp/arbitrary" })).toMatchObject({ ok: false });
    expect(await invoke(TEXT_EDITOR_IPC.setDirty, "yes")).toMatchObject({ ok: false });
    expect(await invoke(TEXT_EDITOR_IPC.openFile, "/tmp/arbitrary")).toMatchObject({ ok: false });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "\ud800", saveAs: true })).toMatchObject({ ok: false });
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(mocks.showOpenDialog).not.toHaveBeenCalled();
  });

  it("requires confirmation for a renderer unload veto even when dirty IPC has not arrived", () => {
    const close = cancelableEvent();
    currentWindow().emit("close", close);
    expect(close.preventDefault).not.toHaveBeenCalled();
    const unload = cancelableEvent();
    currentWindow().webContents.emit("will-prevent-unload", unload);
    expect(mocks.showMessageBoxSync).toHaveBeenCalledWith(currentWindow(), expect.objectContaining({ title: "Unsaved changes" }));
    expect(unload.preventDefault).not.toHaveBeenCalled();
    mocks.showMessageBoxSync.mockReturnValue(1);
    currentWindow().webContents.emit("will-prevent-unload", unload);
    expect(unload.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("allows explicit discard once and revokes approvals when application quit is canceled", async () => {
    await invoke(TEXT_EDITOR_IPC.setDirty, true);
    mocks.showMessageBoxSync.mockReturnValue(1);
    expect(manager.allowQuit()).toBe(true);
    mocks.showMessageBoxSync.mockClear();
    expect(manager.allowQuit()).toBe(true);
    expect(mocks.showMessageBoxSync).not.toHaveBeenCalled();
    manager.cancelQuit();
    mocks.showMessageBoxSync.mockReturnValue(0);
    const close = cancelableEvent();
    currentWindow().emit("close", close);
    expect(close.preventDefault).toHaveBeenCalledTimes(1);
    mocks.showMessageBoxSync.mockReturnValue(1);
    currentWindow().emit("close", cancelableEvent());
    mocks.showMessageBoxSync.mockClear();
    const unload = cancelableEvent();
    currentWindow().webContents.emit("will-prevent-unload", unload);
    expect(unload.preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.showMessageBoxSync).not.toHaveBeenCalled();
  });

  it("rejects symbolic links without replacing the link or modifying its target", async () => {
    const target = join(directory, "original.txt");
    const link = join(directory, "linked.txt");
    await writeFile(target, "original");
    await symlink(target, link);
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [link] });
    expect(await invoke(TEXT_EDITOR_IPC.openFile)).toMatchObject({ ok: false, error: expect.stringMatching(/symbolic link/u) });
    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: link });
    expect(await invoke(TEXT_EDITOR_IPC.save, { text: "replacement", saveAs: true })).toMatchObject({ ok: false, error: expect.stringMatching(/symbolic link/u) });
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readFile(target, "utf8")).toBe("original");
    expect((await readdir(directory)).sort()).toEqual(["linked.txt", "original.txt"]);
  });

  it("disposes windows and unregisters the dedicated handlers", async () => {
    const event = eventFor();
    const handler = mocks.handlers.get(TEXT_EDITOR_IPC.getDocument);
    manager.dispose();
    expect(mocks.handlers.size).toBe(0);
    expect(currentWindow().isDestroyed()).toBe(true);
    expect(await handler?.(event)).toMatchObject({ ok: false });
  });
});


it("opens a main-owned configuration path and saves without asking for a new destination", async () => {
  const path = join(directory, "ghostty-config");
  await writeFile(path, "foreground = #abcdef\n", { mode: 0o600 });
  await manager.openLocalFile(path, "ini");
  const count = mocks.windows.length;
  await manager.openLocalFile(path, "ini");
  expect(mocks.windows.length).toBe(count);
  expect(await mocks.handlers.get(TEXT_EDITOR_IPC.getDocument)!(eventFor())).toMatchObject({
    ok: true, value: { title: "ghostty-config", language: "ini", text: "foreground = #abcdef\n" },
  });
  expect(await mocks.handlers.get(TEXT_EDITOR_IPC.save)!(eventFor(), { text: "foreground = #123456\n", saveAs: false }))
    .toMatchObject({ ok: true });
  expect(await readFile(path, "utf8")).toBe("foreground = #123456\n");
  expect(await invoke(TEXT_EDITOR_IPC.save, { text: "foreground = #654321\n", saveAs: false }))
    .toMatchObject({ ok: true });
  expect(await readFile(path, "utf8")).toBe("foreground = #654321\n");
  expect(mocks.showSaveDialog).not.toHaveBeenCalled();
});

it("coalesces overlapping requests to open the same main-owned configuration", async () => {
  const path = join(directory, "ghostty-config");
  await writeFile(path, "theme = Original\n");
  const count = mocks.windows.length;
  await Promise.all([manager.openLocalFile(path, "ini"), manager.openLocalFile(path, "ini")]);
  expect(mocks.windows.length).toBe(count + 1);
});

it("preserves external configuration changes and unsaved edits until Save As is chosen", async () => {
  const path = join(directory, "ghostty-config");
  await writeFile(path, "theme = Original\n");
  await manager.openLocalFile(path, "ini");
  await invoke(TEXT_EDITOR_IPC.setDirty, true);
  await writeFile(path, "theme = Changed from Settings\n");

  expect(await invoke(TEXT_EDITOR_IPC.save, { text: "theme = Original\nforeground = #abcdef\n", saveAs: false }))
    .toMatchObject({ ok: false, error: expect.stringMatching(/changed outside the editor.*Save As/u) });
  expect(await readFile(path, "utf8")).toBe("theme = Changed from Settings\n");
  expect(await invoke(TEXT_EDITOR_IPC.getDocument)).toMatchObject({ ok: true, value: { text: "theme = Original\n" } });
  expect(await readdir(directory)).toEqual(["ghostty-config"]);
  expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  const close = cancelableEvent();
  currentWindow().emit("close", close);
  expect(close.preventDefault).toHaveBeenCalledOnce();

  // The native Save As dialog is the user's explicit destination/overwrite choice.
  mocks.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: path });
  expect(await invoke(TEXT_EDITOR_IPC.save, { text: "theme = Explicit replacement\n", saveAs: true }))
    .toMatchObject({ ok: true });
  expect(await readFile(path, "utf8")).toBe("theme = Explicit replacement\n");
  expect(await invoke(TEXT_EDITOR_IPC.save, { text: "theme = Next edit\n", saveAs: false }))
    .toMatchObject({ ok: true });
});

it("does not recreate a managed file deleted while its editor was open", async () => {
  const path = join(directory, "ghostty-config");
  await writeFile(path, "theme = Original\n");
  await manager.openLocalFile(path, "ini");
  await rm(path);
  expect(await invoke(TEXT_EDITOR_IPC.save, { text: "theme = Edited\n", saveAs: false }))
    .toMatchObject({ ok: false, error: expect.stringMatching(/changed outside the editor/u) });
  await expect(lstat(path)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readdir(directory)).toEqual([]);
});
