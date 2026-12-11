import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import StaffReservations from "../../src/components/staff-reservations/StaffReservations.jsx";

const { savedEmailOutcome } = vi.hoisted(() => ({
  savedEmailOutcome: vi.fn(),
}));

vi.mock(
  "../../src/components/staff-reservations/ReservationEditDialog.jsx",
  () => ({
    default: ({ bookingId, onSaved }) => (
      <button
        type="button"
        onClick={() =>
          onSaved(
            { ...reservation, id: bookingId, partySize: 3 },
            savedEmailOutcome(),
            savedEmailOutcome() === "skipped" ? null : reservation.hikerEmail,
          )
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
  ["accepted", "The email provider accepted the notification."],
  ["skipped", "No email address is available for this reservation."],
  ["failed", "The notification email could not be sent."],
])(
  "shows the save confirmation and the %s email outcome",
  async (outcome, message) => {
    savedEmailOutcome.mockReturnValue(outcome);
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

    const modal = await screen.findByRole("dialog", {
      name: "Reservation updated",
    });

    expect(within(modal).getByRole("status").textContent).toContain(message);

    if (outcome === "failed") {
      const resend = vi
        .spyOn(BookingAPI, "resendReservationUpdateEmail")
        .mockResolvedValueOnce({
          emailSent: true,
          emailRecipient: reservation.hikerEmail,
          emailOutcome: "accepted",
        });

      fireEvent.click(
        within(modal).getByRole("button", { name: "Try sending again" }),
      );

      await within(modal).findByText(
        "The email provider accepted the notification.",
      );
      expect(resend).toHaveBeenCalledExactlyOnceWith(31);
    }

    expect(
      within(modal).queryByRole("button", { name: "Try sending again" }),
    ).toBeNull();

    fireEvent.click(within(modal).getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Reservation updated" }),
      ).toBeNull();
    });

    const row = screen.getByRole("row", { name: /Anna Rossi/ });
    expect(within(row).getByText("3")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Save reservation 31" }),
    ).toBeNull();
  },
);
