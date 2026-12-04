import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import StaffBookingDetails from "../../src/components/staff-booking/StaffBookingDetails.jsx";

afterEach(cleanup);

it("shows the split seating notice only when the party fits across multiple tables", () => {
  const props = {
    bookingDate: "2026-12-11",
    hutToday: "2026-12-04",
    slotId: "21",
    requests: {
      dietaryAnswer: "no",
      dietaryRequirements: [],
      special: "",
    },
    onRequestsChange: vi.fn(),
    isSavingBooking: false,
    slotLoadError: "",
    setBookingDate: vi.fn(),
    setSlotId: vi.fn(),
    setPartySize: vi.fn(),
    loadingSlots: false,
    slotsForDate: [
      { id: 21, name: "Dinner", startTime: "19:00", endTime: "20:00" },
    ],
    seatAvailability: {
      status: "ready",
      seats: 6,
      freeSeatsByTable: [4, 2],
    },
  };

  const splitNotice = /split seating/i;
  const { rerender } = render(<StaffBookingDetails {...props} partySize="4" />);

  expect(screen.queryByText(splitNotice)).toBeNull();

  rerender(<StaffBookingDetails {...props} partySize="6" />);
  expect(screen.getByText(splitNotice)).toBeTruthy();
  expect(screen.getByText("4 + 2")).toBeTruthy();

  rerender(<StaffBookingDetails {...props} partySize="7" />);
  expect(screen.queryByText(splitNotice)).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(
    /only 6 seats available for 7 guests/i,
  );
});
