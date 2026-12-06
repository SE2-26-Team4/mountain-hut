import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import SessionAPI from "../../src/API/session-api.js";
import LoginModal from "../../src/components/auth/LoginModal.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openLogin(props = {}) {
  const onClose = vi.fn();
  const onLogin = vi.fn().mockResolvedValue(false);

  render(
    <MemoryRouter>
      <LoginModal
        isSubmitting={false}
        errorMessage=""
        feedbackMessage=""
        onClose={onClose}
        onLogin={onLogin}
        {...props}
      />
    </MemoryRouter>,
  );

  return { onClose, onLogin };
}

function enter(label, value) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("returns to sign in from both secondary views", () => {
  openLogin();

  click("Create an account");
  expect(screen.getByRole("dialog", { name: /create your/i })).toBeTruthy();
  click("Sign in");

  click("Forgot your password?");
  expect(screen.getByRole("dialog", { name: /reset your/i })).toBeTruthy();
  click(/back to sign in/i);
  expect(screen.getByRole("dialog", { name: /sign in to/i })).toBeTruthy();
});

it("only closes when the backdrop or close button is activated", () => {
  const { onClose } = openLogin();
  const dialog = screen.getByRole("dialog");

  fireEvent.mouseDown(dialog);
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss dialog" }));
  expect(onClose).toHaveBeenCalledTimes(1);

  click("Close dialog");
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("prefills the registered email and clears registration feedback on sign in", async () => {
  const register = vi
    .spyOn(SessionAPI, "registerHiker")
    .mockResolvedValue({ id: 11 });
  const { onLogin } = openLogin({
    initialView: "sign-up",
    errorMessage: "Old error",
  });
  const email = "anna@example.com";
  const password = "mountain hut test password";

  enter("First name", "Anna");
  enter("Last name", "Rossi");
  enter("Email address", email);
  enter("Mobile number", "+393331234567");
  enter("Password", password);
  enter("Confirm password", password);
  click("Create account");

  expect(
    await screen.findByText("Account created. Sign in to continue."),
  ).toBeTruthy();
  expect(register).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Email address").value).toBe(email);
  expect(screen.queryByText("Old error")).toBeNull();

  enter("Password", password);
  click("Sign in");

  await waitFor(() => {
    expect(onLogin).toHaveBeenCalledExactlyOnceWith({ email, password });
  });
  expect(
    screen.queryByText("Account created. Sign in to continue."),
  ).toBeNull();
});
