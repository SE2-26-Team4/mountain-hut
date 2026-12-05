import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import StaffBookingForm from "../../src/components/staff-booking/StaffBookingForm.jsx";
import useBookingLogic from "../../src/hooks/useBookingLogic.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const now = Date.parse("2026-12-04T08:00:00Z");
const baseSlot = {
  id: 21,
  slotDate: "2026-12-07",
  name: "Lunch",
  startTime: "12:00",
  endTime: "13:00",
  isActive: true,
};

async function openCountdown(seconds) {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([
    {
      ...baseSlot,
      bookingClosesAt: new Date(now + seconds * 1000).toISOString(),
    },
  ]);

  const { result } = renderHook(() => useBookingLogic({ user: null }));
  await act(async () => {});
  act(() => result.current.changeBookingDate(baseSlot.slotDate));
  act(() => result.current.changeMealSlot(String(baseSlot.id)));

  return result;
}

describe("booking deadlines", () => {
  it.each([
    [86400, "Book within 1 day"],
    [2 * 86400 + 7200, "Book within 2 days and 2 hours"],
    [3600, "Book within 1 hour"],
    [7200 + 60, "Book within 2 hours and 1 minute"],
    [60, "Book within 1 minute"],
    [120 + 1, "Book within 2 minutes and 1 second"],
    [120 + 30, "Book within 2 minutes and 30 seconds"],
    [3, "Book within 3 seconds"],
  ])(
    "formats the countdown with %i seconds remaining",
    async (seconds, expected) => {
      const result = await openCountdown(seconds);

      expect(result.current.bookingCountdownLabel).toBe(expected);
      expect(result.current.isBookingDeadlineNear).toBe(seconds <= 300);
    },
  );

  it("keeps the selected meal visible when its booking window closes", async () => {
    const result = await openCountdown(1);
    const availability = vi.spyOn(BookingAPI, "getAvailability");

    act(() => vi.advanceTimersByTime(2000));

    expect(result.current.bookingCountdownLabel).toBe("Bookings closed");
    expect(result.current.isBookingWindowClosed).toBe(true);
    expect(result.current.activeMealSlots).toHaveLength(1);

    await act(async () => result.current.handleSearch());
    expect(result.current.errorMessage).toMatch(
      /bookings for this service are closed/i,
    );
    expect(availability).not.toHaveBeenCalled();
  });

  it("rejects incomplete searches and handles a meal disappearing from the API", async () => {
    const result = await openCountdown(3600);
    const availability = vi
      .spyOn(BookingAPI, "getAvailability")
      .mockRejectedValue(
        new BookingApiError("Slot not found.", 404, "SLOT_NOT_FOUND"),
      );

    act(() => result.current.changePartySize("0"));
    await act(async () => result.current.handleSearch());
    expect(result.current.errorMessage).toMatch(/positive whole number/i);
    expect(availability).not.toHaveBeenCalled();

    act(() => result.current.changePartySize("2"));
    await act(async () => result.current.handleSearch());
    expect(result.current.errorMessage).toMatch(
      /meal service is no longer available/i,
    );
    expect(result.current.isSearching).toBe(false);
  });
});

describe("register a hiker during staff booking", () => {
  it("continues using the newly registered hiker without another search", async () => {
    const slot = { ...baseSlot, slotDate: "2099-12-05" };
    const hiker = {
      id: 11,
      fullName: "Anna Rossi",
      email: "anna@example.com",
      phone: "+393331234567",
      isTemporary: false,
    };

    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
    vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
      totalAvailableSeats: 4,
      tables: [{ availableSeats: 4 }],
    });
    const createHiker = vi.spyOn(BookingAPI, "createHiker").mockResolvedValue({
      hiker,
      passwordSent: true,
    });
    const search = vi.spyOn(BookingAPI, "searchHikers");
    const createStaffBooking = vi
      .spyOn(BookingAPI, "createStaffBooking")
      .mockResolvedValue({
        booking: { id: 101, bookingDate: slot.slotDate, partySize: 1 },
        emailSent: true,
        emailRecipient: hiker.email,
      });

    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.click(
      screen.getByRole("button", { name: /New.*register a new hiker/i }),
    );
    const register = within(
      screen.getByRole("dialog", { name: "Register a new hiker" }),
    );

    for (const [label, value] of [
      ["First name", "Anna"],
      ["Last name", "Rossi"],
      ["Email", hiker.email],
      ["Mobile number", hiker.phone],
    ]) {
      fireEvent.change(register.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(register.getByRole("button", { name: "Create account" }));

    fireEvent.click(
      await screen.findByRole("button", { name: "Continue to booking" }),
    );
    expect(createHiker).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        type: "new",
        fullName: hiker.fullName,
        email: hiker.email,
      }),
    );
    expect(search).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Date"), {
      target: { value: slot.slotDate },
    });
    await screen.findByRole("option", { name: /Lunch/ });
    fireEvent.change(screen.getByLabelText("Meal slot"), {
      target: { value: String(slot.id) },
    });
    await screen.findByText("4 seats available.");
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm booking" }));

    await waitFor(() => {
      expect(createStaffBooking).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          hiker: { type: "existing", hikerId: 11 },
          slotId: 21,
        }),
      );
    });
    expect(
      await screen.findByRole("dialog", { name: "Your booking is confirmed" }),
    ).toBeTruthy();
  });
});
