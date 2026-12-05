import { contextBridge, ipcRenderer } from "electron";

import { parseApplicationSettingsState } from "../shared/application-settings-contracts.js";
import {
  parseLocalDeploymentInstallProgressSnapshot,
  parseLocalDeploymentSnapshot,
  parseLocalServerConfigInput,
  parseLocalServerLogsSnapshot,
  type LocalDeploymentAPI,
} from "../shared/local-deployment-contracts.js";

// Both deployment preload entries expose the same bounded local operations.
// Context-menu handling remains in the entrypoint so it is installed once.
const CHANNELS = Object.freeze({
  getApplicationSettings: "sliver:local-deployment:application-settings:get",
  openCloudDeploymentWindow: "sliver:local-deployment:cloud-window:open",
  snapshot: "sliver:local-deployment:snapshot:get",
  getInstallProgress: "sliver:local-deployment:install-progress:get",
  getServerLogs: "sliver:local-deployment:server-logs:get",
  openServerConfig: "sliver:local-deployment:server-config:open",
  preflight: "sliver:local-deployment:preflight",
  create: "sliver:local-deployment:create",
  start: "sliver:local-deployment:start",
  stop: "sliver:local-deployment:stop",
  remove: "sliver:local-deployment:remove",
  chooseSshPrivateKey: "sliver:local-deployment:ssh-key:choose",
  configureRemoteSsh: "sliver:local-deployment:ssh:configure",
  changed: "sliver:local-deployment:changed",
  installProgress: "sliver:local-deployment:install-progress",
  applicationSettingsChanged: "sliver:application-settings:changed",
});

export function exposeLocalDeploymentBridge(): void {
  const api: LocalDeploymentAPI = {
    getApplicationSettings: () => ipcRenderer.invoke(CHANNELS.getApplicationSettings),
    openCloudDeploymentWindow: () => ipcRenderer.invoke(CHANNELS.openCloudDeploymentWindow),
    snapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
    getInstallProgress: () => ipcRenderer.invoke(CHANNELS.getInstallProgress),
    getServerLogs: async (input) => {
      const result: unknown = await ipcRenderer.invoke(CHANNELS.getServerLogs, input);
      if (!result || typeof result !== "object" || !("ok" in result)) throw new TypeError("Invalid local server log response");
      if (result.ok === false && "error" in result && typeof result.error === "string") return { ok: false, error: result.error };
      if (result.ok === true && "value" in result) return { ok: true, value: parseLocalServerLogsSnapshot(result.value) };
      throw new TypeError("Invalid local server log response");
    },
    openServerConfig: (input) => ipcRenderer.invoke(CHANNELS.openServerConfig, parseLocalServerConfigInput(input)),
    preflight: (input) => ipcRenderer.invoke(CHANNELS.preflight, input),
    create: (input) => ipcRenderer.invoke(CHANNELS.create, input),
    start: (input) => ipcRenderer.invoke(CHANNELS.start, input),
    stop: (input) => ipcRenderer.invoke(CHANNELS.stop, input),
    remove: (input) => ipcRenderer.invoke(CHANNELS.remove, input),
    chooseSshPrivateKey: () => ipcRenderer.invoke(CHANNELS.chooseSshPrivateKey),
    configureRemoteSsh: (input) => ipcRenderer.invoke(CHANNELS.configureRemoteSsh, input),
    onChanged: (listener) => {
      if (typeof listener !== "function") throw new TypeError("local deployment listener must be a function");
      const handler = (_event: Electron.IpcRendererEvent, ...payload: unknown[]): void => {
        if (payload.length !== 1) return;
        try { listener(parseLocalDeploymentSnapshot(payload[0])); } catch { /* Reject malformed events. */ }
      };
      ipcRenderer.on(CHANNELS.changed, handler);
      return () => ipcRenderer.removeListener(CHANNELS.changed, handler);
    },
    onInstallProgress: (listener) => {
      if (typeof listener !== "function") throw new TypeError("local install progress listener must be a function");
      const handler = (_event: Electron.IpcRendererEvent, ...payload: unknown[]): void => {
        if (payload.length !== 1) return;
        try { listener(parseLocalDeploymentInstallProgressSnapshot(payload[0])); }
        catch { /* Reject malformed progress events. */ }
      };
      ipcRenderer.on(CHANNELS.installProgress, handler);
      return () => ipcRenderer.removeListener(CHANNELS.installProgress, handler);
    },
    onApplicationSettingsChanged: (listener) => {
      if (typeof listener !== "function") throw new TypeError("application settings listener must be a function");
      const handler = (_event: Electron.IpcRendererEvent, ...payload: unknown[]): void => {
        if (payload.length !== 1) return;
        try { listener(parseApplicationSettingsState(payload[0])); } catch { /* Reject malformed events. */ }
      };
      ipcRenderer.on(CHANNELS.applicationSettingsChanged, handler);
      return () => ipcRenderer.removeListener(CHANNELS.applicationSettingsChanged, handler);
    },
  };

  contextBridge.exposeInMainWorld("localDeployment", Object.freeze(api));
}
