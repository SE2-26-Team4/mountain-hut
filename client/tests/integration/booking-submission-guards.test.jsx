import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import { getMyBookings } from "../../src/API/my-bookings-api.js";
import useBookingLogic from "../../src/hooks/useBookingLogic.js";

vi.mock("../../src/API/my-bookings-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getMyBookings: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const slot = {
  id: 42,
  slotDate: "2092-12-02",
  name: "Lunch",
  startTime: "12:00",
  endTime: "13:00",
  bookingClosesAt: "2092-12-02T09:00:00Z",
  isActive: true,
};

const availability = {
  slotName: slot.name,
  startTime: slot.startTime,
  endTime: slot.endTime,
  bookingClosesAt: slot.bookingClosesAt,
  totalAvailableSeats: 4,
  tables: [{ availableSeats: 4 }],
};

async function prepareBooking() {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
  vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue(availability);

  const create = vi.spyOn(BookingAPI, "createBooking").mockResolvedValue({
    booking: { id: 101 },
    emailSent: false,
  });

  vi.mocked(getMyBookings).mockResolvedValue([]);

  const onRequireLogin = vi.fn();
  const { result, rerender } = renderHook(
    ({ user }) => useBookingLogic({ user, onRequireLogin }),
    { initialProps: { user: { id: 11, role: "hiker" } } },
  );

  await waitFor(() => expect(result.current.isLoadingSlots).toBe(false));
  act(() => result.current.changeBookingDate(slot.slotDate));
  act(() => result.current.changeMealSlot(String(slot.id)));
  act(() =>
    result.current.setRequests({
      dietaryAnswer: "no",
      dietaryRequirements: [],
      special: "",
    }),
  );

  return { result, rerender, create, onRequireLogin };
}

it("requires a fresh availability check before confirming", async () => {
  const { result, create } = await prepareBooking();

  await act(async () => result.current.handleReserve());

  expect(result.current.errorMessage).toBe(
    "Check availability before confirming your booking.",
  );
  expect(create).not.toHaveBeenCalled();
});

it("asks a signed-out hiker to sign back in before submitting", async () => {
  const { result, rerender, create, onRequireLogin } = await prepareBooking();

  await act(async () => result.current.handleSearch());
  rerender({ user: null });
  await act(async () => result.current.handleReserve());

  expect(onRequireLogin).toHaveBeenCalledTimes(1);
  expect(create).not.toHaveBeenCalled();
});

it("rejects confirmation if the deadline passed after the search", async () => {
  const { result, create } = await prepareBooking();

  await act(async () => result.current.handleSearch());
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(slot.bookingClosesAt) + 1);
  await act(async () => result.current.handleReserve());

  expect(result.current.errorMessage).toMatch(
    /bookings close two hours before/i,
  );
  expect(create).not.toHaveBeenCalled();
});

it("keeps the submitted details and sends only one request for two immediate submissions", async () => {
  const { result, create } = await prepareBooking();

  act(() =>
    result.current.setRequests({
      dietaryAnswer: "no",
      dietaryRequirements: [],
      special: "Late arrival",
    }),
  );
  await act(async () => result.current.handleSearch());

  await act(async () => {
    await Promise.all([
      result.current.handleReserve(),
      result.current.handleReserve(),
    ]);
  });

  expect(create).toHaveBeenCalledTimes(1);
  expect(result.current.confirmedReservation).toMatchObject({
    id: 101,
    specialRequests: "Late arrival",
    emailSent: false,
  });
  expect(result.current.availability).toBeNull();
});

it("refreshes availability after a generic conflict", async () => {
  const { result, create } = await prepareBooking();

  await act(async () => result.current.handleSearch());
  create.mockRejectedValueOnce(new BookingApiError("Conflict", 409));

  const updated = { ...availability, totalAvailableSeats: 2 };
  vi.mocked(BookingAPI.getAvailability).mockResolvedValueOnce(updated);

  await act(async () => result.current.handleReserve());

  expect(result.current.errorMessage).toBe(
    "Availability has changed. Please check again.",
  );
  expect(result.current.availability).toEqual(updated);
});

it("keeps the selected date, service and party size locked while saving", async () => {
  const { result, create } = await prepareBooking();
  let resolveSave;

  create.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveSave = resolve;
    }),
  );
  await act(async () => result.current.handleSearch());

  let pending;
  act(() => {
    pending = result.current.handleReserve();
  });
  expect(result.current.isBooking).toBe(true);

  act(() => {
    result.current.changeBookingDate("2092-12-03");
    result.current.changeMealSlot("");
    result.current.changePartySize("4");
  });
  await act(async () => result.current.handleSearch());

  expect(result.current.bookingDate).toBe(slot.slotDate);
  expect(result.current.selectedMealSlotId).toBe(String(slot.id));
  expect(result.current.requestedPartySize).toBe(2);
  expect(BookingAPI.getAvailability).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolveSave({ booking: { id: 101 }, emailSent: true });
    await pending;
  });

  expect(result.current.isBooking).toBe(false);
  expect(result.current.confirmedReservation.id).toBe(101);
});

it("reports an unexpected save failure and unlocks booking controls", async () => {
  const { result, create } = await prepareBooking();
  create.mockRejectedValueOnce(new Error("Booking service unavailable."));

  await act(async () => result.current.handleSearch());
  await act(async () => result.current.handleReserve());

  expect(result.current.errorMessage).toBe("Booking service unavailable.");
  expect(result.current.isBooking).toBe(false);
  expect(result.current.confirmedReservation).toBeNull();
});

it("reports a missing meal service when an availability request returns 404", async () => {
  const { result, create } = await prepareBooking();
  vi.mocked(BookingAPI.getAvailability).mockRejectedValueOnce(
    new BookingApiError("Slot not found", 404),
  );

  await act(async () => result.current.handleSearch());

  expect(result.current.errorMessage).toBe(
    "This meal service is no longer available. Choose another service.",
  );
  expect(result.current.availability).toBeNull();
  expect(result.current.isSearching).toBe(false);
  expect(create).not.toHaveBeenCalled();
});

it("allows checking seats when the hiker's booking history cannot be loaded", async () => {
  const { result } = await prepareBooking();
  vi.mocked(getMyBookings).mockRejectedValueOnce(
    new Error("History unavailable"),
  );

  await act(async () => result.current.handleSearch());

  expect(result.current.availability).toEqual(availability);
  expect(result.current.alreadyBooked).toBe(false);
  expect(result.current.errorMessage).toBe("");
});

it("blocks submitting a second confirmed booking for the same meal service", async () => {
  const { result, create } = await prepareBooking();
  vi.mocked(getMyBookings).mockResolvedValueOnce([
    {
      id: 101,
      bookingDate: slot.slotDate,
      slotId: slot.id,
      status: "confirmed",
    },
  ]);

  await act(async () => result.current.handleSearch());
  expect(result.current.alreadyBooked).toBe(true);

  await act(async () => result.current.handleReserve());
  expect(create).not.toHaveBeenCalled();
});

it("blocks booking until the hiker completes the dietary requirements", async () => {
  const { result, create } = await prepareBooking();

  await act(async () => result.current.handleSearch());
  act(() =>
    result.current.setRequests({
      dietaryAnswer: "yes",
      dietaryRequirements: [{ description: "", hasAllergies: true }],
      special: "",
    }),
  );
  await act(async () => result.current.handleReserve());

  expect(create).not.toHaveBeenCalled();
  expect(result.current.isBooking).toBe(false);
  expect(result.current.confirmedReservation).toBeNull();
});

it("shows a meal-slot loading failure and clears the loading state", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockRejectedValueOnce(
    new Error("Service offline."),
  );

  const { result } = renderHook(() => useBookingLogic({ user: null }));

  await waitFor(() => {
    expect(result.current.isLoadingSlots).toBe(false);
    expect(result.current.errorMessage).toBe("Service offline.");
  });
  expect(result.current.activeMealSlots).toEqual([]);
});
