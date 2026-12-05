import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import { getMyBookings } from "../../src/API/my-bookings-api.js";
import SessionAPI, { SessionApiError } from "../../src/API/session-api.js";
import { useAuthLogic } from "../../src/hooks/useAuthLogic.js";
import useBookingLogic from "../../src/hooks/useBookingLogic.js";
import ResetPasswordPage from "../../src/pages/ResetPasswordPage.jsx";

vi.mock("../../src/API/my-bookings-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getMyBookings: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const user = { id: 11, role: "hiker", email: "anna@example.com" };
const credentials = { email: user.email, password: "example test password" };

describe("session lifecycle", () => {
  it("restores a session, updates the password and signs out", async () => {
    vi.spyOn(SessionAPI, "getUserInfo").mockResolvedValue(user);
    vi.spyOn(SessionAPI, "changePassword").mockResolvedValue(user);
    vi.spyOn(SessionAPI, "logout").mockResolvedValue(undefined);
    const { result } = renderHook(useAuthLogic);

    await waitFor(() => expect(result.current.user).toEqual(user));

    const passwords = {
      currentPassword: credentials.password,
      newPassword: "another test password",
      confirmPassword: "another test password",
    };
    await act(async () => {
      expect(await result.current.handleChangePassword(passwords)).toBe(true);
    });
    expect(SessionAPI.changePassword).toHaveBeenCalledExactlyOnceWith(
      passwords,
    );
    expect(result.current.feedbackMessage).toBe(
      "Your password has been updated.",
    );

    act(() => result.current.clearFeedbackMessage());
    expect(result.current.feedbackMessage).toBe("");

    await act(async () => result.current.handleLogout());
    expect(result.current.user).toBeNull();
    expect(result.current.feedbackMessage).toBe(
      "You have signed out successfully.",
    );
  });

  it("handles an anonymous session, invalid credentials and session expiration", async () => {
    vi.spyOn(SessionAPI, "getUserInfo").mockRejectedValue(
      new SessionApiError("Unauthorized", 401),
    );
    const login = vi
      .spyOn(SessionAPI, "login")
      .mockRejectedValueOnce(new SessionApiError("Unauthorized", 401))
      .mockResolvedValueOnce(user);
    const { result } = renderHook(useAuthLogic);

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.errorMessage).toBe("");

    await act(async () => {
      expect(await result.current.handleLogin(credentials)).toBe(false);
    });
    expect(result.current.errorMessage).toMatch(
      /email or password is incorrect/i,
    );

    await act(async () => {
      expect(await result.current.handleLogin(credentials)).toBe(true);
    });
    expect(login).toHaveBeenLastCalledWith(credentials, "hiker");
    expect(result.current.user).toEqual(user);

    act(() => result.current.handleSessionExpired());
    expect(result.current.user).toBeNull();
    expect(result.current.errorMessage).toMatch(/session has expired/i);
  });

  it("reports session restoration and password-change errors", async () => {
    vi.spyOn(SessionAPI, "getUserInfo").mockRejectedValue(new Error("Offline"));
    vi.spyOn(SessionAPI, "changePassword").mockRejectedValue(
      new Error("Wrong current password."),
    );
    const { result } = renderHook(useAuthLogic);

    await waitFor(() =>
      expect(result.current.errorMessage).toMatch(/could not restore/i),
    );

    await act(async () => {
      expect(
        await result.current.handleChangePassword({
          currentPassword: "incorrect password",
          newPassword: "another test password",
          confirmPassword: "another test password",
        }),
      ).toBe(false);
    });
    expect(result.current.errorMessage).toBe("Wrong current password.");
    expect(result.current.isChangingPassword).toBe(false);
  });
});

function renderReset(search = "?token=demo-token") {
  render(
    <MemoryRouter initialEntries={[`/reset-password${search}`]}>
      <ResetPasswordPage />
    </MemoryRouter>,
  );
}

function enterPassword(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function savePassword() {
  fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
}

describe("password reset", () => {
  it("offers a new link when the token is missing", () => {
    const check = vi.spyOn(SessionAPI, "checkPasswordResetLink");
    renderReset("");

    expect(screen.getByRole("alert").textContent).toMatch(
      /link is incomplete/i,
    );
    expect(
      screen
        .getByRole("link", { name: "Request a new link" })
        .getAttribute("href"),
    ).toBe("/?forgotPassword=1");
    expect(check).not.toHaveBeenCalled();
  });

  it("rejects an expired link before showing the password form", async () => {
    vi.spyOn(SessionAPI, "checkPasswordResetLink").mockRejectedValue(
      new SessionApiError("Expired", 400, "INVALID_RESET_TOKEN"),
    );
    renderReset();

    expect(
      await screen.findByRole("heading", { name: "Link no longer valid" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("validates the confirmation, handles a failed save and retries successfully", async () => {
    vi.spyOn(SessionAPI, "checkPasswordResetLink").mockResolvedValue(undefined);
    const reset = vi
      .spyOn(SessionAPI, "resetPassword")
      .mockRejectedValueOnce(new Error("Please try again."))
      .mockResolvedValueOnce(undefined);
    renderReset();

    await screen.findByLabelText("New password");
    enterPassword("New password", "another test password");
    enterPassword("Confirm new password", "different test password");
    savePassword();
    expect(screen.getByText(/confirmation do not match/i)).toBeTruthy();
    expect(reset).not.toHaveBeenCalled();

    enterPassword("Confirm new password", "another test password");
    savePassword();
    expect(await screen.findByText("Please try again.")).toBeTruthy();

    savePassword();
    expect(
      await screen.findByRole("heading", { name: "Password updated" }),
    ).toBeTruthy();
    expect(reset).toHaveBeenLastCalledWith({
      token: "demo-token",
      newPassword: "another test password",
      confirmPassword: "another test password",
    });
  });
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

const seats = {
  slotName: "Lunch",
  startTime: slot.startTime,
  endTime: slot.endTime,
  bookingClosesAt: slot.bookingClosesAt,
  totalAvailableSeats: 4,
  tables: [{ availableSeats: 4 }],
};

async function openBooking(options = {}) {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
  vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue(seats);
  vi.mocked(getMyBookings).mockResolvedValue([]);

  const { result } = renderHook(() => useBookingLogic({ user, ...options }));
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

  return result;
}

describe("public booking flow", () => {
  it("searches for seats, saves the booking and clears the old availability", async () => {
    const create = vi.spyOn(BookingAPI, "createBooking").mockResolvedValue({
      booking: { id: 101 },
      emailSent: true,
    });
    const result = await openBooking();

    await act(async () => result.current.handleSearch());
    expect(result.current.canAccommodateParty).toBe(true);

    await act(async () => result.current.handleReserve());
    expect(create).toHaveBeenCalledExactlyOnceWith({
      bookingDate: slot.slotDate,
      slotId: 42,
      partySize: 2,
      dietaryRequirements: "",
      specialRequests: "",
    });
    expect(result.current.confirmedReservation).toMatchObject({
      id: 101,
      partySize: 2,
      emailSent: true,
    });
    expect(result.current.availability).toBeNull();

    act(() => result.current.closeReservationConfirmation());
    expect(result.current.confirmedReservation).toBeNull();
  });

  it("does not submit a second booking for an already reserved meal", async () => {
    const create = vi.spyOn(BookingAPI, "createBooking");
    const result = await openBooking();
    vi.mocked(getMyBookings).mockResolvedValue([
      {
        id: 101,
        status: "confirmed",
        bookingDate: slot.slotDate,
        slotId: 42,
      },
    ]);

    await act(async () => result.current.handleSearch());
    expect(result.current.alreadyBooked).toBe(true);

    await act(async () => result.current.handleReserve());
    expect(create).not.toHaveBeenCalled();
  });

  it("refreshes available seats after a capacity conflict", async () => {
    const create = vi
      .spyOn(BookingAPI, "createBooking")
      .mockRejectedValue(
        new BookingApiError("Seats have changed", 409, "NO_AVAILABILITY"),
      );
    const result = await openBooking();
    await act(async () => result.current.handleSearch());

    vi.mocked(BookingAPI.getAvailability).mockResolvedValueOnce({
      ...seats,
      totalAvailableSeats: 1,
      tables: [{ availableSeats: 1 }],
    });

    await act(async () => result.current.handleReserve());

    expect(create).toHaveBeenCalledTimes(1);
    expect(BookingAPI.getAvailability).toHaveBeenCalledTimes(2);
    expect(result.current.errorMessage).toMatch(/no longer enough seats/i);
    expect(result.current.canAccommodateParty).toBe(false);
  });

  it("allows public availability checks and requests sign-in before reserving", async () => {
    const onRequireLogin = vi.fn();
    const create = vi.spyOn(BookingAPI, "createBooking");
    const result = await openBooking({ user: null, onRequireLogin });

    await act(async () => result.current.handleSearch());
    expect(result.current.canAccommodateParty).toBe(true);

    await act(async () => result.current.handleReserve());
    expect(onRequireLogin).toHaveBeenCalledTimes(1);
    expect(getMyBookings).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("password reset submission guards", () => {
  it("replaces the form with a new-link prompt if the token expires while saving", async () => {
    vi.spyOn(SessionAPI, "checkPasswordResetLink").mockResolvedValue(undefined);
    const reset = vi
      .spyOn(SessionAPI, "resetPassword")
      .mockRejectedValueOnce(
        new SessionApiError("Expired", 400, "INVALID_RESET_TOKEN"),
      );
    renderReset();

    await screen.findByLabelText("New password");
    enterPassword("New password", "another test password");
    enterPassword("Confirm new password", "another test password");
    savePassword();

    expect(
      await screen.findByRole("heading", { name: "Link no longer valid" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Request a new link" })
        .getAttribute("href"),
    ).toBe("/?forgotPassword=1");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("keeps the form usable after a failed link check and guards against a second submit", async () => {
    vi.spyOn(SessionAPI, "checkPasswordResetLink").mockRejectedValueOnce(
      new Error("Offline"),
    );
    let finish;
    const reset = vi.spyOn(SessionAPI, "resetPassword").mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderReset();

    await screen.findByLabelText("New password");
    enterPassword("New password", "another test password");
    enterPassword("Confirm new password", "another test password");
    savePassword();

    const pending = screen.getByRole("button", { name: "Saving…" });
    expect(pending.disabled).toBe(true);
    fireEvent.submit(pending.form);
    expect(reset).toHaveBeenCalledTimes(1);

    await act(async () => finish("Password updated"));

    expect(
      screen.getByRole("heading", { name: "Password updated" }),
    ).toBeTruthy();
  });
});

it("keeps the session visible when sign-out fails and reports the error", async () => {
  const hiker = { id: 11, role: "hiker" };
  vi.spyOn(SessionAPI, "getUserInfo").mockResolvedValue(hiker);
  vi.spyOn(SessionAPI, "logout").mockRejectedValueOnce(
    new Error("Sign-out unavailable."),
  );
  const { result } = renderHook(() => useAuthLogic());

  await waitFor(() => expect(result.current.user).toEqual(hiker));
  await act(async () => result.current.handleLogout());

  expect(result.current.user).toEqual(hiker);
  expect(result.current.errorMessage).toBe("Sign-out unavailable.");
});
