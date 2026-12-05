import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import BookingSearch from "../../src/components/booking/BookingSearch.jsx";

afterEach(cleanup);

const date = "2092-12-02";
const slot = { id: 42, name: "Lunch", startTime: "12:00", endTime: "13:00" };

function openSearch(overrides = {}) {
  const booking = {
    bookingDate: date,
    selectedMealSlotId: "",
    partySize: "2",
    activeMealSlots: [slot],
    minimumBookingDate: date,
    changeBookingDate: vi.fn(),
    changeMealSlot: vi.fn(),
    changePartySize: vi.fn(),
    handleSearch: vi.fn((event) => event.preventDefault()),
    ...overrides,
  };

  render(
    <MemoryRouter>
      <BookingSearch booking={booking} />
    </MemoryRouter>,
  );

  return booking;
}

it("forwards date, meal and guest changes and submits the availability search", () => {
  const booking = openSearch();

  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: "2092-12-03" },
  });
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "42" },
  });
  fireEvent.change(screen.getByLabelText("Guests"), {
    target: { value: "3" },
  });

  const submit = screen.getByRole("button", { name: "Check availability" });
  fireEvent.submit(submit.form);

  expect(booking.changeBookingDate).toHaveBeenCalledExactlyOnceWith(
    "2092-12-03",
  );
  expect(booking.changeMealSlot).toHaveBeenCalledExactlyOnceWith("42");
  expect(booking.changePartySize).toHaveBeenCalledExactlyOnceWith("3");
  expect(booking.handleSearch).toHaveBeenCalledTimes(1);
});

it.each([
  [{ isLoadingSlots: true }, "Loading meal services…", false],
  [{ bookingDate: "", activeMealSlots: [] }, "Select a date first", false],
  [{ activeMealSlots: [] }, "No services for this date", true],
  [
    { activeMealSlots: [], errorMessage: "Offline" },
    "No services for this date",
    false,
  ],
])(
  "handles unavailable meal choices (%j)",
  (state, placeholder, showStatus) => {
    openSearch(state);

    expect(screen.getByRole("option", { name: placeholder })).toBeTruthy();
    expect(screen.getByRole("combobox").disabled).toBe(true);
    expect(
      screen.getByRole("button", { name: "Check availability" }).disabled,
    ).toBe(true);
    expect(Boolean(screen.queryByRole("status"))).toBe(showStatus);
  },
);

it("keeps a closed meal visible and disables availability search", () => {
  openSearch({
    selectedMealSlotId: "42",
    bookingCountdownLabel: "Bookings closed",
    isBookingWindowClosed: true,
  });

  expect(
    screen.getByRole("option", { name: /Lunch.*Bookings closed/ }).selected,
  ).toBe(true);
  expect(
    screen
      .getByText("Bookings closed", { exact: true })
      .classList.contains("text-danger"),
  ).toBe(true);
  expect(
    screen.getByRole("button", { name: "Check availability" }).disabled,
  ).toBe(true);
});

it("shows progress and disables search while checking seats", () => {
  openSearch({
    isSearching: true,
    isBookingDeadlineNear: true,
    bookingCountdownLabel: "Book within 30 seconds",
  });

  expect(screen.getByRole("button", { name: "Checking…" }).disabled).toBe(true);
  expect(
    screen
      .getByText("Book within 30 seconds")
      .classList.contains("mh-booking-countdown-warning"),
  ).toBe(true);
});
