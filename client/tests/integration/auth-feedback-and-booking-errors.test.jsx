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
import SessionAPI from "../../src/API/session-api.js";
import ChangePasswordForm from "../../src/components/auth/ChangePasswordForm.jsx";
import ForgotPasswordForm from "../../src/components/auth/ForgotPasswordForm.jsx";
import LoginForm from "../../src/components/auth/LoginForm.jsx";
import useBookingLogic from "../../src/hooks/useBookingLogic.js";

vi.mock("../../src/API/my-bookings-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getMyBookings: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const email = "anna@example.com";
const password = "temporary test password";
const newPassword = "another test password";

function enter(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("authentication form feedback", () => {
  it("uses the prefilled email, toggles password visibility and clears it after signing in", async () => {
    const onLogin = vi.fn().mockResolvedValue(true);
    const onForgotPassword = vi.fn();
    const onSignUp = vi.fn();

    render(
      <MemoryRouter>
        <LoginForm
          isSubmitting={false}
          errorMessage=""
          initialEmail={email}
          registrationMessage="Account created."
          onLogin={onLogin}
          onForgotPassword={onForgotPassword}
          onSignUp={onSignUp}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Account created.")).toBeTruthy();
    expect(screen.getByLabelText("Email address").value).toBe(email);
    click("Forgot your password?");
    click("Create an account");
    expect(onForgotPassword).toHaveBeenCalledOnce();
    expect(onSignUp).toHaveBeenCalledOnce();

    enter("Password", password);
    click("Show password");
    expect(screen.getByLabelText("Password").type).toBe("text");

    click("Sign in");
    await waitFor(() => {
      expect(screen.getByLabelText("Password").value).toBe("");
    });
    expect(screen.getByLabelText("Password").type).toBe("password");
    expect(onLogin).toHaveBeenCalledExactlyOnceWith({ email, password });
  });

  it("shows staff sign-in errors and disables submission while pending", () => {
    const onLogin = vi.fn();
    render(
      <LoginForm
        area="staff"
        isSubmitting
        errorMessage="Sign-in unavailable."
        registrationMessage="Account created."
        onLogin={onLogin}
      />,
    );

    expect(screen.getByRole("heading", { name: "Staff sign in" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Sign-in unavailable.",
    );
    expect(screen.queryByText("Account created.")).toBeNull();
    expect(screen.queryByRole("link", { name: "Log in here" })).toBeNull();

    const submit = screen.getByRole("button", { name: "Signing in…" });
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form);
    expect(onLogin).not.toHaveBeenCalled();
  });

  it("validates the temporary password change and clears the fields after success", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onSignOut = vi.fn();
    render(
      <ChangePasswordForm
        isSubmitting={false}
        errorMessage=""
        onSubmit={onSubmit}
        onSignOut={onSignOut}
      />,
    );

    enter("Initial password", password);
    enter("New password", newPassword);
    enter("Confirm new password", "different test password");
    click("Update password");

    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByLabelText("Confirm new password"),
    );
    expect(onSubmit).not.toHaveBeenCalled();

    enter("Confirm new password", newPassword);
    click("Update password");
    await waitFor(() => {
      expect(screen.getByLabelText("Initial password").value).toBe("");
    });
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      currentPassword: password,
      newPassword,
      confirmPassword: newPassword,
    });

    click("Sign out");
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("shows a password reset email error and allows retrying", async () => {
    const request = vi
      .spyOn(SessionAPI, "requestPasswordReset")
      .mockRejectedValueOnce(new Error("Email service unavailable."))
      .mockResolvedValueOnce("Check your inbox for a reset link.");
    const onBack = vi.fn();
    render(<ForgotPasswordForm onBack={onBack} />);

    enter("Email address", email);
    click("Send reset link");
    expect(await screen.findByText("Email service unavailable.")).toBeTruthy();

    click("Send reset link");
    expect(
      await screen.findByText("Check your inbox for a reset link."),
    ).toBeTruthy();
    expect(request).toHaveBeenNthCalledWith(1, email);
    expect(request).toHaveBeenNthCalledWith(2, email);
    expect(screen.queryByLabelText("Email address")).toBeNull();

    click(/back to sign in/i);
    expect(onBack).toHaveBeenCalledOnce();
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
  vi.mocked(getMyBookings).mockResolvedValue([]);

  const onRequireLogin = vi.fn();
  const { result } = renderHook(() =>
    useBookingLogic({
      user: { id: 11, role: "hiker" },
      onRequireLogin,
    }),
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

  return { result, onRequireLogin };
}

describe("public booking rejection paths", () => {
  it("discards a pending availability result after the guest count changes", async () => {
    const { result } = await prepareBooking();
    let resolveSearch;
    vi.mocked(BookingAPI.getAvailability).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
    );

    let pending;
    act(() => {
      pending = result.current.handleSearch();
    });
    expect(result.current.isSearching).toBe(true);

    act(() => result.current.changePartySize("3"));
    await act(async () => {
      resolveSearch(availability);
      await pending;
    });

    expect(result.current.requestedPartySize).toBe(3);
    expect(result.current.availability).toBeNull();
    expect(result.current.isSearching).toBe(false);
  });

  it.each([
    [404, "SLOT_NOT_FOUND", /meal service is no longer available/i, ""],
    [409, "BOOKING_TOO_LATE", /bookings close two hours before/i, "42"],
    [409, "DUPLICATE_BOOKING", /already have a confirmed booking/i, "42"],
  ])(
    "handles reservation error %s %s",
    async (status, code, message, selected) => {
      const { result } = await prepareBooking();
      vi.spyOn(BookingAPI, "createBooking").mockRejectedValue(
        new BookingApiError("Reservation rejected.", status, code),
      );

      await act(async () => result.current.handleSearch());
      await act(async () => result.current.handleReserve());

      expect(result.current.errorMessage).toMatch(message);
      expect(result.current.selectedMealSlotId).toBe(selected);
      expect(result.current.availability).toBeNull();
      expect(result.current.isBooking).toBe(false);
      expect(BookingAPI.getAvailability).toHaveBeenCalledTimes(1);
    },
  );

  it("asks the hiker to sign in again when the reservation request returns 401", async () => {
    const { result, onRequireLogin } = await prepareBooking();
    vi.spyOn(BookingAPI, "createBooking").mockRejectedValue(
      new BookingApiError("Session expired.", 401),
    );

    await act(async () => result.current.handleSearch());
    await act(async () => result.current.handleReserve());

    expect(onRequireLogin).toHaveBeenCalledTimes(1);
    expect(result.current.confirmedReservation).toBeNull();
    expect(result.current.isBooking).toBe(false);
  });

  it("clears stale availability if a conflict is followed by a failed refresh", async () => {
    const { result } = await prepareBooking();
    vi.spyOn(BookingAPI, "createBooking").mockRejectedValue(
      new BookingApiError("Seats have changed.", 409, "NO_AVAILABILITY"),
    );

    await act(async () => result.current.handleSearch());
    expect(result.current.canAccommodateParty).toBe(true);
    vi.mocked(BookingAPI.getAvailability).mockRejectedValueOnce(
      new Error("Offline"),
    );

    await act(async () => result.current.handleReserve());

    expect(BookingAPI.getAvailability).toHaveBeenCalledTimes(2);
    expect(result.current.errorMessage).toMatch(/no longer enough seats/i);
    expect(result.current.availability).toBeNull();
    expect(result.current.canAccommodateParty).toBe(false);
    expect(result.current.isBooking).toBe(false);
  });
});

it("shows mismatched passwords when leaving the confirmation field", () => {
  const onSubmit = vi.fn();
  render(
    <ChangePasswordForm
      isSubmitting={false}
      errorMessage=""
      onSubmit={onSubmit}
      onSignOut={vi.fn()}
    />,
  );

  enter("New password", "mountain hut test password");
  enter("Confirm new password", "another test password");
  expect(screen.queryByText("The passwords do not match.")).toBeNull();

  fireEvent.blur(screen.getByLabelText("Confirm new password"));

  expect(screen.getByText("The passwords do not match.")).toBeTruthy();
  expect(onSubmit).not.toHaveBeenCalled();
});
