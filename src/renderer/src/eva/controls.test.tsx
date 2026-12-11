import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, DialogTrigger, Modal } from "react-aria-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button, ButtonGroup, Card, Chip, Input, Label, TextArea, TextField, Tooltip } from "./controls";
import { EmptyState } from "./empty-state";

const style = vi.hoisted(() => ({ eva: false }));
vi.mock("./use-eva-interface", () => ({ useEvaInterface: () => style.eva }));

beforeEach(() => { style.eva = false; });
afterEach(cleanup);

describe("Eva presentation", () => {
  it("keeps the same focused input, selection and draft through both switches", async () => {
    const user = userEvent.setup();
    function Form() {
      return <Card>
        <Card.Header><Card.Title>Profile</Card.Title></Card.Header>
        <Card.Content><TextField><Label>Name</Label><Input /></TextField></Card.Content>
        <Card.Footer><Chip color="success">Ready</Chip></Card.Footer>
      </Card>;
    }
    const page = render(<Form />);
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    await user.type(input, "Unsaved draft");
    input.setSelectionRange(2, 7);
    expect(input).toHaveClass("input");

    style.eva = true;
    page.rerender(<Form />);
    expect(input).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(input);
    expect(input).toHaveClass("eu-input");
    expect(input).not.toHaveClass("input");
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(7);
    expect(input.closest("[data-slot=card]")).toHaveClass("eu-episode-card");
    expect(screen.getByText("Ready").closest(".eu-badge")).toHaveAttribute("data-variant", "mint");

    style.eva = false;
    page.rerender(<Form />);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("Unsaved draft");
    expect(input).toHaveClass("input");
    expect(input).not.toHaveClass("eu-input");
  });

  it("preserves tooltip and dialog triggers, custom DOM attributes and button group defaults", async () => {
    style.eva = true;
    const user = userEvent.setup();
    render(<>
      <Tooltip delay={0}>
        <Button variant="outline" render={(props) => <button {...props} aria-keyshortcuts="Control+K" />}>
          Shortcut
        </Button>
        <Tooltip.Content>Open shortcuts</Tooltip.Content>
      </Tooltip>
      <DialogTrigger>
        <Button>Show notes</Button>
        <Modal><Dialog aria-label="Notes">
          <TextField><Label>Notes</Label><TextArea /></TextField>
          <Button slot="close">Dismiss</Button>
        </Dialog></Modal>
      </DialogTrigger>
      <ButtonGroup size="sm" variant="outline" isDisabled><Button>Unavailable</Button></ButtonGroup>
    </>);
    const shortcut = screen.getByRole("button", { name: "Shortcut" });
    expect(shortcut).toHaveClass("eu-btn");
    expect(shortcut).not.toHaveClass("button");
    expect(shortcut).toHaveAttribute("aria-keyshortcuts", "Control+K");
    await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Open shortcuts");
    await user.click(screen.getByRole("button", { name: "Show notes" }));
    expect(screen.getByRole("dialog", { name: "Notes" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveClass("eu-textarea");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const disabled = screen.getByRole("button", { name: "Unavailable" });
    expect(disabled).toBeDisabled();
    expect(disabled).toHaveAttribute("data-size", "sm");
    expect(disabled).toHaveAttribute("data-variant", "secondary");
  });

  it.each([false, true])("retains polymorphic rendering with Eva selected = %s", (eva) => {
    style.eva = eva;
    render(<Card.Root<"article"> aria-label="Summary" render={(dom) => <article {...dom} />}>
      <Card.Title<"h2"> render={(dom) => <h2 {...dom} />}>Schedule</Card.Title>
      <Chip.Root<"time"> dateTime="08:30" render={(dom) => <time {...dom} />}>8:30</Chip.Root>
      <EmptyState.Root<"section"> aria-label="No entries" render={(dom) => <section {...dom} />}>
        <EmptyState.Title>Empty</EmptyState.Title>
      </EmptyState.Root>
    </Card.Root>);
    expect(screen.getByRole("article", { name: "Summary" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Schedule" })).toBeVisible();
    expect(screen.getByText("8:30").closest("time")).toHaveAttribute("datetime", "08:30");
    expect(screen.getByRole("region", { name: "No entries" })).toBeVisible();
  });

  it("renders Eva empty states with an accessible heading and actionable content", () => {
    style.eva = true;
    render(<EmptyState><EmptyState.Header>
      <EmptyState.Title>No saved profiles</EmptyState.Title>
      <EmptyState.Description>Create a profile to get started.</EmptyState.Description>
    </EmptyState.Header><EmptyState.Content><Button>Add profile</Button></EmptyState.Content></EmptyState>);
    expect(screen.getByRole("heading", { name: "No saved profiles" }).closest(".eu-monolith-card")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add profile" })).toHaveClass("eu-btn");
  });
});
