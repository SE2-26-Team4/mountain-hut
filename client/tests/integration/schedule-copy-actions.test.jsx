import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import CapacityAPI from "../../src/API/capacity-api.js";
import ScheduleCopyActions from "../../src/components/capacity/ScheduleCopyActions.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("opens copy history and closes it from the footer", async () => {
  const loadHistory = vi
    .spyOn(CapacityAPI, "getScheduleCopyHistory")
    .mockResolvedValue([]);
  const onAddSchedule = vi.fn();

  render(<ScheduleCopyActions onAddSchedule={onAddSchedule} />);

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(loadHistory).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Schedule copies" }));
  const dialog = await screen.findByRole("dialog", { name: "Schedule copies" });

  expect(
    await within(dialog).findByText("No schedule copies have been saved yet."),
  ).toBeTruthy();

  const closeButtons = within(dialog).getAllByRole("button", { name: "Close" });
  fireEvent.click(closeButtons.at(-1));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(onAddSchedule).not.toHaveBeenCalled();
});

it("retries a failed history request and closes history when adding a schedule", async () => {
  const loadHistory = vi
    .spyOn(CapacityAPI, "getScheduleCopyHistory")
    .mockRejectedValueOnce(new Error("History unavailable"))
    .mockResolvedValueOnce([]);
  const onAddSchedule = vi.fn();

  render(<ScheduleCopyActions onAddSchedule={onAddSchedule} />);

  fireEvent.click(screen.getByRole("button", { name: "Schedule copies" }));
  const dialog = await screen.findByRole("dialog", { name: "Schedule copies" });

  fireEvent.click(
    await within(dialog).findByRole("button", { name: "Try again" }),
  );

  expect(
    await within(dialog).findByText("No schedule copies have been saved yet."),
  ).toBeTruthy();
  expect(loadHistory).toHaveBeenCalledTimes(2);

  fireEvent.click(within(dialog).getByRole("button", { name: "Add schedule" }));

  expect(onAddSchedule).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
