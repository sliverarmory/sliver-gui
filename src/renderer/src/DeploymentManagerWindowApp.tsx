import { useEffect, useState } from "react";

import type { DeploymentDestination } from "../../shared/deployment-manager-contracts";
import { CloudDeploymentWindowApp } from "./CloudDeploymentWindowApp";
import { LocalDeploymentWindowApp } from "./LocalDeploymentWindowApp";

/** Both managers stay mounted so switching destinations preserves in-progress setup. */
export function DeploymentManagerWindowApp(): React.JSX.Element {
  const [destination, setDestination] = useState<DeploymentDestination | null>(null);

  useEffect(() => window.deploymentManager?.onDestinationChanged(setDestination), []);

  return (
    <>
      <div hidden={destination !== "cloud"}>
        <CloudDeploymentWindowApp active={destination === "cloud"} />
      </div>
      <div hidden={destination !== "local"}>
        <LocalDeploymentWindowApp active={destination === "local"} />
      </div>
    </>
  );
}
