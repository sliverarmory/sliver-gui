import type { GhosttySettingsAPI } from "../../shared/ghostty-settings-contracts";
import type { BeagleAPI } from "../../shared/beagle-contracts";
import type { ArmoryAPI } from "../../shared/armory-contracts";
import type { CloudDeploymentAPI } from "../../shared/cloud-deployment-ipc";
import type { LocalDeploymentAPI } from "../../shared/local-deployment-contracts";
import type { DeploymentManagerAPI } from "../../shared/deployment-manager-contracts";
import type { ApplicationContextMenuAPI } from "../../shared/application-context-menu-contracts";
import type { ApplicationZoomAPI } from "../../shared/application-zoom-contracts";
import type { SliverDesktopAPI } from "../../shared/contracts";
import type { SshWindowAPI } from "../../shared/ssh-contracts";
import type { NetworkForwardingAPI } from "../../shared/network-forwarding-contracts";
import type { TextEditorAPI } from "../../shared/text-editor-contracts";
import type { RdpWindowAPI } from "../../shared/rdp-contracts";

declare global {
  interface Window {
    ghosttySettings?: GhosttySettingsAPI;
    applicationContextMenu: ApplicationContextMenuAPI;
    applicationZoom: ApplicationZoomAPI;
    cloudDeployment?: CloudDeploymentAPI;
    localDeployment?: LocalDeploymentAPI;
    deploymentManager?: DeploymentManagerAPI;
    network?: NetworkForwardingAPI;
    textEditor?: TextEditorAPI;
    rdp?: RdpWindowAPI;
    armory?: ArmoryAPI;
    beagle?: BeagleAPI;
    sliver: SliverDesktopAPI;
    ssh?: SshWindowAPI;
  }
}

export {};
