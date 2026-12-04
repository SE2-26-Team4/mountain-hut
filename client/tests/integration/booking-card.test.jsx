import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingCard from "../../src/components/booking/BookingCard.jsx";

const deadline = Date.parse("2026-12-04T08:00:00Z");
const booking = {
  id: 42,
  bookingDate: "2026-12-06",
  editClosesAt: new Date(deadline).toISOString(),
  partySize: 3,
  allocations: [
    { tableId: 7, tableName: "Demo table A", seatsReserved: 2 },
    { tableId: 8, tableName: null, seatsReserved: 1 },
  ],
  dietaryRequirements: "Peanut allergy",
  specialRequests: "Late arrival",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("rechecks the edit deadline when the hiker clicks after leaving the page open", () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(deadline);
  const onEdit = vi.fn();
  render(<BookingCard booking={booking} status="Upcoming" onEdit={onEdit} />);

  const edit = screen.getByRole("button", { name: "Edit booking #42" });
  expect(edit.getAttribute("aria-disabled")).toBe("false");
  fireEvent.click(edit);
  expect(onEdit).toHaveBeenCalledWith(booking);

  clock.mockReturnValue(deadline + 1);
  fireEvent.click(edit);

  expect(onEdit).toHaveBeenCalledTimes(1);
  expect(edit.getAttribute("aria-disabled")).toBe("true");
  const tooltip = screen.getByRole("tooltip");
  expect(tooltip.textContent).toContain(
    "Changes close 48 hours before the original meal starts.",
  );
  expect(edit.getAttribute("aria-describedby")).toBe(tooltip.id);
});

it("shows upcoming allocations and acknowledges both kinds of requests", () => {
  const onCancel = vi.fn();
  render(
    <BookingCard booking={booking} status="Upcoming" onCancel={onCancel} />,
  );

  expect(screen.getByText("Meal details unavailable")).toBeTruthy();
  expect(screen.getByText("Demo table A · 2 guests")).toBeTruthy();
  expect(screen.getByText("Table #8 · 1 guest")).toBeTruthy();
  expect(screen.getByText("Dietary requirements")).toBeTruthy();
  expect(screen.getByText("Special requests")).toBeTruthy();
  expect(screen.getAllByText("Received")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Cancel booking #42" }));
  expect(onCancel).toHaveBeenCalledWith(booking);
});

it.each(["Past", "Cancelled"])(
  "omits table allocation and booking actions from a %s card",
  (status) => {
    render(<BookingCard booking={booking} status={status} />);

    expect(screen.getByText(status)).toBeTruthy();
    expect(screen.queryByText("Table allocation")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  },
);
