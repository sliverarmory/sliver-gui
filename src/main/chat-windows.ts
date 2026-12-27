import { BrowserWindow } from "electron";
import type { ChatConnectionInput } from "../shared/chat-contracts.js";
import type { OperationResult, SliverSnapshot } from "../shared/contracts.js";
import type { TrustedWindowIdentity } from "./ipc.js";
import { chatWindowOptions } from "./window-options.js";

interface ChatWindowOptions {
  rendererUrl: string;
  preloadPath: string;
  resolveSource(source: TrustedWindowIdentity): BrowserWindow | undefined;
  snapshot(contentsId: number): SliverSnapshot;
  prepareWindow(window: BrowserWindow, sourceContentsId: number): void;
  isStopping(): boolean;
  isDark(): boolean;
  icon(): string | undefined;
}

interface ChatWindowRecord {
  window: BrowserWindow;
  ready: Promise<OperationResult>;
}

/** One independently connected chat window for each pooled server identity. */
export class ChatWindows {
  private readonly windows = new Map<number, ChatWindowRecord>();

  constructor(private readonly options: ChatWindowOptions) {}

  async open(source: TrustedWindowIdentity, input: ChatConnectionInput): Promise<OperationResult> {
    let created: BrowserWindow | undefined;
    try {
      if (this.options.isStopping()) throw new Error("Chat is unavailable while the application is closing");
      const sourceWindow = this.options.resolveSource(source);
      if (!sourceWindow || sourceWindow.isDestroyed() || sourceWindow.webContents.isDestroyed()) {
        throw new Error("Open chat from an available workspace window");
      }
      const connection = this.options.snapshot(source.contentsId).connection;
      if (!this.usable(connection) || connection.epoch !== input.connectionEpoch || connection.incarnation !== input.connectionIncarnation) {
        throw new Error("The chat connection changed; refresh before opening sIRC");
      }
      const epoch = input.connectionEpoch;
      const existing = this.windows.get(epoch);
      if (existing) {
        const window = existing.window;
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          const bound = this.options.snapshot(window.webContents.id).connection;
          if (this.usable(bound) && bound.epoch === epoch) {
            const ready = await existing.ready;
            if (ready.ok) {
              if (this.options.isStopping() || window.isDestroyed() || window.webContents.isDestroyed()) {
                return { ok: false, error: "The chat window closed before it was ready" };
              }
              this.show(window);
            }
            return ready;
          }
          window.destroy();
        }
        if (this.windows.get(epoch) === existing) this.windows.delete(epoch);
      }

      const window = new BrowserWindow(chatWindowOptions(
        this.options.preloadPath, process.platform, this.options.icon(), this.options.isDark(),
      ));
      created = window;
      const record: ChatWindowRecord = { window, ready: Promise.resolve({ ok: true }) };
      this.windows.set(epoch, record);
      const retire = (): void => {
        if (this.windows.get(epoch) === record) this.windows.delete(epoch);
      };
      const destroy = (): void => { retire(); if (!window.isDestroyed()) window.destroy(); };
      window.on("closed", retire);
      window.webContents.on("render-process-gone", destroy);
      window.webContents.on("did-fail-load", (_event, _code, _description, _url, isMainFrame) => {
        if (isMainFrame) destroy();
      });
      // trackWindow synchronously registers and inherits the source's exact pool.
      // Later source navigation or disconnect cannot rebind this window.
      this.options.prepareWindow(window, source.contentsId);
      if (this.options.snapshot(window.webContents.id).connection.epoch !== epoch) {
        throw new Error("The chat connection could not be inherited");
      }
      const url = new URL(this.options.rendererUrl);
      url.searchParams.set("surface", "chat");
      record.ready = (async (): Promise<OperationResult> => {
        try {
          await window.loadURL(url.href);
          if (this.options.isStopping() || window.isDestroyed() || window.webContents.isDestroyed()) {
            throw new Error("The chat window closed before it was ready");
          }
          this.show(window);
          return { ok: true };
        } catch (error) {
          destroy();
          return { ok: false, error: error instanceof Error ? error.message : "The chat window could not be opened" };
        }
      })();
      return record.ready;
    } catch (error) {
      if (created && !created.isDestroyed()) created.destroy();
      return { ok: false, error: error instanceof Error ? error.message : "The chat window could not be opened" };
    }
  }

  dispose(): void {
    for (const { window } of this.windows.values()) if (!window.isDestroyed()) window.destroy();
    this.windows.clear();
  }

  private usable(connection: SliverSnapshot["connection"]): boolean {
    return ["connected", "degraded", "reconnecting"].includes(connection.status) &&
      Number.isSafeInteger(connection.epoch) && Number.isSafeInteger(connection.incarnation);
  }

  private show(window: BrowserWindow): void {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
}
