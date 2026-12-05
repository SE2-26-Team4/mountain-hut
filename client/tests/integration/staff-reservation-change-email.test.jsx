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

// The email outcome the server reports for the next save.
const saved = vi.hoisted(() => ({ email: null }));

// The editor has its own tests; here it only reports a saved change.
vi.mock(
  "../../src/components/staff-reservations/ReservationEditDialog.jsx",
  () => ({
    default: ({ bookingId, onSaved }) => (
      <button
        type="button"
        onClick={() =>
          onSaved({ id: bookingId, partySize: 3, status: "confirmed" }, saved.email)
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

it.each([
  [
    { emailSent: true, emailRecipient: "anna.rossi@example.com" },
    "alert-success",
    "The hiker was notified at anna.rossi@example.com.",
  ],
  [
    { emailSent: false, emailRecipient: null },
    "alert-success",
    "The hiker has no email address, so no notification was sent.",
  ],
  [
    { emailSent: false, emailRecipient: "anna.rossi@example.com" },
    "alert-warning",
    "The notification email could not be sent. Please inform the hiker of the change.",
  ],
  [
    { emailSent: false },
    "alert-warning",
    "The notification email could not be sent. Please inform the hiker of the change.",
  ],
])(
  "tells staff whether the hiker was emailed (%j)",
  async (email, variant, message) => {
    saved.email = email;
    vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([
      reservation,
    ]);

    render(<StaffReservations />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Edit reservation for Anna Rossi, reservation 31",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Save reservation 31" }),
    );

    const notice = screen.getByText("Reservation updated successfully.");
    expect(notice.className).toContain(variant);
    expect(within(notice).getByText(message)).toBeTruthy();

    const row = screen.getByRole("row", { name: /Anna Rossi/ });
    expect(within(row).getByText("3")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Save reservation 31" }),
    ).toBeNull();
  },
);
