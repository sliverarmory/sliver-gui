import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { TopologyNode } from "../../../shared/topology-contracts";
import { OverviewCheckinStrips } from "./OverviewCheckinStrips";

describe("Eva Overview check-in channels", () => {
  afterEach(cleanup);

  it("puts only currently overdue beacons first, including members of collapsed groups", () => {
    const nodes = ["A", "B", "C", "D", "E"].map((label): TopologyNode => ({
      id: label, label, kind: "beacon", role: "resource", icon: "beacon", properties: [],
      freshness: label === "A" ? "stale" : "current",
      status: label === "B" ? "healthy" : "warning",
      statusLabel: label === "B" ? "On time" : "Overdue",
    }));
    const group = { ...nodes[0]!, id: "collection" };
    const groups = new Map([[group.id, nodes]]);
    const view = render(<OverviewCheckinStrips nodes={nodes} visibleNodes={[group]} groups={groups} />);
    const rows = () => [...view.container.querySelectorAll("[data-channel-id]")].map((row) =>
      [row.getAttribute("data-channel-id"), row.getAttribute("data-state")]);
    expect(rows()).toEqual([["C", "out"], ["D", "out"], ["E", "out"]]);
    fireEvent.click(screen.getByRole("button", { name: "Next channels" }));
    expect(rows()).toEqual([["A", "neutral"], ["B", "lock"]]);
  });

  it("pages through the real members of collapsed collections and follows Overview filters", () => {
    const nodes = ["A", "B", "C", "D"].map((label): TopologyNode => ({
      id: label, label, kind: "session", role: "resource", icon: "session",
      freshness: "current", status: "healthy", statusLabel: "Active", properties: [],
    }));
    const collection = { ...nodes[0]!, id: "group", label: "4 sessions" };
    const groups = new Map([[collection.id, nodes]]);
    const view = render(<OverviewCheckinStrips nodes={nodes} visibleNodes={[collection]} groups={groups} />);
    const ids = () => Array.from(view.container.querySelectorAll("[data-channel-id]"),
      (row) => row.getAttribute("data-channel-id"));
    expect(ids()).toEqual(["A", "B", "C"]);
    fireEvent.click(screen.getByRole("button", { name: "Next channels" }));
    expect(ids()).toEqual(["D"]);
    view.rerender(<OverviewCheckinStrips nodes={nodes} visibleNodes={[nodes[1]!]} groups={new Map()} />);
    expect(ids()).toEqual(["B"]);
    expect(screen.queryByRole("button", { name: "Next channels" })).toBeNull();
    view.rerender(<OverviewCheckinStrips nodes={nodes} visibleNodes={[]} groups={new Map()} />);
    expect(screen.getByText("No check-ins to display.")).toBeInTheDocument();
  });
});
