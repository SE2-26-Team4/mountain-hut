import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { useAuth } from "../../src/contexts/auth-context.js";
import HomePage from "../../src/pages/HomePage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: vi.fn() }));

vi.mock("../../src/components/layout/SiteFooter.jsx", () => ({
  default: () => null,
}));

vi.mock("../../src/components/booking/BookingForm.jsx", () => ({
  default: ({ onRequireLogin }) => (
    <button onClick={onRequireLogin}>Continue booking</button>
  ),
}));

vi.mock("../../src/components/layout/SiteHeader.jsx", () => ({
  default: ({ onSignIn, onSignUp }) => (
    <>
      <button onClick={onSignIn}>Open sign in</button>
      <button onClick={onSignUp}>Open sign up</button>
    </>
  ),
}));

vi.mock("../../src/components/auth/LoginModal.jsx", () => ({
  default: ({ initialView, onClose, onLogin }) => (
    <section role="dialog" aria-label={initialView}>
      <button onClick={onClose}>Close</button>
      <button
        onClick={() =>
          onLogin({ email: "anna@example.com", password: "example" })
        }
      >
        Submit credentials
      </button>
    </section>
  ),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

function openHome(query = "", overrides = {}) {
  window.history.replaceState(null, "", `/${query}`);

  const auth = {
    user: null,
    isLoading: false,
    isSubmitting: false,
    handleLogin: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  vi.mocked(useAuth).mockReturnValue(auth);

  const view = render(
    <MemoryRouter initialEntries={[`/${query}`]}>
      <HomePage />
    </MemoryRouter>,
  );

  return { ...view, auth };
}

it.each([
  ["?forgotPassword=1", "forgot-password"],
  ["?signUp=1", "sign-up"],
  ["?signIn=1", "login"],
])("opens the authentication form linked by %s", (query, view) => {
  openHome(query);

  expect(screen.getByRole("dialog", { name: view })).toBeTruthy();
});

it("keeps sign-in open during submission and closes it after success", async () => {
  const { auth, rerender } = openHome("", { isSubmitting: true });

  fireEvent.click(screen.getByRole("button", { name: "Open sign up" }));
  expect(screen.getByRole("dialog", { name: "sign-up" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Open sign in" }));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByRole("dialog", { name: "login" })).toBeTruthy();

  vi.mocked(useAuth).mockReturnValue({ ...auth, isSubmitting: false });
  rerender(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Submit credentials" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(auth.handleLogin).toHaveBeenCalledExactlyOnceWith({
    email: "anna@example.com",
    password: "example",
  });
});

it.each([null, { id: 11, role: "hiker" }])(
  "opens sign-in for a booking that requires authentication (%j)",
  (user) => {
    const handleSessionExpired = vi.fn(() => {
      vi.mocked(useAuth).mockReturnValue({ ...auth, user: null });
    });
    const { auth } = openHome("", { user, handleSessionExpired });

    fireEvent.click(screen.getByRole("button", { name: "Continue booking" }));

    expect(handleSessionExpired).toHaveBeenCalledTimes(user ? 1 : 0);
    expect(screen.getByRole("dialog", { name: "login" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);
