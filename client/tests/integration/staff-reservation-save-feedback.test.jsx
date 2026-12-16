import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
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
        onClick={() => {
          const outcome = savedEmailOutcome();

          onSaved(
            { ...reservation, id: bookingId, partySize: 3 },
            outcome,
            outcome === "skipped" ? null : reservation.hikerEmail,
          );
        }}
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
  dietaryRequirements: "Vegetarian",
  specialRequests: "Near the entrance",
};

async function saveReservationWithEmailOutcome(
  outcome,
  onSessionExpired = vi.fn(),
) {
  savedEmailOutcome.mockReturnValue(outcome);
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([
    reservation,
  ]);

  render(<StaffReservations onSessionExpired={onSessionExpired} />);

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 31",
    }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save reservation 31" }),
  );

  return screen.findByRole("dialog", { name: "Reservation updated" });
}

it.each([
  ["accepted", "The email provider accepted the notification."],
  ["skipped", "No email address is available for this reservation."],
  ["failed", "The notification email could not be sent."],
])(
  "shows the save confirmation and the %s email outcome",
  async (outcome, message) => {
    const modal = await saveReservationWithEmailOutcome(outcome);

    expect(within(modal).getByRole("status").textContent).toContain(message);
    expect(within(modal).getByText("Dietary requirements")).toBeTruthy();
    expect(within(modal).getByText("Special requests")).toBeTruthy();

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

it("keeps the saved confirmation and offers another retry when retrying fails", async () => {
  const modal = await saveReservationWithEmailOutcome("failed");
  vi.spyOn(BookingAPI, "resendReservationUpdateEmail").mockRejectedValueOnce(
    new Error("Offline"),
  );

  fireEvent.click(
    within(modal).getByRole("button", { name: "Try sending again" }),
  );

  expect(
    await within(modal).findByText(
      "Could not retry the email. Please try again.",
    ),
  ).toBeTruthy();
  expect(
    within(modal).getByRole("heading", { name: "Reservation updated" }),
  ).toBeTruthy();
  expect(
    within(modal).getByRole("button", { name: "Try sending again" }),
  ).toBeTruthy();
});

it("ends the staff session when retrying an email is denied", async () => {
  const onSessionExpired = vi.fn();
  const modal = await saveReservationWithEmailOutcome(
    "failed",
    onSessionExpired,
  );
  vi.spyOn(BookingAPI, "resendReservationUpdateEmail").mockRejectedValueOnce(
    new BookingApiError("Session expired", 401),
  );

  fireEvent.click(
    within(modal).getByRole("button", { name: "Try sending again" }),
  );

  await waitFor(() => {
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });
  expect(
    within(modal).getByRole("status").textContent,
  ).toContain("The notification email could not be sent.");
  expect(
    within(modal).getByRole("button", { name: "Try sending again" }).disabled,
  ).toBe(false);
});

it("keeps the confirmation open while a retry is in progress", async () => {
  const modal = await saveReservationWithEmailOutcome("failed");
  let resolveRetry;
  vi.spyOn(BookingAPI, "resendReservationUpdateEmail").mockReturnValueOnce(
    new Promise((resolve) => {
      resolveRetry = resolve;
    }),
  );

  fireEvent.click(
    within(modal).getByRole("button", { name: "Try sending again" }),
  );

  expect(within(modal).getByRole("status").textContent).toBe("Sending email…");
  expect(within(modal).getByRole("button", { name: "Sending…" }).disabled).toBe(
    true,
  );
  expect(within(modal).getByRole("button", { name: "Done" }).disabled).toBe(
    true,
  );
  fireEvent.keyDown(document, { key: "Escape", keyCode: 27 });
  expect(
    screen.getByRole("dialog", { name: "Reservation updated" }),
  ).toBeTruthy();

  await act(async () => {
    resolveRetry({
      emailSent: true,
      emailRecipient: reservation.hikerEmail,
      emailOutcome: "accepted",
    });
  });

  expect(
    await within(modal).findByText(
      "The email provider accepted the notification.",
    ),
  ).toBeTruthy();
});
