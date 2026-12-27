import { ChatWindowApp } from "./ChatWindowApp";
import { ArmoryWindowApp } from "./ArmoryWindowApp";
import React from "react";
import ReactDOM from "react-dom/client";
import { config } from "@fortawesome/fontawesome-svg-core";
import "@fortawesome/fontawesome-svg-core/styles.css";
import "./styles.css";
import "./eva/interface.css";
import { NotificationToasts } from "./eva/NotificationToasts";
import { App } from "./App";
import { InteractionWindowApp } from "./InteractionWindowApp";
import { SessionShellWindowApp } from "./SessionShellWindowApp";
import { SessionPanelWindowApp } from "./SessionPanelWindowApp";
import { ConsoleWindowApp } from "./ConsoleWindowApp";
import { DeploymentManagerWindowApp } from "./DeploymentManagerWindowApp";
import { SshWindowApp } from "./SshWindowApp";
import { NetworkWindowApp } from "./NetworkWindowApp";
import { TextEditorWindowApp } from "./TextEditorWindowApp";
import { RdpWindowApp } from "./RdpWindowApp";
import { ReleaseDownloadToasts } from "./components/ReleaseDownloadToasts";
import { ApplicationUpdateStatus } from "./components/ApplicationUpdateStatus";
import { ApplicationContextMenu } from "./components/ApplicationContextMenu";
import {
  ApplicationSettingsProvider,
  initializeRendererTheme,
  type ApplicationSettingsAPI,
} from "./components/ApplicationSettingsProvider";

config.autoAddCss = false;
initializeRendererTheme();

const root = document.getElementById("root");
if (!root) throw new Error("Renderer root element was not found");

const surface = new URLSearchParams(window.location.search).get("surface");

function RendererSurface(): React.JSX.Element {
  if (surface === "chat") return <ChatWindowApp />;
  if (surface === "console") return <ConsoleWindowApp />;
  if (surface === "managed-shells") return <SessionShellWindowApp />;
  if (surface === "session-panel") return <SessionPanelWindowApp />;
  if (surface === "interaction") return <InteractionWindowApp />;
  return <App />;
}

/** Portals and notification actions use the same appearance and locale as their window. */
function RendererWindow({ api, children }: {
  api: ApplicationSettingsAPI | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const content = <>
    <ApplicationContextMenu>{children}</ApplicationContextMenu>
    <NotificationToasts />
  </>;
  return api ? <ApplicationSettingsProvider api={api}>{content}</ApplicationSettingsProvider> : content;
}

function ApplicationRoot(): React.JSX.Element {
  switch (surface) {
    case "rdp":
      return <RendererWindow api={window.rdp}><RdpWindowApp /></RendererWindow>;
    case "text-editor":
      return <RendererWindow api={window.textEditor}><TextEditorWindowApp /></RendererWindow>;
    case "armory":
      return <RendererWindow api={window.armory}><ArmoryWindowApp /></RendererWindow>;
    case "network":
      return <RendererWindow api={window.network}><NetworkWindowApp /></RendererWindow>;
    case "cloud-deployment":
      return <RendererWindow api={window.cloudDeployment ?? window.localDeployment}>
        <DeploymentManagerWindowApp />
      </RendererWindow>;
    case "ssh":
      return <RendererWindow api={window.ssh}><SshWindowApp /></RendererWindow>;
    default:
      return <RendererWindow api={window.sliver}>
        <RendererSurface />
        <ApplicationUpdateStatus showIdleControl={surface === null} />
        <ReleaseDownloadToasts />
      </RendererWindow>;
  }
}

ReactDOM.createRoot(root).render(
  <React.StrictMode><ApplicationRoot /></React.StrictMode>,
);
