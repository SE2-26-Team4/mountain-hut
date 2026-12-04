import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import SiteHeader from "../../src/components/layout/SiteHeader.jsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openHeader(user = null) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );

  const onSignIn = vi.fn();
  const onSignUp = vi.fn();
  const onSignOut = vi.fn();

  render(
    <MemoryRouter initialEntries={["/menu"]}>
      <SiteHeader
        user={user}
        onSignIn={onSignIn}
        onSignUp={onSignUp}
        onSignOut={onSignOut}
      />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));

  return { onSignIn, onSignUp, onSignOut };
}

it.each(["Sign in", "Sign up"])(
  "closes mobile navigation when the guest selects %s",
  async (label) => {
    const { onSignIn, onSignUp } = openHeader();
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: label }));

    expect(onSignIn).toHaveBeenCalledTimes(label === "Sign in" ? 1 : 0);
    expect(onSignUp).toHaveBeenCalledTimes(label === "Sign up" ? 1 : 0);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
);

it("shows a hiker's booking link and closes mobile navigation on sign-out", async () => {
  const { onSignOut } = openHeader({
    id: 11,
    full_name: " ",
    role: "hiker",
    email: "anna@example.com",
  });
  const dialog = await screen.findByRole("dialog");

  expect(within(dialog).getByText("Your account")).toBeTruthy();
  expect(
    within(dialog)
      .getByRole("link", { name: "MY BOOKINGS" })
      .getAttribute("href"),
  ).toBe("/my-bookings");

  fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));

  expect(onSignOut).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
