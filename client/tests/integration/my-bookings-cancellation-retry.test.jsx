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
import BookingAPI from "../../src/API/booking-api.js";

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
  editClosesAt: "2092-11-30T12:00:00Z",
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

it("sorts past bookings oldest first and closes a cancellation without cancelling", async () => {
  const cancelBooking = vi.fn();
  const past = [
    { ...booking, id: 21, bookingDate: "2000-01-03" },
    { ...booking, id: 22, bookingDate: "2000-01-02" },
  ];
  vi.mocked(useMyBookings).mockReturnValue({
    bookings: [booking, ...past],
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

  function pastBookingNames() {
    const group = within(
      screen.getByRole("region", { name: "Past and cancelled bookings" }),
    );
    return group
      .getAllByRole("article")
      .map((article) => within(article).getByRole("heading").textContent);
  }

  expect(pastBookingNames()).toEqual(["Booking #21", "Booking #22"]);

  fireEvent.change(screen.getByLabelText("Sort by"), {
    target: { value: "oldest" },
  });
  expect(pastBookingNames()).toEqual(["Booking #22", "Booking #21"]);

  fireEvent.click(screen.getByRole("button", { name: "Cancel booking #42" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Keep booking" }));

  expect(cancelBooking).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Booking #42" })).toBeTruthy();
});

it("closes the booking editor without saving when the hiker cancels", async () => {
  vi.mocked(useMyBookings).mockReturnValue({
    bookings: [booking],
    isLoading: false,
    errorMessage: "",
    retry: vi.fn(),
    cancelBooking: vi.fn(),
  });
  const slots = vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  const update = vi.spyOn(BookingAPI, "updateBooking");

  try {
    render(
      <MemoryRouter>
        <MyBookingsList hikerId={11} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit booking #42" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Booking #42" })).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  } finally {
    slots.mockRestore();
    update.mockRestore();
  }
});
