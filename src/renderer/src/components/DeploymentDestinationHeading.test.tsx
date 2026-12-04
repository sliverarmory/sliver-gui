import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

import { DeploymentDestinationHeading } from "./DeploymentDestinationHeading";

afterEach(cleanup);

it("closes the previous destination menu before revealing the other view", async () => {
  function Manager(): React.JSX.Element {
    const [destination, setDestination] = useState<"cloud" | "local">("local");
    return (
      <>
        <div hidden={destination !== "local"}>
          <DeploymentDestinationHeading current="local" title="Local Deployment" onSelect={setDestination} />
        </div>
        <div hidden={destination !== "cloud"}>
          <DeploymentDestinationHeading current="cloud" title="Cloud Deployment" onSelect={setDestination} />
        </div>
      </>
    );
  }

  const user = userEvent.setup();
  render(<Manager />);
  await user.click(screen.getByRole("button", { name: "Local Deployment" }));
  await user.click(within(screen.getByRole("menu"))
    .getByRole("menuitemradio", { name: "Cloud Deployment" }));

  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Cloud Deployment" }));
  expect(screen.getAllByRole("menu")).toHaveLength(1);
  expect(screen.getAllByRole("menuitemradio")).toHaveLength(2);
});
