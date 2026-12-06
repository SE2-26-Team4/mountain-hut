import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import EditBookingModal from "../../src/components/booking/EditBookingModal.jsx";
import CopyWeekModal from "../../src/components/capacity/CopyWeekModal.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const booking = {
  id: 21,
  bookingDate: "2092-12-02",
  slotId: 42,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  dietaryRequirements: "",
  specialRequests: "",
};

it("explains why a schedule copy is blocked and shows the copy error", () => {
  const onCopy = vi.fn();

  render(
    <CopyWeekModal
      date="2092-12-02"
      hasSlotsInWeek={() => true}
      saving={false}
      error="Schedule copy failed."
      onClearError={vi.fn()}
      onHide={vi.fn()}
      onCopy={onCopy}
    />,
  );

  const copy = screen.getByRole("button", { name: "Copy week" });
  expect(copy.disabled).toBe(true);
  expect(copy.getAttribute("aria-describedby")).toBe("copy-week-save-help");
  expect(screen.getByText("Choose a source week.")).toBeTruthy();
  expect(screen.getByText("Schedule copy failed.")).toBeTruthy();

  fireEvent.submit(copy.closest("form"));
  expect(onCopy).not.toHaveBeenCalled();
});

it("explains why a booking without a selected meal slot cannot be saved", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  const update = vi.spyOn(BookingAPI, "updateBooking");

  render(
    <EditBookingModal
      booking={{ ...booking, slotId: "" }}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );

  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save.disabled).toBe(true);
  expect(save.getAttribute("aria-describedby")).toBe("edit-booking-save-help");
  expect(screen.getByText("Choose an available meal slot.")).toBeTruthy();

  fireEvent.submit(save.closest("form"));
  expect(update).not.toHaveBeenCalled();
});

it("shows a rejected booking update and allows another attempt", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  const update = vi
    .spyOn(BookingAPI, "updateBooking")
    .mockRejectedValue(new Error("This meal slot is no longer available."));
  const onSaved = vi.fn();

  render(
    <EditBookingModal booking={booking} onClose={vi.fn()} onSaved={onSaved} />,
  );

  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save.disabled).toBe(false);
  fireEvent.submit(save.closest("form"));

  expect(
    await screen.findByText("This meal slot is no longer available."),
  ).toBeTruthy();
  expect(update).toHaveBeenCalledOnce();
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save changes" }).disabled).toBe(
    false,
  );
});
