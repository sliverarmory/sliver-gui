import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { DeploymentManagerWindowApp } from "./DeploymentManagerWindowApp";

vi.mock("./CloudDeploymentWindowApp", () => ({
  CloudDeploymentWindowApp: ({ active }: { readonly active: boolean }) => (
    <section data-testid="cloud-view" data-active={active}>
      <input aria-label="Cloud draft" />
    </section>
  ),
}));
vi.mock("./LocalDeploymentWindowApp", () => ({
  LocalDeploymentWindowApp: ({ active }: { readonly active: boolean }) => (
    <section data-testid="local-view" data-active={active}>
      <input aria-label="Local draft" />
    </section>
  ),
}));

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "deploymentManager");
});

it("switches views in one renderer without remounting an unfinished local setup", async () => {
  let announceDestination: ((destination: "cloud" | "local") => void) | undefined;
  const unsubscribe = vi.fn();
  Object.defineProperty(window, "deploymentManager", {
    configurable: true,
    value: {
      onDestinationChanged: (listener: (destination: "cloud" | "local") => void) => {
        announceDestination = listener;
        return unsubscribe;
      },
    },
  });
  const user = userEvent.setup();
  const view = render(<DeploymentManagerWindowApp />);
  const cloud = screen.getByTestId("cloud-view");
  const local = screen.getByTestId("local-view");
  expect(cloud).not.toBeVisible();
  expect(local).not.toBeVisible();

  act(() => announceDestination?.("local"));
  expect(local).toBeVisible();
  expect(cloud).not.toBeVisible();
  const draft = screen.getByRole("textbox", { name: "Local draft" });
  await user.type(draft, "Unfinished server");

  act(() => announceDestination?.("cloud"));
  expect(cloud).toBeVisible();
  expect(local).not.toBeVisible();
  act(() => announceDestination?.("local"));
  expect(local).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Local draft" })).toBe(draft);
  expect(draft).toHaveValue("Unfinished server");

  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
