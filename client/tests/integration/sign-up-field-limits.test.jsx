import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import SessionAPI, { SessionApiError } from "../../src/API/session-api.js";
import SignUpForm from "../../src/components/auth/SignUpForm.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const password = "mountain hut test password";

function enter(label, value) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
}

function fillValidFields() {
  enter("First name", "Anna");
  enter("Last name", "Rossi");
  enter("Email address", "anna@example.com");
  enter("Mobile number", "+39 333 123 4567");
  enter("Password", password);
  enter("Confirm password", password);
}

function submit() {
  const button = screen.getByRole("button", {
    name: /creating account|create account/i,
  });
  fireEvent.submit(button.form);
}

it("shows required field messages and focuses the first missing field", () => {
  const register = vi.spyOn(SessionAPI, "registerHiker");
  render(<SignUpForm onBack={vi.fn()} onRegistered={vi.fn()} />);

  submit();

  for (const message of [
    "Enter your first name.",
    "Enter your last name.",
    "Enter your email address.",
    "Enter your mobile number.",
    "Enter a password.",
    "Enter your password again.",
  ]) {
    expect(screen.getByText(message)).toBeTruthy();
  }

  expect(document.activeElement).toBe(screen.getByLabelText("First name"));
  expect(register).not.toHaveBeenCalled();
});

it.each([
  [
    "Last name",
    "a".repeat(100),
    "Use 100 characters or fewer for your full name.",
  ],
  ["Email address", "anna@example", "Enter a valid email address."],
  [
    "Mobile number",
    "+39 123",
    "Enter 6 to 15 digits, optionally starting with +.",
  ],
  ["Notes (optional)", "a".repeat(501), "Use 500 characters or fewer."],
  ["Password", "too short", "Use at least 15 characters."],
  ["Password", "a".repeat(129), "Use 128 characters or fewer."],
])("validates the submitted value for %s", (field, value, message) => {
  const register = vi.spyOn(SessionAPI, "registerHiker");
  render(<SignUpForm onBack={vi.fn()} onRegistered={vi.fn()} />);

  fillValidFields();
  enter(field, value);
  submit();

  expect(screen.getByText(message)).toBeTruthy();
  expect(
    screen.getByLabelText(field, { exact: true }).getAttribute("aria-invalid"),
  ).toBe("true");
  expect(register).not.toHaveBeenCalled();
});

it("disables registration actions while a request is pending and ignores a second submit", async () => {
  let complete;
  const register = vi.spyOn(SessionAPI, "registerHiker").mockReturnValue(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const onRegistered = vi.fn();

  render(<SignUpForm onBack={vi.fn()} onRegistered={onRegistered} />);
  fillValidFields();

  submit();
  expect(
    screen.getByRole("button", { name: "Creating account…" }).disabled,
  ).toBe(true);
  expect(screen.getByRole("button", { name: "Sign in" }).disabled).toBe(true);

  submit();
  expect(register).toHaveBeenCalledTimes(1);

  await act(async () => complete({ id: 11 }));
  expect(onRegistered).toHaveBeenCalledExactlyOnceWith("anna@example.com");
});

it("validates fields on blur and lets the user toggle password visibility", () => {
  render(<SignUpForm onBack={vi.fn()} onRegistered={vi.fn()} />);

  const firstName = screen.getByLabelText("First name");
  fireEvent.blur(firstName);
  expect(screen.getByText("Enter your first name.")).toBeTruthy();

  const passwordInput = screen.getByLabelText("Password", { exact: true });
  fireEvent.blur(passwordInput);
  expect(screen.getByText("Enter a password.")).toBeTruthy();

  const confirmation = screen.getByLabelText("Confirm password", {
    exact: true,
  });
  fireEvent.blur(confirmation);
  expect(screen.getByText("Enter your password again.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(passwordInput.type).toBe("text");

  fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
  expect(passwordInput.type).toBe("password");
});

it("shows a form-level registration error when the server does not identify a field", async () => {
  const message = "Registration is temporarily unavailable.";
  const register = vi
    .spyOn(SessionAPI, "registerHiker")
    .mockRejectedValueOnce(new SessionApiError(message, 503));
  const onRegistered = vi.fn();

  render(<SignUpForm onBack={vi.fn()} onRegistered={onRegistered} />);
  fillValidFields();
  submit();

  expect(await screen.findByText(message)).toBeTruthy();
  expect(register).toHaveBeenCalledTimes(1);
  expect(onRegistered).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Create account" }).disabled).toBe(
    false,
  );
});
