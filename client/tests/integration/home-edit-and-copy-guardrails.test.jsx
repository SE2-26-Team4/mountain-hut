import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import CapacityAPI from "../../src/API/capacity-api.js";
import EditBookingModal from "../../src/components/booking/EditBookingModal.jsx";
import CopyWeekModal from "../../src/components/capacity/CopyWeekModal.jsx";
import { AuthContext } from "../../src/contexts/auth-context.js";
import HomePage from "../../src/pages/HomePage.jsx";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media) => ({
      media,
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function change(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function renderHome(overrides = {}) {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  const auth = {
    user: null,
    isLoading: false,
    isSubmitting: false,
    errorMessage: "",
    feedbackMessage: "",
    handleLogin: vi.fn().mockResolvedValue(true),
    handleLogout: vi.fn(),
    handleSessionExpired: vi.fn(),
    ...overrides,
  };

  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <HomePage />
      </AuthContext.Provider>
    </MemoryRouter>,
  );

  return auth;
}

describe("home page account flows", () => {
  it("shows loading while the session is being restored", () => {
    renderHome({ isLoading: true });

    expect(screen.getByRole("status").textContent).toContain(
      "Loading Mountain Hut",
    );
    expect(
      screen.queryByRole("heading", { name: "Reserve your table" }),
    ).toBeNull();
  });

  it.each(["employee", "warden"])(
    "directs a signed-in %s to dining capacity",
    (role) => {
      renderHome({ user: { role, full_name: "Anna Rossi" } });

      expect(
        screen
          .getByRole("link", { name: "Manage dining capacity" })
          .getAttribute("href"),
      ).toBe("/staff/capacity");
      expect(BookingAPI.getMealSlots).not.toHaveBeenCalled();
    },
  );

  it("opens sign up, returns to sign in and closes the dialog on success", async () => {
    const { handleLogin } = renderHome();
    click("Sign up");
    const dialog = within(screen.getByRole("dialog"));

    fireEvent.click(dialog.getByRole("button", { name: "Sign in" }));
    fireEvent.change(dialog.getByLabelText("Email address"), {
      target: { value: "anna@example.com" },
    });
    fireEvent.change(dialog.getByLabelText("Password"), {
      target: { value: "example test password" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(handleLogin).toHaveBeenCalledExactlyOnceWith({
      email: "anna@example.com",
      password: "example test password",
    });
  });
});

const booking = {
  id: 21,
  bookingDate: "2092-12-02",
  slotId: 42,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  dietaryRequirements: "",
  specialRequests: "",
};

const dinner = {
  id: 43,
  slotDate: "2092-12-03",
  name: "Dinner",
  startTime: "19:00",
  endTime: "20:00",
};

describe("hiker booking edits", () => {
  it("clears the old slot when the date changes and saves the selected alternative", async () => {
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([dinner]);
    const update = vi.spyOn(BookingAPI, "updateBooking").mockResolvedValue({
      booking: {
        id: 21,
        bookingDate: dinner.slotDate,
        slotId: 43,
        partySize: 3,
      },
      emailSent: true,
    });
    const onSaved = vi.fn();

    render(
      <EditBookingModal
        booking={booking}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Date").disabled).toBe(false),
    );

    change("Date", "2092-12-04");
    expect(
      screen.getByText(/no meal slots are available on this date/i),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save changes" }).disabled).toBe(
      true,
    );

    change("Date", dinner.slotDate);
    expect(
      screen.getByText(/select a meal slot to save your changes/i),
    ).toBeTruthy();

    change("Meal slot", "43");
    change("Party size", "3");
    click("Save changes");

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({
          mealName: "Dinner",
          startTime: "19:00",
          endTime: "20:00",
        }),
      );
    });
    expect(update).toHaveBeenCalledExactlyOnceWith(21, {
      bookingDate: dinner.slotDate,
      slotId: 43,
      partySize: 3,
      dietaryRequirements: "",
      specialRequests: "",
    });
  });

  it("keeps the original meal when alternative slots cannot be loaded", async () => {
    vi.spyOn(BookingAPI, "getMealSlots").mockRejectedValue(
      new Error("Offline"),
    );
    vi.spyOn(BookingAPI, "updateBooking").mockResolvedValue({
      booking: {
        id: 21,
        bookingDate: booking.bookingDate,
        slotId: 42,
        partySize: 2,
      },
      emailSent: false,
    });
    const onSaved = vi.fn();

    render(
      <EditBookingModal
        booking={booking}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    expect(
      await screen.findByText("Could not load alternative meal slots."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Date").disabled).toBe(true);
    expect(screen.getByLabelText("Meal slot").value).toBe("42");

    click("Save changes");
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({
          mealName: "Lunch",
          startTime: "12:00",
          emailSent: false,
        }),
      );
    });
  });
});

describe("copy week guardrails", () => {
  function renderCopy(onCopy, onCopyWeeks) {
    render(
      <CopyWeekModal
        date="2092-12-01"
        hasSlotsInWeek={(date) => date === "2092-12-01"}
        saving={false}
        error=""
        onClearError={vi.fn()}
        onHide={vi.fn()}
        onCopy={onCopy}
        onCopyWeeks={onCopyWeeks}
      />,
    );

    change("Source week starts", "2092-12-01");
    change("First destination week", "2092-12-08");
  }

  it("refreshes the preview when a copy detects changed availability", async () => {
    const preview = vi
      .spyOn(CapacityAPI, "getScheduleCopyPreview")
      .mockResolvedValue({
        bookings: [],
        scheduledDates: [],
      });
    const onCopy = vi.fn().mockResolvedValue("refresh-preview");
    renderCopy(onCopy);

    await screen.findByText("1 week selected");
    click("Copy week");

    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
    expect(onCopy).toHaveBeenCalledExactlyOnceWith("2092-12-01", "2092-12-08");
  });

  it("blocks an overlapping destination and an empty source week", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [],
      scheduledDates: [],
    });
    const onCopy = vi.fn();
    renderCopy(onCopy);

    change("First destination week", "2092-12-05");
    expect(
      await screen.findByText(
        "Choose destination weeks outside the source week.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy week" }).disabled).toBe(
      true,
    );

    change("Source week starts", "2092-11-24");
    expect(
      screen.getByText("Choose a source week with meal slots."),
    ).toBeTruthy();
    expect(onCopy).not.toHaveBeenCalled();
  });

  it("previews a series ending on a date and allows inspection in year view", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [],
      scheduledDates: [],
    });
    const onCopyWeeks = vi.fn().mockResolvedValue(undefined);
    renderCopy(vi.fn(), onCopyWeeks);

    fireEvent.click(screen.getByLabelText("Repeat every week"));
    change("End date", "2092-12-22");
    expect(await screen.findByText("3 weeks selected")).toBeTruthy();

    click("Year");
    click("Next 12 months");
    click("Previous 12 months");
    click("Open December 2092");
    expect(
      screen
        .getByRole("button", { name: "Month" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    click("Copy 3 weeks");
    expect(onCopyWeeks).toHaveBeenCalledExactlyOnceWith(
      "2092-12-01",
      ["2092-12-08", "2092-12-15", "2092-12-22"],
      [],
      [],
    );
  });
});

it("shows the current meal only once when it is also in the available slot list", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([
    {
      ...dinner,
      id: booking.slotId,
      slotDate: booking.bookingDate,
      name: booking.slotName,
      startTime: booking.slotStartTime,
      endTime: booking.slotEndTime,
    },
  ]);

  render(
    <EditBookingModal booking={booking} onClose={vi.fn()} onSaved={vi.fn()} />,
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Date").disabled).toBe(false),
  );

  const select = screen.getByLabelText("Meal slot");
  const current = [...select.options].filter(
    (option) => option.value === String(booking.slotId),
  );

  expect(current).toHaveLength(1);
  expect(select.value).toBe(String(booking.slotId));
});
