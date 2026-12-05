import { afterEach, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";

afterEach(() => vi.unstubAllGlobals());

it("returns public meal slots and availability and sends the selected date and slot", async () => {
  const mealSlots = [{ id: 42, name: "Lunch" }];
  const availability = { totalAvailableSeats: 4 };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ mealSlots }))
    .mockResolvedValueOnce(Response.json({ availability }));
  vi.stubGlobal("fetch", fetchMock);

  expect(await BookingAPI.getMealSlots()).toEqual(mealSlots);
  expect(await BookingAPI.getAvailability("2092-12-02", 42)).toEqual(
    availability,
  );
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    expect.stringMatching(/\/meal-slots$/),
    expect.objectContaining({ credentials: "include" }),
  );
  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    expect.stringMatching(
      /\/bookings\/availability\?bookingDate=2092-12-02&slotId=42$/,
    ),
    expect.objectContaining({ credentials: "include" }),
  );
});

it("posts the booking payload and returns the email delivery result", async () => {
  const input = { bookingDate: "2092-12-02", slotId: 42, partySize: 2 };
  const response = { booking: { id: 101 }, emailSent: false };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(response));
  vi.stubGlobal("fetch", fetchMock);

  expect(await BookingAPI.createBooking(input)).toEqual(response);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/bookings$/),
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify(input),
      headers: { "Content-Type": "application/json" },
      credentials: "include",
    }),
  );
});

it("reports a typed error when availability fails with a non-JSON response", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("Bad gateway", { status: 502 })),
  );

  const request = BookingAPI.getAvailability("2092-12-02", 42);
  await expect(request).rejects.toBeInstanceOf(BookingApiError);
  await expect(request).rejects.toMatchObject({
    status: 502,
    message: "The booking request could not be completed.",
  });
});
