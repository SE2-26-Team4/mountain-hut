import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import BookingConfirmationModal from "../../src/components/booking/BookingConfirmationModal.jsx";
import ReservationDetailsModal from "../../src/components/staff-reservations/ReservationDetailsModal.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const reservation = {
  id: 42,
  bookingDate: "2092-12-02",
  mealName: "Lunch",
  partySize: 2,
};

it.each([
  [
    null,
    false,
    "No confirmation email was sent because no email address was provided.",
  ],
  [
    "anna@example.com",
    true,
    "A confirmation email was sent to anna@example.com.",
  ],
])(
  "explains email delivery for recipient %s",
  (emailRecipient, emailSent, message) => {
    const close = vi.fn();
    render(
      <BookingConfirmationModal
        reservation={{ ...reservation, emailRecipient, emailSent }}
        onClose={close}
      />,
    );

    const dialog = within(
      screen.getByRole("dialog", { name: "Your booking is confirmed" }),
    );
    expect(dialog.getByRole("status").textContent).toBe(message);
    expect(dialog.getByText("#42")).toBeTruthy();
    expect(dialog.getByText("—")).toBeTruthy();

    fireEvent.click(dialog.getByRole("button", { name: "Done" }));
    expect(close).toHaveBeenCalledTimes(1);
  },
);

it("shows a details loading error and lets staff close the dialog", async () => {
  const close = vi.fn();
  vi.spyOn(BookingAPI, "getStaffReservation").mockRejectedValueOnce(
    new Error("Offline"),
  );
  render(<ReservationDetailsModal bookingId={42} onClose={close} />);

  expect(screen.getByRole("status").textContent).toBe(
    "Loading reservation details…",
  );
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Could not load reservation details.",
  );
  expect(screen.queryByRole("status")).toBeNull();

  const dialog = within(
    screen.getByRole("dialog", { name: "Reservation details" }),
  );
  fireEvent.click(dialog.getAllByRole("button", { name: "Close" }).at(-1));

  expect(close).toHaveBeenCalledTimes(1);
});

it("keeps the current reservation visible if an older details request fails", async () => {
  let rejectOld;
  vi.spyOn(BookingAPI, "getStaffReservation")
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectOld = reject;
      }),
    )
    .mockResolvedValueOnce({
      ...reservation,
      hikerName: "Anna Rossi",
      status: "confirmed",
      allocations: [],
    });

  const close = vi.fn();
  const { rerender } = render(
    <ReservationDetailsModal bookingId={41} onClose={close} />,
  );
  rerender(<ReservationDetailsModal bookingId={42} onClose={close} />);

  expect(await screen.findByText(/Anna Rossi/)).toBeTruthy();
  await act(async () => rejectOld(new Error("Old request failed")));

  expect(screen.getByText(/Anna Rossi/)).toBeTruthy();
  expect(screen.getByText("No table allocation recorded.")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("warns about a failed confirmation email and keeps the reservation number visible", () => {
  render(
    <BookingConfirmationModal
      reservation={{
        ...reservation,
        emailRecipient: "anna@example.com",
        emailSent: false,
      }}
      onClose={vi.fn()}
    />,
  );

  expect(screen.getByRole("status").textContent).toBe(
    "Your booking is confirmed, but the confirmation email could not be sent. Please keep your reservation number.",
  );
  expect(screen.getByText("#42")).toBeTruthy();
});
