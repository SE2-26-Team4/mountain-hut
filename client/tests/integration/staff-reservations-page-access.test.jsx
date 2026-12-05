import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { useAuth } from "../../src/contexts/auth-context.js";
import StaffReservationsPage from "../../src/pages/StaffReservationsPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: vi.fn() }));

vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: ({ onLogout }) => <button onClick={onLogout}>Sign out</button>,
}));

vi.mock(
  "../../src/components/staff-reservations/StaffReservations.jsx",
  () => ({
    default: ({ onSessionExpired }) => (
      <button type="button" onClick={onSessionExpired}>
        Refuse staff session
      </button>
    ),
  }),
);

afterEach(cleanup);

function StaffLogin() {
  const { state } = useLocation();

  return (
    <>
      <h1>Staff login</h1>
      <p>Return to {state?.from ?? "capacity"}</p>
    </>
  );
}

function openPage(user, isLoading = false) {
  const handleLogout = vi.fn().mockResolvedValue(undefined);
  const handleSessionExpired = vi.fn();
  vi.mocked(useAuth).mockReturnValue({
    user,
    isLoading,
    handleLogout,
    handleSessionExpired,
  });

  render(
    <MemoryRouter initialEntries={["/staff/reservations"]}>
      <Routes>
        <Route path="/staff/reservations" element={<StaffReservationsPage />} />
        <Route path="/staff/login" element={<StaffLogin />} />
        <Route path="/" element={<h1>Home</h1>} />
      </Routes>
    </MemoryRouter>,
  );

  return { handleLogout, handleSessionExpired };
}

it("waits for the session before redirecting", () => {
  openPage(null, true);

  expect(screen.getByRole("status").textContent).toBe("Loading Mountain Hut…");
  expect(screen.queryByRole("heading")).toBeNull();
});

it.each([
  [null, "Staff login"],
  [{ role: "hiker" }, "Home"],
])(
  "redirects users who cannot access reservations (%j)",
  async (user, destination) => {
    openPage(user);

    expect(
      await screen.findByRole("heading", { name: destination }),
    ).toBeTruthy();
  },
);

it("allows a warden to collapse the sidebar and sign out", async () => {
  const { handleLogout } = openPage({ role: "warden" });
  expect(screen.getByRole("heading", { name: "Reservations" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));
  expect(
    screen
      .getByRole("button", { name: "Open navigation" })
      .getAttribute("aria-expanded"),
  ).toBe("false");

  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  expect(await screen.findByRole("heading", { name: "Home" })).toBeTruthy();
  expect(handleLogout).toHaveBeenCalledTimes(1);
});

it("remembers the reservations page when staff must sign in", async () => {
  openPage(null);

  expect(
    await screen.findByRole("heading", { name: "Staff login" }),
  ).toBeTruthy();
  expect(screen.getByText("Return to /staff/reservations")).toBeTruthy();
});

it("lets the auth state end a session that the reservations API refuses", () => {
  const { handleSessionExpired } = openPage({ role: "employee" });

  fireEvent.click(
    screen.getByRole("button", { name: "Refuse staff session" }),
  );

  expect(handleSessionExpired).toHaveBeenCalledTimes(1);
});
