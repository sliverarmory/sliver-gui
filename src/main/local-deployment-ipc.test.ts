// @vitest-environment node

import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_APPLICATION_SETTINGS_STATE } from "../shared/application-settings-contracts.js";
import { LOCAL_DEPLOYMENT_IPC_INVOKE } from "../shared/local-deployment-contracts.js";
import { registerLocalDeploymentIpcHandlers, unregisterLocalDeploymentIpcHandlers } from "./local-deployment-ipc.js";

const electronMocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>(),
  fromWebContents: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: electronMocks.fromWebContents },
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      electronMocks.handlers.set(channel, handler);
    },
    removeHandler: (channel: string) => { electronMocks.handlers.delete(channel); },
  },
}));

const URL = "sliver://app/index.html?surface=cloud-deployment";
const WINDOW = {} as BrowserWindow;
const REJECTED = { ok: false, error: "The Local Deployment request was rejected" };

function event(url = URL, frameToken = "main"): IpcMainInvokeEvent {
  const mainFrame = { processId: 34, frameToken: "main" };
  return {
    sender: { id: 77, mainFrame, getURL: () => url, isDestroyed: () => false },
    senderFrame: { processId: 34, frameToken, url, isDestroyed: () => false },
  } as unknown as IpcMainInvokeEvent;
}

function controller() {
  return {
    snapshot: vi.fn(async () => ({ ok: true as const, value: { v: 1 as const, revision: 0, records: [], currentTarget: { status: "none" as const, reason: "offline" } } })),
    getInstallProgress: vi.fn(async () => ({ ok: true as const, value: { sessions: [] } })),
    getLogs: vi.fn(async () => ({ ok: true as const, value: { text: "worker ready\n", truncated: false } })),
    openServerConfig: vi.fn(async () => ({ ok: true as const })),
    preflight: vi.fn(async () => ({ ok: false as const, error: "offline" })),
    create: vi.fn(async () => ({ ok: false as const, error: "offline" })),
    start: vi.fn(async () => ({ ok: false as const, error: "offline" })),
    stop: vi.fn(async () => ({ ok: false as const, error: "offline" })),
    remove: vi.fn(async () => ({ ok: false as const, error: "offline" })),
  };
}

function register() {
  const local = controller();
  const openCloudDeploymentWindow = vi.fn(async () => ({ ok: true as const }));
  const ssh = {
    choosePrivateKey: vi.fn(async () => ({ ok: true as const, value: {
      token: "939914c7-7b6d-4f35-bcd6-461d7ff3cf81", fileName: "key.pem",
    } })),
    configure: vi.fn(async () => ({ ok: true as const })),
  };
  registerLocalDeploymentIpcHandlers(local, URL, (_identity, window) => window === WINDOW,
    () => DEFAULT_APPLICATION_SETTINGS_STATE, ssh, openCloudDeploymentWindow);
  return { local, ssh, openCloudDeploymentWindow };
}

async function invoke(channel: string, request: IpcMainInvokeEvent, ...args: unknown[]): Promise<unknown> {
  const handler = electronMocks.handlers.get(channel);
  if (!handler) throw new Error(`Missing ${channel}`);
  return handler(request, ...args);
}

beforeEach(() => {
  electronMocks.handlers.clear();
  electronMocks.fromWebContents.mockReturnValue(WINDOW);
});
afterEach(unregisterLocalDeploymentIpcHandlers);

describe("Local Deployment IPC boundary", () => {
  it("opens a config only for a validated server ID from the trusted main frame", async () => {
    const { local } = register();
    const channel = LOCAL_DEPLOYMENT_IPC_INVOKE.openServerConfig;
    const input = { id: "d9cc39f6-c167-4c7f-a74a-8340cf929bde" };
    await expect(invoke(channel, event(), input)).resolves.toEqual({ ok: true });
    expect(local.openServerConfig).toHaveBeenCalledExactlyOnceWith(input);
    await expect(invoke(channel, event(), { id: "../../secret" })).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(), { ...input, path: "/private/secret" })).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(URL, "child"), input)).resolves.toEqual(REJECTED);
    electronMocks.fromWebContents.mockReturnValueOnce({});
    await expect(invoke(channel, event(), input)).resolves.toEqual(REJECTED);
    expect(local.openServerConfig).toHaveBeenCalledOnce();
  });

  it("only reads managed deployment logs for a validated ID from the trusted main frame", async () => {
    const { local } = register();
    const channel = LOCAL_DEPLOYMENT_IPC_INVOKE.getLogs;
    const input = { id: "d9cc39f6-c167-4c7f-a74a-8340cf929bde" };
    expect(channel).toBe("sliver:local-deployment:logs:get");
    await expect(invoke(channel, event(), input)).resolves.toMatchObject({ ok: true, value: { text: "worker ready\n" } });
    expect(local.getLogs).toHaveBeenCalledExactlyOnceWith(input);
    await expect(invoke(channel, event(), { id: "../../secret" })).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(), { ...input, path: "/private/secret" })).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(URL, "child"), input)).resolves.toEqual(REJECTED);
    electronMocks.fromWebContents.mockReturnValueOnce({});
    await expect(invoke(channel, event(), input)).resolves.toEqual(REJECTED);
    expect(local.getLogs).toHaveBeenCalledTimes(1);
  });

  it("exposes install progress only to the current Deployment main frame with no arguments", async () => {
    const { local } = register();
    const channel = LOCAL_DEPLOYMENT_IPC_INVOKE.getInstallProgress;
    await expect(invoke(channel, event())).resolves.toEqual({ ok: true, value: { sessions: [] } });
    await expect(invoke(channel, event(), null)).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(URL, "child"))).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event("sliver://app/index.html?surface=local-deployment"))).resolves.toEqual(REJECTED);
    electronMocks.fromWebContents.mockReturnValueOnce({});
    await expect(invoke(channel, event())).resolves.toEqual(REJECTED);
    expect(local.getInstallProgress).toHaveBeenCalledOnce();
  });

  it("selects Cloud only for the current Deployment main frame with no arguments", async () => {
    const { openCloudDeploymentWindow } = register();
    const channel = LOCAL_DEPLOYMENT_IPC_INVOKE.openCloudDeploymentWindow;
    await expect(invoke(channel, event())).resolves.toEqual({ ok: true });
    await expect(invoke(channel, event(), null)).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event(URL, "child"))).resolves.toEqual(REJECTED);
    await expect(invoke(channel, event("sliver://app/index.html?surface=local-deployment"))).resolves.toEqual(REJECTED);
    electronMocks.fromWebContents.mockReturnValueOnce({});
    await expect(invoke(channel, event())).resolves.toEqual(REJECTED);
    expect(openCloudDeploymentWindow).toHaveBeenCalledOnce();
  });

  it("allows the current main frame to choose an SSH key but rejects subframes and stale windows", async () => {
    const { ssh } = register();
    await expect(invoke(LOCAL_DEPLOYMENT_IPC_INVOKE.chooseSshPrivateKey, event())).resolves.toMatchObject({ ok: true });
    expect(ssh.choosePrivateKey).toHaveBeenCalledExactlyOnceWith(WINDOW);
    await expect(invoke(LOCAL_DEPLOYMENT_IPC_INVOKE.chooseSshPrivateKey, event(URL, "child"))).resolves.toEqual(REJECTED);
    electronMocks.fromWebContents.mockReturnValueOnce({});
    await expect(invoke(LOCAL_DEPLOYMENT_IPC_INVOKE.chooseSshPrivateKey, event())).resolves.toEqual(REJECTED);
    expect(ssh.choosePrivateKey).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed remote SSH settings before any credential is consumed", async () => {
    const { ssh } = register();
    const settings = {
      sshHost: "c2.example.test", sshPort: 22, sshUser: "operator",
      hostKeySha256: `SHA256:${"A".repeat(43)}`,
      keyToken: "939914c7-7b6d-4f35-bcd6-461d7ff3cf81", passphrase: null,
      serverExecutable: "/usr/local/bin/sliver-server", serverRoot: "/var/lib/sliver",
    };
    await expect(invoke(LOCAL_DEPLOYMENT_IPC_INVOKE.configureRemoteSsh, event(), { ...settings, extra: "path" }))
      .resolves.toEqual(REJECTED);
    expect(ssh.configure).not.toHaveBeenCalled();
    await expect(invoke(LOCAL_DEPLOYMENT_IPC_INVOKE.configureRemoteSsh, event(), settings))
      .resolves.toEqual({ ok: true });
    expect(ssh.configure).toHaveBeenCalledExactlyOnceWith(settings);
  });
});
