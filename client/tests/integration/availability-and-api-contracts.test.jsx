import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { API_URL } from "../../src/API/api-request.js";
import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import {
  cancelMyBooking,
  getMyBookings,
  MyBookingsApiError,
} from "../../src/API/my-bookings-api.js";
import SessionAPI from "../../src/API/session-api.js";
import BookingAvailability from "../../src/components/booking/BookingAvailability.jsx";
import { emptyBookingRequests } from "../../src/utils/booking-requirements.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("booking availability feedback", () => {
  function showAvailability(overrides = {}, isAuthenticated = true) {
    const handleReserve = vi.fn();

    render(
      <MemoryRouter>
        <BookingAvailability
          isAuthenticated={isAuthenticated}
          booking={{
            availability: {
              startTime: "12:00",
              endTime: "13:00",
              tables: [
                { availableSeats: 2 },
                { availableSeats: 0 },
                { availableSeats: 4 },
              ],
            },
            alreadyBooked: false,
            formattedBookingDate: "2 December 2092",
            selectedMealSlot: { name: "Lunch" },
            requestedPartySize: 6,
            canAccommodateParty: true,
            isBooking: false,
            isBookingWindowClosed: false,
            requests: emptyBookingRequests(),
            setRequests: vi.fn(),
            requestsInvalid: false,
            handleReserve,
            ...overrides,
          }}
        />
      </MemoryRouter>,
    );

    return handleReserve;
  }

  it("explains split seating and lets a visitor continue to sign in", () => {
    const reserve = showAvailability({}, false);

    expect(
      screen.getByRole("heading", { name: "Seats are available" }),
    ).toBeTruthy();
    expect(screen.getByText("4 + 2")).toBeTruthy();
    expect(screen.getByText(/your selection will be saved/i)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Sign in to continue" }),
    );
    expect(reserve).toHaveBeenCalledOnce();
  });

  it("directs a hiker with an existing reservation to My Bookings", () => {
    showAvailability({ alreadyBooked: true });

    expect(
      screen.getByRole("link", { name: "My Bookings" }).getAttribute("href"),
    ).toBe("/my-bookings");
    expect(
      screen.queryByRole("button", { name: "Confirm reservation" }),
    ).toBeNull();
  });

  it("distinguishes a closed slot from unavailable seats", () => {
    showAvailability({ isBookingWindowClosed: true }, false);

    expect(
      screen.getByRole("heading", { name: "Bookings are closed" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Bookings closed" }).disabled,
    ).toBe(true);
    expect(screen.queryByText(/your selection will be saved/i)).toBeNull();
  });

  it("explains that a single guest cannot fit even without a meal label", () => {
    showAvailability({
      selectedMealSlot: undefined,
      requestedPartySize: 1,
      canAccommodateParty: false,
    });

    expect(
      screen.getByRole("heading", { name: "No tables available" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/cannot accommodate 1 guest for selected service/i),
    ).toBeTruthy();
  });

  it.each([
    [{ requestsInvalid: true }, "Confirm reservation"],
    [{ isBooking: true }, "Confirming…"],
  ])(
    "blocks confirmation while requests are invalid or the request is pending",
    (flags, name) => {
      const reserve = showAvailability(flags);
      const button = screen.getByRole("button", { name });

      expect(button.disabled).toBe(true);
      fireEvent.click(button);
      expect(reserve).not.toHaveBeenCalled();
    },
  );
});

describe("client API contracts", () => {
  const credentials = {
    email: "anna@example.com",
    password: "example test password",
  };
  const booking = { bookingDate: "2092-12-02", slotId: 42, partySize: 2 };
  const registration = {
    type: "new",
    fullName: "Anna Rossi",
    email: credentials.email,
  };
  const staffBooking = {
    ...booking,
    hiker: { type: "existing", hikerId: 11 },
  };
  const passwordReset = {
    token: "test-token",
    newPassword: credentials.password,
    confirmPassword: credentials.password,
  };

  it.each([
    [
      "public bookings",
      () => BookingAPI.createBooking(booking),
      "/bookings",
      "POST",
      booking,
      { booking },
    ],
    [
      "edit booking",
      () => BookingAPI.updateBooking(12, booking),
      "/bookings/12",
      "PUT",
      booking,
      { booking },
    ],
    [
      "staff bookings",
      () => BookingAPI.createStaffBooking(staffBooking),
      "/staff/bookings",
      "POST",
      staffBooking,
      { booking },
    ],
    [
      "staff edit",
      () => BookingAPI.updateStaffBooking(12, { partySize: 3 }),
      "/staff/bookings/12",
      "PUT",
      { partySize: 3 },
      { booking },
    ],
    [
      "register hiker",
      () => BookingAPI.createHiker(registration),
      "/staff/hikers",
      "POST",
      registration,
      { hiker: { id: 11 } },
    ],
    [
      "sign up",
      () => SessionAPI.registerHiker(registration),
      "/hikers",
      "POST",
      registration,
      { id: 11 },
    ],
    [
      "hiker login",
      () => SessionAPI.login(credentials),
      "/sessions",
      "POST",
      credentials,
      { user: { id: 11 } },
      { id: 11 },
    ],
    [
      "staff login",
      () => SessionAPI.login(credentials, "staff"),
      "/staff/sessions",
      "POST",
      credentials,
      { user: { id: 11 } },
      { id: 11 },
    ],
    [
      "password reset email",
      () => SessionAPI.requestPasswordReset(credentials.email),
      "/password-reset-requests",
      "POST",
      { email: credentials.email },
      { message: "Check your inbox" },
      "Check your inbox",
    ],
    [
      "password reset",
      () => SessionAPI.resetPassword(passwordReset),
      "/password-resets",
      "POST",
      passwordReset,
      { message: "Password updated" },
      "Password updated",
    ],
  ])(
    "serializes the %s request with the session cookie",
    async (_label, call, path, method, body, payload, expected = payload) => {
      const fetchMock = vi.fn().mockResolvedValue(Response.json(payload));
      vi.stubGlobal("fetch", fetchMock);

      expect(await call()).toEqual(expected);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_URL}${path}`, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
  );

  it("cancels a staff reservation with a DELETE and the session cookie", async () => {
    const payload = {
      booking: { id: 12, status: "cancelled" },
      emailSent: false,
      emailRecipient: null,
      emailOutcome: "skipped",
    };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);

    const cancellation = { requestedBy: "hiker" };
    expect(await BookingAPI.cancelStaffBooking(12, cancellation)).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_URL}/staff/bookings/12`, {
      method: "DELETE",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cancellation),
    });
  });

  it("sends a staff reservation email retry as an authenticated POST", async () => {
    const result = {
      emailSent: true,
      emailRecipient: "hiker@example.com",
      emailOutcome: "accepted",
    };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetchMock);

    expect(await BookingAPI.resendReservationUpdateEmail(12)).toEqual(result);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `${API_URL}/staff/bookings/12/update-email`,
      {
        method: "POST",
        credentials: "include",
        headers: {},
      },
    );
  });

  it("encodes hiker search and only sends reservation filters when supplied", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ hikers: [{ id: 11 }] }))
      .mockResolvedValueOnce(Response.json({ bookings: [] }))
      .mockResolvedValueOnce(Response.json({ bookings: [{ id: 12 }] }))
      .mockResolvedValueOnce(Response.json({ booking: { id: 12 } }));

    vi.stubGlobal("fetch", fetchMock);

    expect(await BookingAPI.searchHikers("Anna +39")).toEqual([{ id: 11 }]);
    expect(await BookingAPI.listStaffReservations()).toEqual([]);
    expect(
      await BookingAPI.listStaffReservations({
        bookingDate: booking.bookingDate,
        slotId: 42,
      }),
    ).toEqual([{ id: 12 }]);
    expect(await BookingAPI.getStaffReservation(12)).toEqual({ id: 12 });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${API_URL}/staff/hikers?search=Anna+%2B39`,
      `${API_URL}/staff/bookings`,
      `${API_URL}/staff/bookings?bookingDate=2092-12-02&slotId=42`,
      `${API_URL}/staff/bookings/12`,
    ]);
  });

  it("uses the failure fallback for non-JSON responses and handles 204", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Gateway error", { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(BookingAPI.getMealSlots()).rejects.toMatchObject({
      name: "BookingApiError",
      status: 502,
      message: "The booking request could not be completed.",
    });
    await expect(
      BookingAPI.resendInitialPasswordEmail(11),
    ).resolves.toBeUndefined();
    await expect(SessionAPI.logout()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith(`${API_URL}/sessions/current`, {
      method: "DELETE",
      credentials: "include",
      headers: {},
    });
  });

  it("preserves API error status, code and field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              message: "No seats left.",
              code: "NO_AVAILABILITY",
              field: "partySize",
            },
          },
          { status: 409 },
        ),
      ),
    );

    const request = BookingAPI.createBooking(booking);
    await expect(request).rejects.toBeInstanceOf(BookingApiError);
    await expect(request).rejects.toMatchObject({
      status: 409,
      code: "NO_AVAILABILITY",
      field: "partySize",
    });
  });

  it("passes the abort signal and normalizes the cancellation email flag", async () => {
    const record = { id: 12, status: "cancelled" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ bookings: [record] }))
      .mockResolvedValueOnce(
        Response.json({ booking: record, emailSent: true }),
      )
      .mockResolvedValueOnce(Response.json({ booking: record }));

    vi.stubGlobal("fetch", fetchMock);
    const { signal } = new AbortController();

    expect(await getMyBookings(signal)).toEqual([record]);
    expect(await cancelMyBooking(12)).toEqual({
      booking: record,
      emailSent: true,
    });
    expect(await cancelMyBooking(12)).toEqual({
      booking: record,
      emailSent: false,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${API_URL}/bookings`, {
      credentials: "include",
      signal,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${API_URL}/bookings/12`, {
      credentials: "include",
      method: "DELETE",
    });
  });

  it.each([
    [401, /session has expired/i],
    [404, /not found or has already been cancelled/i],
    [409, /meal service has already ended/i],
    [500, /could not cancel your booking/i],
  ])(
    "explains failed cancellations with status %s",
    async (status, message) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response("Error", { status })),
      );

      const request = cancelMyBooking(12);
      await expect(request).rejects.toBeInstanceOf(MyBookingsApiError);
      await expect(request).rejects.toMatchObject({
        status,
        message: expect.stringMatching(message),
      });
    },
  );

  it("loads the demo menu photos from the configured API host", async () => {
    const images = [
      { id: "demo-polenta", name: "Polenta", src: "/demo-menu-images/polenta.jpg" },
    ];
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ images }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/");
    vi.resetModules();
    const { signal } = new AbortController();

    try {
      // Reload the module so API_URL reads the stubbed base URL.
      const { getDemoMenuImages } = await import("../../src/API/menu-api.js");

      await expect(getDemoMenuImages(signal)).resolves.toEqual(images);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        "https://api.example.test/api/demo/menu-images",
        { signal },
      );
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
