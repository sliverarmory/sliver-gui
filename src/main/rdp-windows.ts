import { createRdpSocksTransport, type RdpSocksTransport, type RdpSocksProxyLease } from "./rdp-socks-transport.js";
import { importRdpProfiles, rdpImportPaths } from "./rdp-profile-importer.js";
import { createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, type IpcMainEvent, type IpcMainInvokeEvent, type MessagePortMain } from "electron";
import { parseApplicationSettingsUpdateInput, resolveApplicationLanguage, type ApplicationSettingsState, type ApplicationSettingsUpdateInput } from "../shared/application-settings-contracts.js";
import type { OperationResult } from "../shared/contracts.js";
import { RDP_IPC, RDP_MAX_CLIPBOARD_BYTES, RDP_MAX_CONTROL_BYTES, RDP_MAX_DISPLAY_CREDIT_BYTES, RDP_MAX_SESSIONS, type RdpImportResult, type RdpSocks5Proxy, type RdpSocks5Session, type RdpAttachment, type RdpConnectInput, type RdpCursor, type RdpCursorDelivery, type RdpFileTransferProgress, type RdpPendingConnection, type RdpTab, type RdpWindowState } from "../shared/rdp-contracts.js";
import { parseRdpConnect, parseRdpOptions, parseRdpProfile, parseRdpProxyPassword, parseRdpSavePreview, parseRdpViewerMessage, rdpBoolean, rdpPassword, rdpRecord, rdpString } from "../shared/rdp-validation.js";
import { normalizeRdpPreview } from "./rdp-preview.js";
import { readRdpClipboardFiles, type RdpLocalClipboardFiles, type RdpClipboardStaging } from "./rdp-file-clipboard.js";
import { RdpFileTransfer } from "./rdp-file-transfer.js";
import { RdpRuntime, type RdpRuntimeEvent } from "./rdp-runtime.js";
import { RdpStore } from "./rdp-store.js";
import type { RdpTemporaryRoute } from "./rdp-temporary-route.js";
import { isSameRendererDocument } from "./security.js";
import { rdpWindowOptions } from "./window-options.js";
import { nativeMessagesForLanguage } from "./native-messages.js";

export interface RdpRuntimeFactory {
  resolve: () => Promise<string>;
  create: (executable: string, receive: (event: RdpRuntimeEvent) => void, exited: (code: string) => void) => Pick<RdpRuntime, "send" | "stop">;
}

interface RdpWindowsOptions {
  rendererUrl: string;
  preloadPath: string;
  icon?: string;
  store: RdpStore;
  listSocksProxies?: () => readonly RdpSocks5Proxy[];
  listSocksSessions?: () => readonly RdpSocks5Session[];
  startSessionProxy?: (sessionId: string) => Promise<RdpSocks5Proxy>;
  leaseSocksProxy?: (id: string) => RdpSocksProxyLease;
  openNetworkManager?: () => void | Promise<void>;
  resolveRuntime: () => Promise<string>;
  createRuntime?: RdpRuntimeFactory["create"];
  getApplicationSettings: () => ApplicationSettingsState;
  updateApplicationSettings: (input: ApplicationSettingsUpdateInput) => Promise<OperationResult<ApplicationSettingsState>>;
  prepareWindow: (window: BrowserWindow) => void;
  isQuitting?: () => boolean;
}
interface Session {
  tab: RdpTab;
  files?: RdpFileTransfer;
  localFiles?: boolean;
  runtime?: Pick<RdpRuntime, "send" | "stop">;
  route?: RdpTemporaryRoute;
  socksRoute?: RdpSocksTransport;
  socksAbort?: AbortController;
  routeClose?: Promise<void>;
  port?: MessagePortMain;
  captured: boolean;
  outstanding: Map<number, number>;
  displayBytes: number;
  lastSeq: number;
  cursor: { shape?: RdpCursor; position?: RdpCursor; shapeDirty: boolean; positionDirty: boolean; sequence: number;
    outstanding?: number; lastKind?: "shape" | "position" };
  reconnectSize?: { width: number; height: number };
  lastResize?: { width: number; height: number; scaleFactor: number };
  clipboardSync: { generation: number; remoteRevision: number; receivedRevision: number; localSignature?: string; busy: boolean; draining?: boolean };
  pendingClipboard?: { attempt: number; expires: number; timer: ReturnType<typeof setTimeout>; resolve: () => void; reject: (error: Error) => void;
    automatic: boolean; localSignature?: string; remoteRevision: number; receiving?: boolean; files?: boolean };
  certificate?: { requestId: string; fingerprint: string; timer: ReturnType<typeof setTimeout> };
  connectTimer?: ReturnType<typeof setTimeout>;
}
interface AttachmentTicket extends RdpAttachment { expires: number; frameToken: string; contentsId: number }
const channels = Object.values(RDP_IPC).filter((channel) => channel !== RDP_IPC.profilesImported && channel !== RDP_IPC.stateChanged && channel !== RDP_IPC.fileTransferProgress && channel !== RDP_IPC.applicationSettingsChanged && channel !== RDP_IPC.openStream);
const overridableCertificateReasons = new Set(["unknownIssuer", "expired", "notValidYet", "nameMismatch", "pinMismatch"]);
const certificateReasons: Record<string, string> = {
  unknownIssuer: "The server certificate is self-signed or its issuer is not trusted.",
  expired: "The server certificate has expired.", notValidYet: "The server certificate is not yet valid.",
  nameMismatch: "The certificate name does not match the requested host.",
  pinMismatch: "The server certificate has changed since it was trusted.",
  hardFailure: "The server certificate failed cryptographic validation and cannot be accepted.",
};
const clipboardErrors: Record<string, string> = {
  "clipboard-unavailable": "The remote clipboard changed or its text is no longer available. Copy the remote text again, then retry Receive.",
  "clipboard-invalid": "The remote clipboard did not return valid Unicode text. Copy the remote text again, then retry Receive.",
  "clipboard-too-large": "The remote clipboard text exceeds the 1 MiB limit. Copy a smaller selection, then retry Receive.",
};
function token(): string { return randomBytes(32).toString("base64url"); }
function clipboardSignature(text: string): string { return createHash("sha256").update(text).digest("base64"); }

/** Main owns direct sessions and the lifetime of temporary Sliver-backed routes. */
export class RdpWindows {
  readonly #options: RdpWindowsOptions;
  readonly #sessions = new Map<string, Session>();
  readonly #tickets = new Map<string, AttachmentTicket>();
  readonly #stagedFiles = new Set<RdpClipboardStaging>();
  readonly #fileDownloads = new Set<Promise<void>>();
  #stagedBytes = 0;
  #stagedCount = 0;
  #cleanup: Promise<void> | undefined;
  #window: BrowserWindow | undefined;
  #activeTabId: string | undefined;
  #disposed = false;
  #connectBusy = false;
  #importBusy = false;
  #sessionProxyBusy = false;
  #rendererReady = false;
  readonly #importResults: RdpImportResult[] = [];
  #networkTimer: ReturnType<typeof setInterval> | undefined;
  #networkSnapshot = "";
  #temporaryOpening = false;
  #temporaryPreparation: Promise<void> | undefined;
  #routeGeneration = 0;
  #pendingConnection: { connection: RdpPendingConnection; route: RdpTemporaryRoute } | undefined;
  #routeTimer: ReturnType<typeof setInterval> | undefined;
  readonly #routeCleanup = new Set<Promise<void>>();
  #clipboardTimer: ReturnType<typeof setInterval> | undefined;
  readonly #streamListener = (event: IpcMainEvent, raw: unknown): void => {
    try { this.#openStream(event, raw); } catch { for (const port of event.ports) port.close(); }
  };

  constructor(options: RdpWindowsOptions) {
    this.#options = options;
    if (options.listSocksProxies || options.listSocksSessions) {
      const networkSnapshot = (): string => JSON.stringify([options.listSocksProxies?.() ?? [], options.listSocksSessions?.() ?? []]);
      this.#networkSnapshot = networkSnapshot();
      this.#networkTimer = setInterval(() => {
        const inventory = networkSnapshot();
        if (inventory !== this.#networkSnapshot) { this.#networkSnapshot = inventory; this.#publish(); }
      }, 1000);
      this.#networkTimer.unref();
    }
    for (const channel of channels) ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      try {
        this.#requireSender(event);
        if (channel === RDP_IPC.getApplicationSettings) {
          if (args.length) throw new Error("Invalid RDP request");
          return options.getApplicationSettings();
        }
        if (channel === RDP_IPC.updateApplicationSettings) {
          if (args.length !== 1) throw new Error("Invalid RDP request");
          return await options.updateApplicationSettings(parseApplicationSettingsUpdateInput(args[0]));
        }
        const value = await this.#invoke(channel, event, args);
        return value === undefined ? { ok: true } : { ok: true, value };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "RDP operation failed" };
      }
    });
    ipcMain.on(RDP_IPC.openStream, this.#streamListener);
  }

  #copy() {
    return nativeMessagesForLanguage(resolveApplicationLanguage(this.#options.getApplicationSettings()));
  }

  refreshLanguage(): void {
    if (this.#window && !this.#window.isDestroyed()) this.#window.setTitle(this.#copy().remoteDesktop);
  }

  async open(): Promise<void> {
    if (this.#disposed) throw new Error("RDP is shutting down");
    if (this.#window && !this.#window.isDestroyed()) { this.#window.show(); this.#window.focus(); return; }
    const window = new BrowserWindow(rdpWindowOptions(this.#options.preloadPath, process.platform, this.#options.icon, nativeTheme.shouldUseDarkColors));
    window.setTitle(this.#copy().remoteDesktop);
    let loaded = false;
    this.#window = window; this.#rendererReady = false;
    this.#options.prepareWindow(window);
    window.on("blur", () => this.#releaseInputs());
    window.on("minimize", () => this.#releaseInputs());
    window.on("close", (event) => {
      this.#closeTemporaryConnections();
      if (this.#disposed || this.#options.isQuitting?.() || ![...this.#sessions.values()].some((session) => session.runtime)) return;
      // Preserve explicit disconnect semantics and make sessions reachable from File > RDP.
      event.preventDefault(); this.#detachAll(); window.hide();
    });
    window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
      if (loaded && !isInPlace && isMainFrame) { this.#rendererReady = false; this.#detachAll(); }
    });
    window.webContents.on("render-process-gone", () => this.#detachAll());
    window.webContents.on("before-input-event", (_event, input) => {
      // Always leave an escape route and let the renderer release remote modifiers.
      const escapeCapture = input.control && input.alt && input.key === "Escape";
      if (escapeCapture) this.#releaseInputs();
      window.webContents.setIgnoreMenuShortcuts(!escapeCapture && [...this.#sessions.values()].some((session) => session.captured));
    });
    window.once("closed", () => {
      this.#detachAll();
      for (const session of this.#sessions.values()) if (session.tab.state === "connecting" && !session.runtime) this.#disconnect(session);
      if (this.#window === window) this.#window = undefined;
    });
    window.once("ready-to-show", () => window.show());
    try { await window.loadURL(this.#options.rendererUrl); loaded = true; } catch (error) { window.destroy(); throw error; }
  }

  async openFiles(paths: readonly string[]): Promise<void> {
    const selected = rdpImportPaths(paths);
    await this.open();
    const result = await this.#importFiles(selected, () => { if (this.#disposed) throw new Error("RDP is shutting down"); });
    this.#importResults.push(result);
    this.#flushImports();
  }

  #flushImports(): void {
    const window = this.#window;
    if (!this.#rendererReady || !window || window.isDestroyed() || window.webContents.isDestroyed()) return;
    for (const result of this.#importResults.splice(0)) window.webContents.send(RDP_IPC.profilesImported, result);
  }

  async #importFiles(paths: readonly string[], assertCurrent: () => void): Promise<RdpImportResult> {
    if (this.#importBusy) throw new Error("An RDP import is already in progress");
    this.#importBusy = true;
    try {
      const result = await importRdpProfiles(paths, this.#options.store, assertCurrent);
      this.#publish(); return result;
    } finally { this.#importBusy = false; }
  }

  restoreRetainedWindow(): boolean {
    const window = this.#window;
    if (this.#disposed || !window || window.isDestroyed() || window.isVisible()) return false;
    window.show(); window.focus(); return true;
  }

  /** Admit one main-owned route before opening the credentials dialog. */
  async openTemporary(prepare: () => Promise<{ label: string; route: RdpTemporaryRoute }>): Promise<void> {
    if (this.#disposed) throw new Error("RDP is shutting down");
    if (this.#temporaryOpening || this.#pendingConnection) throw new Error("Finish or cancel the pending RDP connection first");
    if (this.#connectBusy || this.#sessions.size >= RDP_MAX_SESSIONS) throw new Error("Close an RDP tab before opening another connection");
    this.#temporaryOpening = true;
    const generation = this.#routeGeneration;
    let finished!: () => void;
    this.#temporaryPreparation = new Promise<void>((resolve) => { finished = resolve; });
    let route: RdpTemporaryRoute | undefined;
    try {
      const prepared = await prepare();
      route = prepared.route;
      if (this.#disposed || generation !== this.#routeGeneration || !route.isActive()) throw new Error("The temporary RDP connection was canceled");
      const connection = { id: randomUUID(), label: rdpString(prepared.label, 120), host: route.host, port: route.port };
      if (connection.host !== "127.0.0.1" || !Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535) throw new Error("Invalid temporary RDP endpoint");
      this.#pendingConnection = { connection, route };
      this.#watchRoutes();
      await this.open();
      if (this.#disposed || this.#pendingConnection?.route !== route || !route.isActive()) throw new Error("The Windows session is no longer available");
      this.#publish();
    } catch (error) {
      if (this.#pendingConnection?.route === route) this.#pendingConnection = undefined;
      if (route) await this.#closeRoute(route);
      this.#publish();
      throw error;
    } finally { this.#temporaryOpening = false; finished(); this.#temporaryPreparation = undefined; }
  }

  state(): RdpWindowState {
    return { socks5Proxies: this.#options.listSocksProxies?.() ?? [], socks5Sessions: this.#options.listSocksSessions?.() ?? [],
      tabs: [...this.#sessions.values()].map((session) => session.tab), profiles: this.#options.store.profiles(),
      ...(this.#activeTabId === undefined ? {} : { activeTabId: this.#activeTabId }),
      ...(this.#pendingConnection === undefined ? {} : { pendingConnection: this.#pendingConnection.connection }),
      maxSessions: RDP_MAX_SESSIONS, securePersistenceAvailable: this.#options.store.securePersistenceAvailable() };
  }

  async #invoke(channel: string, event: IpcMainInvokeEvent, args: unknown[]): Promise<unknown> {
    const noArgs = channel === RDP_IPC.getState || channel === RDP_IPC.toggleFullscreen || channel === RDP_IPC.importProfiles || channel === RDP_IPC.openNetworkManager;
    if (args.length !== (noArgs ? 0 : 1)) throw new Error("Invalid RDP request");
    const raw = args[0];
    switch (channel) {
      case RDP_IPC.getState: this.#rendererReady = true; setImmediate(() => this.#flushImports()); return this.state();
      case RDP_IPC.openNetworkManager:
        if (!this.#options.openNetworkManager) throw new Error("Connect an operator workspace to open Networking");
        this.#releaseInputs();
        await this.#options.openNetworkManager(); return undefined;
      case RDP_IPC.startSessionProxy: {
        if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(raw)) throw new Error("Invalid RDP session selection");
        if (!this.#options.startSessionProxy) throw new Error("Connect a Sliver workspace to use a session proxy");
        if (this.#sessionProxyBusy) throw new Error("A session proxy is already being prepared");
        this.#sessionProxyBusy = true;
        try {
          const proxy = await this.#options.startSessionProxy(raw);
          this.#requireSender(event);
          this.#publish(); return proxy;
        } finally { this.#sessionProxyBusy = false; }
      }
      case RDP_IPC.importProfiles: {
        if (this.#importBusy) throw new Error("An RDP import is already in progress");
        this.#importBusy = true;
        try {
          const selected = await dialog.showOpenDialog(this.#requireSender(event), {
            title: this.#copy().importRdpProfiles, filters: [{ name: this.#copy().remoteDesktop, extensions: ["rdp"] }], properties: ["openFile", "multiSelections"],
          });
          this.#requireSender(event);
          if (selected.canceled) return { canceled: true, items: [] };
          const result = await importRdpProfiles(selected.filePaths, this.#options.store, () => { this.#requireSender(event); });
          this.#publish(); return result;
        } finally { this.#importBusy = false; }
      }
      case RDP_IPC.importDroppedProfiles: return this.#importFiles(rdpImportPaths(raw), () => { this.#requireSender(event); });
      case RDP_IPC.connect: return this.#connect(parseRdpConnect(raw), event);
      case RDP_IPC.cancelTemporary: {
        const id = rdpString(raw, 80), pending = this.#pendingConnection;
        if (!pending || pending.connection.id !== id) throw new Error("The temporary RDP connection has expired");
        this.#pendingConnection = undefined; this.#publish();
        await this.#closeRoute(pending.route); return undefined;
      }
      case RDP_IPC.reconnect: {
        const input = rdpRecord(raw), session = this.#session(input["tabId"]);
        if (session.tab.temporary) throw new Error("Open RDP from Overview to start a new temporary connection");
        if (session.runtime) throw new Error("Disconnect this RDP session before reconnecting");
        const password = input["password"] === undefined ? undefined : rdpPassword(input["password"]);
        if (session.tab.signInMode === "remote-screen" && password !== undefined && password !== "") throw new Error("Enter the password on the remote screen");
        const proxyPassword = parseRdpProxyPassword(input["proxyPassword"], session.tab.networking);
        return this.#start(session, password, event, proxyPassword);
      }
      case RDP_IPC.disconnect: {
        const session = this.#session(raw); this.#disconnect(session); await session.routeClose; return undefined;
      }
      case RDP_IPC.closeTab: {
        const session = this.#session(raw); this.#disconnect(session); this.#sessions.delete(session.tab.id);
        this.#options.store.forgetSessionCredential(session.tab.id);
        if (this.#activeTabId === session.tab.id) this.#activeTabId = this.#sessions.keys().next().value;
        this.#publish(); await session.routeClose; return undefined;
      }
      case RDP_IPC.selectTab: {
        const session = this.#session(raw); this.#releaseInputs(); this.#activeTabId = session.tab.id; this.#publish(); return undefined;
      }
      case RDP_IPC.renameTab: {
        const input = rdpRecord(raw), session = this.#session(input["tabId"]);
        session.tab = { ...session.tab, label: rdpString(input["label"], 120) }; this.#publish(); return undefined;
      }
      case RDP_IPC.saveProfile: {
        const input = parseRdpProfile(raw);
        if (this.#ownsTemporaryEndpoint(input)) throw new Error("Temporary RDP endpoints cannot be saved as profiles");
        const profile = await this.#options.store.saveProfile(input); this.#publish(); return profile;
      }
      case RDP_IPC.savePreview: {
        const input = parseRdpSavePreview(raw), session = this.#session(input.tabId), profileId = session.tab.profileId;
        const requireCurrent = (): void => {
          this.#requireSender(event);
          if (this.#sessions.get(input.tabId) !== session || session.tab.attempt !== input.attempt || session.lastSeq === 0 ||
            !["active", "disconnected", "failed"].includes(session.tab.state)) throw new Error("RDP preview connection changed");
        };
        requireCurrent();
        if (!profileId) throw new Error("Save the RDP connection before its preview");
        await this.#options.store.savePreview(profileId, session.tab, normalizeRdpPreview(input.dataUrl), requireCurrent);
        this.#publish(); return undefined;
      }
      case RDP_IPC.deleteProfile: await this.#options.store.deleteProfile(rdpString(raw, 80)); this.#publish(); return undefined;
      case RDP_IPC.respondToCertificate: return this.#certificateDecision(raw);
      case RDP_IPC.attach: {
        const session = this.#session(raw), attachmentToken = token();
        for (const [key, ticket] of this.#tickets) if (ticket.expires < Date.now() || ticket.tabId === session.tab.id) this.#tickets.delete(key);
        const attachment = { tabId: session.tab.id, attempt: session.tab.attempt, attachmentToken };
        this.#tickets.set(attachmentToken, { ...attachment, expires: Date.now() + 15_000, frameToken: event.sender.mainFrame.frameToken, contentsId: event.sender.id });
        return attachment;
      }
      case RDP_IPC.setInputCapture: {
        const input = rdpRecord(raw), session = this.#session(input["tabId"]), captured = rdpBoolean(input["captured"]);
        if (captured) { this.#requireActive(session); if (!session.port) throw new Error("RDP viewer is not attached"); }
        session.captured = captured;
        if (!captured && session.tab.state === "active") session.runtime?.send({ type: "releaseAll" });
        this.#window?.webContents.setIgnoreMenuShortcuts(captured); return undefined;
      }
      case RDP_IPC.clipboard: {
        const input = rdpRecord(raw), session = this.#session(input["tabId"]);
        this.#requireActive(session);
        if (!session.tab.clipboard || !session.tab.clipboardReady) throw new Error("Clipboard is not available for this connection");
        if (input["direction"] === "send") {
          const attempt = session.tab.attempt;
          let files = await readRdpClipboardFiles();
          try {
            const text = files ? undefined : await clipboard.readText();
            this.#requireSender(event); this.#requireActive(session);
            if (session.tab.attempt !== attempt) throw new Error("RDP connection changed");
            if (files) { this.#sendFiles(session, files); files = undefined; }
            else this.#sendClipboard(session, text!);
          } finally { await files?.close(); }
        } else if (input["direction"] === "receive") {
          if (!session.tab.clipboardAvailable && !session.tab.clipboardFilesAvailable) throw new Error("The remote clipboard does not contain text or files");
          if (session.pendingClipboard || session.clipboardSync.draining) throw new Error("A clipboard request is already pending");
          await this.#requestClipboard(session, false);
        } else throw new Error("Invalid clipboard direction");
        return undefined;
      }
      case RDP_IPC.toggleFullscreen: {
        const window = this.#requireSender(event); this.#releaseInputs(); window.setFullScreen(!window.isFullScreen()); return undefined;
      }
      default: throw new Error("Unknown RDP operation");
    }
  }

  async #connect(input: RdpConnectInput, event: IpcMainInvokeEvent): Promise<RdpTab> {
    if (this.#connectBusy) throw new Error("An RDP connection is already being prepared");
    if (this.#temporaryOpening) throw new Error("An RDP route is being prepared");
    const pending = input.temporaryId === undefined ? undefined : this.#pendingConnection;
    if (input.temporaryId === undefined && this.#ownsTemporaryEndpoint(input)) throw new Error("Use the pending temporary RDP connection to connect to this endpoint");
    if (input.temporaryId !== undefined && (!pending || pending.connection.id !== input.temporaryId || !pending.route.isActive())) throw new Error("The temporary RDP connection has expired");
    if (pending && (input.host !== pending.connection.host || input.port !== pending.connection.port || input.profileId !== undefined || input.persistence !== "none" || input.networking !== undefined)) throw new Error("Temporary RDP connections cannot change destination or save credentials");
    if (this.#sessions.size + (!pending && this.#pendingConnection ? 1 : 0) >= RDP_MAX_SESSIONS) throw new Error("Close an RDP tab before opening another connection");
    this.#connectBusy = true;
    try {
      let profileId = input.profileId;
      if (profileId && !this.#options.store.profile(profileId)) throw new Error("RDP profile no longer exists");
      if (input.persistence === "secure" && !profileId) {
        profileId = (await this.#options.store.saveProfile({ ...parseRdpOptions(input), label: input.label, scaleMode: input.scaleMode })).id;
      }
      this.#requireSender(event);
      const id = randomUUID();
      const session: Session = { tab: { ...parseRdpOptions(input), id, attempt: 0, label: input.label, scaleMode: input.scaleMode,
        ...(pending ? { temporary: true } : {}),
        ...(profileId === undefined ? {} : { profileId }), state: "disconnected", clipboardReady: false, clipboardAvailable: false }, captured: false, outstanding: new Map(), displayBytes: 0, lastSeq: 0,
        cursor: { shapeDirty: false, positionDirty: false, sequence: 0 },
        clipboardSync: { generation: 0, remoteRevision: 0, receivedRevision: 0, busy: false } };
      session.files = new RdpFileTransfer((command) => session.runtime?.send(command), () => {
        this.#requireActive(session);
        if (this.#disposed || !session.runtime || !session.tab.clipboard || this.#sessions.get(id) !== session) throw new Error("Clipboard connection expired");
      }, (staging) => {
        this.#stagedFiles.add(staging);
      }, (files) => {
        const bytes = files.reduce((total, file) => total + file.size, 0);
        if (this.#stagedBytes + bytes > 1024 * 1024 * 1024 || this.#stagedCount + files.length > 1024) throw new Error("Clipboard file storage is full (1 GiB or 1024 files). Restart the app after pasting your downloaded files.");
        this.#stagedBytes += bytes; this.#stagedCount += files.length;
        return () => { this.#stagedBytes -= bytes; this.#stagedCount -= files.length; };
      }, (progress) => this.#publishFileTransfer(session, progress));
      if (input.password !== undefined && input.signInMode !== "remote-screen") await this.#options.store.saveCredential(profileId ?? id, session.tab, input.password, input.persistence);
      this.#requireSender(event);
      if (pending) {
        if (this.#pendingConnection !== pending || !pending.route.isActive()) throw new Error("The temporary RDP connection has expired");
        session.route = pending.route; this.#pendingConnection = undefined;
      }
      this.#sessions.set(id, session); this.#activeTabId = id;
      const initialAttempt = session.tab.attempt + 1;
      try { return await this.#start(session, input.password, event, input.proxyPassword); }
      catch (error) {
        // Credential lookup may fail before the first attempt increments.
        // Preserve a newer reconnect if its earlier startup completes later.
        if (this.#sessions.get(id) === session && session.tab.attempt <= initialAttempt) {
          this.#disconnect(session);
          this.#sessions.delete(id); this.#options.store.forgetSessionCredential(id);
          if (this.#activeTabId === id) this.#activeTabId = this.#sessions.keys().next().value;
        }
        this.#publish(); await session.routeClose; throw error;
      }
    } finally { this.#connectBusy = false; }
  }

  async #start(session: Session, suppliedPassword: string | undefined, event: IpcMainInvokeEvent, suppliedProxyPassword?: string): Promise<RdpTab> {
    if (session.runtime || session.tab.state === "connecting") throw new Error("RDP connection is already starting");
    let proxyPassword = parseRdpProxyPassword(suppliedProxyPassword, session.tab.networking);
    suppliedProxyPassword = undefined;
    let password = session.tab.signInMode === "remote-screen" ? "" : suppliedPassword ?? this.#options.store.credential(session.tab.profileId ?? session.tab.id, session.tab);
    if (password === undefined) throw new Error("Enter the password to connect");
    this.#detach(session);
    session.lastSeq = 0;
    delete session.lastResize;
    session.cursor = { shapeDirty: false, positionDirty: false, sequence: 0 };
    session.clipboardSync = { generation: session.clipboardSync.generation + 1, remoteRevision: 0, receivedRevision: 0, busy: false };
    const { review: _review, error: _error, fileTransfer: _fileTransfer, ...previous } = session.tab;
    session.tab = { ...previous, ...session.reconnectSize, attempt: previous.attempt + 1, state: "connecting", clipboardReady: false, clipboardAvailable: false, clipboardFilesAvailable: false, clipboardFilesSupported: false };
    this.#publish();
    const attempt = session.tab.attempt;
    let proxyLease: RdpSocksProxyLease | undefined;
    try {
      const executable = await this.#options.resolveRuntime();
      this.#requireSender(event);
      if (this.#disposed || !this.#sessions.has(session.tab.id) || session.tab.attempt !== attempt || session.tab.state !== "connecting") throw new Error("RDP connection was canceled");
      if (session.route && !session.route.isActive()) throw new Error("The Windows session is no longer available");
      if (session.tab.networking) {
        const networking = session.tab.networking;
        const abort = new AbortController(); session.socksAbort = abort;
        if (networking.kind === "socks5") proxyLease = this.#options.leaseSocksProxy?.(networking.proxyId);
        else {
          const authentication = networking.username === undefined ? undefined
            : { username: Buffer.from(networking.username, "utf8"), password: Buffer.from(proxyPassword!, "utf8") };
          proxyLease = { host: networking.host, port: networking.port, ...(authentication ? { authentication } : {}),
            signal: abort.signal, isActive: () => !abort.signal.aborted,
            release: () => { authentication?.username.fill(0); authentication?.password.fill(0); } };
        }
        proxyPassword = undefined;
        const lease = proxyLease;
        if (!lease) throw new Error("The selected SOCKS5 proxy is no longer available");
        const preparation = createRdpSocksTransport({ ...lease, signal: AbortSignal.any([lease.signal, abort.signal]) }, session.tab, (message) => {
          if (session.tab.attempt === attempt) this.#disconnect(session, message);
        });
        const settled = preparation.then(() => undefined, () => undefined);
        this.#routeCleanup.add(settled);
        void settled.then(() => this.#routeCleanup.delete(settled));
        let route: RdpSocksTransport;
        try { route = await preparation; } finally { lease.release(); proxyLease = undefined; }
        try {
          this.#requireSender(event);
          if (this.#disposed || this.#sessions.get(session.tab.id) !== session || session.tab.attempt !== attempt || session.tab.state !== "connecting" || !route.isActive()) throw new Error("RDP connection was canceled");
          session.socksRoute = route;
        } catch (error) { await this.#closeRoute(route); throw error; }
      }
      const createRuntime = this.#options.createRuntime ?? ((...args: ConstructorParameters<typeof RdpRuntime>) => new RdpRuntime(...args));
      const runtime = createRuntime(executable, (message) => {
        if (session.tab.attempt !== attempt || session.runtime !== runtime) return;
        if (message.type === "ready") {
          if (session.route && !session.route.isActive()) { password = undefined; this.#disconnect(session, "The Windows session is no longer available"); return; }
          if (session.socksRoute && !session.socksRoute.isActive()) { password = undefined; this.#disconnect(session, "The SOCKS5 proxy is no longer available"); return; }
          const { networking: _networking, ...options } = parseRdpOptions(session.tab);
          const pinnedFingerprint = session.tab.temporary ? undefined : this.#options.store.pin(session.tab);
          runtime.send({ type: "connect", ...options, password,
            ...(session.socksRoute ? { connectAddress: { host: session.socksRoute.host, port: session.socksRoute.port } } : {}),
            ...(pinnedFingerprint === undefined ? {} : { pinnedFingerprint }) });
          password = undefined;
          return;
        }
        this.#receive(session, message);
      }, (code) => {
        password = undefined;
        if (session.tab.attempt !== attempt || session.runtime !== runtime) return;
        delete session.runtime;
        this.#finish(session, code);
      });
      session.runtime = runtime;
      session.connectTimer = setTimeout(() => {
        if (session.tab.state === "active" || session.tab.attempt !== attempt) return;
        this.#disconnect(session, "Connection timed out");
      }, 90_000);
      session.connectTimer.unref();
      return session.tab;
    } catch (error) {
      password = undefined;
      if (session.tab.attempt === attempt && session.tab.state === "connecting") {
        this.#finish(session, error instanceof Error ? error.message : "RDP runtime could not start");
      }
      throw error;
    } finally {
      proxyPassword = undefined;
      proxyLease?.release();
    }
  }

  #receive(session: Session, message: RdpRuntimeEvent): void {
    switch (message.type) {
      case "frame": {
        if (message.seq <= session.lastSeq) throw new Error("RDP frame sequence repeated");
        session.lastSeq = message.seq;
        if (!session.port) { session.runtime?.send({ type: "ack", seq: message.seq }); return; }
        session.displayBytes += message.data.byteLength;
        if (session.displayBytes > RDP_MAX_DISPLAY_CREDIT_BYTES) throw new Error("RDP display credit exceeded");
        session.outstanding.set(message.seq, message.data.byteLength);
        session.port.postMessage(message); return;
      }
      case "cursor": {
        if (message.kind === "position") { session.cursor.position = message; session.cursor.positionDirty = true; }
        else { session.cursor.shape = message; session.cursor.shapeDirty = true; }
        this.#flushCursor(session); return;
      }
      case "state":
        if (message.state === "failed") { this.#disconnect(session, runtimeError(message.code ?? "session-failed")); return; }
        if (message.state === "disconnected") { this.#disconnect(session); return; }
        if (session.tab.state === message.state) return;
        session.tab = { ...session.tab, state: message.state };
        if (message.state === "active") { clearTimeout(session.connectTimer); session.runtime?.send({ type: "snapshot" }); }
        this.#publish(); return;
      case "certificate": {
        if (!message.requestId) throw new Error("Missing certificate challenge identity");
        const certificate = new X509Certificate(Buffer.from(message.certificateDer, "base64"));
        const fingerprint = certificate.fingerprint256.replaceAll(":", "").toLowerCase();
        if (fingerprint !== message.fingerprint) throw new Error("Certificate fingerprint mismatch");
        const canOverride = message.canOverride && overridableCertificateReasons.has(message.validationKind);
        clearTimeout(session.certificate?.timer);
        const timer = setTimeout(() => this.#disconnect(session, "Certificate approval expired"), 60_000); timer.unref();
        session.certificate = { requestId: message.requestId, fingerprint, timer };
        session.tab = { ...session.tab, state: "certificate-review", review: { token: token(), host: session.tab.host, port: session.tab.port,
          fingerprint, subject: certificate.subject, issuer: certificate.issuer, validFrom: certificate.validFrom, validTo: certificate.validTo,
          reason: certificateReasons[message.validationKind] ?? "The server certificate could not be verified.", canOverride, expiresAt: new Date(Date.now() + 60_000).toISOString() } };
        this.#publish(); return;
      }
      case "peerCertificate": return;
      case "clipboardReady":
        if (session.tab.clipboardReady) return;
        session.tab = { ...session.tab, clipboardReady: true }; this.#publish(); return;
      case "resizeFallback": {
        const size = session.reconnectSize;
        this.#disconnect(session, size
          ? `This server could not resize the desktop. Reconnect to apply the requested ${size.width}×${size.height} desktop size.`
          : "This server could not resize the desktop. Reconnect to try again.");
        return;
      }
      case "clipboardAvailable":
        if (message.available) session.clipboardSync.remoteRevision++;
        if (session.tab.clipboardAvailable === message.available) return;
        session.tab = { ...session.tab, clipboardAvailable: message.available }; this.#publish(); return;
      case "clipboardFilesCapability":
        session.tab = { ...session.tab, clipboardFilesSupported: message.supported }; this.#publish(); return;
      case "clipboardFilesAvailable":
        session.files?.receive(message);
        if (message.available) session.clipboardSync.remoteRevision++;
        session.tab = { ...session.tab, clipboardFilesAvailable: message.available }; this.#publish(); return;
      case "clipboardFilesError": {
        const previous = session.tab.fileTransfer;
        const offerFailed = session.files?.ownsOffer(message.requestId);
        session.files?.receive(message);
        if (offerFailed && session.localFiles && !session.pendingClipboard?.files) {
          delete session.localFiles;
          if (session.tab.fileTransfer === previous || session.tab.fileTransfer?.phase !== "failed") {
            session.tab = { ...session.tab, error: "The remote desktop could not accept the copied files. Copy the files again and retry Send." };
            this.#publish();
          }
        }
        return;
      }
      case "clipboardFiles": case "clipboardFileRequest": case "clipboardFileChunk": case "clipboardFileUploadProgress":
        session.files?.receive(message); return;
      case "clipboard": {
        if (session.clipboardSync.draining) { delete session.clipboardSync.draining; return; }
        const request = session.pendingClipboard;
        if (!request || request.receiving || request.files) return;
        request.receiving = true;
        void this.#writeClipboard(session, request, message.text);
        return;
      }
      case "error": {
        const reason = Object.hasOwn(clipboardErrors, message.code) ? clipboardErrors[message.code] : undefined;
        if (reason !== undefined) {
          if (session.pendingClipboard?.files) return;
          if (session.pendingClipboard) session.pendingClipboard.receiving = true;
          delete session.clipboardSync.draining;
          this.#cancelClipboard(session, reason);
          if (session.tab.clipboardAvailable) { session.tab = { ...session.tab, clipboardAvailable: false }; this.#publish(); }
          return;
        }
        this.#disconnect(session, runtimeError(message.code)); return;
      }
      case "terminated": this.#disconnect(session, message.code === "disconnected" ? undefined : runtimeError(message.code)); return;
      case "ready": return;
    }
  }

  async #certificateDecision(raw: unknown): Promise<void> {
    const input = rdpRecord(raw), reviewToken = rdpString(input["token"], 64), decision = input["decision"];
    if (decision !== "reject" && decision !== "once" && decision !== "pin") throw new Error("Invalid certificate decision");
    const session = [...this.#sessions.values()].find((item) => item.tab.review?.token === reviewToken);
    const review = session?.tab.review, challenge = session?.certificate;
    if (!session || !review || !challenge || !session.runtime || Date.parse(review.expiresAt) < Date.now()) throw new Error("Certificate approval expired");
    if (decision === "pin" && session.tab.temporary) throw new Error("Temporary RDP connections can only trust a certificate once");
    if (decision !== "reject" && !review.canOverride) throw new Error("This certificate cannot be accepted");
    clearTimeout(challenge.timer); delete session.certificate;
    const { review: _review, ...tab } = session.tab;
    session.tab = { ...tab, state: decision === "reject" ? "disconnected" : "authenticating" };
    if (decision === "pin") {
      try { await this.#options.store.savePin(session.tab, challenge.fingerprint); }
      catch { this.#disconnect(session, "The certificate pin could not be saved"); throw new Error("The certificate pin could not be saved. Reconnect and review the certificate again."); }
    }
    // Consume the review once, then recheck the exact connection attempt after persistence.
    if (session.tab.attempt !== tab.attempt || !session.runtime || this.#disposed) throw new Error("Certificate approval expired");
    session.runtime.send({ type: "trustDecision", requestId: challenge.requestId, accept: decision !== "reject" });
    if (decision === "reject") this.#disconnect(session);
    this.#publish();
  }

  #openStream(event: IpcMainEvent, raw: unknown): void {
    this.#requireSender(event);
    const input = rdpRecord(raw), attachmentToken = rdpString(input["attachmentToken"], 64), ticket = this.#tickets.get(attachmentToken);
    this.#tickets.delete(attachmentToken);
    if (event.ports.length !== 1 || !ticket || ticket.expires < Date.now() || ticket.contentsId !== event.sender.id || ticket.frameToken !== event.sender.mainFrame.frameToken) throw new Error("RDP attachment expired");
    const session = this.#session(ticket.tabId);
    if (session.tab.attempt !== ticket.attempt) throw new Error("RDP connection changed");
    this.#detach(session);
    const port = event.ports[0]!;
    session.port = port;
    port.on("message", ({ data }: { data: unknown }) => {
      if (session.port !== port || session.tab.attempt !== ticket.attempt) return;
      try {
        const message = parseRdpViewerMessage(data);
        if (message.type === "ack") {
          const bytes = session.outstanding.get(message.seq);
          if (bytes === undefined) throw new Error("Invalid RDP frame acknowledgment");
          session.outstanding.delete(message.seq); session.displayBytes -= bytes;
          session.runtime?.send(message); return;
        }
        if (message.type === "cursorAck") {
          if (session.cursor.outstanding !== message.seq) throw new Error("Invalid RDP cursor acknowledgment");
          delete session.cursor.outstanding;
          this.#flushCursor(session); return;
        }
        if (message.type === "releaseAll") {
          // Capture authority travels through setInputCapture IPC. A key release
          // on this independent port can arrive after a newer capture was granted.
          // Keep it ordered with subsequent key events without revoking that grant.
          if (session.tab.state === "active") session.runtime?.send(message);
          return;
        }
        if (message.type === "input") { this.#requireActive(session); if (!session.captured) return; }
        if (message.type === "resize") {
          this.#requireActive(session);
          session.reconnectSize = { width: message.width, height: message.height };
          const previous = session.lastResize;
          if (previous?.width === message.width && previous.height === message.height && previous.scaleFactor === message.scaleFactor) return;
          // Viewer reattachment and session state updates must not replay a resize.
          // A new explicit connection attempt resets this request history.
          session.lastResize = { width: message.width, height: message.height, scaleFactor: message.scaleFactor };
        }
        session.runtime?.send(message);
      } catch { this.#detach(session); }
    });
    port.on("close", () => { if (session.port === port) this.#detach(session); });
    port.start(); port.postMessage({ type: "ready", protocol: 1 });
    this.#flushCursor(session);
    session.runtime?.send({ type: "snapshot" });
    if (!this.#clipboardTimer) {
      this.#clipboardTimer = setInterval(() => this.#pollClipboard(), 500);
      this.#clipboardTimer.unref();
    }
  }

  #flushCursor(session: Session): void {
    const cursor = session.cursor;
    if (!session.port || cursor.outstanding !== undefined) return;
    // Retain one latest shape and one latest position; alternate under sustained
    // changes so neither component starves behind the single delivery credit.
    const kind = cursor.positionDirty && (!cursor.shapeDirty || cursor.lastKind === "shape") ? "position" : "shape";
    if (!(kind === "shape" ? cursor.shapeDirty : cursor.positionDirty)) return;
    const message = cursor[kind];
    if (!message) return;
    if (cursor.sequence === Number.MAX_SAFE_INTEGER) throw new Error("RDP cursor sequence exhausted");
    cursor.outstanding = ++cursor.sequence;
    cursor.lastKind = kind;
    if (kind === "shape") cursor.shapeDirty = false; else cursor.positionDirty = false;
    session.port.postMessage({ ...message, seq: cursor.sequence } satisfies RdpCursorDelivery);
  }

  #session(raw: unknown): Session {
    const session = this.#sessions.get(rdpString(raw, 80));
    if (!session) throw new Error("RDP session no longer exists");
    return session;
  }
  #requireSender(event: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow {
    const window = this.#window, frame = event.senderFrame, sender = event.sender;
    if (this.#disposed || !window || window.isDestroyed() || sender.isDestroyed() || window.webContents !== sender ||
      !frame || frame.isDestroyed() || sender.mainFrame.isDestroyed() || frame.processId !== sender.mainFrame.processId ||
      frame.frameToken !== sender.mainFrame.frameToken || !isSameRendererDocument(sender.getURL(), this.#options.rendererUrl) ||
      !isSameRendererDocument(frame.url, this.#options.rendererUrl)) throw new Error("RDP request was rejected");
    return window;
  }
  #requireActive(session: Session): void {
    if (!this.#window?.isFocused() || !this.#window.isVisible() || this.#activeTabId !== session.tab.id || session.tab.state !== "active") throw new Error("Focus the active RDP tab first");
  }
  #releaseInputs(): void {
    for (const session of this.#sessions.values()) { session.captured = false; session.clipboardSync.generation++; this.#cancelClipboard(session); this.#cancelFiles(session); if (session.tab.state === "active") session.runtime?.send({ type: "releaseAll" }); }
    if (this.#window && !this.#window.isDestroyed()) this.#window.webContents.setIgnoreMenuShortcuts(false);
  }
  #detach(session: Session): void {
    session.captured = false; session.clipboardSync.generation++; this.#cancelClipboard(session);
    this.#cancelFiles(session);
    if (this.#activeTabId === session.tab.id && this.#window && !this.#window.isDestroyed()) this.#window.webContents.setIgnoreMenuShortcuts(false);
    const port = session.port; delete session.port;
    if (![...this.#sessions.values()].some((item) => item.port)) { clearInterval(this.#clipboardTimer); this.#clipboardTimer = undefined; }
    delete session.cursor.outstanding; delete session.cursor.lastKind;
    session.cursor.shapeDirty = session.cursor.shape !== undefined;
    session.cursor.positionDirty = session.cursor.position !== undefined;
    if (port) { try { port.postMessage({ type: "closed", reason: "detached" }); port.close(); } catch { /* Already closed. */ } }
    for (const seq of session.outstanding.keys()) session.runtime?.send({ type: "ack", seq });
    session.outstanding.clear(); session.displayBytes = 0;
    if (session.tab.state === "active") session.runtime?.send({ type: "releaseAll" });
    for (const [key, ticket] of this.#tickets) if (ticket.tabId === session.tab.id) this.#tickets.delete(key);
  }
  #detachAll(): void {
    this.#closeTemporaryConnections();
    this.#releaseInputs(); this.#tickets.clear();
    for (const session of this.#sessions.values()) {
      this.#detach(session);
      if (session.certificate) this.#disconnect(session, "Certificate approval canceled when the viewer closed");
    }
  }
  #disconnect(session: Session, error?: string): void {
    this.#detach(session);
    const runtime = session.runtime; delete session.runtime; runtime?.stop();
    this.#finish(session, error ?? "disconnected");
  }
  #finish(session: Session, code: string): void {
    session.socksAbort?.abort(); delete session.socksAbort;
    if (session.socksRoute) { session.routeClose = this.#closeRoute(session.socksRoute); delete session.socksRoute; }
    if (session.route) {
      session.routeClose = this.#closeRoute(session.route); delete session.route;
    }
    clearTimeout(session.connectTimer); delete session.connectTimer;
    clearTimeout(session.certificate?.timer); delete session.certificate;
    this.#detach(session);
    delete session.clipboardSync.localSignature;
    const { review: _review, error: _error, ...tab } = session.tab;
    session.tab = { ...tab, state: code === "disconnected" ? "disconnected" : "failed", clipboardReady: false, clipboardAvailable: false, clipboardFilesAvailable: false, clipboardFilesSupported: false,
      ...(code === "disconnected" ? {} : { error: code.startsWith("runtime-") ? runtimeError(code) : code }) };
    this.#publish();
  }
  #closeRoute(route: Pick<RdpTemporaryRoute, "close">): Promise<void> {
    // Track cleanup even after the tab/window disappears so shutdown can await it.
    const cleanup = route.close();
    this.#routeCleanup.add(cleanup);
    void cleanup.finally(() => this.#routeCleanup.delete(cleanup)).catch(() => undefined);
    return cleanup;
  }
  #ownsTemporaryEndpoint(endpoint: { host: string; port: number }): boolean {
    const matches = (route: RdpTemporaryRoute): boolean => route.port === endpoint.port &&
      (route.host === endpoint.host || ["localhost", "::ffff:127.0.0.1", "::ffff:7f00:1"].includes(endpoint.host.toLowerCase()));
    return Boolean(this.#pendingConnection && matches(this.#pendingConnection.route)) ||
      [...this.#sessions.values()].some((session) => session.route && matches(session.route));
  }
  #closeTemporaryConnections(): void {
    this.#routeGeneration++;
    const pending = this.#pendingConnection;
    this.#pendingConnection = undefined;
    if (pending) void this.#closeRoute(pending.route).catch(() => undefined);
    for (const session of this.#sessions.values()) if (session.route) this.#disconnect(session);
  }
  #watchRoutes(): void {
    if (this.#routeTimer) return;
    this.#routeTimer = setInterval(() => {
      const pending = this.#pendingConnection;
      if (pending && !pending.route.isActive()) {
        this.#pendingConnection = undefined;
        void this.#closeRoute(pending.route).catch(() => undefined);
        this.#publish();
      }
      for (const session of this.#sessions.values()) {
        if (session.route && !session.route.isActive()) this.#disconnect(session, "The Windows session or its port forward is no longer available");
      }
      if (!this.#pendingConnection && ![...this.#sessions.values()].some((session) => session.route)) {
        clearInterval(this.#routeTimer); this.#routeTimer = undefined;
      }
    }, 1_000);
    this.#routeTimer.unref();
  }
  #publish(): void {
    const window = this.#window;
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(RDP_IPC.stateChanged, this.state());
  }
  #publishFileTransfer(session: Session, progress: RdpFileTransferProgress): void {
    if (this.#disposed || this.#sessions.get(session.tab.id) !== session) return;
    const terminal = progress.phase === "completed" || progress.phase === "failed" || progress.phase === "canceled";
    if (terminal ? session.tab.fileTransfer?.id !== progress.id : session.tab.state !== "active") return;
    session.tab = { ...session.tab, fileTransfer: progress };
    const window = this.#window;
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
      // Frequent byte updates must not resend saved desktop previews and profiles.
      window.webContents.send(RDP_IPC.fileTransferProgress, { tabId: session.tab.id, attempt: session.tab.attempt, progress });
    }
  }
  #cancelClipboard(session: Session, reason = "Clipboard request canceled when focus changed"): void {
    const request = session.pendingClipboard; delete session.pendingClipboard;
    if (request) {
      if (request.files) session.files?.cancel();
      else if (!request.receiving) {
        // CLIPRDR has no request IDs. Drain the old reply before allowing another
        // request, and retain the remote offer for when this tab is focused again.
        session.clipboardSync.draining = true;
      }
      if (request.automatic) {
        session.clipboardSync.receivedRevision = Math.min(session.clipboardSync.receivedRevision, request.remoteRevision - 1);
      }
      clearTimeout(request.timer); request.reject(new Error(reason));
    }
  }

  #canSyncClipboard(session: Session): boolean {
    const window = this.#window;
    return !this.#disposed && this.#options.getApplicationSettings().rdp.transparentClipboard &&
      !!window && !window.isDestroyed() && !window.webContents.isDestroyed() && window.isFocused() && window.isVisible() &&
      isSameRendererDocument(window.webContents.getURL(), this.#options.rendererUrl) &&
      this.#sessions.get(session.tab.id) === session && this.#activeTabId === session.tab.id &&
      session.tab.state === "active" && session.tab.clipboard && session.tab.clipboardReady && !!session.runtime && !!session.port;
  }

  #pollClipboard(): void {
    for (const session of this.#sessions.values()) {
      if (!this.#canSyncClipboard(session)) {
        if (session.pendingClipboard?.automatic) this.#cancelClipboard(session);
        if (!this.#options.getApplicationSettings().rdp.transparentClipboard) delete session.clipboardSync.localSignature;
        continue;
      }
      if (!session.clipboardSync.busy && !session.pendingClipboard) void this.#syncClipboard(session);
    }
  }

  async #syncClipboard(session: Session): Promise<void> {
    const sync = session.clipboardSync, generation = sync.generation;
    sync.busy = true;
    let files: RdpLocalClipboardFiles | undefined;
    try {
      files = await readRdpClipboardFiles();
      const text = files ? undefined : await clipboard.readText();
      if (!this.#canSyncClipboard(session) || sync !== session.clipboardSync || generation !== sync.generation || session.pendingClipboard) return;
      const signature = files?.signature ?? clipboardSignature(text!), changed = signature !== sync.localSignature;
      const hadLocal = sync.localSignature !== undefined;
      // Remember unsupported local text too, so it cannot starve a fresh remote
      // copy. Keep only a digest rather than retaining system clipboard content.
      sync.localSignature = signature;
      // A local copy since the last transfer takes precedence over an older
      // remote offer, including when returning from another application.
      const send = (): void => {
        if (files) { this.#sendFiles(session, files); files = undefined; }
        else this.#sendClipboard(session, text!);
      };
      if (hadLocal && changed) send();
      else if (!sync.draining && (session.tab.clipboardAvailable || session.tab.clipboardFilesAvailable) && sync.receivedRevision !== sync.remoteRevision) {
        sync.receivedRevision = sync.remoteRevision;
        await this.#requestClipboard(session, true, signature);
      } else if (changed) send();
    } catch { /* A fresh clipboard change or explicit action can retry the transfer. */ }
    finally { await files?.close(); sync.busy = false; }
  }

  #cancelFiles(session: Session): void {
    session.files?.cancel();
    if (session.localFiles) { delete session.localFiles; delete session.clipboardSync.localSignature; }
  }

  #sendFiles(session: Session, files: RdpLocalClipboardFiles): void {
    if (!session.tab.clipboardFilesSupported) throw new Error("The server does not support file clipboard transfers");
    this.#cancelClipboard(session, "The remote clipboard request was canceled because local files were sent.");
    delete session.clipboardSync.draining;
    session.files!.offer(files);
    session.localFiles = true;
    session.clipboardSync.localSignature = files.signature;
    session.clipboardSync.generation++;
    session.tab = { ...session.tab, clipboardAvailable: false, clipboardFilesAvailable: false }; this.#publish();
  }

  #sendClipboard(session: Session, text: string): void {
    if (Buffer.byteLength(text) > RDP_MAX_CLIPBOARD_BYTES) throw new Error("Clipboard text exceeds 1 MiB");
    if (text.includes("\0")) throw new Error("Clipboard text contains an unsupported NUL character");
    const command = { type: "clipboardSend", text };
    if (Buffer.byteLength(JSON.stringify(command)) + 1 > RDP_MAX_CONTROL_BYTES) throw new Error("Encoded clipboard text exceeds the transfer limit");
    this.#cancelClipboard(session, "The remote clipboard request was canceled because local text was sent.");
    this.#cancelFiles(session);
    delete session.clipboardSync.draining;
    // Local copy takes ownership until another remote format announcement.
    if (session.tab.clipboardAvailable || session.tab.clipboardFilesAvailable) { session.tab = { ...session.tab, clipboardAvailable: false, clipboardFilesAvailable: false }; this.#publish(); }
    session.clipboardSync.localSignature = clipboardSignature(text);
    session.clipboardSync.generation++;
    session.runtime?.send(command);
  }

  #requestClipboard(session: Session, automatic: boolean, localSignature?: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const files = !!session.tab.clipboardFilesAvailable, timeout = files ? 10 * 60_000 : 10_000;
      const timer = setTimeout(() => this.#cancelClipboard(session, "The remote clipboard request timed out"), timeout); timer.unref();
      session.pendingClipboard = { attempt: session.tab.attempt, expires: Date.now() + timeout, timer, resolve, reject,
        automatic, files, remoteRevision: session.clipboardSync.remoteRevision, ...(localSignature === undefined ? {} : { localSignature }) };
      if (files) {
        const download = this.#downloadClipboard(session, session.pendingClipboard);
        this.#fileDownloads.add(download);
        void download.finally(() => this.#fileDownloads.delete(download));
      }
      else session.runtime?.send({ type: "clipboardRequest" });
    });
  }

  async #localClipboardSignature(): Promise<string> {
    const files = await readRdpClipboardFiles();
    try { return files?.signature ?? clipboardSignature(await clipboard.readText()); }
    finally { await files?.close(); }
  }

  async #downloadClipboard(session: Session, request: NonNullable<Session["pendingClipboard"]>): Promise<void> {
    const sync = session.clipboardSync;
    try {
      const signature = await session.files!.download(async () => {
        if (request.automatic && await this.#localClipboardSignature() !== request.localSignature) throw new Error("The local clipboard changed during the file transfer");
        if (session.pendingClipboard !== request || session.tab.attempt !== request.attempt || request.expires < Date.now() ||
          (request.automatic && !this.#canSyncClipboard(session))) throw new Error("Clipboard request expired");
      });
      if (session.pendingClipboard !== request || session.tab.attempt !== request.attempt) return;
      sync.localSignature = signature; sync.generation++;
      sync.receivedRevision = Math.max(sync.receivedRevision, request.remoteRevision);
      request.resolve();
    } catch (error) {
      // Retry an automatic transfer after the user copies again, not every poll.
      request.reject(error instanceof Error ? error : new Error("Clipboard file transfer failed"));
    } finally {
      clearTimeout(request.timer);
      if (session.pendingClipboard === request) delete session.pendingClipboard;
    }
  }

  async #writeClipboard(session: Session, request: NonNullable<Session["pendingClipboard"]>, text: string): Promise<void> {
    const sync = session.clipboardSync;
    try {
      if (request.automatic && !this.#canSyncClipboard(session)) throw new Error("Clipboard request expired");
      // Do not overwrite a local copy made while the remote reply was in flight.
      const localChanged = request.automatic && await this.#localClipboardSignature() !== request.localSignature;
      if (session.pendingClipboard !== request || request.attempt !== session.tab.attempt || request.expires < Date.now() ||
          !session.tab.clipboard || (request.automatic && !this.#canSyncClipboard(session))) throw new Error("Clipboard request expired");
      this.#requireActive(session);
      if (!localChanged) {
        await clipboard.writeText(text);
        if (request.attempt === session.tab.attempt) {
          session.clipboardSync.localSignature = clipboardSignature(text);
          session.clipboardSync.generation++;
        }
      }
      if (request.attempt === session.tab.attempt) sync.receivedRevision = Math.max(sync.receivedRevision, request.remoteRevision);
      request.resolve();
    } catch {
      if (request.automatic && sync === session.clipboardSync) sync.receivedRevision = Math.min(sync.receivedRevision, request.remoteRevision - 1);
      request.reject(new Error("The system clipboard could not be updated"));
    }
    finally {
      clearTimeout(request.timer);
      if (session.pendingClipboard === request) delete session.pendingClipboard;
    }
  }
  dispose(): Promise<void> {
    if (this.#disposed) return this.#cleanup ?? Promise.resolve();
    this.#disposed = true;
    clearInterval(this.#networkTimer);
    clearInterval(this.#routeTimer); this.#routeTimer = undefined;
    this.#closeTemporaryConnections();
    for (const channel of channels) ipcMain.removeHandler(channel);
    ipcMain.removeListener(RDP_IPC.openStream, this.#streamListener);
    for (const session of this.#sessions.values()) this.#disconnect(session);
    const fileCleanup = [...this.#sessions.values()].map((session) => session.files?.dispose());
    this.#sessions.clear(); this.#options.store.dispose();
    if (this.#window && !this.#window.isDestroyed()) this.#window.destroy();
    this.#cleanup = Promise.allSettled([this.#temporaryPreparation, ...fileCleanup, ...this.#fileDownloads, ...this.#routeCleanup]).then(async () => {
      await Promise.allSettled([...this.#stagedFiles].map((staging) => staging.dispose()));
      this.#stagedFiles.clear();
    });
    return this.#cleanup;
  }
}

function runtimeError(code: string): string {
  const messages: Record<string, string> = {
    "authentication-failed": "Authentication failed. Check the account and password before trying again.",
    "authentication-error": "Network Level Authentication could not complete. Check the account, domain, and server authentication policy.",
    "access-denied": "The server denied this account Remote Desktop access.",
    "nla-required": "This server requires Network Level Authentication (NLA). Turn off Sign in on the remote screen and enter credentials before connecting.",
    "security-negotiation-failed": "The server and client could not negotiate compatible RDP security settings.",
    "connection-failed": "RDP connection failed. Check the destination, certificate, and credentials.",
    "connection-refused": "The destination refused the RDP connection. Check the hostname, port, and Remote Desktop service.",
    "connection-timeout": "The RDP connection timed out. Check network reachability and the destination port.",
    "connection-denied": "The operating system denied the RDP network connection.",
    "transport-failed": "The RDP network transport failed. Check connectivity before reconnecting.",
    "session-failed": "The RDP session ended unexpectedly.",
    "session-closed": "The remote RDP session closed while processing an action.",
    "closed": "The RDP runtime closed the connection.",
    "remote-disconnect": "The remote server disconnected the RDP session.",
    "display-limit": "The remote desktop exceeds the supported display dimensions or pixel limit.",
    "invalid-config": "The RDP runtime rejected the connection configuration.",
    "invalid-connect": "The RDP runtime rejected the connection parameters.",
    "invalid-command": "The RDP runtime rejected an invalid command.",
    "invalid-command-state": "The RDP runtime could not apply an action in the current session state.",
    "not-connected": "The RDP runtime received an action before connecting.",
    "not-active": "The RDP runtime received an action before the desktop became active.",
    "invalid-key": "The RDP runtime rejected an invalid keyboard scan code.",
    "invalid-unicode": "The RDP runtime rejected invalid Unicode input.",
    "invalid-pointer": "The RDP runtime rejected invalid pointer coordinates.",
    "missing-button-state": "The RDP runtime rejected an incomplete pointer button event.",
    "input-backpressure": "The remote session stopped accepting input. Reconnect to recover.",
    "runtime-unavailable": "The bundled RDP runtime is unavailable. Rebuild or reinstall the application.",
    "runtime-protocol-error": "The RDP runtime sent an invalid protocol message. Reconnect or reinstall the application if this repeats.",
    "runtime-pipe-closed": "Communication with the RDP runtime closed unexpectedly.",
    "runtime-truncated": "The RDP runtime stopped in the middle of a protocol message.",
    "runtime-input-limit": "The RDP runtime input queue exceeded its limit. Reconnect to recover.",
    "runtime-exited": "The RDP runtime exited unexpectedly. Reconnect to recover.",
  };
  return Object.hasOwn(messages, code) ? messages[code]! : "The RDP connection ended. Reconnect explicitly to try again.";
}
