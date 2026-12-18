import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import SessionAPI, { SessionApiError } from "../../src/API/session-api.js";
import SignUpForm from "../../src/components/auth/SignUpForm.jsx";
import NewHikerModal from "../../src/components/staff-booking/NewHikerModal.jsx";
import StaffBookingForm from "../../src/components/staff-booking/StaffBookingForm.jsx";

vi.mock("react-bootstrap", async (importOriginal) => {
  const bootstrap = await importOriginal();
  const ModalWithoutAnimation = (props) => <bootstrap.Modal {...props} animation={false} />;
  return { ...bootstrap, Modal: Object.assign(ModalWithoutAnimation, bootstrap.Modal) };
});

vi.mock("../../src/API/booking-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  default: {
    getMealSlots: vi.fn(),
    getAvailability: vi.fn(),
    searchHikers: vi.fn(),
    createStaffBooking: vi.fn(),
    resendInitialPasswordEmail: vi.fn(),
  },
}));

vi.mock("../../src/API/session-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  default: { registerHiker: vi.fn() },
}));

const hiker = {
  id: 11,
  fullName: "Anna Rossi",
  email: "anna@example.com",
  phone: "+393331234567",
  isTemporary: false,
};

const slot = {
  id: 21,
  slotDate: "2099-12-05",
  name: "Lunch",
  startTime: "12:00",
  endTime: "13:00",
};

const password = "mountain hut test password";

function enter(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function fillHiker(emailLabel) {
  enter("First name", "Anna");
  enter("Last name", "Rossi");
  enter(emailLabel, hiker.email);
  enter("Mobile number", hiker.phone);
}

async function chooseMeal() {
  enter("Date", slot.slotDate);
  await screen.findByRole("option", { name: /Lunch/ });
  enter("Meal slot", String(slot.id));
  await screen.findByText("6 seats available.");
}

beforeEach(() => {
  BookingAPI.getMealSlots.mockResolvedValue([slot]);
  BookingAPI.getAvailability.mockResolvedValue({
    totalAvailableSeats: 6,
    tables: [{ availableSeats: 4 }, { availableSeats: 2 }],
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("staff booking", () => {
  it("searches for an existing hiker and confirms a reservation", async () => {
    BookingAPI.searchHikers.mockResolvedValue([hiker]);
    BookingAPI.createStaffBooking.mockResolvedValue({
      booking: { id: 101, bookingDate: slot.slotDate, partySize: 1 },
      emailSent: true,
      emailRecipient: hiker.email,
    });

    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Anna" },
    });
    click("Search");
    fireEvent.click(await screen.findByRole("button", { name: /Anna Rossi/ }));
    await chooseMeal();

    const confirmButton = screen.getByRole("button", {
      name: "Confirm booking",
    });
    fireEvent.submit(confirmButton.form);

    expect(
      screen.getByText(/answer the dietary requirements question/i),
    ).toBeTruthy();
    expect(BookingAPI.createStaffBooking).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    click("Confirm booking");

    expect(
      await screen.findByRole("dialog", { name: "Reservation created" }),
    ).toBeTruthy();
    expect(BookingAPI.createStaffBooking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        hiker: { type: "existing", hikerId: 11 },
        bookingDate: slot.slotDate,
        slotId: 21,
        partySize: 1,
      }),
    );

    click("Done");
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Reservation created" }),
      ).toBeNull();
    });
  });

  it("blocks an oversized party and refreshes availability after a save error", async () => {
    BookingAPI.createStaffBooking.mockRejectedValueOnce(
      new Error("Seats have changed."),
    );

    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Temporary/ }));
    enter("First name", "Anna");
    await chooseMeal();

    enter("Party size", "7");
    expect(
      screen.getByRole("button", { name: "Confirm booking" }).disabled,
    ).toBe(true);
    expect(
      screen.getByText("Only 6 seats available for 7 guests."),
    ).toBeTruthy();

    enter("Party size", "2");
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    click("Confirm booking");

    expect(await screen.findByText("Seats have changed.")).toBeTruthy();
    expect(BookingAPI.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        hiker: { type: "temporary", fullName: "Anna", phone: null },
        partySize: 2,
      }),
    );
    await waitFor(() => {
      expect(BookingAPI.getAvailability).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByLabelText("Party size").value).toBe("2");
  });

  it("shows a meal slot loading error and supports cancelling", async () => {
    BookingAPI.getMealSlots.mockRejectedValueOnce(new Error("Offline"));
    const onCancel = vi.fn();

    render(<StaffBookingForm onCancel={onCancel} />);

    expect(await screen.findByText("Could not load meal slots.")).toBeTruthy();
    click("Cancel");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("staff hiker registration", () => {
  it("validates the draft and registers a hiker after correction", async () => {
    const onRegister = vi.fn().mockResolvedValue(undefined);
    render(
      <NewHikerModal
        show
        onHide={vi.fn()}
        registration={null}
        onRegister={onRegister}
      />,
    );

    click("Create account");
    expect(screen.getByText("Enter the hiker's first name.")).toBeTruthy();
    expect(onRegister).not.toHaveBeenCalled();

    fillHiker("Email");
    click("Create account");

    await waitFor(() => {
      expect(onRegister).toHaveBeenCalledExactlyOnceWith({
        type: "new",
        fullName: hiker.fullName,
        email: hiker.email,
        phone: hiker.phone,
        notes: null,
        emergencyContact: null,
      });
    });
  });

  it("shows a duplicate email error and clears it when the email changes", async () => {
    const onRegister = vi
      .fn()
      .mockRejectedValue(
        new BookingApiError(
          "Email already used.",
          409,
          "EMAIL_ALREADY_REGISTERED",
        ),
      );
    render(
      <NewHikerModal
        show
        onHide={vi.fn()}
        registration={null}
        onRegister={onRegister}
      />,
    );

    fillHiker("Email");
    click("Create account");

    expect(await screen.findByText("Email already used.")).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe(
      "true",
    );

    enter("Email", "other@example.com");
    expect(screen.queryByText("Email already used.")).toBeNull();
  });

  it("retries the password email and continues with the registered hiker", async () => {
    BookingAPI.resendInitialPasswordEmail.mockResolvedValue(undefined);
    const onContinue = vi.fn();
    const onHide = vi.fn();
    render(
      <NewHikerModal
        show
        onHide={onHide}
        registration={{ hiker, passwordSent: false }}
        onRegister={vi.fn()}
        onContinue={onContinue}
      />,
    );

    click("Retry email");
    expect(
      await screen.findByText(/a new temporary password was sent/i),
    ).toBeTruthy();
    expect(
      BookingAPI.resendInitialPasswordEmail,
    ).toHaveBeenCalledExactlyOnceWith(11);

    click("Continue to booking");
    expect(onContinue).toHaveBeenCalledExactlyOnceWith(hiker);
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

describe("hiker sign up", () => {
  it("rejects mismatched passwords and submits the corrected form", async () => {
    SessionAPI.registerHiker.mockResolvedValue(undefined);
    const onRegistered = vi.fn();
    render(<SignUpForm onBack={vi.fn()} onRegistered={onRegistered} />);

    fillHiker("Email address");
    enter("Email address", "ANNA@example.com");
    enter("Password", password);
    enter("Confirm password", "different password");
    click("Create account");

    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect(SessionAPI.registerHiker).not.toHaveBeenCalled();

    enter("Confirm password", password);
    click("Create account");

    await waitFor(() => {
      expect(onRegistered).toHaveBeenCalledExactlyOnceWith(hiker.email);
    });
    expect(SessionAPI.registerHiker).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        email: hiker.email,
        fullName: hiker.fullName,
        password,
      }),
    );
  });

  it("maps a server email error to the field and allows a retry", async () => {
    SessionAPI.registerHiker
      .mockRejectedValueOnce(
        new SessionApiError(
          "Email already registered.",
          409,
          "EMAIL_ALREADY_REGISTERED",
        ),
      )
      .mockResolvedValueOnce(undefined);

    const onRegistered = vi.fn();
    render(<SignUpForm onBack={vi.fn()} onRegistered={onRegistered} />);

    fillHiker("Email address");
    enter("Password", password);
    enter("Confirm password", password);
    click("Create account");

    expect(await screen.findByText("Email already registered.")).toBeTruthy();
    expect(
      screen.getByLabelText("Email address").getAttribute("aria-invalid"),
    ).toBe("true");

    enter("Email address", "other@example.com");
    expect(screen.queryByText("Email already registered.")).toBeNull();
    click("Create account");

    await waitFor(() => {
      expect(onRegistered).toHaveBeenCalledExactlyOnceWith("other@example.com");
    });
  });
});

describe("registration validation and recovery", () => {
  function fillValidSignUp() {
    fillHiker("Email address");
    enter("Password", password);
    enter("Confirm password", password);
  }

  it("opens emergency contact details when submission finds an incomplete contact", async () => {
    SessionAPI.registerHiker.mockResolvedValue(undefined);
    const onRegistered = vi.fn();
    render(<SignUpForm onBack={vi.fn()} onRegistered={onRegistered} />);

    fillValidSignUp();
    enter("Contact name", "Emergency contact");
    click("Create account");

    const phone = screen.getByLabelText("Phone number");
    expect(phone.closest("details").open).toBe(true);
    expect(document.activeElement).toBe(phone);
    expect(screen.getByText("Enter the contact's phone number.")).toBeTruthy();
    expect(SessionAPI.registerHiker).not.toHaveBeenCalled();

    enter("Phone number", "+39 333 765 4321");
    click("Create account");

    await waitFor(() => {
      expect(onRegistered).toHaveBeenCalledExactlyOnceWith(hiker.email);
    });
    expect(SessionAPI.registerHiker).toHaveBeenCalledWith(
      expect.objectContaining({
        emergencyContact: "Emergency contact, +39 333 765 4321",
      }),
    );
  });

  it.each([
    ["INVALID_PHONE", undefined, "Mobile number"],
    ["INVALID_NAME", "fullName", "Last name"],
  ])("shows %s on the corresponding field", async (code, field, label) => {
    const message = "Please correct this value.";
    SessionAPI.registerHiker.mockRejectedValueOnce(
      new SessionApiError(message, 400, code, field),
    );
    render(<SignUpForm onBack={vi.fn()} onRegistered={vi.fn()} />);

    fillValidSignUp();
    click("Create account");

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByLabelText(label).getAttribute("aria-invalid")).toBe(
      "true",
    );
  });

  it("shows a sign-up network error and clears it when a field changes", async () => {
    SessionAPI.registerHiker.mockRejectedValueOnce(new Error("Offline"));
    render(<SignUpForm onBack={vi.fn()} onRegistered={vi.fn()} />);

    fillValidSignUp();
    click("Create account");

    expect(
      await screen.findByText(/could not reach mountain hut/i),
    ).toBeTruthy();
    enter("Email address", "other@example.com");
    expect(screen.queryByText(/could not reach mountain hut/i)).toBeNull();
  });

  it("stops offering a password email retry when the API says it is unavailable", async () => {
    BookingAPI.resendInitialPasswordEmail.mockRejectedValueOnce(
      new BookingApiError("Initial password email is unavailable.", 409),
    );
    const onHide = vi.fn();
    render(
      <NewHikerModal
        show
        onHide={onHide}
        registration={{ hiker, passwordSent: true }}
        onRegister={vi.fn()}
      />,
    );

    click("Resend email");
    expect(
      await screen.findByText("Initial password email is unavailable."),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /retry email|resend email/i }),
    ).toBeNull();

    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog.querySelector(".modal-footer button"));
    expect(onHide).toHaveBeenCalledOnce();
  });

  it("offers another attempt when resending the password email fails temporarily", async () => {
    BookingAPI.resendInitialPasswordEmail
      .mockRejectedValueOnce(new Error("Email service offline."))
      .mockResolvedValueOnce(undefined);
    render(
      <NewHikerModal
        show
        onHide={vi.fn()}
        registration={{ hiker, passwordSent: true }}
        onRegister={vi.fn()}
      />,
    );

    click("Resend email");
    expect(await screen.findByText("Email service offline.")).toBeTruthy();

    click("Retry email");
    expect(
      await screen.findByText(/a new temporary password was sent/i),
    ).toBeTruthy();
    expect(screen.queryByText("Email service offline.")).toBeNull();
    expect(BookingAPI.resendInitialPasswordEmail).toHaveBeenCalledTimes(2);
  });

  it("recovers from an availability error when staff choose another meal slot", async () => {
    const dinner = {
      ...slot,
      id: 22,
      name: "Dinner",
      startTime: "19:00",
      endTime: "20:00",
    };
    BookingAPI.getMealSlots.mockResolvedValue([slot, dinner]);
    BookingAPI.getAvailability
      .mockRejectedValueOnce(new Error("Availability unavailable."))
      .mockResolvedValueOnce({
        totalAvailableSeats: 4,
        tables: [{ availableSeats: 4 }],
      });

    render(<StaffBookingForm onCancel={vi.fn()} />);
    enter("Date", slot.slotDate);
    await screen.findByRole("option", { name: /Lunch/ });
    enter("Meal slot", String(slot.id));

    expect(
      await screen.findByText("Could not load the available seats."),
    ).toBeTruthy();

    enter("Meal slot", String(dinner.id));
    expect(await screen.findByText("4 seats available.")).toBeTruthy();
    expect(
      screen.queryByText("Could not load the available seats."),
    ).toBeNull();
    expect(BookingAPI.getAvailability).toHaveBeenLastCalledWith(
      slot.slotDate,
      dinner.id,
    );
  });
});

describe("staff booking validation and search feedback", () => {
  it.each([
    [null, "No hikers found. Try a different search."],
    ["Unexpected failure", "Could not search for hikers."],
  ])(
    "reports an empty or failed hiker search (%s)",
    async (failure, message) => {
      if (failure === null) {
        BookingAPI.searchHikers.mockResolvedValueOnce([]);
      } else {
        BookingAPI.searchHikers.mockRejectedValueOnce(failure);
      }

      render(<StaffBookingForm onCancel={vi.fn()} />);
      fireEvent.change(screen.getByRole("searchbox"), {
        target: { value: "  Anna  " },
      });

      click("Search");

      expect(await screen.findByText(message)).toBeTruthy();
      expect(BookingAPI.searchHikers).toHaveBeenCalledExactlyOnceWith("Anna");
      expect(screen.getByRole("button", { name: "Search" }).disabled).toBe(
        false,
      );
    },
  );

  it("rejects a submitted form without a hiker and then without a meal slot", async () => {
    BookingAPI.searchHikers.mockResolvedValue([hiker]);
    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "No" }));

    const submit = () =>
      fireEvent.submit(
        screen.getByRole("button", { name: "Confirm booking" }).form,
      );

    submit();

    expect(
      screen.getByText("Select a hiker or enter a first name."),
    ).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Anna" },
    });
    click("Search");
    fireEvent.click(await screen.findByRole("button", { name: /Anna Rossi/ }));
    submit();

    expect(
      screen.getByText(
        "Select a date and meal slot, and enter a valid party size.",
      ),
    ).toBeTruthy();
    expect(BookingAPI.createStaffBooking).not.toHaveBeenCalled();
  });

  it("rejects a submitted booking if the selected party exceeds availability", async () => {
    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Temporary/ }));
    enter("First name", "Anna");
    await chooseMeal();
    enter("Party size", "7");
    fireEvent.click(screen.getByRole("radio", { name: "No" }));

    const confirmButton = screen.getByRole("button", {
      name: "Confirm booking",
    });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.submit(confirmButton.form);

    expect(
      screen.getByText("There are not enough available seats."),
    ).toBeTruthy();
    expect(BookingAPI.createStaffBooking).not.toHaveBeenCalled();
  });
});

describe("staff registration field limits", () => {
  it.each([
    [
      "Last name",
      "a".repeat(100),
      "Use 100 characters or fewer for the hiker's full name.",
    ],
    ["Email", "anna@example", "Enter a valid email address."],
    [
      "Mobile number",
      "1".repeat(31),
      "Enter 6 to 15 digits, optionally starting with +.",
    ],
    ["Notes (optional)", "a".repeat(501), "Use 500 characters or fewer."],
  ])("rejects an invalid value for %s", (field, value, message) => {
    const onRegister = vi.fn();
    render(<NewHikerModal show onHide={vi.fn()} onRegister={onRegister} />);
    fillHiker("Email");
    enter(field, value);
    click("Create account");

    expect(screen.getByText(message)).toBeTruthy();
    expect(
      screen
        .getByLabelText(field, { exact: true })
        .getAttribute("aria-invalid"),
    ).toBe("true");
    expect(onRegister).not.toHaveBeenCalled();
  });

  it("shows a fallback error after a rejected registration and permits retry", async () => {
    const onRegister = vi
      .fn()
      .mockRejectedValueOnce("Unexpected failure")
      .mockResolvedValueOnce(undefined);

    render(<NewHikerModal show onHide={vi.fn()} onRegister={onRegister} />);
    fillHiker("Email");
    click("Create account");

    expect(
      await screen.findByText("Could not create the account."),
    ).toBeTruthy();

    click("Create account");
    await waitFor(() => expect(onRegister).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Could not create the account.")).toBeNull();
  });
});

it("blocks confirming a temporary booking when no seats remain", async () => {
  BookingAPI.getAvailability.mockResolvedValue({
    totalAvailableSeats: 0,
    tables: [{ availableSeats: 0 }],
  });
  render(<StaffBookingForm onCancel={vi.fn()} />);

  fireEvent.click(screen.getByRole("radio", { name: /Temporary/ }));
  enter("First name", "Anna");
  enter("Phone (optional)", "+39 333 123 4567");
  expect(screen.getByLabelText("Phone (optional)").value).toBe(
    "+39 333 123 4567",
  );

  enter("Date", slot.slotDate);
  await screen.findByRole("option", { name: /Lunch/ });
  enter("Meal slot", String(slot.id));
  fireEvent.click(screen.getByRole("radio", { name: "No" }));

  expect(
    await screen.findByText("No seats are available for this meal slot."),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Confirm booking" }).disabled).toBe(
    true,
  );
  expect(BookingAPI.createStaffBooking).not.toHaveBeenCalled();
});

it("validates the emergency contact on blur and includes it in staff registration", async () => {
  const onRegister = vi.fn().mockResolvedValue(undefined);
  render(<NewHikerModal show onHide={vi.fn()} onRegister={onRegister} />);
  fillHiker("Email");

  const name = screen.getByLabelText("Contact name");
  fireEvent.blur(screen.getByLabelText("Notes (optional)"));
  fireEvent.change(name, { target: { value: "Mario Rossi" } });

  const phone = screen.getByLabelText("Phone number");
  fireEvent.blur(phone);
  expect(screen.getByText("Enter the contact's phone number.")).toBeTruthy();

  enter("Phone number", "+39 333 765 4321");
  expect(screen.queryByText("Enter the contact's phone number.")).toBeNull();
  click("Create account");

  await waitFor(() => {
    expect(onRegister).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        emergencyContact: "Mario Rossi, +39 333 765 4321",
      }),
    );
  });
});

it("ignores Enter in staff hiker search until the query has two characters", () => {
  render(<StaffBookingForm onCancel={vi.fn()} />);
  const search = screen.getByRole("searchbox");

  fireEvent.change(search, { target: { value: "A" } });
  fireEvent.keyDown(search, { key: "Enter" });

  expect(screen.getByRole("button", { name: "Search" }).disabled).toBe(true);
  expect(BookingAPI.searchHikers).not.toHaveBeenCalled();
});

it("closes staff hiker registration from the header without sending the draft", () => {
  const onHide = vi.fn();
  const onRegister = vi.fn();
  render(<NewHikerModal show onHide={onHide} onRegister={onRegister} />);
  enter("First name", "Anna");

  click("Close");

  expect(onHide).toHaveBeenCalledTimes(1);
  expect(onRegister).not.toHaveBeenCalled();
});
