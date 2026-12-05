export type DeploymentDestination = "cloud" | "local";

export const DEPLOYMENT_MANAGER_IPC_EVENTS = {
  destinationChanged: "sliver:deployment:destination-changed",
} as const;

export interface DeploymentManagerAPI {
  onDestinationChanged(listener: (destination: DeploymentDestination) => void): () => void;
}
