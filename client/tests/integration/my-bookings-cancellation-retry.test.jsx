import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import MyBookingsList from "../../src/components/booking/MyBookingsList.jsx";
import useMyBookings from "../../src/hooks/useMyBookings.js";

vi.mock("../../src/hooks/useMyBookings.js", () => ({ default: vi.fn() }));

afterEach(cleanup);

const booking = {
  id: 42,
  bookingDate: "2092-12-02",
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  status: "confirmed",
  partySize: 2,
};

it.each([
  [new Error("Network unavailable"), "Network unavailable"],
  ["Unexpected failure", "Could not cancel your booking."],
])(
  "keeps the cancellation dialog open after a recoverable failure (%s)",
  async (failure, message) => {
    const cancelBooking = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({
        booking: { ...booking, status: "cancelled" },
        emailSent: true,
      });

    vi.mocked(useMyBookings).mockReturnValue({
      bookings: [booking],
      isLoading: false,
      errorMessage: "",
      retry: vi.fn(),
      cancelBooking,
    });

    render(
      <MemoryRouter>
        <MyBookingsList hikerId={11} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking #42" }));
    const dialog = within(await screen.findByRole("dialog"));
    const confirm = () =>
      fireEvent.click(dialog.getByRole("button", { name: "Cancel booking" }));

    confirm();

    expect(await dialog.findByText(message)).toBeTruthy();
    expect(cancelBooking).toHaveBeenCalledExactlyOnceWith(42);

    confirm();

    expect(
      await screen.findByText(/a cancellation email has been sent/i),
    ).toBeTruthy();
    expect(cancelBooking).toHaveBeenNthCalledWith(2, 42);
  },
);
