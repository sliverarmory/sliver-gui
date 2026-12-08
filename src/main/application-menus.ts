import type { ArmoryTabId } from "../shared/armory-contracts.js";
import type { BaseWindow, MenuItemConstructorOptions } from "electron";
import type { ApplicationUpdateState } from "../shared/application-update-contracts.js";
import {
  DEFAULT_APPLICATION_SETTINGS_VALUES,
  type ApplicationSettingsValues,
} from "../shared/application-settings-contracts.js";
import {
  KEYBOARD_SHORTCUT_DEFINITIONS,
  keyboardShortcutToAccelerator,
  matchesKeyboardShortcut,
  resolveKeyboardShortcut,
  type KeyboardShortcutAction,
} from "../shared/keyboard-shortcuts.js";
import { CONSOLE_MAX_TABS_PER_WINDOW } from "../shared/console-contracts.js";
import type { CloudDeploymentStatus, CloudProvider } from "../shared/cloud-deployment-contracts.js";
import type { CloudDeploymentNavigationRequest } from "../shared/cloud-deployment-ipc.js";
import type { SliverReleaseTarget } from "../shared/release-contracts.js";
import type { NetworkTabId } from "../shared/network-forwarding-contracts.js";
import { formatNativeMessage, nativeMessagesForLanguage, type NativeMessages } from "./native-messages.js";
import type { ApplicationLanguage } from "../shared/application-settings-contracts.js";

export type ReleaseMenuCatalog =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | {
      readonly status: "ready";
      readonly version: string;
      readonly targets: readonly SliverReleaseTarget[];
    };

export interface ApplicationMenuActions {
  readonly newWindow: () => void;
  readonly openTextEditor?: () => void;
  readonly openRdp?: () => void;
  readonly duplicateConnectedWindow: () => void;
  readonly reportScreenshot?: () => void;
  readonly openCloudDeployment: (request?: CloudDeploymentNavigationRequest) => void;
  readonly openBeagle: () => void;
  readonly openLocalDeployment?: (sourceWindow?: BaseWindow) => void;
  readonly openArmory: (tab: ArmoryTabId) => void;
  readonly openNetwork: (tab: NetworkTabId, sourceWindow?: BaseWindow) => void;
  readonly openDocumentation: () => void;
  readonly showAboutPanel: () => void;
  readonly downloadRelease: (target: SliverReleaseTarget) => void;
  readonly checkForApplicationUpdates: () => void;
  readonly restartToApplyApplicationUpdate: () => void;
}

export interface CloudMenuDeployment {
  readonly id: string;
  readonly provider: CloudProvider;
  readonly name: string;
  readonly resourceId: string | null;
  readonly status: CloudDeploymentStatus;
  readonly hasSsh: boolean;
  readonly hasFirewall: boolean;
}

export interface ConsoleApplicationMenuActions {
  readonly newTab: () => void;
  readonly closeTab: () => void;
  readonly selectTab: (index: number) => void;
  readonly closeWindow: () => void;
  readonly showSettings: () => void;
}

export interface ConsoleTabShortcutInput {
  readonly type: string;
  readonly key: string;
  readonly code: string;
  readonly isComposing: boolean;
  readonly isAutoRepeat: boolean;
  readonly shift: boolean;
  readonly control: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
}

export type ServerRefreshShortcutDisposition = "refresh" | "suppress";
export type CommandPaletteShortcutDisposition = "request" | "suppress";

export function commandPaletteShortcutDispositionForInput(
  platform: NodeJS.Platform,
  shortcut: string,
  input: ConsoleTabShortcutInput,
): CommandPaletteShortcutDisposition | undefined {
  if (!matchesNativeKeyboardShortcut(shortcut, platform, input)) return undefined;
  return input.isAutoRepeat ? "suppress" : "request";
}

export function serverRefreshShortcutDispositionForInput(
  input: ConsoleTabShortcutInput,
  platform: NodeJS.Platform = process.platform,
  settings: ApplicationSettingsValues = DEFAULT_APPLICATION_SETTINGS_VALUES,
): ServerRefreshShortcutDisposition | undefined {
  if (isApplicationShortcutInput("refreshServer", platform, input, settings)) {
    return input.isAutoRepeat ? "suppress" : "refresh";
  }
  // Keep an unassigned F5 from falling through to Chromium's page reload.
  // A different application action may explicitly reuse it after remapping.
  if (
    matchesNativeKeyboardShortcut("f5", platform, input) &&
    !KEYBOARD_SHORTCUT_DEFINITIONS.some(({ id, scope }) => (scope === "global" || scope === "application") &&
      isApplicationShortcutInput(id, platform, input, settings))
  ) return "suppress";
  return undefined;
}

export function consoleTabShortcutIndexForInput(
  platform: NodeJS.Platform,
  input: ConsoleTabShortcutInput,
  settings: ApplicationSettingsValues = DEFAULT_APPLICATION_SETTINGS_VALUES,
): number | undefined {
  for (let index = 0; index < CONSOLE_MAX_TABS_PER_WINDOW; index += 1) {
    if (isApplicationShortcutInput(`terminalTab${index + 1}` as KeyboardShortcutAction, platform, input, settings)) {
      return index;
    }
  }
  return undefined;
}

export function isConsoleNewTabShortcutInput(
  platform: NodeJS.Platform,
  input: ConsoleTabShortcutInput,
  settings: ApplicationSettingsValues = DEFAULT_APPLICATION_SETTINGS_VALUES,
): boolean {
  return isApplicationShortcutInput("terminalNewTab", platform, input, settings);
}

export function isApplicationShortcutInput(
  action: KeyboardShortcutAction,
  platform: NodeJS.Platform,
  input: ConsoleTabShortcutInput,
  settings: ApplicationSettingsValues = DEFAULT_APPLICATION_SETTINGS_VALUES,
): boolean {
  return matchesNativeKeyboardShortcut(resolveKeyboardShortcut(action, settings, platform === "darwin"), platform, input);
}

function matchesNativeKeyboardShortcut(
  shortcut: string,
  platform: NodeJS.Platform,
  input: ConsoleTabShortcutInput,
): boolean {
  if (input.type !== "keyDown" || input.isComposing) return false;
  return matchesKeyboardShortcut(shortcut, {
    key: input.key,
    code: input.code,
    metaKey: input.meta,
    ctrlKey: input.control,
    altKey: input.alt,
    shiftKey: input.shift,
  }, platform === "darwin");
}

export function buildApplicationMenuTemplate(
  platform: NodeJS.Platform,
  applicationName: string,
  actions: ApplicationMenuActions,
  releaseCatalog: ReleaseMenuCatalog = { status: "loading" },
  applicationUpdateState?: ApplicationUpdateState,
  consoleActions?: ConsoleApplicationMenuActions,
  cloudDeployments: readonly CloudMenuDeployment[] = [],
  networkEnabled = false,
  crackstationReleaseCatalog: ReleaseMenuCatalog = { status: "loading" },
  settings: ApplicationSettingsValues = DEFAULT_APPLICATION_SETTINGS_VALUES,
  language: ApplicationLanguage = "en",
): MenuItemConstructorOptions[] {
  const copy = nativeMessagesForLanguage(language);
  const accelerator = (action: KeyboardShortcutAction): string =>
    keyboardShortcutToAccelerator(resolveKeyboardShortcut(action, settings, platform === "darwin"));
  const updateItems = applicationUpdateState
    ? buildApplicationUpdateMenuItems(applicationUpdateState, actions, copy)
    : [];
  return [
    ...(platform === "darwin"
      ? [
          {
            label: applicationName,
            submenu: [
              { label: formatNativeMessage(copy.about, { app: applicationName }), role: "about" as const },
              ...updateItems,
              { type: "separator" as const },
              { role: "services" as const, label: copy.services },
              { type: "separator" as const },
              { role: "hide" as const, label: formatNativeMessage(copy.hide, { app: applicationName }) },
              { role: "hideOthers" as const, label: copy.hideOthers },
              { role: "unhide" as const, label: copy.showAll },
              { type: "separator" as const },
              { role: "quit" as const, label: formatNativeMessage(copy.quit, { app: applicationName }) },
            ],
          },
        ]
      : []),
    {
      label: copy.file,
      submenu: [
        {
          label: copy.newWindow,
          accelerator: accelerator("newWindow"),
          click: actions.newWindow,
        },
        {
          label: copy.duplicateWindow,
          accelerator: accelerator("duplicateWindow"),
          click: actions.duplicateConnectedWindow,
        },
        ...(actions.openTextEditor ? [{
          id: "text-editor.new",
          label: copy.newTextEditor,
          click: actions.openTextEditor,
        }] : []),
        ...(actions.openRdp ? [{ id: "rdp.open", label: copy.remoteDesktop, click: actions.openRdp }] : []),
        { type: "separator" },
        platform === "darwin"
          ? consoleActions
            ? {
                label: copy.closeWindow,
                accelerator: accelerator("terminalCloseWindow"),
                click: consoleActions.closeWindow,
              }
            : { role: "close", label: copy.closeWindow }
          : { role: "quit", label: formatNativeMessage(copy.quit, { app: applicationName }) },
      ],
    },
    {
      label: copy.edit,
      submenu: [
        { role: "undo", label: copy.undo },
        { role: "redo", label: copy.redo },
        { type: "separator" },
        { role: "cut", label: copy.cut },
        { role: "copy", label: copy.copy },
        { role: "paste", label: copy.paste },
        { role: "pasteAndMatchStyle", label: copy.pasteMatchStyle },
        { role: "delete", label: copy.delete },
        { type: "separator" },
        { role: "selectAll", label: copy.selectAll },
      ],
    },
    {
      label: copy.view,
      submenu: [
        { id: "beagle.open", label: "AD Explorer", click: () => actions.openBeagle() },
        { type: "separator" },
        { role: "reload", label: copy.reload },
        { role: "forceReload", label: copy.forceReload },
        { type: "separator" },
        { role: "resetZoom", label: copy.resetZoom },
        { role: "zoomIn", label: copy.zoomIn },
        { role: "zoomOut", label: copy.zoomOut },
        { type: "separator" },
        { role: "togglefullscreen", label: copy.fullscreen },
        { role: "toggleDevTools", label: copy.devTools },
        ...(actions.reportScreenshot ? [
          { type: "separator" as const },
          {
            id: "view.report-screenshot",
            label: copy.reportScreenshot,
            accelerator: accelerator("reportScreenshot"),
            click: actions.reportScreenshot,
          },
        ] : []),
      ],
    },
    {
      label: copy.armory,
      submenu: [
        { id: "armory.manage", label: copy.manage, click: () => actions.openArmory("manage") },
        { id: "armory.install", label: copy.install, click: () => actions.openArmory("install") },
        { type: "separator" },
        { id: "armory.sources", label: copy.sources, click: () => actions.openArmory("sources") },
      ],
    },
    {
      label: copy.deploy,
      submenu: [
        { id: "deploy.local.header", label: copy.local, enabled: false },
        {
          id: "deploy.local.open",
          label: copy.localDeploymentTitle,
          enabled: Boolean(actions.openLocalDeployment),
          click: (_item, sourceWindow) => actions.openLocalDeployment?.(sourceWindow),
        },
        { type: "separator" },
        { id: "deploy.cloud.header", label: copy.cloud, enabled: false },
        {
          id: "cloud.deployment",
          label: copy.cloudDeploymentTitle,
          click: () => actions.openCloudDeployment(),
        },
        ...(cloudDeployments.length > 0
          ? [
              { type: "separator" as const },
              ...(["aws", "azure"] as const).flatMap((provider) => {
                const deployments = cloudDeployments.filter((deployment) => deployment.provider === provider);
                return deployments.length === 0 ? [] : [{
                  id: `cloud.${provider}`,
                  label: provider === "aws" ? "AWS" : "Azure",
                  submenu: deployments.map((deployment) =>
                    buildCloudDeploymentMenu(deployment, actions.openCloudDeployment, copy)
                  ),
                }];
              }),
            ]
          : []),
      ],
    },
    {
      label: copy.network,
      submenu: [
        {
          id: "network.port-forward",
          label: copy.portForward,
          enabled: networkEnabled,
          click: (_item, sourceWindow) => actions.openNetwork("port-forward", sourceWindow),
        },
        {
          id: "network.reverse-port-forward",
          label: copy.reversePortForward,
          enabled: networkEnabled,
          click: (_item, sourceWindow) => actions.openNetwork("reverse-port-forward", sourceWindow),
        },
        {
          id: "network.socks5",
          label: copy.socks5,
          enabled: networkEnabled,
          click: (_item, sourceWindow) => actions.openNetwork("socks5", sourceWindow),
        },
        ...(actions.openRdp ? [
          { type: "separator" as const },
          { id: "network.rdp", label: copy.remoteDesktop, click: actions.openRdp },
        ] : []),
      ],
    },
    ...(consoleActions
      ? [{
          label: copy.terminal,
          submenu: [
            {
              id: "console.new-tab",
              label: copy.newTab,
              accelerator: accelerator("terminalNewTab"),
              click: consoleActions.newTab,
            },
            {
              id: "console.close-tab",
              label: copy.closeTab,
              accelerator: accelerator("terminalCloseTab"),
              click: consoleActions.closeTab,
            },
            { type: "separator" as const },
            ...Array.from({ length: CONSOLE_MAX_TABS_PER_WINDOW }, (_, index): MenuItemConstructorOptions => {
              const digit = index === 9 ? 0 : index + 1;
              return {
                id: `console.select-tab-${digit}`,
                label: formatNativeMessage(copy.selectTab, { number: index + 1 }),
                accelerator: accelerator(`terminalTab${index + 1}` as KeyboardShortcutAction),
                click: () => consoleActions.selectTab(index),
              };
            }),
            { type: "separator" as const },
            {
              id: "console.settings",
              label: copy.terminalSettings,
              accelerator: accelerator("terminalSettings"),
              click: consoleActions.showSettings,
            },
          ],
        }]
      : []),
    {
      label: copy.window,
      submenu: [
        { role: "minimize", label: copy.minimize },
        ...(platform === "darwin" ? [{ role: "zoom" as const, label: copy.zoom }] : []),
        { type: "separator" },
        ...(platform === "darwin"
          ? [{ role: "front" as const, label: copy.bringAllToFront }]
          : consoleActions
            ? [{
                label: copy.closeWindow,
                accelerator: accelerator("terminalCloseWindow"),
                click: consoleActions.closeWindow,
              }]
            : [{ role: "close" as const, label: copy.closeWindow }]),
      ],
    },
    {
      label: copy.help,
      role: "help",
      submenu: [
        ...(platform === "darwin" ? [] : updateItems),
        ...(platform !== "darwin" && updateItems.length > 0
          ? [{ type: "separator" as const }]
          : []),
        {
          label: copy.sliverDocumentation,
          click: actions.openDocumentation,
        },
        { type: "separator" },
        {
          label: copy.downloadServer,
          submenu: buildReleaseDownloadSubmenu("server", releaseCatalog, actions.downloadRelease, copy),
        },
        {
          label: copy.downloadConsole,
          submenu: buildReleaseDownloadSubmenu("client", releaseCatalog, actions.downloadRelease, copy),
        },
        {
          label: copy.downloadCrackstation,
          submenu: buildReleaseDownloadSubmenu(
            "crackstation",
            crackstationReleaseCatalog,
            actions.downloadRelease,
            copy,
          ),
        },
        ...(platform === "darwin"
          ? []
          : [
              { type: "separator" as const },
              {
                label: formatNativeMessage(copy.about, { app: applicationName }),
                click: actions.showAboutPanel,
              },
            ]),
      ],
    },
  ];
}

function buildCloudDeploymentMenu(
  deployment: CloudMenuDeployment,
  openCloudDeployment: ApplicationMenuActions["openCloudDeployment"],
  copy: NativeMessages,
): MenuItemConstructorOptions {
  const busy = deployment.status === "provisioning" || deployment.status === "deleting";
  const requestLifecycle = (action: "start" | "stop" | "terminate"): void => {
    openCloudDeployment({ view: "deployments", deploymentId: deployment.id, action });
  };
  return {
    id: `cloud.${deployment.provider}.${deployment.id}`,
    label: deployment.name || deployment.resourceId || deployment.id,
    submenu: [
      {
        id: `cloud.${deployment.provider}.${deployment.id}.start`,
        label: copy.start,
        enabled: deployment.status === "stopped",
        click: () => requestLifecycle("start"),
      },
      {
        id: `cloud.${deployment.provider}.${deployment.id}.stop`,
        label: copy.stop,
        enabled: deployment.status === "running",
        click: () => requestLifecycle("stop"),
      },
      {
        id: `cloud.${deployment.provider}.${deployment.id}.terminate`,
        label: copy.terminate,
        enabled: !busy,
        click: () => requestLifecycle("terminate"),
      },
      { type: "separator" },
      {
        id: `cloud.${deployment.provider}.${deployment.id}.ssh`,
        label: "SSH",
        enabled: deployment.status === "running" && deployment.hasSsh,
        click: () => openCloudDeployment({
          view: "deployments",
          deploymentId: deployment.id,
          action: "ssh",
        }),
      },
      {
        id: `cloud.${deployment.provider}.${deployment.id}.firewall`,
        label: copy.firewall,
        enabled: !busy && deployment.hasFirewall,
        click: () => openCloudDeployment({
          view: "firewall",
          deploymentId: deployment.id,
        }),
      },
      {
        id: `cloud.${deployment.provider}.${deployment.id}.operator`,
        label: copy.addOperator,
        enabled: deployment.status === "running" && deployment.hasSsh,
        click: () => openCloudDeployment({
          view: "deployments",
          deploymentId: deployment.id,
          action: "operator",
        }),
      },
    ],
  };
}

function buildApplicationUpdateMenuItems(
  state: ApplicationUpdateState,
  actions: ApplicationMenuActions,
  copy: NativeMessages,
): MenuItemConstructorOptions[] {
  switch (state.status) {
    case "disabled":
      return [{
        label: copy.checkUpdates,
        click: actions.checkForApplicationUpdates,
      }];
    case "checking":
      return [{ label: copy.checkingUpdates, enabled: false }];
    case "available":
      return [{ label: formatNativeMessage(copy.downloadingUpdate, { version: state.availableVersion }), enabled: false }];
    case "downloading":
      return [{
        label: formatNativeMessage(copy.downloadingUpdateProgress, { version: state.availableVersion, percent: Math.round(state.progressPercent) }),
        enabled: false,
      }];
    case "ready":
      return [{
        label: formatNativeMessage(copy.restartToUpdate, { version: state.availableVersion }),
        click: actions.restartToApplyApplicationUpdate,
      }];
    case "idle":
    case "up-to-date":
    case "trust-required":
    case "error":
      return [{
        label: copy.checkUpdates,
        click: actions.checkForApplicationUpdates,
      }];
  }
}

function buildReleaseDownloadSubmenu(
  artifact: SliverReleaseTarget["artifact"],
  catalog: ReleaseMenuCatalog,
  onDownload: (target: SliverReleaseTarget) => void,
  copy: NativeMessages,
): MenuItemConstructorOptions[] {
  if (catalog.status === "loading") return [{ label: copy.checkingRelease, enabled: false }];
  if (catalog.status === "unavailable") return [{ label: copy.releaseUnavailable, enabled: false }];
  const targets = catalog.targets.filter((target) => target.artifact === artifact);
  if (targets.length === 0) return [{ label: copy.noBinaries, enabled: false }];
  const byOperatingSystem = new Map<string, SliverReleaseTarget[]>();
  for (const target of targets) {
    const existing = byOperatingSystem.get(target.os) ?? [];
    existing.push(target);
    byOperatingSystem.set(target.os, existing);
  }
  return [
    { label: formatNativeMessage(copy.latestRelease, { version: catalog.version }), enabled: false },
    { type: "separator" },
    ...[...byOperatingSystem.entries()]
      .sort(([left], [right]) => operatingSystemOrder(left) - operatingSystemOrder(right) || left.localeCompare(right))
      .map(([os, osTargets]) => ({
        label: operatingSystemLabel(os),
        submenu: osTargets
          .sort((left, right) => architectureOrder(left.arch) - architectureOrder(right.arch) || left.arch.localeCompare(right.arch))
          .map((target) => ({
            label: architectureLabel(target.arch),
            click: () => onDownload(target),
          })),
      })),
  ];
}

function operatingSystemLabel(value: string): string {
  if (value === "darwin" || value === "macos") return "macOS";
  if (value === "linux") return "Linux";
  if (value === "windows") return "Windows";
  if (value === "freebsd") return "FreeBSD";
  return value;
}

function operatingSystemOrder(value: string): number {
  return ["darwin", "macos", "linux", "windows", "freebsd"].indexOf(value) + 1 || 100;
}

function architectureLabel(value: string): string {
  if (value === "amd64") return "x86_64 (amd64)";
  if (value === "386") return "x86 (386)";
  return value;
}

function architectureOrder(value: string): number {
  return ["amd64", "arm64", "386"].indexOf(value) + 1 || 100;
}
