// @vitest-environment node

import type {
  IpcMainEvent,
  IpcMainInvokeEvent,
  MessagePortMain,
  WebContents,
  WebFrameMain,
} from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  IPC,
  IPC_INVOKE,
  disconnectedSnapshot,
  type IpcInvokeChannel,
  type ListenerInput,
} from "../shared/contracts.js";
import type { PrepareExecutionActionInput } from "../shared/execution-contracts.js";
import type { CloudDeploymentNavigationRequest } from "../shared/cloud-deployment-ipc.js";
import { LOOT_DROPPED_ADD_IPC_CHANNEL, type AddCredentialInput } from "../shared/operator-data-contracts.js";
import { defaultGenerateInput } from "../shared/generate-defaults.js";
import { APPLICATION_SETTINGS_VERSION, DEFAULT_APPLICATION_SETTINGS_STATE } from "../shared/application-settings-contracts.js";
import { SESSION_DROPPED_UPLOAD_IPC_CHANNEL } from "../shared/session-contracts.js";
import { WEBSITE_DROPPED_IMPORT_IPC_CHANNEL, WEBSITE_UPLOAD_PROGRESS_IPC_CHANNEL, WEBSITE_LIMITS, type WebsiteUploadProgress } from "../shared/website-contracts.js";

const electronMocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>(),
  listeners: new Map<string, (event: IpcMainEvent, ...args: unknown[]) => void>(),
  handle: vi.fn(),
  on: vi.fn(),
  removeHandler: vi.fn(),
  removeListener: vi.fn(),
  fromWebContents: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: electronMocks.fromWebContents },
  clipboard: { writeText: electronMocks.writeText },
  ipcMain: {
    handle: electronMocks.handle,
    on: electronMocks.on,
    removeHandler: electronMocks.removeHandler,
    removeListener: electronMocks.removeListener,
  },
}));

import {
  registerIpcHandlers,
  unregisterIpcHandlers,
  type IpcConnectionRegistry,
  type ManagedServerSshCommandController,
  type TrustedWindowIdentity,
} from "./ipc.js";

const RENDERER_URL = "sliver://app/index.html";

beforeEach(() => {
  unregisterIpcHandlers();
  electronMocks.handlers.clear();
  electronMocks.listeners.clear();
  electronMocks.handle.mockReset();
  electronMocks.handle.mockImplementation(
    (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      electronMocks.handlers.set(channel, handler);
    },
  );
  electronMocks.on.mockReset();
  electronMocks.on.mockImplementation(
    (channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) => {
      electronMocks.listeners.set(channel, listener);
    },
  );
  electronMocks.removeHandler.mockReset();
  electronMocks.removeListener.mockReset();
  electronMocks.fromWebContents.mockReset();
  electronMocks.fromWebContents.mockReturnValue({});
  electronMocks.writeText.mockReset();
  electronMocks.writeText.mockResolvedValue(undefined);
});

afterEach(() => unregisterIpcHandlers());

describe("trusted Electron IPC boundary", () => {
  it("opens chat with the trusted sender identity and an exact connection binding", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined, { open });
    const { event } = invokeEvent(RENDERER_URL, 77);
    const input = { connectionEpoch: 12, connectionIncarnation: 2 };
    const handler = electronMocks.handlers.get(IPC.openChatWindow)!;
    await expect(handler(event, input)).resolves.toEqual({ ok: true });
    expect(open).toHaveBeenCalledExactlyOnceWith({ contentsId: 77, rendererProcessId: event.senderFrame!.processId, rendererFrameToken: event.senderFrame!.frameToken }, input);
    for (const invalid of [undefined, { ...input, connectionEpoch: 0 }, { ...input, contentsId: 8 }, { ...input, rendererUrl: "https://example.invalid" }]) {
      expect(() => handler(event, invalid)).toThrow(/chat input/i);
    }
    expect(() => handler(invokeEvent("https://example.invalid", 77).event, input)).toThrow(/untrusted renderer/i);
    expect(open).toHaveBeenCalledOnce();
  });

  it("validates chat targets and connection identities before dispatch to a trusted window", async () => {
    const chatSend = vi.fn(async () => ({ ok: false as const, error: "test failure" }));
    registerIpcHandlers(registryMock({ chatSend }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent(RENDERER_URL, 77);
    const input = { connectionEpoch: 2, connectionIncarnation: 3, target: { operatorName: "Alice" }, body: "Hello" };
    const handler = electronMocks.handlers.get(IPC.chatSend)!;
    await handler(event, input);
    expect(chatSend).toHaveBeenCalledExactlyOnceWith(77, input);
    for (const invalid of [undefined, { ...input, body: " " }, { ...input, actorName: "other" }, { ...input, target: { channelId: "11111111-1111-1111-1111-111111111111", operatorName: "Alice" } }, { ...input, connectionEpoch: 0 }]) {
      expect(() => handler(event, invalid)).toThrow(/chat input/i);
    }
    expect(() => handler(event, input, {})).toThrow(/chat input/i);
    expect(() => handler(invokeEvent("https://example.invalid", 77).event, input)).toThrow(/untrusted renderer/i);
    expect(chatSend).toHaveBeenCalledOnce();
  });

  it("dispatches only validated IRC capabilities and rejects forged identity or arbitrary actions", async () => {
    const registry = registryMock();
    registerIpcHandlers(registry, vi.fn(), RENDERER_URL);
    const { event } = invokeEvent(RENDERER_URL, 77);
    const identity = { connectionEpoch: 2, connectionIncarnation: 3 };
    const channelId = "11111111-1111-1111-1111-111111111111";
    const cases = [
      { method: "chatUpdateChannel" as const, input: { ...identity, channelId, changes: { topic: "", private: false, memberLimit: 0 } }, invalid: { ...identity, channelId, changes: { private: "false" } } },
      { method: "chatPartChannel" as const, input: { ...identity, channelId, reason: "Done" }, invalid: { ...identity, channelId, reason: "x".repeat(513) } },
      { method: "chatMember" as const, input: { ...identity, channelId, action: "role", operatorName: "Alice Exact", role: 3 }, invalid: { ...identity, channelId, action: "rpc", operatorName: "Alice" } },
      { method: "chatListBans" as const, input: { ...identity, channelId }, invalid: { ...identity, channelId: "invalid" } },
      { method: "chatGetPresence" as const, input: { ...identity, operatorName: "Alice Exact" }, invalid: { ...identity, operatorName: "a\0b" } },
      { method: "chatSetAway" as const, input: { ...identity, message: "" }, invalid: { ...identity, message: "x\ntext" } },
      { method: "chatSearch" as const, input: { ...identity, query: "literal text", beforeId: "9007199254740993", limit: 50 }, invalid: { ...identity, query: "test", beforeId: 9007199254740993 } },
    ];
    for (const { method, input, invalid } of cases) {
      const handler = electronMocks.handlers.get(IPC[method])!;
      await handler(event, input);
      expect(registry[method]).toHaveBeenCalledExactlyOnceWith(77, input);
      for (const rejected of [invalid, { ...input, connectionEpoch: 0 }, { ...input, actorNameOverride: "other" }]) expect(() => handler(event, rejected)).toThrow(/chat input/i);
      expect(() => handler(event, input, {})).toThrow(/chat input/i);
      expect(() => handler(invokeEvent("https://example.invalid", 77).event, input)).toThrow(/untrusted renderer/i);
      expect(registry[method]).toHaveBeenCalledOnce();
    }
  });


  it("rejects armory windows at every operator invoke channel", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html?surface=armory", 77);
    for (const handler of electronMocks.handlers.values()) {
      expect(() => handler(event)).toThrow(/untrusted renderer/iu);
    }
  });

  it("registers every shared invoke channel exactly once", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);

    expect([...electronMocks.handlers.keys()].sort()).toEqual([
      ...Object.values(IPC_INVOKE),
      LOOT_DROPPED_ADD_IPC_CHANNEL,
      SESSION_DROPPED_UPLOAD_IPC_CHANNEL,
      WEBSITE_DROPPED_IMPORT_IPC_CHANNEL,
    ].sort());
    expect(electronMocks.handle).toHaveBeenCalledTimes(Object.keys(IPC_INVOKE).length + 3);
  });

  it("registers and unregisters the isolated shell and console port listeners", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const listener = electronMocks.listeners.get(IPC.attach);
    const consoleListener = electronMocks.listeners.get(IPC.attachConsole);

    expect(listener).toBeTypeOf("function");
    expect(consoleListener).toBeTypeOf("function");
    expect(electronMocks.on).toHaveBeenCalledTimes(2);
    expect(electronMocks.on).toHaveBeenCalledWith(IPC.attach, listener);
    expect(electronMocks.on).toHaveBeenCalledWith(IPC.attachConsole, consoleListener);

    unregisterIpcHandlers();
    expect(electronMocks.removeListener).toHaveBeenCalledWith(IPC.attach, listener);
    expect(electronMocks.removeListener).toHaveBeenCalledWith(IPC.attachConsole, consoleListener);
  });

  it("accepts the registered main frame and captures its webContents ID", () => {
    const snapshot = vi.fn((_contentsId: number) => disconnectedSnapshot());
    registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html#/builds", 42);

    expect(electronMocks.handlers.get(IPC.getSnapshot)?.(event)).toEqual(disconnectedSnapshot());
    expect(snapshot).toHaveBeenCalledWith(42);
  });

  it("allows a trusted renderer to request application exit", () => {
    const exitApplication = vi.fn();
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL, undefined, exitApplication);
    const { event } = invokeEvent("sliver://app/index.html", 42);

    expect(electronMocks.handlers.get(IPC.exitApp)?.(event)).toEqual({ ok: true });
    expect(exitApplication).toHaveBeenCalledOnce();
  });

  it("opens Remote Desktop offline with the exact trusted renderer identity", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const registry = registryMock();
    registerIpcHandlers(
      registry, vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined,
      { open },
    );
    const { event } = invokeEvent(RENDERER_URL, 77);

    await expect(electronMocks.handlers.get(IPC.openRdpWindow)?.(event)).resolves.toEqual({ ok: true });
    expect(open).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    expect(registry.snapshot).not.toHaveBeenCalled();

    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    expect(electronMocks.handlers.get(IPC.openRdpWindow)?.(event)).toEqual({
      ok: false,
      error: "Remote Desktop is unavailable",
    });
  });

  it("passes only a validated target and trusted source to temporary RDP", async () => {
    const openTarget = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, { open: vi.fn(), openTarget });
    const { event } = invokeEvent(RENDERER_URL, 77);
    const target = { mode: "session", id: "windows-session", backendEpoch: 1, domainRevision: 2, fingerprint: "a".repeat(64) };
    await expect(electronMocks.handlers.get(IPC.openTargetRdpWindow)?.(event, target)).resolves.toEqual({ ok: true });
    expect(openTarget).toHaveBeenCalledExactlyOnceWith({ contentsId: 77, rendererProcessId: 100, rendererFrameToken: "main-frame" }, target);
    for (const input of [{ ...target, host: "public.example" }, { ...target, mode: "invalid" }, { ...target, backendEpoch: 0 }]) {
      expect(() => electronMocks.handlers.get(IPC.openTargetRdpWindow)?.(event, input)).toThrow();
    }
    expect(openTarget).toHaveBeenCalledOnce();
  });

  it("opens Cloud Deployment with the exact trusted renderer identity", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const registry = registryMock();
    registerIpcHandlers(
      registry,
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { open },
    );
    const trusted = invokeEvent("sliver://app/index.html", 77);

    await expect(electronMocks.handlers.get(IPC.openCloudDeploymentWindow)?.(trusted.event))
      .resolves.toEqual({ ok: true });
    expect(open).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    expect(registry.snapshot).not.toHaveBeenCalled();

    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    expect(electronMocks.handlers.get(IPC.openCloudDeploymentWindow)?.(trusted.event)).toEqual({
      ok: false,
      error: "Cloud Deployment is unavailable",
    });
  });

  it("routes bounded cloud navigation only for the invoking window's associated deployment", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const snapshot = vi.fn(() => managedCloudSnapshot(deploymentId));
    const open = vi.fn(async (_source: TrustedWindowIdentity, _request?: CloudDeploymentNavigationRequest) => ({ ok: true as const }));
    registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined, undefined, { open });
    const { event } = invokeEvent(RENDERER_URL, 77);
    const requests: readonly CloudDeploymentNavigationRequest[] = [
      { view: "firewall", deploymentId },
      { view: "software", deploymentId },
      ...(["start", "stop", "reboot", "terminate", "ssh", "operator", "rename"] as const).map((action) => ({
        view: "deployments" as const, deploymentId, action,
      })),
    ];

    for (const request of requests) {
      await expect(electronMocks.handlers.get(IPC.openCloudDeploymentWindow)?.(event, request))
        .resolves.toEqual({ ok: true });
      expect(snapshot).toHaveBeenLastCalledWith(77);
      expect(open).toHaveBeenLastCalledWith({
        contentsId: 77,
        rendererProcessId: 100,
        rendererFrameToken: "main-frame",
      }, request);
      const forwarded = open.mock.calls.at(-1)?.[1];
      expect(forwarded).not.toBe(request);
      expect(Object.isFrozen(forwarded)).toBe(true);
    }
    expect(open).toHaveBeenCalledTimes(requests.length);
  });

  it.each([null, "33333333-3333-4333-8333-333333333333"])(
    "rejects cloud navigation when the current connection association is %s",
    (associatedDeploymentId) => {
      const snapshot = vi.fn(() => managedCloudSnapshot(associatedDeploymentId));
      const open = vi.fn(async () => ({ ok: true as const }));
      registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL,
        undefined, undefined, undefined, undefined, undefined, undefined, { open });
      const { event } = invokeEvent(RENDERER_URL, 77);

      expect(electronMocks.handlers.get(IPC.openCloudDeploymentWindow)?.(event, {
        view: "deployments", deploymentId: "22222222-2222-4222-8222-222222222222", action: "stop",
      })).toEqual({
        ok: false,
        error: "The requested deployment is not associated with this window's current connection",
      });
      expect(snapshot).toHaveBeenCalledExactlyOnceWith(77);
      expect(open).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed cloud navigation before reading connection state or opening a window", () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const request = { view: "deployments", deploymentId, action: "reboot" };
    const registry = registryMock();
    const open = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registry, vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined, undefined, { open });
    const { event } = invokeEvent(RENDERER_URL, 77);
    const malformed: readonly (readonly unknown[])[] = [
      [undefined], [null], ["unexpected"], [{}],
      [{ ...request, deploymentId: "not-a-deployment" }],
      [{ ...request, deploymentId: "22222222-2222-1222-8222-222222222222" }],
      [{ ...request, view: "credentials" }],
      [{ ...request, action: "delete" }],
      [{ ...request, action: undefined }],
      [{ ...request, sourceContentsId: 88 }],
      [{ ...request, view: "firewall" }],
      [{ ...request, view: "software" }],
      [{ view: "software", deploymentId, action: "stop" }],
      [{ view: "deployments", deploymentId }],
      [request, "extra"],
    ];
    for (const args of malformed) {
      expect(() => electronMocks.handlers.get(IPC.openCloudDeploymentWindow)?.(event, ...args))
        .toThrow(/invalid arguments/iu);
    }
    expect(registry.snapshot).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("copies a main-resolved managed-server SSH command for the associated deployment", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const command = "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24";
    const snapshot = vi.fn(() => managedCloudSnapshot(deploymentId));
    const commandForDeployment = vi.fn(async () => ({ ok: true as const, value: command }));
    registerManagedServerSshCommandIpc(registryMock({ snapshot }), { commandForDeployment });
    const { event } = invokeEvent(RENDERER_URL, 77);

    await expect(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
      event,
      { deploymentId },
    )).resolves.toEqual({ ok: true });

    expect(commandForDeployment).toHaveBeenCalledExactlyOnceWith(deploymentId);
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(electronMocks.writeText).toHaveBeenCalledExactlyOnceWith(command);
  });

  it.each([null, "33333333-3333-4333-8333-333333333333"])(
    "does not resolve an SSH command when the current managed association is %s",
    async (associatedDeploymentId) => {
      const deploymentId = "22222222-2222-4222-8222-222222222222";
      const commandForDeployment = vi.fn(async () => ({
        ok: true as const,
        value: "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24",
      }));
      registerManagedServerSshCommandIpc(
        registryMock({ snapshot: vi.fn(() => managedCloudSnapshot(associatedDeploymentId)) }),
        { commandForDeployment },
      );

      await expect(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
        invokeEvent(RENDERER_URL, 77).event,
        { deploymentId },
      )).resolves.toEqual({
        ok: false,
        error: "The requested deployment is not associated with this window's current connection",
      });
      expect(commandForDeployment).not.toHaveBeenCalled();
      expect(electronMocks.writeText).not.toHaveBeenCalled();
    },
  );

  it("rejects renderer-authored command or key data before consulting main-owned state", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const registry = registryMock();
    const commandForDeployment = vi.fn(async () => ({
      ok: true as const,
      value: "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24",
    }));
    registerManagedServerSshCommandIpc(registry, { commandForDeployment });
    const { event } = invokeEvent(RENDERER_URL, 77);
    const malformed: readonly (readonly unknown[])[] = [
      [], [undefined], [null], [{}], [deploymentId],
      [{ deploymentId: "invalid" }],
      [{ deploymentId: "22222222-2222-1222-8222-222222222222" }],
      [{ deploymentId, command: "ssh attacker" }],
      [{ deploymentId, privateKey: "secret" }],
      [{ deploymentId, identityPath: "/tmp/key" }],
      [{ deploymentId }, "extra"],
    ];

    for (const args of malformed) {
      expect(() => electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(event, ...args))
        .toThrow(/invalid arguments/iu);
    }
    expect(registry.snapshot).not.toHaveBeenCalled();
    expect(commandForDeployment).not.toHaveBeenCalled();
    expect(electronMocks.writeText).not.toHaveBeenCalled();
  });

  it("revalidates the renderer document and deployment association after command resolution", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    let resolveCommand!: (result: { readonly ok: true; readonly value: string }) => void;
    const pending = new Promise<{ readonly ok: true; readonly value: string }>((resolve) => {
      resolveCommand = resolve;
    });
    const commandForDeployment = vi.fn(() => pending);
    const snapshot = vi.fn(() => managedCloudSnapshot(deploymentId));
    registerManagedServerSshCommandIpc(registryMock({ snapshot }), { commandForDeployment });
    const source = invokeEvent(RENDERER_URL, 77);
    const copying = Promise.resolve(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
      source.event,
      { deploymentId },
    ));
    await vi.waitFor(() => expect(commandForDeployment).toHaveBeenCalledOnce());
    (source.mainFrame as unknown as { frameToken: string }).frameToken = "navigated-frame";
    resolveCommand({
      ok: true,
      value: "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24",
    });

    await expect(copying).resolves.toEqual({
      ok: false,
      error: "The managed server's SSH command could not be copied",
    });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(electronMocks.writeText).not.toHaveBeenCalled();
  });

  it("does not copy a failed, stale, or clipboard-rejected managed-server SSH command", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const event = invokeEvent(RENDERER_URL, 77).event;
    const failed = vi.fn(async () => ({ ok: false as const, error: "The SSH identity is unavailable" }));
    registerManagedServerSshCommandIpc(
      registryMock({ snapshot: vi.fn(() => managedCloudSnapshot(deploymentId)) }),
      { commandForDeployment: failed },
    );
    await expect(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
      event,
      { deploymentId },
    )).resolves.toEqual({ ok: false, error: "The SSH identity is unavailable" });
    expect(electronMocks.writeText).not.toHaveBeenCalled();

    const snapshot = vi.fn()
      .mockReturnValueOnce(managedCloudSnapshot(deploymentId))
      .mockReturnValue(managedCloudSnapshot(null));
    registerManagedServerSshCommandIpc(registryMock({ snapshot }), {
      commandForDeployment: vi.fn(async () => ({
        ok: true as const,
        value: "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24",
      })),
    });
    await expect(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
      event,
      { deploymentId },
    )).resolves.toEqual({
      ok: false,
      error: "The requested deployment is not associated with this window's current connection",
    });
    expect(electronMocks.writeText).not.toHaveBeenCalled();

    electronMocks.writeText.mockRejectedValueOnce(new Error("clipboard unavailable"));
    registerManagedServerSshCommandIpc(
      registryMock({ snapshot: vi.fn(() => managedCloudSnapshot(deploymentId)) }),
      { commandForDeployment: vi.fn(async () => ({
        ok: true as const,
        value: "ssh -i ~/.ssh/sliver-gui/test1 -p 22 ubuntu@203.0.113.24",
      })) },
    );
    await expect(electronMocks.handlers.get(IPC.copyManagedServerSshCommand)?.(
      event,
      { deploymentId },
    )).resolves.toEqual({
      ok: false,
      error: "The managed server's SSH command could not be copied",
    });
    expect(electronMocks.writeText).toHaveBeenCalledOnce();
  });

  it.each(["203.0.113.24", "2001:db8::24"])("copies the current managed server public address %s from main-owned state", async (address) => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const snapshot = vi.fn(() => managedCloudSnapshot(deploymentId, address));
    registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent(RENDERER_URL, 77);

    await expect(electronMocks.handlers.get(IPC.copyManagedServerPublicIp)?.(event, { deploymentId })).resolves.toEqual({ ok: true });
    expect(snapshot).toHaveBeenCalledExactlyOnceWith(77);
    expect(electronMocks.writeText).toHaveBeenCalledExactlyOnceWith(address);
  });

  it.each([null, "33333333-3333-4333-8333-333333333333"])(
    "does not copy when the current managed association is %s",
    async (associatedDeploymentId) => {
      const snapshot = vi.fn(() => managedCloudSnapshot(associatedDeploymentId, "203.0.113.24"));
      registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL);
      const { event } = invokeEvent(RENDERER_URL, 77);

      await expect(electronMocks.handlers.get(IPC.copyManagedServerPublicIp)?.(event, {
        deploymentId: "22222222-2222-4222-8222-222222222222",
      })).resolves.toEqual({
        ok: false,
        error: "The requested deployment is not associated with this window's current connection",
      });
      expect(electronMocks.writeText).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, null, "", "example.test", "999.0.0.1", "203.0.113.24\n", "https://203.0.113.24"])(
    "rejects unavailable or invalid public address %s without falling back to a private address",
    async (address) => {
      const deploymentId = "22222222-2222-4222-8222-222222222222";
      registerIpcHandlers(registryMock({ snapshot: vi.fn(() => managedCloudSnapshot(deploymentId, address)) }), vi.fn(), RENDERER_URL);
      const { event } = invokeEvent(RENDERER_URL, 77);

      await expect(electronMocks.handlers.get(IPC.copyManagedServerPublicIp)?.(event, { deploymentId })).resolves.toEqual({
        ok: false,
        error: "The managed server does not have an available public IP address",
      });
      expect(electronMocks.writeText).not.toHaveBeenCalled();
    },
  );

  it("rejects renderer-supplied clipboard text and malformed copy requests before consulting state", () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const registry = registryMock();
    registerIpcHandlers(registry, vi.fn(), RENDERER_URL);
    const { event } = invokeEvent(RENDERER_URL, 77);
    const malformed: readonly (readonly unknown[])[] = [
      [], [undefined], [null], [{}], ["203.0.113.24"],
      [{ deploymentId: "invalid" }], [{ deploymentId: "22222222-2222-1222-8222-222222222222" }],
      [{ deploymentId, address: "203.0.113.24" }], [{ deploymentId, kind: "private" }],
      [{ deploymentId }, "extra"],
    ];
    for (const args of malformed) {
      expect(() => electronMocks.handlers.get(IPC.copyManagedServerPublicIp)?.(event, ...args))
        .toThrow(/invalid arguments/iu);
    }
    expect(registry.snapshot).not.toHaveBeenCalled();
    expect(electronMocks.writeText).not.toHaveBeenCalled();
  });

  it("rechecks the associated server for each copy and reports clipboard failure", async () => {
    const deploymentId = "22222222-2222-4222-8222-222222222222";
    const snapshot = vi.fn(() => managedCloudSnapshot(deploymentId, "203.0.113.24"));
    registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent(RENDERER_URL, 77);
    const copy = electronMocks.handlers.get(IPC.copyManagedServerPublicIp)!;

    await expect(copy(event, { deploymentId })).resolves.toEqual({ ok: true });
    snapshot.mockReturnValueOnce(managedCloudSnapshot(null));
    await expect(copy(event, { deploymentId })).resolves.toMatchObject({ ok: false });
    expect(electronMocks.writeText).toHaveBeenCalledOnce();
    electronMocks.writeText.mockRejectedValueOnce(new Error("clipboard unavailable"));
    await expect(copy(event, { deploymentId })).resolves.toEqual({
      ok: false,
      error: "The managed server's public IP address could not be copied",
    });
  });

  it("exposes only the bounded application-update controller methods", async () => {
    const state = { status: "idle", revision: 0, currentVersion: "1.2.3" } as const;
    const getState = vi.fn(() => state);
    const checkForUpdates = vi.fn(async () => ({ ok: true as const, value: state }));
    const restartToApply = vi.fn(() => ({ ok: true as const }));
    registerIpcHandlers(
      registryMock(),
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      undefined,
      { getState, checkForUpdates, restartToApply },
    );
    const { event } = invokeEvent("sliver://app/index.html", 42);

    expect(electronMocks.handlers.get(IPC.getApplicationUpdateState)?.(event)).toEqual(state);
    await expect(electronMocks.handlers.get(IPC.checkForApplicationUpdates)?.(event)).resolves.toEqual({
      ok: true,
      value: state,
    });
    expect(electronMocks.handlers.get(IPC.restartToApplyApplicationUpdate)?.(event)).toEqual({ ok: true });
    expect(getState).toHaveBeenCalledOnce();
    expect(checkForUpdates).toHaveBeenCalledOnce();
    expect(restartToApply).toHaveBeenCalledOnce();
  });

  it("exposes strict revision-bound application settings operations", async () => {
    const getState = vi.fn(() => DEFAULT_APPLICATION_SETTINGS_STATE);
    const getIcon = vi.fn(() => "light" as const);
    const update = vi.fn(async (input) => ({
      ok: true as const,
      value: {
        v: APPLICATION_SETTINGS_VERSION,
        revision: input.expectedRevision + 1,
        ...input.settings,
      },
    }));
    registerIpcHandlers(
      registryMock(),
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { getState, getIcon, update },
    );
    const { event } = invokeEvent("sliver://app/index.html", 42);
    const input = {
      expectedRevision: 0,
      settings: {
        language: "uk" as const,
        interfaceStyle: "eva" as const,
        theme: "light" as const,
        appIcon: "passion" as const,
        reduceMotion: true,
        disableWindowTransparency: true,
        commandPaletteShortcut: DEFAULT_APPLICATION_SETTINGS_STATE.commandPaletteShortcut,
        keyboardShortcuts: DEFAULT_APPLICATION_SETTINGS_STATE.keyboardShortcuts,
        reportScreenshotDirectory: DEFAULT_APPLICATION_SETTINGS_STATE.reportScreenshotDirectory,
        terminal: DEFAULT_APPLICATION_SETTINGS_STATE.terminal,
        overview: DEFAULT_APPLICATION_SETTINGS_STATE.overview,
        rdp: DEFAULT_APPLICATION_SETTINGS_STATE.rdp,
      },
    };

    expect(electronMocks.handlers.get(IPC.getApplicationSettings)?.(event))
      .toBe(DEFAULT_APPLICATION_SETTINGS_STATE);
    expect(electronMocks.handlers.get(IPC.getApplicationIcon)?.(event)).toBe("light");
    expect(getIcon).toHaveBeenCalledOnce();
    await expect(electronMocks.handlers.get(IPC.updateApplicationSettings)?.(event, input))
      .resolves.toMatchObject({ ok: true, value: { revision: 1, interfaceStyle: "eva", theme: "light", appIcon: "passion" } });
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0]?.[0]).toEqual(input);
    expect(Object.isFrozen(update.mock.calls[0]?.[0])).toBe(true);

    expect(() => electronMocks.handlers.get(IPC.updateApplicationSettings)?.(event, {
      ...input,
      settings: { ...input.settings, theme: "sepia" },
    })).toThrow(/invalid application settings update/);
    expect(() => electronMocks.handlers.get(IPC.updateApplicationSettings)?.(event, {
      ...input,
      settings: { ...input.settings, appIcon: "system" },
    })).toThrow(/invalid application settings update/);
    expect(() => electronMocks.handlers.get(IPC.updateApplicationSettings)?.(event, {
      ...input,
      destinationPath: "/tmp/private",
    })).toThrow(/invalid application settings update/);
    expect(update).toHaveBeenCalledOnce();
  });

  it("routes screenshot commands without accepting a renderer-supplied destination", async () => {
    const chooseReportScreenshotDirectory = vi.fn(async () => ({
      ok: true as const, value: { directory: "/chosen/screenshots" },
    }));
    const reportScreenshot = vi.fn(async () => ({
      ok: true as const, value: { directory: "/chosen/screenshots", files: ["/chosen/screenshots/one.png"] },
    }));
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined, {
        getState: () => DEFAULT_APPLICATION_SETTINGS_STATE,
        getIcon: () => "dark",
        update: vi.fn(),
        chooseReportScreenshotDirectory,
        reportScreenshot,
      });
    const { event } = invokeEvent(RENDERER_URL, 42);
    await expect(electronMocks.handlers.get(IPC.chooseReportScreenshotDirectory)?.(event))
      .resolves.toMatchObject({ ok: true, value: { directory: "/chosen/screenshots" } });
    await expect(electronMocks.handlers.get(IPC.reportScreenshot)?.(event))
      .resolves.toMatchObject({ ok: true, value: { files: ["/chosen/screenshots/one.png"] } });
    expect(chooseReportScreenshotDirectory).toHaveBeenCalledExactlyOnceWith({
      contentsId: 42, rendererProcessId: 100, rendererFrameToken: "main-frame",
    });
    expect(reportScreenshot).toHaveBeenCalledOnce();
    for (const channel of [IPC.chooseReportScreenshotDirectory, IPC.reportScreenshot]) {
      expect(() => electronMocks.handlers.get(channel)?.(event, "/untrusted/path"))
        .toThrow(/invalid arguments/iu);
      const { event: untrusted } = invokeEvent("https://example.invalid/index.html", 42);
      expect(() => electronMocks.handlers.get(channel)?.(untrusted)).toThrow(/untrusted renderer/iu);
    }
    expect(reportScreenshot).toHaveBeenCalledOnce();
  });

  it("accepts shortcut recording only from a trusted sender with a single boolean", () => {
    const setKeyboardShortcutRecording = vi.fn();
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined, {
        getState: () => DEFAULT_APPLICATION_SETTINGS_STATE,
        getIcon: () => "dark",
        update: vi.fn(),
        setKeyboardShortcutRecording,
      });
    const { event } = invokeEvent("sliver://app/index.html", 42);
    const handler = electronMocks.handlers.get(IPC.setKeyboardShortcutRecording);
    handler?.(event, true);
    handler?.(event, false);
    const identity = { contentsId: 42, rendererProcessId: 100, rendererFrameToken: "main-frame" };
    expect(setKeyboardShortcutRecording.mock.calls).toEqual([[identity, true], [identity, false]]);
    for (const args of [[], ["true"], [1], [true, false], [{ isRecording: true }]]) {
      expect(() => handler?.(event, ...args)).toThrow(/invalid keyboard shortcut recording/);
    }
    const { event: untrusted } = invokeEvent("https://example.invalid/index.html", 42);
    expect(() => handler?.(untrusted, true)).toThrow(/untrusted renderer/);
    expect(setKeyboardShortcutRecording).toHaveBeenCalledTimes(2);
  });

  it("rejects origins that merely prefix-match the configured renderer", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app.evil.test/index.html", 42);

    expect(() => electronMocks.handlers.get(IPC.getSnapshot)?.(event)).toThrow(/untrusted renderer/);
  });

  it("rejects child-frame invocations even when they use the trusted origin", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event, mainFrame } = invokeEvent("sliver://app/index.html", 42);
    const childFrame = {
      ...mainFrame,
      frameToken: "child-frame",
    } as WebFrameMain;
    Object.defineProperty(event, "senderFrame", { value: childFrame });

    expect(() => electronMocks.handlers.get(IPC.getSnapshot)?.(event)).toThrow(/untrusted renderer/);
  });

  it("scopes saved-config list and connect calls to the invoking main window", async () => {
    const listSavedConfigs = vi.fn(async (_contentsId: number) => ({ ok: true as const, value: [] }));
    const connectSavedConfig = vi.fn(async (_contentsId: number, _id: string) => ({
      ok: true,
      value: disconnectedSnapshot(),
    } as const));
    registerIpcHandlers(registryMock({ listSavedConfigs, connectSavedConfig }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);
    const id = "3f3bfca3-b80a-4cf2-b7e2-a2d86e5a01b2";

    await expect(electronMocks.handlers.get(IPC.listSavedConfigs)?.(event)).resolves.toEqual({ ok: true, value: [] });
    await expect(electronMocks.handlers.get(IPC.connectSavedConfig)?.(event, id)).resolves.toEqual({
      ok: true,
      value: disconnectedSnapshot(),
    });
    expect(listSavedConfigs).toHaveBeenCalledWith(77);
    expect(connectSavedConfig).toHaveBeenCalledWith(77, id);
  });

  it("exposes the bounded interface inventory only to a window connected to a local server", () => {
    const snapshot = vi.fn((contentsId: number) => {
      const value = disconnectedSnapshot();
      value.connection = contentsId === 77
        ? { status: "connected", managedServer: null, server: "127.0.0.1:53137" }
        : { status: "connected", managedServer: null, server: "remote.example:53137" };
      return value;
    });
    registerIpcHandlers(registryMock({ snapshot }), vi.fn(), RENDERER_URL);
    const local = invokeEvent("sliver://app/index.html", 77);
    const remote = invokeEvent("sliver://app/index.html", 88);
    const handler = electronMocks.handlers.get(IPC.listLocalNetworkInterfaces);

    const localResult = handler?.(local.event) as {
      ok: boolean;
      value?: { hostname: string; addresses: Array<Record<string, unknown>> };
    };
    expect(localResult).toMatchObject({
      ok: true,
      value: { hostname: expect.any(String), addresses: expect.any(Array) },
    });
    expect(localResult.value?.addresses.every((address) =>
      Object.keys(address).every((key) => ["name", "address", "family", "scope"].includes(key)),
    )).toBe(true);
    expect(handler?.(remote.event)).toEqual({
      ok: false,
      error: "Local interface selection is available only when the Sliver server is running on this machine",
    });
    expect(snapshot).toHaveBeenNthCalledWith(1, 77);
    expect(snapshot).toHaveBeenNthCalledWith(2, 88);
  });

  it("decodes managed config and stop-plan capability calls at the trusted boundary", async () => {
    const importConfig = vi.fn(async () => ({ ok: false, error: "import probe" } as const));
    const removeSavedConfig = vi.fn(async () => ({ ok: true } as const));
    const prepareStopJob = vi.fn(async () => ({ ok: false, error: "stop probe" } as const));
    const executeStopPlan = vi.fn(async () => ({
      ok: true as const,
      value: {
        stoppedJobIds: [7],
        failedJobIds: [],
        firewall: { status: "removed" as const, ruleCount: 1 },
      },
    }));
    registerIpcHandlers(
      registryMock({ importConfig, removeSavedConfig, prepareStopJob, executeStopPlan }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event, sender } = invokeEvent("sliver://app/index.html", 77);
    const id = "3f3bfca3-b80a-4cf2-b7e2-a2d86e5a01b2";
    const token = "8e577480-5dc2-4dde-aa58-23c8f1770627";

    await electronMocks.handlers.get(IPC.importConfig)?.(event, { displayName: "Local operator" });
    await electronMocks.handlers.get(IPC.removeSavedConfig)?.(event, { id });
    await electronMocks.handlers.get(IPC.prepareStopJob)?.(event, 7);
    await electronMocks.handlers.get(IPC.executeStopPlan)?.(event, {
      token,
      removeManagedFirewallRule: true,
    });

    expect(importConfig).toHaveBeenCalledWith(sender, "Local operator");
    expect(removeSavedConfig).toHaveBeenCalledWith(77, id);
    expect(prepareStopJob).toHaveBeenCalledWith(77, 7);
    expect(executeStopPlan).toHaveBeenCalledWith(77, {
      token,
      removeManagedFirewallRule: true,
    });
  });

  it("rejects malformed saved-config IDs at the central IPC boundary", () => {
    const connectSavedConfig = vi.fn(async () => ({ ok: false, error: "not called" } as const));
    registerIpcHandlers(registryMock({ connectSavedConfig }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);

    expect(() => electronMocks.handlers.get(IPC.connectSavedConfig)?.(event, "../../operator.cfg")).toThrow(
      /invalid saved configuration ID/,
    );
    expect(() => electronMocks.handlers.get(IPC.connectSavedConfig)?.(event, { id: "anything" })).toThrow(
      /invalid saved configuration ID/,
    );
    expect(connectSavedConfig).not.toHaveBeenCalled();
  });

  it.each([
    IPC.chooseConfig,
    IPC.listSavedConfigs,
    IPC.disconnect,
    IPC.getSnapshot,
    IPC.refresh,
    IPC.listLocalNetworkInterfaces,
    IPC.openCloudDeploymentWindow,
    IPC.openRdpWindow,
    IPC.openInteractionWindow,
    IPC.claimInteractionWindow,
    IPC.exitApp,
    IPC.getApplicationSettings,
    IPC.getApplicationIcon,
    IPC.getApplicationUpdateState,
    IPC.checkForApplicationUpdates,
    IPC.restartToApplyApplicationUpdate,
    IPC.chooseCertificatePair,
    IPC.prepareStopAllJobs,
    IPC.listExecutionCatalog,
  ] as const)("rejects unexpected arguments for %s", (channel) => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);

    expect(() => electronMocks.handlers.get(channel)?.(event, "unexpected")).toThrow(/invalid arguments/);
  });

  it("accepts the beacon inventory refresh scope on the existing refresh channel", async () => {
    const refresh = vi.fn(async () => ({ ok: false, error: "offline" } as const));
    registerIpcHandlers(registryMock({ refresh }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);
    const handler = electronMocks.handlers.get(IPC.refresh)!;
    await handler(event, "beacons");
    expect(refresh).toHaveBeenCalledWith(77, "beacons");
    expect(() => handler(event, "beacons", "extra")).toThrow(/invalid arguments/);
  });

  it.each(
    [
      [IPC.openWindow, [{}]],
      [IPC.importConfig, [{ displayName: 7 }]],
      [IPC.removeSavedConfig, [{ id: "invalid" }]],
      [IPC.startListener, [{
        listener: { kind: "bogus", host: "127.0.0.1", port: 8888 },
        addManagedFirewallRule: true,
      }]],
      [IPC.startListener, [{
        listener: { kind: "mtls", host: "127.0.0.1", port: 8888 },
        addManagedFirewallRule: true,
        unexpected: true,
      }]],
      [IPC.prepareStopJob, ["7"]],
      [IPC.executeStopPlan, [{ token: "invalid", removeManagedFirewallRule: true }]],
      [IPC.executeStopPlan, [{
        token: "8e577480-5dc2-4dde-aa58-23c8f1770627",
        removeManagedFirewallRule: true,
        unexpected: true,
      }]],
      [IPC.generate, [{ name: "incomplete" }]],
      [IPC.generateFromProfile, [{ profileName: 7, name: "test" }]],
      [IPC.downloadBuild, [7]],
      [IPC.deleteBuild, [{}]],
      [IPC.setStagedBuilds, [["valid", 7]]],
      [IPC.saveProfile, [{ profileName: "test", config: {} }]],
      [IPC.deleteProfile, [7]],
    ] satisfies ReadonlyArray<readonly [IpcInvokeChannel, readonly unknown[]]>,
  )("rejects malformed renderer payloads for %s", (channel, args) => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);

    expect(() => electronMocks.handlers.get(channel)?.(event, ...args)).toThrow(/Rejected invalid/);
  });

  it.each([
    { kind: "mtls", host: "127.0.0.1", port: 8888 },
    {
      kind: "wireguard",
      host: "127.0.0.1",
      port: 51820,
      tunnelIp: "100.64.0.1",
      tcpCommsPort: 1337,
      keyExchangePort: 1338,
    },
    {
      kind: "dns",
      host: "127.0.0.1",
      port: 53,
      domains: "example.test",
      canaries: true,
      enforceOtp: false,
    },
    {
      kind: "http",
      host: "127.0.0.1",
      port: 80,
      domain: "example.test",
      website: "default",
      enforceOtp: false,
      longPollTimeoutSeconds: 10,
      longPollJitterSeconds: 2,
      acme: false,
      randomizeJarm: false,
      certificateToken: "",
    },
    {
      kind: "https",
      host: "127.0.0.1",
      port: 443,
      domain: "example.test",
      website: "default",
      enforceOtp: true,
      longPollTimeoutSeconds: 10,
      longPollJitterSeconds: 2,
      acme: true,
      randomizeJarm: true,
      certificateToken: "",
    },
    {
      kind: "stage",
      host: "127.0.0.1",
      port: 8443,
      profileName: "default",
      compression: "gzip",
      aesKey: "",
      aesIv: "",
      rc4Key: "",
    },
  ] satisfies readonly ListenerInput[])("decodes a valid $kind listener payload", async (listener) => {
    const startListener = vi.fn(async () => ({ ok: false, error: "listener probe" } as const));
    registerIpcHandlers(registryMock({ startListener }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html", 77);

    await expect(electronMocks.handlers.get(IPC.startListener)?.(event, {
      listener,
      addManagedFirewallRule: true,
    })).resolves.toEqual({
      ok: false,
      error: "listener probe",
    });
    expect(startListener).toHaveBeenCalledWith(77, {
      listener,
      addManagedFirewallRule: true,
    });
  });

  it("decodes valid structured operation payloads before forwarding them", async () => {
    const createWindow = vi.fn();
    const generate = vi.fn(async () => ({ ok: false, error: "generate probe" } as const));
    const generateFromProfile = vi.fn(async () => ({ ok: false, error: "profile generation probe" } as const));
    const setStagedBuilds = vi.fn(async () => ({ ok: false, error: "staging probe" } as const));
    const saveProfile = vi.fn(async () => ({ ok: false, error: "profile save probe" } as const));
    registerIpcHandlers(
      registryMock({ generate, generateFromProfile, setStagedBuilds, saveProfile }),
      createWindow,
      RENDERER_URL,
    );
    const { event, sender } = invokeEvent("sliver://app/index.html", 77);
    const profileGeneration = { profileName: "default", name: "test" };
    const profileSave = { profileName: "default", config: defaultGenerateInput, overwrite: false };
    const stagedBuilds = ["alpha", "bravo"];

    expect(electronMocks.handlers.get(IPC.openWindow)?.(event, { inheritConnection: true })).toEqual({ ok: true });
    await expect(electronMocks.handlers.get(IPC.generate)?.(event, defaultGenerateInput)).resolves.toEqual({
      ok: false,
      error: "generate probe",
    });
    await electronMocks.handlers.get(IPC.generateFromProfile)?.(event, profileGeneration);
    await electronMocks.handlers.get(IPC.setStagedBuilds)?.(event, stagedBuilds);
    await electronMocks.handlers.get(IPC.saveProfile)?.(event, profileSave);

    expect(createWindow).toHaveBeenCalledWith(77);
    expect(generate).toHaveBeenCalledWith(sender, defaultGenerateInput);
    expect(generateFromProfile).toHaveBeenCalledWith(sender, profileGeneration);
    expect(setStagedBuilds).toHaveBeenCalledWith(77, stagedBuilds);
    expect(saveProfile).toHaveBeenCalledWith(77, profileSave);
  });

  it("opens and claims only main-owned managed-shell windows with exact renderer identity", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const claim = vi.fn(async () => ({ ok: false as const, error: "claim probe" }));
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL, { open, claim });
    const { event } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const resourceId = "P".repeat(43);

    await expect(electronMocks.handlers.get(IPC.openSessionShellWindow)?.(event, {
      preferredResourceId: resourceId,
    })).resolves.toEqual({ ok: true });
    await expect(electronMocks.handlers.get(IPC.claimSessionShellWindow)?.(event)).resolves.toEqual({
      ok: false,
      error: "claim probe",
    });
    expect(open).toHaveBeenCalledWith(
      { contentsId: 77, rendererProcessId: 100, rendererFrameToken: "main-frame" },
      { preferredResourceId: resourceId },
    );
    expect(claim).toHaveBeenCalledWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });

    expect(() => electronMocks.handlers.get(IPC.openSessionShellWindow)?.(event, {
      preferredResourceId: "not-an-opaque-resource",
    })).toThrow(/invalid open managed-shell window input/i);
    expect(() => electronMocks.handlers.get(IPC.openSessionShellWindow)?.(event, {
      preferredResourceId: resourceId,
      targetId: "attacker-selected-session",
    })).toThrow(/invalid open managed-shell window input/i);
    expect(() => electronMocks.handlers.get(IPC.claimSessionShellWindow)?.(event, {})).toThrow(
      /invalid arguments/i,
    );
  });

  it("opens and claims session panel windows through the trusted main-frame controller", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const claim = vi.fn(async () => ({ ok: false as const, error: "claim probe" }));
    registerIpcHandlers(
      registryMock(), vi.fn(), RENDERER_URL,
      undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined,
      { open, claim },
    );
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const identity = { contentsId: 77, rendererProcessId: 100, rendererFrameToken: "main-frame" };

    for (const panel of ["execution", "files", "processes", "network", "registry"] as const) {
      await expect(electronMocks.handlers.get(IPC.openSessionPanelWindow)?.(trusted.event, { panel }))
        .resolves.toEqual({ ok: true });
      expect(open).toHaveBeenLastCalledWith(identity, { panel });
    }
    await expect(electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(trusted.event))
      .resolves.toEqual({ ok: false, error: "claim probe" });
    expect(claim).toHaveBeenCalledExactlyOnceWith(identity);

    for (const input of [
      {},
      { panel: "terminal" },
      { panel: "files", targetId: "attacker-selected-session" },
      { panel: null },
    ]) {
      expect(() => electronMocks.handlers.get(IPC.openSessionPanelWindow)?.(trusted.event, input))
        .toThrow(/invalid/i);
    }
    expect(() => electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(trusted.event, {}))
      .toThrow(/invalid arguments/i);

    const untrusted = invokeEvent("sliver://app.evil.test/index.html", 88);
    expect(() => electronMocks.handlers.get(IPC.openSessionPanelWindow)?.(untrusted.event, { panel: "files" }))
      .toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(untrusted.event))
      .toThrow(/untrusted renderer/i);

    const child = invokeEvent("sliver://app/index.html?surface=session-panel", 99);
    Object.defineProperty(child.event, "senderFrame", {
      value: { ...child.mainFrame, frameToken: "child-frame" } as WebFrameMain,
    });
    expect(() => electronMocks.handlers.get(IPC.openSessionPanelWindow)?.(child.event, { panel: "registry" }))
      .toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(child.event))
      .toThrow(/untrusted renderer/i);

    const wrongProcess = invokeEvent("sliver://app/index.html?surface=session-panel", 100);
    Object.defineProperty(wrongProcess.event, "senderFrame", {
      value: { ...wrongProcess.mainFrame, processId: 101 } as WebFrameMain,
    });
    expect(() => electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(wrongProcess.event))
      .toThrow(/untrusted renderer/i);

    expect(open).toHaveBeenCalledTimes(5);
    expect(claim).toHaveBeenCalledOnce();
  });

  it("rejects a session panel claim without a main-owned window controller", () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html?surface=session-panel", 77);

    expect(electronMocks.handlers.get(IPC.claimSessionPanelWindow)?.(event))
      .toMatchObject({ ok: false });
  });

  it("opens, claims, and attaches a console without renderer-authored profile material", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const context = {
      kind: "console" as const,
      configName: "Production",
      shortcutModifier: "Command" as const,
      initialTab: {
        tabId: "T".repeat(43),
        attachmentToken: "C".repeat(43),
        label: "Console 1",
      },
    };
    const claim = vi.fn(async () => ({ ok: true as const, value: context }));
    const nextTab = {
      tabId: "N".repeat(43),
      attachmentToken: "E".repeat(43),
      label: "Console 2",
    };
    const createTab = vi.fn(async () => ({ ok: true as const, value: nextTab }));
    const closeResult = { remainingTabs: 1 };
    const closeTab = vi.fn(async () => ({ ok: true as const, value: closeResult }));
    const attach = vi.fn();
    registerIpcHandlers(
      registryMock(),
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      undefined,
      undefined,
      { open, claim, createTab, closeTab, attach },
    );
    const trusted = invokeEvent("sliver://app/index.html", 77);

    await expect(electronMocks.handlers.get(IPC.openConsoleWindow)?.(trusted.event)).resolves.toEqual({ ok: true });
    await expect(electronMocks.handlers.get(IPC.claimConsoleWindow)?.(trusted.event)).resolves.toEqual({
      ok: true,
      value: context,
    });
    await expect(electronMocks.handlers.get(IPC.createConsoleTab)?.(trusted.event)).resolves.toEqual({
      ok: true,
      value: nextTab,
    });
    await expect(electronMocks.handlers.get(IPC.closeConsoleTab)?.(
      trusted.event,
      nextTab.tabId,
    )).resolves.toEqual({ ok: true, value: closeResult });
    expect(open).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    expect(claim).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    expect(createTab).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    expect(closeTab).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    }, nextTab.tabId);
    expect(() => electronMocks.handlers.get(IPC.openConsoleWindow)?.(trusted.event, {
      configPath: "/tmp/attacker.cfg",
    })).toThrow(/invalid arguments/iu);
    expect(() => electronMocks.handlers.get(IPC.createConsoleTab)?.(trusted.event, {})).toThrow(/invalid arguments/iu);
    expect(() => electronMocks.handlers.get(IPC.closeConsoleTab)?.(trusted.event, "short")).toThrow(
      /invalid console tab ID/iu,
    );
    expect(closeTab).toHaveBeenCalledOnce();

    const port = messagePort();
    const request = { v: 1 as const, attachmentToken: "D".repeat(43) };
    requireConsoleStreamListener()(streamEvent("sliver://app/index.html", 77, [port]).event, request);
    expect(attach).toHaveBeenCalledExactlyOnceWith(
      { contentsId: 77, rendererProcessId: 100, rendererFrameToken: "main-frame" },
      request,
      port,
    );
    expect(Object.isFrozen(attach.mock.calls[0]?.[1])).toBe(true);

    const rejected = messagePort();
    requireConsoleStreamListener()(streamEvent("sliver://app/index.html", 77, [rejected]).event, {
      ...request,
      configPath: "/tmp/attacker.cfg",
    });
    expect(rejected.close).toHaveBeenCalledOnce();
    expect(attach).toHaveBeenCalledOnce();
  });

  it("opens and claims an interaction window only for the exact trusted main-frame identity", async () => {
    const open = vi.fn(async () => ({ ok: true as const }));
    const claim = vi.fn(async () => ({ ok: false as const, error: "claim probe" }));
    const selectTarget = vi.fn(async () => ({ ok: false as const, error: "selection probe" }));
    registerIpcHandlers(
      registryMock(),
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      { open, claim, selectTarget },
    );
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);

    await expect(
      electronMocks.handlers.get(IPC.openInteractionWindow)?.(trusted.event),
    ).resolves.toEqual({ ok: true });
    expect(open).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });
    await expect(
      electronMocks.handlers.get(IPC.claimInteractionWindow)?.(trusted.event),
    ).resolves.toEqual({ ok: false, error: "claim probe" });
    expect(claim).toHaveBeenCalledExactlyOnceWith({
      contentsId: 77,
      rendererProcessId: 100,
      rendererFrameToken: "main-frame",
    });

    expect(() => electronMocks.handlers.get(IPC.openInteractionWindow)?.(
      trusted.event,
      { targetId: "attacker-selected-session" },
    )).toThrow(/invalid arguments/i);
    expect(() => electronMocks.handlers.get(IPC.claimInteractionWindow)?.(
      trusted.event,
      { targetId: "attacker-selected-session" },
    )).toThrow(/invalid arguments/i);

    const untrusted = invokeEvent("sliver://app.evil.test/index.html", 88);
    expect(() => electronMocks.handlers.get(IPC.openInteractionWindow)?.(untrusted.event)).toThrow(
      /untrusted renderer/i,
    );
    expect(() => electronMocks.handlers.get(IPC.claimInteractionWindow)?.(untrusted.event)).toThrow(
      /untrusted renderer/i,
    );

    const child = invokeEvent("sliver://app/index.html#/sessions/session_1", 99);
    Object.defineProperty(child.event, "senderFrame", {
      value: { ...child.mainFrame, frameToken: "child-frame" } as WebFrameMain,
    });
    expect(() => electronMocks.handlers.get(IPC.openInteractionWindow)?.(child.event)).toThrow(
      /untrusted renderer/i,
    );
    expect(() => electronMocks.handlers.get(IPC.claimInteractionWindow)?.(child.event)).toThrow(
      /untrusted renderer/i,
    );

    const wrongProcess = invokeEvent("sliver://app/index.html#/sessions/session_1", 100);
    Object.defineProperty(wrongProcess.event, "senderFrame", {
      value: { ...wrongProcess.mainFrame, processId: 101 } as WebFrameMain,
    });
    expect(() => electronMocks.handlers.get(IPC.claimInteractionWindow)?.(wrongProcess.event)).toThrow(
      /untrusted renderer/i,
    );
    expect(open).toHaveBeenCalledOnce();
    expect(claim).toHaveBeenCalledOnce();
  });

  it("rejects interaction claims when no main-owned controller recognizes the window", async () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html?surface=interaction", 77);

    expect(electronMocks.handlers.get(IPC.claimInteractionWindow)?.(event)).toEqual({
      ok: false,
      error: "This window is not authorized to host an interaction workspace",
    });
  });

  it("routes target selection through the interaction controller when one is installed", async () => {
    const registrySelectTarget = vi.fn(async () => ({ ok: false as const, error: "registry probe" }));
    const controllerSelectTarget = vi.fn(async () => ({ ok: false as const, error: "controller probe" }));
    registerIpcHandlers(
      registryMock({ selectTarget: registrySelectTarget }),
      vi.fn(),
      RENDERER_URL,
      undefined,
      undefined,
      {
        open: vi.fn(async () => ({ ok: true as const })),
        claim: vi.fn(async () => ({ ok: false as const, error: "claim probe" })),
        selectTarget: controllerSelectTarget,
      },
    );
    const { event } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const target = {
      mode: "session",
      id: "session_2",
      backendEpoch: 3,
      domainRevision: 8,
      fingerprint: "b".repeat(64),
    } as const;

    await expect(electronMocks.handlers.get(IPC.selectTarget)?.(event, target)).resolves.toEqual({
      ok: false,
      error: "controller probe",
    });
    expect(controllerSelectTarget).toHaveBeenCalledExactlyOnceWith(
      { contentsId: 77, rendererProcessId: 100, rendererFrameToken: "main-frame" },
      target,
    );
    expect(registrySelectTarget).not.toHaveBeenCalled();
  });

  it("routes full task responses through the selected window with validated page offsets", async () => {
    const getBeaconTaskResponse = vi.fn(async () => ({ ok: false as const, error: "response probe" }));
    registerIpcHandlers(registryMock({ getBeaconTaskResponse }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html#/targets", 77);
    const handler = electronMocks.handlers.get(IPC.getBeaconTaskResponse)!;
    await handler(event, { taskId: "task_1", offset: 65_536 });
    expect(getBeaconTaskResponse).toHaveBeenCalledExactlyOnceWith(77, "task_1", 65_536);
    for (const input of [
      { taskId: "task_1", beaconId: "other" },
      { taskId: "task_1", offset: -1 },
      { taskId: "task_1", offset: 0.1 },
      { taskId: "../task_1" },
    ]) expect(() => handler(event, input)).toThrow();
    expect(() => handler(event)).toThrow();
    expect(() => handler(event, { taskId: "task_1" }, "extra")).toThrow();
    const { event: untrusted } = invokeEvent("https://example.invalid/index.html", 77);
    expect(() => handler(untrusted, { taskId: "task_1" })).toThrow(/untrusted renderer/iu);
    expect(getBeaconTaskResponse).toHaveBeenCalledTimes(1);
  });

  it("accepts only main-issued target references and compiled operation identifiers", async () => {
    const listTargets = vi.fn(async () => ({ ok: true as const, value: { items: [], page: { limit: 100, total: 0, truncated: false } } }));
    const selectTarget = vi.fn(async () => ({ ok: false as const, error: "selection probe" }));
    const submitTargetOperation = vi.fn(async () => ({ ok: false as const, error: "operation probe" }));
    const prepareTargetAction = vi.fn(async () => ({ ok: false as const, error: "action probe" }));
    registerIpcHandlers(
      registryMock({ listTargets, selectTarget, submitTargetOperation, prepareTargetAction }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event } = invokeEvent("sliver://app/index.html#/targets", 77);
    const target = {
      mode: "beacon",
      id: "beacon_1",
      backendEpoch: 3,
      domainRevision: 7,
      fingerprint: "a".repeat(64),
    } as const;

    await electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      limit: 100,
      query: "prod-mac",
    });
    await electronMocks.handlers.get(IPC.selectTarget)?.(event, target);
    await electronMocks.handlers.get(IPC.submitTargetOperation)?.(event, {
      operationId: "target.env-set",
      name: "GUI_M1_TEST",
      value: "bounded-value",
    });
    await electronMocks.handlers.get(IPC.prepareTargetAction)?.(event, { actionId: "beacon.remove" });
    expect(selectTarget).toHaveBeenCalledWith(77, target);
    expect(listTargets).toHaveBeenCalledWith(77, {
      mode: "session",
      limit: 100,
      query: "prod-mac",
    });
    expect(submitTargetOperation).toHaveBeenCalledWith(77, {
      operationId: "target.env-set",
      name: "GUI_M1_TEST",
      value: "bounded-value",
    });
    expect(prepareTargetAction).toHaveBeenCalledWith(77, { actionId: "beacon.remove" });

    expect(() => electronMocks.handlers.get(IPC.selectTarget)?.(event, { ...target, path: "/tmp/secret" })).toThrow(
      /invalid target reference/i,
    );
    expect(() => electronMocks.handlers.get(IPC.submitTargetOperation)?.(event, {
      operationId: "raw.rpc",
      method: "SessionsKillAll",
      payload: { admin: true },
    })).toThrow(/not an allowed target operation/);
    expect(() => electronMocks.handlers.get(IPC.prepareTargetAction)?.(event, {
      actionId: "sessions.kill-all",
    })).toThrow(/invalid target action input/i);
    expect(() => electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      cursor: "500",
      limit: 100,
    })).toThrow(/invalid target catalog page request/i);
    expect(() => electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      limit: 101,
    })).toThrow(/invalid target catalog page request/i);
    expect(() => electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      limit: 100,
      targetId: "session_1",
    })).toThrow(/invalid target catalog page request/i);
    expect(() => electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      query: "x".repeat(129),
    })).toThrow(/invalid target catalog page request/i);
    expect(() => electronMocks.handlers.get(IPC.listTargets)?.(event, {
      mode: "session",
      query: "prod\0mac",
    })).toThrow(/invalid target catalog page request/i);
    expect(submitTargetOperation).toHaveBeenCalledOnce();
  });

  it("routes only closed beacon mutation review inputs and tokens", async () => {
    const prepareBeaconMutation = vi.fn(async () => ({ ok: false as const, error: "review probe" }));
    const executeBeaconMutation = vi.fn(async () => ({ ok: false as const, error: "execute probe" }));
    const discardBeaconMutation = vi.fn(async () => ({ ok: false as const, error: "discard probe" }));
    registerIpcHandlers(
      registryMock({ prepareBeaconMutation, executeBeaconMutation, discardBeaconMutation }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event } = invokeEvent("sliver://app/index.html#/targets", 77);
    const mutation = {
      operationId: "beacon.registry.write",
      hive: "HKLM",
      path: "Software\\Example",
      key: "Enabled",
      value: { type: "dword", value: 1 },
    } as const;
    const token = "8e577480-5dc2-4dde-aa58-23c8f1770627";

    await electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(event, mutation);
    await electronMocks.handlers.get(IPC.executeBeaconMutation)?.(event, { token });
    await electronMocks.handlers.get(IPC.discardBeaconMutation)?.(event, { token });

    expect(prepareBeaconMutation).toHaveBeenCalledExactlyOnceWith(77, mutation);
    expect(executeBeaconMutation).toHaveBeenCalledExactlyOnceWith(77, token);
    expect(discardBeaconMutation).toHaveBeenCalledExactlyOnceWith(77, token);

    expect(() => electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(event, {
      ...mutation,
      targetId: "beacon_other",
    })).toThrow(/unexpected/i);
    expect(() => electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(event, {
      ...mutation,
      rpc: "RegistryWrite",
    })).toThrow(/unexpected/i);
    expect(() => electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(event, {
      operationId: "beacon.registry.read",
      hive: "HKLM",
      path: "Software\\Example",
      key: "Enabled",
    })).toThrow(/does not require beacon mutation review/i);
    expect(() => electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(event, mutation, mutation))
      .toThrow(/beacon mutation input/i);
    expect(() => electronMocks.handlers.get(IPC.executeBeaconMutation)?.(event, { token, targetId: "beacon_other" }))
      .toThrow(/expected exactly these fields: token/i);
    expect(() => electronMocks.handlers.get(IPC.discardBeaconMutation)?.(event, { token: "" }))
      .toThrow(/token/i);

    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/targets", 88);
    expect(() => electronMocks.handlers.get(IPC.prepareBeaconMutation)?.(untrusted.event, mutation))
      .toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.executeBeaconMutation)?.(untrusted.event, { token }))
      .toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.discardBeaconMutation)?.(untrusted.event, { token }))
      .toThrow(/untrusted renderer/i);
    expect(prepareBeaconMutation).toHaveBeenCalledOnce();
    expect(executeBeaconMutation).toHaveBeenCalledOnce();
    expect(discardBeaconMutation).toHaveBeenCalledOnce();
  });

  it("routes only closed session-workbench operations and main-owned action plans", async () => {
    const runSessionWorkbench = vi.fn(async () => ({ ok: false as const, error: "workbench probe" }));
    const prepareSessionDestructiveAction = vi.fn(async () => ({ ok: false as const, error: "review probe" }));
    const executeSessionDestructiveActionPlan = vi.fn(async () => ({ ok: false as const, error: "execute probe" }));
    registerIpcHandlers(
      registryMock({
        runSessionWorkbench,
        prepareSessionDestructiveAction,
        executeSessionDestructiveActionPlan,
      }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event, sender } = invokeEvent("sliver://app/index.html#/sessions", 77);
    const planToken = "8e577480-5dc2-4dde-aa58-23c8f1770627";

    await electronMocks.handlers.get(IPC.runSessionWorkbench)?.(event, {
      operationId: "session.filesystem.ls",
      path: "/tmp",
      limit: 100,
    });
    await electronMocks.handlers.get(IPC.prepareSessionDestructiveAction)?.(event, {
      actionId: "session.filesystem.rm",
      path: "/tmp/reviewed",
      recursive: false,
      force: false,
    });
    await electronMocks.handlers.get(IPC.executeSessionDestructiveActionPlan)?.(event, { token: planToken });

    expect(runSessionWorkbench).toHaveBeenCalledWith(sender, {
      operationId: "session.filesystem.ls",
      path: "/tmp",
      limit: 100,
    });
    expect(prepareSessionDestructiveAction).toHaveBeenCalledWith(77, {
      actionId: "session.filesystem.rm",
      path: "/tmp/reviewed",
      recursive: false,
      force: false,
    });
    expect(executeSessionDestructiveActionPlan).toHaveBeenCalledWith(77, planToken);

    expect(() => electronMocks.handlers.get(IPC.runSessionWorkbench)?.(event, {
      operationId: "session.shell.execute",
      command: "whoami",
    })).toThrow(/unknown session workbench operation/i);
    expect(() => electronMocks.handlers.get(IPC.runSessionWorkbench)?.(event, {
      operationId: "session.filesystem.pwd",
      sessionId: "attacker-selected-session",
    })).toThrow(/unexpected session input field/i);
    expect(() => electronMocks.handlers.get(IPC.prepareSessionDestructiveAction)?.(event, {
      actionId: "sessions.kill-all",
    })).toThrow(/unknown session destructive action/i);
    expect(() => electronMocks.handlers.get(IPC.executeSessionDestructiveActionPlan)?.(event, {
      token: planToken,
      targetId: "session_1",
    })).toThrow(/unexpected session input field/i);
  });

  it("routes a dropped upload only through the private exact request envelope", async () => {
    const runDroppedSessionUpload = vi.fn(async () => ({ ok: false as const, error: "upload probe" }));
    registerIpcHandlers(registryMock({ runDroppedSessionUpload }), vi.fn(), RENDERER_URL);
    const { event, sender } = invokeEvent("sliver://app/index.html#/sessions", 77);
    const input = {
      remotePath: "/tmp",
      isIOC: true,
      isDirectory: false as const,
      overwrite: false as const,
    };
    const handler = electronMocks.handlers.get(SESSION_DROPPED_UPLOAD_IPC_CHANNEL);

    await handler?.(event, { sourcePath: "/private/operator/drop.bin", input });

    expect(runDroppedSessionUpload).toHaveBeenCalledExactlyOnceWith(
      sender,
      "/private/operator/drop.bin",
      input,
    );
    expect(() => handler?.(event, { sourcePath: "", input })).toThrow(/sourcePath/u);
    expect(() => handler?.(event, {
      sourcePath: "/private/operator/drop.bin",
      input: { ...input, overwrite: true },
    })).toThrow(/overwrite must be false/u);
    expect(() => handler?.(event, {
      sourcePath: "/private/operator/drop.bin",
      input,
      targetId: "attacker-selected-session",
    })).toThrow(/Unexpected session input field/u);
    expect(() => handler?.(event, { sourcePath: "/private/operator/drop.bin", input }, true))
      .toThrow(/invalid dropped session upload request/u);
  });

  it("routes dropped loot only through the private exact request envelope", async () => {
    const addDroppedLoot = vi.fn(async () => ({ ok: false as const, error: "loot probe" }));
    registerIpcHandlers(registryMock({ addDroppedLoot }), vi.fn(), RENDERER_URL);
    const { event, sender } = invokeEvent("sliver://app/index.html#/loot", 77);
    const handler = electronMocks.handlers.get(LOOT_DROPPED_ADD_IPC_CHANNEL);

    await handler?.(event, { sourcePath: "/private/operator/report.txt" });

    expect(addDroppedLoot).toHaveBeenCalledExactlyOnceWith(sender, "/private/operator/report.txt");
    expect(() => handler?.(event, { sourcePath: "" })).toThrow(/invalid dropped loot request/u);
    expect(() => handler?.(event, { sourcePath: "/tmp/report", name: "override" }))
      .toThrow(/invalid dropped loot request/u);
    expect(() => handler?.(event, { sourcePath: "/tmp/report" }, true))
      .toThrow(/invalid dropped loot request/u);
    expect(addDroppedLoot).toHaveBeenCalledTimes(1);
  });

  it("parses shell invokes and binds preparation to the exact renderer document", async () => {
    const prepareSessionShell = vi.fn(async () => ({ ok: false as const, error: "prepare probe" }));
    const listSessionShells = vi.fn(async () => ({ ok: false as const, error: "list probe" }));
    const actOnSessionShell = vi.fn(async () => ({ ok: false as const, error: "action probe" }));
    const getTerminalRuntime = vi.fn(async () => ({ ok: false as const, error: "runtime probe" }));
    registerIpcHandlers(
      registryMock({ prepareSessionShell, listSessionShells, actOnSessionShell, getTerminalRuntime }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const resourceId = "R".repeat(43);

    await electronMocks.handlers.get(IPC.prepareSessionShell)?.(event, {
      path: "/bin/zsh",
      requestPty: true,
      rows: 30,
      columns: 100,
    });
    await electronMocks.handlers.get(IPC.listSessionShells)?.(event, {});
    await electronMocks.handlers.get(IPC.actOnSessionShell)?.(event, { resourceId, action: "attach" });
    await electronMocks.handlers.get(IPC.getTerminalRuntime)?.(event);

    expect(prepareSessionShell).toHaveBeenCalledWith(77, 100, "main-frame", {
      path: "/bin/zsh",
      requestPty: true,
      rows: 30,
      columns: 100,
    });
    expect(listSessionShells).toHaveBeenCalledWith(77, 100, "main-frame", {});
    expect(actOnSessionShell).toHaveBeenCalledWith(77, 100, "main-frame", { resourceId, action: "attach" });
    expect(getTerminalRuntime).toHaveBeenCalledWith(77);

    expect(() => electronMocks.handlers.get(IPC.prepareSessionShell)?.(event, {
      requestPty: false,
      rows: 30,
      columns: 100,
    })).toThrow(/dimensions require requestPty/i);
    expect(() => electronMocks.handlers.get(IPC.listSessionShells)?.(event, { targetId: "session_1" })).toThrow(
      /unexpected .* field/i,
    );
    expect(() => electronMocks.handlers.get(IPC.actOnSessionShell)?.(event, {
      resourceId,
      action: "raw-tunnel",
    })).toThrow(/unsupported/i);
  });

  it("opens a BOF directory only for a trusted main-frame sender without path arguments", async () => {
    const chooseBofDirectory = vi.fn(async () => ({ ok: true as const, value: null }));
    registerIpcHandlers(registryMock({ chooseBofDirectory }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/sessions/session_1", 88);
    const handler = electronMocks.handlers.get(IPC.chooseBofDirectory);

    await expect(handler?.(trusted.event)).resolves.toEqual({ ok: true, value: null });
    expect(chooseBofDirectory).toHaveBeenCalledExactlyOnceWith(trusted.sender);
    expect(() => handler?.(trusted.event, "/tmp/operator-selected")).toThrow(/invalid arguments/iu);
    expect(() => handler?.(untrusted.event)).toThrow(/untrusted renderer/iu);
    expect(chooseBofDirectory).toHaveBeenCalledOnce();
  });

  it("routes only strictly parsed execution operations through the trusted window boundary", async () => {
    const listExecutionCatalog = vi.fn(async () => ({ ok: false as const, error: "catalog probe" }));
    const runExecutionRead = vi.fn(async () => ({ ok: false as const, error: "read probe" }));
    const prepareExecutionAction = vi.fn(async () => ({ ok: false as const, error: "prepare probe" }));
    const executeExecutionPlan = vi.fn(async () => ({ ok: false as const, error: "execute probe" }));
    const discardExecutionPlan = vi.fn(async () => ({ ok: false as const, error: "discard probe" }));
    const getExecutionResult = vi.fn(async () => ({ ok: false as const, error: "result probe" }));
    const readExecutionOutput = vi.fn(async () => ({ ok: false as const, error: "output probe" }));
    const addExecutionOutputToLoot = vi.fn(async () => ({ ok: false as const, error: "loot probe" }));
    const saveExecutionResult = vi.fn(async () => ({ ok: false as const, error: "save probe" }));
    const listProcessExecutionHistory = vi.fn(async () => ({ ok: false as const, error: "history probe" }));
    const clearProcessExecutionHistory = vi.fn(async () => ({ ok: false as const, error: "clear probe" }));
    registerIpcHandlers(
      registryMock({
        listExecutionCatalog,
        runExecutionRead,
        prepareExecutionAction,
        executeExecutionPlan,
        discardExecutionPlan,
        getExecutionResult,
        readExecutionOutput,
        addExecutionOutputToLoot,
        saveExecutionResult,
        listProcessExecutionHistory,
        clearProcessExecutionHistory,
      }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event, sender } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const action = { draft: { operationId: "privilege.revert" as const, timeoutSeconds: 30 } };
    const plan = { token: "execution_plan_1" };
    const request = { requestId: "execution_request_1" };
    const save = { ...request, stream: "combined" as const };

    await electronMocks.handlers.get(IPC.listExecutionCatalog)?.(event);
    await electronMocks.handlers.get(IPC.runExecutionRead)?.(event, {
      operationId: "execution.children",
      cursor: "children_page_2",
      limit: 25,
    });
    await electronMocks.handlers.get(IPC.prepareExecutionAction)?.(event, action);
    await electronMocks.handlers.get(IPC.executeExecutionPlan)?.(event, plan);
    await electronMocks.handlers.get(IPC.discardExecutionPlan)?.(event, plan);
    await electronMocks.handlers.get(IPC.getExecutionResult)?.(event, request);
    await electronMocks.handlers.get(IPC.readExecutionOutput)?.(event, save);
    await electronMocks.handlers.get(IPC.addExecutionOutputToLoot)?.(event, { ...save, name: "Report" });
    await electronMocks.handlers.get(IPC.saveExecutionResult)?.(event, save);
    await electronMocks.handlers.get(IPC.listProcessExecutionHistory)?.(event);
    await electronMocks.handlers.get(IPC.clearProcessExecutionHistory)?.(event, { id: request.requestId });

    expect(listExecutionCatalog).toHaveBeenCalledExactlyOnceWith(77);
    expect(runExecutionRead).toHaveBeenCalledExactlyOnceWith(77, {
      operationId: "execution.children",
      cursor: "children_page_2",
      limit: 25,
    });
    expect(prepareExecutionAction).toHaveBeenCalledExactlyOnceWith(sender, action);
    expect(executeExecutionPlan).toHaveBeenCalledExactlyOnceWith(77, plan);
    expect(discardExecutionPlan).toHaveBeenCalledExactlyOnceWith(77, plan);
    expect(getExecutionResult).toHaveBeenCalledExactlyOnceWith(77, request);
    expect(readExecutionOutput).toHaveBeenCalledExactlyOnceWith(77, save);
    expect(addExecutionOutputToLoot).toHaveBeenCalledExactlyOnceWith(77, { ...save, name: "Report" });
    expect(saveExecutionResult).toHaveBeenCalledExactlyOnceWith(sender, save);
    expect(listProcessExecutionHistory).toHaveBeenCalledExactlyOnceWith(77);
    expect(clearProcessExecutionHistory).toHaveBeenCalledExactlyOnceWith(77, { id: request.requestId });
  });

  it("routes .NET history only through the trusted window and a bounded clear input", async () => {
    const listDotNetExecutionHistory = vi.fn(async () => ({ ok: false as const, error: "history probe" }));
    const clearDotNetExecutionHistory = vi.fn(async () => ({ ok: false as const, error: "clear probe" }));
    registerIpcHandlers(registryMock({ listDotNetExecutionHistory, clearDotNetExecutionHistory }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/sessions/session_1", 88);

    await electronMocks.handlers.get(IPC.listDotNetExecutionHistory)?.(trusted.event);
    await electronMocks.handlers.get(IPC.clearDotNetExecutionHistory)?.(trusted.event, { id: "dotnet_request_1" });
    expect(listDotNetExecutionHistory).toHaveBeenCalledExactlyOnceWith(77);
    expect(clearDotNetExecutionHistory).toHaveBeenCalledExactlyOnceWith(77, { id: "dotnet_request_1" });
    expect(() => electronMocks.handlers.get(IPC.listDotNetExecutionHistory)?.(untrusted.event)).toThrow(/untrusted renderer/iu);
    expect(() => electronMocks.handlers.get(IPC.clearDotNetExecutionHistory)?.(trusted.event, {
      id: "dotnet_request_1", targetId: "other",
    })).toThrow(/unexpected field: targetId/iu);
    expect(clearDotNetExecutionHistory).toHaveBeenCalledOnce();
  });

  it("scrubs every raw credential view after successful prepare while retaining the parsed copy", async () => {
    const parsedCredentials: Uint8Array[] = [];
    const prepareExecutionAction = vi.fn(async (_sender: WebContents, input: PrepareExecutionActionInput) => {
      parsedCredentials.push(executionCredential(input));
      return { ok: true as const, value: {} as never };
    });
    registerIpcHandlers(registryMock({ prepareExecutionAction }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const secretText = "main-clone-secret";
    const drafts = [
      (password: Uint8Array) => ({
        operationId: "privilege.run-as",
        username: "operator",
        domain: "LAB",
        password,
        process: "cmd.exe",
        args: "/c whoami",
        showWindow: false,
        netOnly: false,
        timeoutSeconds: 30,
      }),
      (password: Uint8Array) => ({
        operationId: "privilege.make-token",
        username: "operator",
        domain: "LAB",
        password,
        logonType: "new-credentials",
        timeoutSeconds: 30,
      }),
      (password: Uint8Array) => ({
        operationId: "execution.ssh",
        hostname: "server",
        port: 22,
        username: "operator",
        command: ["id"],
        authentication: { kind: "password", password },
        timeoutSeconds: 30,
      }),
    ];

    for (const draft of drafts) {
      const rawPassword = Uint8Array.from(Buffer.from(secretText, "utf8"));
      const pending = electronMocks.handlers.get(IPC.prepareExecutionAction)?.(event, {
        draft: draft(rawPassword),
      }) as Promise<unknown>;

      expect(isZeroBytes(rawPassword)).toBe(true);
      await pending;
      const parsedPassword = parsedCredentials.at(-1);
      expect(parsedPassword).toBeDefined();
      expect(parsedPassword).not.toBe(rawPassword);
      expect(Buffer.from(parsedPassword!).toString("utf8")).toBe(secretText);
      parsedPassword?.fill(0);
    }
  });

  it("scrubs parsed credential copies when prepare fails or throws", async () => {
    const secretText = "failed-prepare-secret";
    for (const outcome of ["failure", "throw"] as const) {
      let parsedPassword: Uint8Array | undefined;
      const prepareExecutionAction = vi.fn(async (_sender: WebContents, input: PrepareExecutionActionInput) => {
        parsedPassword = executionCredential(input);
        if (outcome === "throw") throw new Error("prepare failed without credential detail");
        return { ok: false as const, error: "prepare failed" };
      });
      registerIpcHandlers(registryMock({ prepareExecutionAction }), vi.fn(), RENDERER_URL);
      const { event } = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
      const rawPassword = Uint8Array.from(Buffer.from(secretText, "utf8"));
      const pending = electronMocks.handlers.get(IPC.prepareExecutionAction)?.(event, {
        draft: {
          operationId: "privilege.make-token",
          username: "operator",
          domain: "LAB",
          password: rawPassword,
          logonType: "new-credentials",
          timeoutSeconds: 30,
        },
      }) as Promise<unknown>;

      expect(isZeroBytes(rawPassword)).toBe(true);
      if (outcome === "throw") {
        await expect(pending).rejects.toThrow("prepare failed without credential detail");
        await expect(pending).rejects.not.toThrow(secretText);
      } else {
        await expect(pending).resolves.toEqual({ ok: false, error: "prepare failed" });
      }
      expect(parsedPassword).toBeDefined();
      expect(isZeroBytes(parsedPassword!)).toBe(true);
    }
  });

  it("scrubs credential-shaped raw views on parse and trust rejection without exposing their contents", () => {
    const prepareExecutionAction = vi.fn(async () => ({ ok: false as const, error: "prepare probe" }));
    registerIpcHandlers(registryMock({ prepareExecutionAction }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/sessions/session_1", 88);
    const secretText = "rejected-boundary-secret";
    const malformedPassword = Uint8Array.from(Buffer.from(secretText, "utf8"));

    let parseFailure: unknown;
    try {
      electronMocks.handlers.get(IPC.prepareExecutionAction)?.(trusted.event, {
        draft: { operationId: "invalid-operation", password: malformedPassword },
      });
    } catch (error) {
      parseFailure = error;
    }
    expect(parseFailure).toBeInstanceOf(TypeError);
    expect(String(parseFailure)).not.toContain(secretText);
    expect(isZeroBytes(malformedPassword)).toBe(true);

    const untrustedPassword = Uint8Array.from(Buffer.from(secretText, "utf8"));
    let trustFailure: unknown;
    try {
      electronMocks.handlers.get(IPC.prepareExecutionAction)?.(untrusted.event, {
        draft: {
          operationId: "execution.ssh",
          hostname: "server",
          port: 22,
          username: "operator",
          command: ["id"],
          authentication: { kind: "password", password: untrustedPassword },
          timeoutSeconds: 30,
        },
      });
    } catch (error) {
      trustFailure = error;
    }
    expect(String(trustFailure)).toMatch(/untrusted renderer/i);
    expect(String(trustFailure)).not.toContain(secretText);
    expect(isZeroBytes(untrustedPassword)).toBe(true);
    expect(prepareExecutionAction).not.toHaveBeenCalled();
  });

  it("rejects untrusted and over-posted execution requests before registry dispatch", () => {
    const runExecutionRead = vi.fn(async () => ({ ok: false as const, error: "read probe" }));
    const prepareExecutionAction = vi.fn(async () => ({ ok: false as const, error: "prepare probe" }));
    const executeExecutionPlan = vi.fn(async () => ({ ok: false as const, error: "execute probe" }));
    const discardExecutionPlan = vi.fn(async () => ({ ok: false as const, error: "discard probe" }));
    const getExecutionResult = vi.fn(async () => ({ ok: false as const, error: "result probe" }));
    const readExecutionOutput = vi.fn(async () => ({ ok: false as const, error: "output probe" }));
    const addExecutionOutputToLoot = vi.fn(async () => ({ ok: false as const, error: "loot probe" }));
    const saveExecutionResult = vi.fn(async () => ({ ok: false as const, error: "save probe" }));
    const clearProcessExecutionHistory = vi.fn(async () => ({ ok: false as const, error: "clear probe" }));
    registerIpcHandlers(
      registryMock({
        runExecutionRead,
        prepareExecutionAction,
        executeExecutionPlan,
        discardExecutionPlan,
        getExecutionResult,
        readExecutionOutput,
        addExecutionOutputToLoot,
        saveExecutionResult,
        clearProcessExecutionHistory,
      }),
      vi.fn(),
      RENDERER_URL,
    );
    const trusted = invokeEvent("sliver://app/index.html#/sessions/session_1", 77);
    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/sessions/session_1", 88);

    expect(() => electronMocks.handlers.get(IPC.runExecutionRead)?.(untrusted.event, {
      operationId: "execution.children",
    })).toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.prepareExecutionAction)?.(trusted.event, {
      draft: { operationId: "privilege.revert", timeoutSeconds: 30, targetId: "session_2" },
    })).toThrow(/unexpected field: targetId/i);
    expect(() => electronMocks.handlers.get(IPC.executeExecutionPlan)?.(trusted.event, {
      token: "execution_plan_1",
      operationId: "privilege.revert",
    })).toThrow(/unexpected field: operationId/i);
    expect(() => electronMocks.handlers.get(IPC.discardExecutionPlan)?.(trusted.event, {
      token: "execution_plan_1",
      targetId: "session_2",
    })).toThrow(/unexpected field: targetId/i);
    expect(() => electronMocks.handlers.get(IPC.getExecutionResult)?.(trusted.event, {
      requestId: "execution_request_1",
      outputPath: "/tmp/secret",
    })).toThrow(/unexpected field: outputPath/i);
    expect(() => electronMocks.handlers.get(IPC.readExecutionOutput)?.(trusted.event, {
      requestId: "execution_request_1",
      stream: "stdout",
      targetId: "other",
    })).toThrow(/unexpected field: targetId/i);
    expect(() => electronMocks.handlers.get(IPC.readExecutionOutput)?.(untrusted.event, {
      requestId: "execution_request_1",
      stream: "stdout",
    })).toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.addExecutionOutputToLoot)?.(trusted.event, {
      requestId: "execution_request_1",
      stream: "stdout",
      name: "report",
      path: "/tmp/secret",
    })).toThrow(/unexpected field: path/i);
    expect(() => electronMocks.handlers.get(IPC.addExecutionOutputToLoot)?.(untrusted.event, {
      requestId: "execution_request_1",
      stream: "stdout",
      name: "report",
    })).toThrow(/untrusted renderer/i);
    expect(() => electronMocks.handlers.get(IPC.saveExecutionResult)?.(trusted.event, {
      requestId: "execution_request_1",
      stream: "combined",
      destinationPath: "/tmp/secret",
    })).toThrow(/unexpected field: destinationPath/i);
    expect(() => electronMocks.handlers.get(IPC.clearProcessExecutionHistory)?.(trusted.event, {
      id: "execution_request_1",
      targetId: "session_2",
    })).toThrow(/unexpected field: targetId/i);

    expect(runExecutionRead).not.toHaveBeenCalled();
    expect(prepareExecutionAction).not.toHaveBeenCalled();
    expect(executeExecutionPlan).not.toHaveBeenCalled();
    expect(discardExecutionPlan).not.toHaveBeenCalled();
    expect(getExecutionResult).not.toHaveBeenCalled();
    expect(readExecutionOutput).not.toHaveBeenCalled();
    expect(addExecutionOutputToLoot).not.toHaveBeenCalled();
    expect(saveExecutionResult).not.toHaveBeenCalled();
    expect(clearProcessExecutionHistory).not.toHaveBeenCalled();
  });

  it("routes validated website operations and rejects local paths and untrusted renderers", async () => {
    const saveWebsiteText = vi.fn(async () => ({ ok: false as const, error: "save probe" }));
    const importWebsiteFiles = vi.fn(async () => ({ ok: false as const, error: "import probe" }));
    const getWebsiteContent = vi.fn(async () => ({ ok: false as const, error: "preview probe" }));
    registerIpcHandlers(registryMock({ saveWebsiteText, importWebsiteFiles, getWebsiteContent }), vi.fn(), RENDERER_URL);
    const { event } = invokeEvent("sliver://app/index.html#/websites", 77);
    const save = { name: " landing ", path: "/index.html", text: "<h1>Hosted</h1>", contentType: "text/html", overwrite: false };
    await expect(electronMocks.handlers.get(IPC.saveWebsiteText)?.(event, save))
      .resolves.toEqual({ ok: false, error: "save probe" });
    expect(saveWebsiteText).toHaveBeenCalledWith(77, save);
    const imported = { name: "landing", path: "/static", contentType: "", overwrite: false, directory: true };
    await expect(electronMocks.handlers.get(IPC.importWebsiteFiles)?.(event, imported))
      .resolves.toEqual({ ok: false, error: "import probe" });
    expect(importWebsiteFiles).toHaveBeenCalledWith(event.sender, { ...imported, includeHiddenDirectories: false });
    expect(() => electronMocks.handlers.get(IPC.importWebsiteFiles)?.(event, { ...imported, sourcePath: "/etc/passwd" }))
      .toThrow(/invalid website input/i);
    expect(() => electronMocks.handlers.get(IPC.getWebsiteContent)?.(event, { name: "landing", path: "/../secret" }))
      .toThrow(/invalid website input/i);
    expect(() => electronMocks.handlers.get(IPC.getWebsiteContent)?.(event, { name: "landing", path: "/" }, "extra"))
      .toThrow(/invalid website input/i);
    const untrusted = invokeEvent("https://evil.example", 78);
    expect(() => electronMocks.handlers.get(IPC.getWebsiteContent)?.(untrusted.event, { name: "landing", path: "/" }))
      .toThrow();
    expect(getWebsiteContent).not.toHaveBeenCalled();
  });

  it("imports dropped website paths only through the trusted private batch envelope", async () => {
    const result = { ok: true as const, value: { site: { id: "site", name: " public ", contentCount: 0, totalSizeBytes: "0" }, contents: [], truncated: false } };
    const importDroppedWebsiteFiles = vi.fn(async () => result);
    registerIpcHandlers(registryMock({ importDroppedWebsiteFiles }), vi.fn(), RENDERER_URL);
    const { event, sender } = invokeEvent("sliver://app/index.html#/websites", 77);
    const handler = electronMocks.handlers.get(WEBSITE_DROPPED_IMPORT_IPC_CHANNEL)!;
    const request = { sourcePaths: ["/private/operator/index.html", "/private/operator/assets"], input: { name: " public " } };
    await expect(handler(event, request)).resolves.toEqual(result);
    expect(importDroppedWebsiteFiles).toHaveBeenCalledExactlyOnceWith(sender, request);
    for (const invalid of [
      { ...request, sourcePaths: [] },
      { ...request, sourcePaths: ["relative.html"] },
      { ...request, sourcePaths: Array.from({ length: WEBSITE_LIMITS.importFiles + 1 }, () => "/file") },
      { ...request, input: { name: "public", overwrite: true } },
      { ...request, input: { name: "public", sourcePath: "/override" } },
      { ...request, contentsId: 99 },
    ]) expect(() => handler(event, invalid)).toThrow(/invalid website input/i);
    expect(() => handler(event, request, true)).toThrow(/invalid website input/i);
    for (const url of ["https://evil.example", "http://127.0.0.1:40000/index.html", "sliver://app/index.html?surface=armory"]) {
      expect(() => handler(invokeEvent(url, 88).event, request)).toThrow(/untrusted renderer/i);
    }
    const subframe = { ...event, senderFrame: { ...event.senderFrame, frameToken: "child-frame" } } as IpcMainInvokeEvent;
    expect(() => handler(subframe, request)).toThrow(/untrusted renderer/i);
    expect(importDroppedWebsiteFiles).toHaveBeenCalledOnce();
    unregisterIpcHandlers();
    expect(electronMocks.removeHandler).toHaveBeenCalledWith(WEBSITE_DROPPED_IMPORT_IPC_CHANNEL);
  });

  it("sends upload progress only to the initiating document while its request is active", async () => {
    let publish!: (progress: WebsiteUploadProgress) => void;
    let finish!: () => void;
    const importDroppedWebsiteFiles = vi.fn<IpcConnectionRegistry["importDroppedWebsiteFiles"]>((_sender, _request, onProgress) => {
      publish = onProgress!;
      return new Promise((resolve) => { finish = () => resolve({ ok: true, value: null }); });
    });
    registerIpcHandlers(registryMock({ importDroppedWebsiteFiles }), vi.fn(), RENDERER_URL);
    const { event, sender, mainFrame } = invokeEvent("sliver://app/index.html#/websites", 77);
    const send = vi.fn();
    Object.assign(sender, { send });
    const requestId = "55555555-5555-4555-8555-555555555555";
    const request = { sourcePaths: ["/site"], input: { name: "public" }, requestId };
    const pending = electronMocks.handlers.get(WEBSITE_DROPPED_IMPORT_IPC_CHANNEL)!(event, request);
    publish({ completedFiles: 0, totalFiles: 20 });
    publish({ completedFiles: 2, totalFiles: 20 });
    expect(send.mock.calls).toEqual([
      [WEBSITE_UPLOAD_PROGRESS_IPC_CHANNEL, { requestId, progress: { completedFiles: 0, totalFiles: 20 } }],
      [WEBSITE_UPLOAD_PROGRESS_IPC_CHANNEL, { requestId, progress: { completedFiles: 2, totalFiles: 20 } }],
    ]);
    Object.assign(mainFrame, { frameToken: "new-document" });
    publish({ completedFiles: 3, totalFiles: 20 });
    expect(send).toHaveBeenCalledTimes(2);
    Object.assign(mainFrame, { frameToken: "main-frame" });
    finish();
    await expect(pending).resolves.toEqual({ ok: true, value: null });
    publish({ completedFiles: 4, totalFiles: 20 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("opens website editors through a validated native controller without accepting source bytes", async () => {
    const openWebsite = vi.fn(async () => undefined);
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, { open: vi.fn(), openWebsite });
    const trusted = invokeEvent("sliver://app/index.html#/websites", 77);
    const input = { name: "landing", path: "/index.html", mode: "edit" };
    const handler = electronMocks.handlers.get(IPC.openWebsiteTextEditor)!;
    await expect(handler(trusted.event, input)).resolves.toEqual({ ok: true });
    expect(openWebsite).toHaveBeenCalledExactlyOnceWith(trusted.event.sender, input);
    expect(() => handler(trusted.event, { ...input, text: "untrusted" })).toThrow(/invalid website input/i);
    expect(() => handler(trusted.event, { ...input, path: "/../secret" })).toThrow();
    expect(() => handler(invokeEvent("http://127.0.0.1:40000/index.html", 78).event, input)).toThrow();
    expect(openWebsite).toHaveBeenCalledOnce();
    openWebsite.mockRejectedValueOnce(new Error("Website changed"));
    await expect(handler(trusted.event, input)).resolves.toEqual({ ok: false, error: "Website changed" });
  });

  it("reports unavailable website editors", async () => {
    registerIpcHandlers(registryMock(), vi.fn(), RENDERER_URL);
    await expect(electronMocks.handlers.get(IPC.openWebsiteTextEditor)?.(
      invokeEvent(RENDERER_URL, 77).event, { name: "landing", path: "/", mode: "edit" },
    )).resolves.toEqual({ ok: false, error: "The text editor is unavailable" });
  });

  it("does not grant isolated website previews any application IPC entitlement", async () => {
    const openWebsiteRenderedPreview = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registryMock({ openWebsiteRenderedPreview }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/websites", 77);
    const input = { name: "landing", path: "/index.html" };
    await expect(electronMocks.handlers.get(IPC.openWebsiteRenderedPreview)?.(trusted.event, input)).resolves.toEqual({ ok: true });
    expect(openWebsiteRenderedPreview).toHaveBeenCalledExactlyOnceWith(trusted.event.sender, input);
    const preview = invokeEvent(`website-preview://${"a".repeat(64)}/document`, 88);
    expect(() => electronMocks.handlers.get(IPC.openWebsiteRenderedPreview)?.(preview.event, input)).toThrow();
    expect(() => electronMocks.handlers.get(IPC.getSnapshot)?.(preview.event)).toThrow();
    expect(openWebsiteRenderedPreview).toHaveBeenCalledOnce();
  });

  it("stops only the trusted caller's local preview without accepting owner or website overrides", async () => {
    const stopWebsiteRenderedPreview = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registryMock({ stopWebsiteRenderedPreview }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/websites", 77);
    const stop = electronMocks.handlers.get(IPC.stopWebsiteRenderedPreview)!;
    await expect(stop(trusted.event)).resolves.toEqual({ ok: true });
    expect(stopWebsiteRenderedPreview).toHaveBeenCalledExactlyOnceWith(77);
    expect(() => stop(trusted.event, { contentsId: 88 })).toThrow();
    expect(() => stop(invokeEvent("http://127.0.0.1:40000/index.html", 88).event)).toThrow();
    expect(stopWebsiteRenderedPreview).toHaveBeenCalledOnce();
  });

  it("routes only field-scoped operator-data requests and immediately scrubs raw credential bytes", async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });
    let parsedInput: AddCredentialInput | undefined;
    const addCredential = vi.fn(async (_contentsId: number, input: AddCredentialInput) => {
      parsedInput = input;
      await gate;
      input.plaintext.fill(0);
      input.hash.fill(0);
      return { ok: true as const };
    });
    const revealCredentialSecret = vi.fn(async () => ({ ok: false as const, error: "reveal probe" }));
    const listLoot = vi.fn(async () => ({ ok: false as const, error: "list probe" }));
    registerIpcHandlers(
      registryMock({ addCredential, revealCredentialSecret, listLoot }),
      vi.fn(),
      RENDERER_URL,
    );
    const { event } = invokeEvent("sliver://app/index.html#/credentials", 77);
    const plaintext = new TextEncoder().encode("credential-boundary-secret");
    const hash = new TextEncoder().encode("d41d8cd98f00b204e9800998ecf8427e");

    const pending = electronMocks.handlers.get(IPC.addCredential)?.(event, {
      username: "alice",
      collection: "manual",
      plaintext,
      hash,
      hashType: 0,
    });

    expect(isZeroBytes(plaintext)).toBe(true);
    expect(isZeroBytes(hash)).toBe(true);
    expect(addCredential).toHaveBeenCalledOnce();
    expect(addCredential.mock.calls[0]?.[0]).toBe(77);
    expect(parsedInput?.plaintext).not.toBe(plaintext);
    expect(parsedInput?.hash).not.toBe(hash);
    expect(parsedInput && isZeroBytes(parsedInput.plaintext)).toBe(false);

    await expect(electronMocks.handlers.get(IPC.revealCredentialSecret)?.(event, {
      id: "80ae1382-e6e2-44d6-a663-537cafb60e74",
      field: "hash",
    })).resolves.toEqual({ ok: false, error: "reveal probe" });
    expect(revealCredentialSecret).toHaveBeenCalledExactlyOnceWith(77, {
      id: "80ae1382-e6e2-44d6-a663-537cafb60e74",
      field: "hash",
    });
    await expect(electronMocks.handlers.get(IPC.listLoot)?.(event, { fileType: "text", limit: 25 }))
      .resolves.toEqual({ ok: false, error: "list probe" });
    expect(listLoot).toHaveBeenCalledExactlyOnceWith(77, { fileType: "text", limit: 25 });

    releaseGate();
    await expect(pending).resolves.toEqual({ ok: true });
    expect(parsedInput && isZeroBytes(parsedInput.plaintext)).toBe(true);
    expect(parsedInput && isZeroBytes(parsedInput.hash)).toBe(true);
  });

  it("scrubs credential-shaped bytes on operator-data parse and trust rejection", () => {
    const addCredential = vi.fn(async () => ({ ok: true as const }));
    registerIpcHandlers(registryMock({ addCredential }), vi.fn(), RENDERER_URL);
    const trusted = invokeEvent("sliver://app/index.html#/credentials", 77);
    const untrusted = invokeEvent("sliver://app.evil.test/index.html#/credentials", 88);
    const malformedSecret = new TextEncoder().encode("malformed-secret");

    expect(() => electronMocks.handlers.get(IPC.addCredential)?.(trusted.event, {
      username: "alice",
      collection: "manual",
      plaintext: malformedSecret,
      hash: new Uint8Array(),
      hashType: null,
      path: "/tmp/renderer-authored",
    })).toThrow(/invalid add credential input/iu);
    expect(isZeroBytes(malformedSecret)).toBe(true);

    const untrustedSecret = new TextEncoder().encode("untrusted-secret");
    expect(() => electronMocks.handlers.get(IPC.addCredential)?.(untrusted.event, {
      username: "alice",
      collection: "manual",
      plaintext: untrustedSecret,
      hash: new Uint8Array(),
      hashType: null,
    })).toThrow(/untrusted renderer/iu);
    expect(isZeroBytes(untrustedSecret)).toBe(true);
    expect(addCredential).not.toHaveBeenCalled();
  });

  it("transfers one validated stream port with the exact main-frame identity", () => {
    const attachStream = vi.fn();
    registerIpcHandlers(registryMock({ attachStream }), vi.fn(), RENDERER_URL);
    const port = messagePort();
    const { event } = streamEvent("sliver://app/index.html#/sessions/session_1", 77, [port]);
    const request = { v: 1 as const, attachmentToken: "A".repeat(43) };

    requireStreamListener()(event, request);

    expect(attachStream).toHaveBeenCalledExactlyOnceWith(77, 100, "main-frame", request, port);
    expect(Object.isFrozen(attachStream.mock.calls[0]?.[3])).toBe(true);
    expect(port.close).not.toHaveBeenCalled();
  });

  it("rejects hostile stream senders and closes their transferred capability", () => {
    const attachStream = vi.fn();
    registerIpcHandlers(registryMock({ attachStream }), vi.fn(), RENDERER_URL);
    const request = { v: 1 as const, attachmentToken: "A".repeat(43) };
    const hostilePort = messagePort();
    const hostile = streamEvent("sliver://app.evil.test/index.html", 77, [hostilePort]);

    requireStreamListener()(hostile.event, request);

    const childPort = messagePort();
    const child = streamEvent("sliver://app/index.html", 77, [childPort]);
    Object.defineProperty(child.event, "senderFrame", {
      value: { ...child.mainFrame, frameToken: "child-frame" } as WebFrameMain,
    });
    requireStreamListener()(child.event, request);

    expect(attachStream).not.toHaveBeenCalled();
    expect(hostilePort.close).toHaveBeenCalledOnce();
    expect(childPort.close).toHaveBeenCalledOnce();
  });

  it("rejects zero or multiple stream ports and attempts to close every supplied port", () => {
    const attachStream = vi.fn();
    registerIpcHandlers(registryMock({ attachStream }), vi.fn(), RENDERER_URL);
    const request = { v: 1 as const, attachmentToken: "A".repeat(43) };
    const empty = streamEvent("sliver://app/index.html", 77, []);
    requireStreamListener()(empty.event, request);

    const first = messagePort(() => {
      throw new Error("already closed");
    });
    const second = messagePort();
    const multiple = streamEvent("sliver://app/index.html", 77, [first, second]);
    requireStreamListener()(multiple.event, request);

    expect(attachStream).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
  });

  it("closes the transferred port when the attachment request is malformed", () => {
    const attachStream = vi.fn();
    registerIpcHandlers(registryMock({ attachStream }), vi.fn(), RENDERER_URL);
    const port = messagePort();
    const { event } = streamEvent("sliver://app/index.html", 77, [port]);

    requireStreamListener()(event, {
      v: 1,
      attachmentToken: "A".repeat(43),
      tunnelId: 7,
    });

    expect(attachStream).not.toHaveBeenCalled();
    expect(port.close).toHaveBeenCalledOnce();
  });

  it("delegates attachment-token replay detection to the main-owned registry", () => {
    const attachStream = vi.fn()
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new Error("replayed token");
      });
    registerIpcHandlers(registryMock({ attachStream }), vi.fn(), RENDERER_URL);
    const request = { v: 1 as const, attachmentToken: "A".repeat(43) };
    const first = messagePort();
    const second = messagePort();

    requireStreamListener()(streamEvent("sliver://app/index.html", 77, [first]).event, request);
    requireStreamListener()(streamEvent("sliver://app/index.html", 77, [second]).event, request);

    expect(attachStream).toHaveBeenCalledTimes(2);
    expect(first.close).not.toHaveBeenCalled();
    expect(second.close).toHaveBeenCalledOnce();
  });
});

function executionCredential(input: PrepareExecutionActionInput): Uint8Array {
  switch (input.draft.operationId) {
    case "execution.ssh":
      if (input.draft.authentication.kind !== "password") throw new Error("Expected SSH password credentials");
      return input.draft.authentication.password;
    case "privilege.run-as":
    case "privilege.make-token":
      return input.draft.password;
    default:
      throw new Error("Expected credential-bearing execution draft");
  }
}

function isZeroBytes(value: Uint8Array): boolean {
  return value.every((byte) => byte === 0);
}

function managedCloudSnapshot(
  deploymentId: string | null,
  publicIpAddress?: string | null,
): ReturnType<IpcConnectionRegistry["snapshot"]> {
  const snapshot = disconnectedSnapshot();
  snapshot.connection = {
    status: "connected",
    managedServer: deploymentId ? {
      deploymentId,
      provider: "aws",
      name: "managed-server",
      ...(publicIpAddress === undefined ? {} : {
        overview: {
          region: "us-west-2",
          size: "t3.small",
          instanceState: "running",
          publicIpAddress,
          privateIpAddress: "10.0.0.24",
          updatedAt: "2026-09-19T12:00:00.000Z",
        },
      }),
    } : null,
  };
  return snapshot;
}

function registerManagedServerSshCommandIpc(
  registry: IpcConnectionRegistry,
  controller: ManagedServerSshCommandController,
): void {
  registerIpcHandlers(
    registry,
    vi.fn(),
    RENDERER_URL,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    controller,
  );
}

function registryMock(overrides: Partial<IpcConnectionRegistry> = {}): IpcConnectionRegistry {
  const unavailable = async (): Promise<{ ok: false; error: string }> => ({
    ok: false,
    error: "not implemented",
  });
  return {
    chatOpen: vi.fn(unavailable),
    chatListChannels: vi.fn(unavailable),
    chatListDMs: vi.fn(unavailable),
    chatGetChannel: vi.fn(unavailable),
    chatJoinChannel: vi.fn(unavailable),
    chatCreateChannel: vi.fn(unavailable),
    chatUpdateChannel: vi.fn(unavailable),
    chatPartChannel: vi.fn(unavailable),
    chatMember: vi.fn(unavailable),
    chatListBans: vi.fn(unavailable),
    chatGetPresence: vi.fn(unavailable),
    chatSetAway: vi.fn(unavailable),
    chatSearch: vi.fn(unavailable),
    chatHistory: vi.fn(unavailable),
    chatSend: vi.fn(unavailable),
    chatMarkRead: vi.fn(unavailable),
    chooseAndConnect: vi.fn(unavailable),
    importConfig: vi.fn(unavailable),
    listSavedConfigs: vi.fn(unavailable),
    connectSavedConfig: vi.fn(unavailable),
    removeSavedConfig: vi.fn(unavailable),
    disconnect: vi.fn(unavailable),
    snapshot: vi.fn(() => disconnectedSnapshot()),
    refresh: vi.fn(unavailable),
    chooseCertificatePair: vi.fn(unavailable),
    startListener: vi.fn(unavailable),
    prepareStopJob: vi.fn(unavailable),
    prepareStopAllJobs: vi.fn(unavailable),
    executeStopPlan: vi.fn(unavailable),
    generate: vi.fn(unavailable),
    generateFromProfile: vi.fn(unavailable),
    downloadBuild: vi.fn(unavailable),
    deleteBuild: vi.fn(unavailable),
    setStagedBuilds: vi.fn(unavailable),
    saveProfile: vi.fn(unavailable),
    deleteProfile: vi.fn(unavailable),
    listLoot: vi.fn(unavailable),
    listWebsites: vi.fn(unavailable),
    getWebsite: vi.fn(unavailable),
    createWebsite: vi.fn(unavailable),
    deleteWebsite: vi.fn(unavailable),
    saveWebsiteText: vi.fn(unavailable),
    importWebsiteFiles: vi.fn(unavailable),
    importDroppedWebsiteFiles: vi.fn(unavailable),
    updateWebsiteContentType: vi.fn(unavailable),
    deleteWebsiteContent: vi.fn(unavailable),
    getWebsiteContent: vi.fn(unavailable),
    exportWebsiteContent: vi.fn(unavailable),
    openWebsiteRenderedPreview: vi.fn(unavailable),
    stopWebsiteRenderedPreview: vi.fn(unavailable),
    addLoot: vi.fn(unavailable),
    addDroppedLoot: vi.fn(unavailable),
    getLootDetail: vi.fn(unavailable),
    downloadLoot: vi.fn(unavailable),
    renameLoot: vi.fn(unavailable),
    deleteLoot: vi.fn(unavailable),
    listCredentials: vi.fn(unavailable),
    revealCredentialSecret: vi.fn(unavailable),
    addCredential: vi.fn(unavailable),
    deleteCredential: vi.fn(unavailable),
    copyCredentialSecret: vi.fn(unavailable),
    clearCredentialClipboard: vi.fn(async () => ({ ok: true as const })),
    previewCrackCredentials: vi.fn(unavailable),
    executeCrack: vi.fn(unavailable),
    listCrackJobs: vi.fn(unavailable),
    getCrackJob: vi.fn(unavailable),
    controlCrackJob: vi.fn(unavailable),
    getCrackTop: vi.fn(unavailable),
    listCrackStations: vi.fn(unavailable),
    listCrackBenchmarks: vi.fn(unavailable),
    listCrackFiles: vi.fn(unavailable),
    addCrackFile: vi.fn(unavailable),
    cancelCrackFileUpload: vi.fn(unavailable),
    removeCrackFile: vi.fn(unavailable),
    revealCrackResult: vi.fn(unavailable),
    copyCrackResult: vi.fn(unavailable),
    selectCrackKeyboardMapping: vi.fn(unavailable),
    listTargets: vi.fn(unavailable),
    selectTarget: vi.fn(unavailable),
    backgroundTarget: vi.fn(unavailable),
    setBeaconWatch: vi.fn(unavailable),
    submitTargetOperation: vi.fn(unavailable),
    prepareBeaconMutation: vi.fn(unavailable),
    executeBeaconMutation: vi.fn(unavailable),
    discardBeaconMutation: vi.fn(unavailable),
    listTargetOperations: vi.fn(unavailable),
    getTargetOperation: vi.fn(unavailable),
    cancelTargetOperation: vi.fn(unavailable),
    prepareTargetAction: vi.fn(unavailable),
    executeTargetActionPlan: vi.fn(unavailable),
    listBeaconTasks: vi.fn(unavailable),
    getBeaconTask: vi.fn(unavailable),
    getBeaconTaskResponse: vi.fn(unavailable),
    cancelBeaconTask: vi.fn(unavailable),
    runSessionWorkbench: vi.fn(unavailable),
    runDroppedSessionUpload: vi.fn(unavailable),
    prepareSessionDestructiveAction: vi.fn(unavailable),
    executeSessionDestructiveActionPlan: vi.fn(unavailable),
    prepareSessionShell: vi.fn(unavailable),
    listSessionShells: vi.fn(unavailable),
    actOnSessionShell: vi.fn(unavailable),
    getTerminalRuntime: vi.fn(unavailable),
    listExecutionCatalog: vi.fn(unavailable),
    runExecutionRead: vi.fn(unavailable),
    prepareExecutionAction: vi.fn(unavailable),
    executeExecutionPlan: vi.fn(unavailable),
    discardExecutionPlan: vi.fn(unavailable),
    getExecutionResult: vi.fn(unavailable),
    readExecutionOutput: vi.fn(unavailable),
    addExecutionOutputToLoot: vi.fn(unavailable),
    saveExecutionResult: vi.fn(unavailable),
    listProcessExecutionHistory: vi.fn(unavailable),
    clearProcessExecutionHistory: vi.fn(unavailable),
    listDotNetExecutionHistory: vi.fn(unavailable),
    clearDotNetExecutionHistory: vi.fn(unavailable),
    listDotNetAssemblies: vi.fn(unavailable),
    chooseDotNetAssemblyFile: vi.fn(unavailable),
    listInstalledBofs: vi.fn(unavailable),
    chooseBofDirectory: vi.fn(unavailable),
    chooseBofArgumentFile: vi.fn(unavailable),
    runBof: vi.fn(unavailable),
    listBofExecutionHistory: vi.fn(unavailable),
    clearBofExecutionHistory: vi.fn(unavailable),
    getBofExecutionResult: vi.fn(unavailable),
    saveBofOutput: vi.fn(unavailable),
    addBofOutputToLoot: vi.fn(unavailable),
    attachStream: vi.fn(),
    ...overrides,
  };
}

function requireStreamListener(): (event: IpcMainEvent, ...args: unknown[]) => void {
  const listener = electronMocks.listeners.get(IPC.attach);
  if (!listener) throw new Error("Expected the stream attach listener to be registered");
  return listener;
}

function requireConsoleStreamListener(): (event: IpcMainEvent, ...args: unknown[]) => void {
  const listener = electronMocks.listeners.get(IPC.attachConsole);
  if (!listener) throw new Error("Expected the console stream attach listener to be registered");
  return listener;
}

function messagePort(closeImplementation?: () => void): MessagePortMain & { close: ReturnType<typeof vi.fn> } {
  const close = vi.fn(closeImplementation);
  return { close } as unknown as MessagePortMain & { close: ReturnType<typeof vi.fn> };
}

function streamEvent(
  url: string,
  contentsId: number,
  ports: readonly MessagePortMain[],
): {
  event: IpcMainEvent;
  mainFrame: WebFrameMain;
  sender: WebContents;
} {
  const { mainFrame, sender } = invokeEvent(url, contentsId);
  return {
    event: {
      sender,
      senderFrame: mainFrame,
      ports,
    } as IpcMainEvent,
    mainFrame,
    sender,
  };
}

function invokeEvent(url: string, contentsId: number): {
  event: IpcMainInvokeEvent;
  mainFrame: WebFrameMain;
  sender: WebContents;
} {
  // Electron event objects are host-created and have a much wider API than the
  // sender properties exercised here. Keep those unavoidable test assertions
  // isolated in this fixture builder.
  const mainFrame = {
    frameToken: "main-frame",
    processId: 100,
    url,
    isDestroyed: () => false,
  } as WebFrameMain;
  const sender = {
    id: contentsId,
    mainFrame,
    getURL: () => url,
    isDestroyed: () => false,
  } as unknown as WebContents;
  const event = {
    sender,
    senderFrame: mainFrame,
  } as IpcMainInvokeEvent;
  return { event, mainFrame, sender };
}
