import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import StaffReservations from "../../src/components/staff-reservations/StaffReservations.jsx";

vi.mock(
  "../../src/components/staff-reservations/ReservationEditDialog.jsx",
  () => ({
    default: ({ bookingId, onSaved }) => (
      <button
        type="button"
        onClick={() =>
          onSaved({ id: bookingId, partySize: 3, status: "confirmed" })
        }
      >
        Save reservation {bookingId}
      </button>
    ),
  }),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const reservation = {
  id: 31,
  hikerId: 5,
  hikerName: "Anna Rossi",
  hikerEmail: "anna.rossi@example.com",
  bookingDate: "2092-12-02",
  slotId: 7,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  status: "confirmed",
};

it("updates the reservation row and shows a success notice after saving", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([
    reservation,
  ]);

  render(<StaffReservations />);

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 31",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save reservation 31" }));

  const notice = screen.getByText("Reservation updated successfully.");
  expect(notice.classList.contains("alert-success")).toBe(true);
  expect(notice.textContent.trim()).toBe("Reservation updated successfully.");

  const row = screen.getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("3")).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Save reservation 31" }),
  ).toBeNull();
});
