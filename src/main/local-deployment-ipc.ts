import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";

import {
  DEFAULT_APPLICATION_SETTINGS_STATE,
  type ApplicationSettingsState,
} from "../shared/application-settings-contracts.js";
import {
  LOCAL_DEPLOYMENT_IPC_INVOKE,
  parseConfigureLocalRemoteSshInput,
  parseCreateLocalDeploymentInput,
  parseLocalDeploymentIdInput,
  parseLocalDeploymentPreflightInput,
  parseLocalServerConfigInput,
  parseLocalServerLogsInput,
  type LocalDeploymentAPI,
  type ConfigureLocalRemoteSshInput,
  type LocalRemoteSshKeySelection,
} from "../shared/local-deployment-contracts.js";
import type { OperationResult } from "../shared/contracts.js";
import { isSameRendererDocument } from "./security.js";
import type { TrustedWindowIdentity } from "./ipc.js";

type MaybePromise<T> = T | Promise<T>;
type LocalController = Pick<LocalDeploymentAPI,
  "snapshot" | "getInstallProgress" | "getServerLogs" | "openServerConfig" |
  "preflight" | "create" | "start" | "stop" | "remove">;
type LocalWindowAuthorizer = (identity: TrustedWindowIdentity, window: BrowserWindow) => boolean;
export interface LocalRemoteSshSetupController {
  choosePrivateKey(owner: BrowserWindow): Promise<OperationResult<LocalRemoteSshKeySelection>>;
  configure(input: ConfigureLocalRemoteSshInput): Promise<OperationResult>;
}

const REJECTED = Object.freeze({ ok: false as const, error: "The Local Deployment request was rejected" });

export function registerLocalDeploymentIpcHandlers(
  controller: LocalController,
  exactRendererUrl: string,
  authorizeWindow: LocalWindowAuthorizer,
  getApplicationSettings: () => ApplicationSettingsState,
  remoteSsh: LocalRemoteSshSetupController,
  openCloudDeploymentWindow?: () => MaybePromise<OperationResult>,
): void {
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.getApplicationSettings, exactRendererUrl, authorizeWindow,
    noArguments, () => getApplicationSettings(), DEFAULT_APPLICATION_SETTINGS_STATE);
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.openCloudDeploymentWindow, exactRendererUrl, authorizeWindow,
    noArguments, () => openCloudDeploymentWindow?.() ?? { ok: false, error: "Cloud Deployment is unavailable" });
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.snapshot, exactRendererUrl, authorizeWindow,
    noArguments, () => controller.snapshot());
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.getInstallProgress, exactRendererUrl, authorizeWindow,
    noArguments, () => controller.getInstallProgress());
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.getServerLogs, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalServerLogsInput(single(args))),
    (input) => controller.getServerLogs(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.openServerConfig, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalServerConfigInput(single(args))),
    (input) => controller.openServerConfig(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.preflight, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalDeploymentPreflightInput(single(args))),
    (input) => controller.preflight(input));
  ipcMain.handle(LOCAL_DEPLOYMENT_IPC_INVOKE.chooseSshPrivateKey, async (event, ...args: unknown[]) => {
    try {
      noArguments(args);
      const owner = requireSender(event, exactRendererUrl, authorizeWindow);
      return await remoteSsh.choosePrivateKey(owner);
    } catch { return REJECTED; }
  });
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.configureRemoteSsh, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseConfigureLocalRemoteSshInput(single(args))),
    (input) => remoteSsh.configure(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.create, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseCreateLocalDeploymentInput(single(args))),
    (input) => controller.create(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.start, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalDeploymentIdInput(single(args))),
    (input) => controller.start(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.stop, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalDeploymentIdInput(single(args))),
    (input) => controller.stop(input));
  handle(LOCAL_DEPLOYMENT_IPC_INVOKE.remove, exactRendererUrl, authorizeWindow,
    (args) => tuple(parseLocalDeploymentIdInput(single(args))),
    (input) => controller.remove(input));
}

export function unregisterLocalDeploymentIpcHandlers(): void {
  for (const channel of Object.values(LOCAL_DEPLOYMENT_IPC_INVOKE)) ipcMain.removeHandler(channel);
}

function handle<Args extends readonly unknown[], Result>(
  channel: string,
  exactRendererUrl: string,
  authorizeWindow: LocalWindowAuthorizer,
  parseArguments: (args: readonly unknown[]) => Args,
  operation: (...args: Args) => MaybePromise<Result>,
  rejectedResult: Result = REJECTED as Result,
): void {
  ipcMain.handle(channel, async (event, ...rawArguments: unknown[]) => {
    try {
      requireSender(event, exactRendererUrl, authorizeWindow);
      const args = parseArguments(rawArguments);
      return await operation(...args);
    } catch {
      return rejectedResult;
    }
  });
}

function requireSender(
  event: IpcMainInvokeEvent,
  exactRendererUrl: string,
  authorizeWindow: LocalWindowAuthorizer,
): BrowserWindow {
  const { sender, senderFrame } = event;
  const window = BrowserWindow.fromWebContents(sender);
  if (!window || sender.isDestroyed() || !senderFrame || senderFrame.isDestroyed()) {
    throw new Error("Untrusted Local Deployment renderer");
  }
  const mainFrame = sender.mainFrame;
  const identity: TrustedWindowIdentity = {
    contentsId: sender.id,
    rendererProcessId: senderFrame.processId,
    rendererFrameToken: senderFrame.frameToken,
  };
  if (senderFrame.processId !== mainFrame.processId ||
    senderFrame.frameToken !== mainFrame.frameToken ||
    !isSameRendererDocument(sender.getURL(), exactRendererUrl) ||
    !isSameRendererDocument(senderFrame.url, exactRendererUrl) ||
    !authorizeWindow(identity, window)) {
    throw new Error("Untrusted Local Deployment renderer");
  }
  return window;
}

function noArguments(args: readonly unknown[]): [] {
  if (args.length !== 0) throw new TypeError("Unexpected Local Deployment arguments");
  return [];
}

function single(args: readonly unknown[]): unknown {
  if (args.length !== 1) throw new TypeError("One Local Deployment argument is required");
  return args[0];
}

function tuple<T>(value: T): [T] {
  return [value];
}
