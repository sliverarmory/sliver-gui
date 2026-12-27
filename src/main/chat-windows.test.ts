// @vitest-environment node
import type { EventEmitter } from "node:events";
import type { BrowserWindow, BrowserWindowConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectedSnapshot, type SliverSnapshot } from "../shared/contracts.js";
import { ChatWindows } from "./chat-windows.js";

const mocks = vi.hoisted(() => ({ windows: [] as FakeWindow[], load: vi.fn(async (_url: string) => undefined) }));
interface FakeWindow extends EventEmitter {
  readonly options: BrowserWindowConstructorOptions;
  destroyed: boolean;
  minimized: boolean;
  webContents: EventEmitter & { id: number; isDestroyed(): boolean };
  show: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  isDestroyed(): boolean;
  destroy(): void;
}
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  return { BrowserWindow: class extends EventEmitter {
    destroyed = false;
    minimized = false;
    webContents = Object.assign(new EventEmitter(), { id: mocks.windows.length + 100, isDestroyed: () => this.destroyed });
    show = vi.fn();
    focus = vi.fn();
    restore = vi.fn(() => { this.minimized = false; });
    constructor(readonly options: BrowserWindowConstructorOptions) { super(); mocks.windows.push(this); }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return this.minimized; }
    loadURL(url: string) { return mocks.load(url); }
    destroy() { this.destroyed = true; this.emit("closed"); }
  } };
});

const source = { contentsId: 1, rendererProcessId: 5, rendererFrameToken: "source-frame" };
const input = { connectionEpoch: 12, connectionIncarnation: 2 };
let snapshots: Map<number, SliverSnapshot>;
let sourceAvailable: boolean;
let stopping: boolean;
let manager: ChatWindows;
let prepare: ReturnType<typeof vi.fn<(window: BrowserWindow, sourceId: number) => void>>;

function snapshot(epoch = 12, incarnation = 2): SliverSnapshot {
  return { ...disconnectedSnapshot(), connection: { ...disconnectedSnapshot().connection, status: "connected", epoch, incarnation } };
}
beforeEach(() => {
  mocks.windows.length = 0;
  mocks.load.mockReset().mockResolvedValue(undefined);
  snapshots = new Map([[1, snapshot()]]);
  sourceAvailable = true;
  stopping = false;
  prepare = vi.fn((window: BrowserWindow, sourceId: number) => {
    const inherited = structuredClone(snapshots.get(sourceId)!);
    inherited.connection.incarnation = 1;
    snapshots.set(window.webContents.id, inherited);
    window.on("closed", () => snapshots.delete(window.webContents.id));
  });
  manager = new ChatWindows({
    rendererUrl: "sliver://app/index.html", preloadPath: "/preload.cjs", snapshot: id => snapshots.get(id)!,
    resolveSource: identity => sourceAvailable && identity.contentsId === source.contentsId &&
      identity.rendererProcessId === source.rendererProcessId && identity.rendererFrameToken === source.rendererFrameToken
      ? { isDestroyed: () => false, webContents: { isDestroyed: () => false } } as BrowserWindow : undefined,
    prepareWindow: prepare, isStopping: () => stopping, isDark: () => true, icon: () => "/icon.png",
  });
});

describe("dedicated chat windows", () => {
  it("inherits only the authenticated source pool and reuses its existing window", async () => {
    await expect(manager.open(source, input)).resolves.toEqual({ ok: true });
    const window = mocks.windows[0]!;
    expect(prepare).toHaveBeenCalledExactlyOnceWith(window, 1);
    expect(mocks.load).toHaveBeenCalledExactlyOnceWith("sliver://app/index.html?surface=chat");
    expect(window.options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, preload: "/preload.cjs" });
    window.minimized = true;
    await expect(manager.open(source, input)).resolves.toEqual({ ok: true });
    expect(mocks.windows).toHaveLength(1);
    expect(window.restore).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledTimes(2);
  });

  it("rejects stale frames, connection bindings, disconnected sources and shutdown before creating a window", async () => {
    await expect(manager.open({ ...source, rendererFrameToken: "other-frame" }, input)).resolves.toMatchObject({ ok: false });
    await expect(manager.open(source, { ...input, connectionEpoch: 13 })).resolves.toMatchObject({ ok: false });
    await expect(manager.open(source, { ...input, connectionIncarnation: 3 })).resolves.toMatchObject({ ok: false });
    snapshots.set(1, disconnectedSnapshot());
    await expect(manager.open(source, input)).resolves.toMatchObject({ ok: false });
    snapshots.set(1, snapshot());
    sourceAvailable = false;
    await expect(manager.open(source, input)).resolves.toMatchObject({ ok: false });
    sourceAvailable = true;
    stopping = true;
    await expect(manager.open(source, input)).resolves.toMatchObject({ ok: false });
    expect(mocks.windows).toHaveLength(0);
  });

  it("keeps the original chat bound when its source reconnects to another pool", async () => {
    await manager.open(source, input);
    const first = mocks.windows[0]!;
    snapshots.set(1, snapshot(13, 3));
    await manager.open(source, { connectionEpoch: 13, connectionIncarnation: 3 });
    expect(mocks.windows).toHaveLength(2);
    expect(snapshots.get(first.webContents.id)?.connection.epoch).toBe(12);
    expect(first.isDestroyed()).toBe(false);
    snapshots.set(1, disconnectedSnapshot());
    expect(snapshots.get(first.webContents.id)?.connection.epoch).toBe(12);
    expect(first.isDestroyed()).toBe(false);
  });

  it("does not reuse a chat window whose own connection was disconnected", async () => {
    await manager.open(source, input);
    const previous = mocks.windows[0]!;
    snapshots.set(previous.webContents.id, disconnectedSnapshot());
    await manager.open(source, input);
    expect(previous.isDestroyed()).toBe(true);
    expect(mocks.windows).toHaveLength(2);
  });

  it("retires a window if its source connection cannot be inherited", async () => {
    prepare.mockImplementationOnce((window) => {
      snapshots.set(window.webContents.id, disconnectedSnapshot());
      window.on("closed", () => snapshots.delete(window.webContents.id));
    });
    await expect(manager.open(source, input)).resolves.toEqual({ ok: false, error: "The chat connection could not be inherited" });
    expect(mocks.windows[0]!.isDestroyed()).toBe(true);
    expect(mocks.load).not.toHaveBeenCalled();
    await expect(manager.open(source, input)).resolves.toEqual({ ok: true });
    expect(mocks.windows).toHaveLength(2);
  });

  it("coalesces concurrent launches while the renderer loads", async () => {
    let finish!: () => void;
    mocks.load.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(undefined); }));
    const first = manager.open(source, input);
    const second = manager.open(source, input);
    expect(mocks.windows).toHaveLength(1);
    finish();
    await expect(first).resolves.toEqual({ ok: true });
    await expect(second).resolves.toEqual({ ok: true });
  });

  it("retires failures, crashes and closed windows so they can reopen", async () => {
    mocks.load.mockRejectedValueOnce(new Error("load failed"));
    await expect(manager.open(source, input)).resolves.toEqual({ ok: false, error: "load failed" });
    expect(mocks.windows[0]!.isDestroyed()).toBe(true);
    await manager.open(source, input);
    mocks.windows[1]!.webContents.emit("render-process-gone");
    expect(mocks.windows[1]!.isDestroyed()).toBe(true);
    await manager.open(source, input);
    mocks.windows[2]!.destroy();
    await manager.open(source, input);
    expect(mocks.windows).toHaveLength(4);
    manager.dispose();
    expect(mocks.windows.every(window => window.isDestroyed())).toBe(true);
    expect(snapshots.size).toBe(1);
  });

  it("does not show a window closed while loading", async () => {
    let finish!: () => void;
    mocks.load.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(undefined); }));
    const opening = manager.open(source, input);
    const window = mocks.windows[0]!;
    window.destroy();
    finish();
    await expect(opening).resolves.toMatchObject({ ok: false });
    expect(window.show).not.toHaveBeenCalled();
  });
});
