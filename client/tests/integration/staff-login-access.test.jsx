import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { useAuth } from "../../src/contexts/auth-context.js";
import StaffLoginPage from "../../src/pages/StaffLoginPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: vi.fn() }));

afterEach(cleanup);

function openLogin(user, isLoading = false, state = null) {
  vi.mocked(useAuth).mockReturnValue({
    user,
    isLoading,
    isSubmitting: false,
    errorMessage: "",
    feedbackMessage: "",
    handleLogin: vi.fn(),
    handleLogout: vi.fn(),
  });

  render(
    <MemoryRouter initialEntries={[{ pathname: "/staff/login", state }]}>
      <Routes>
        <Route path="/staff/login" element={<StaffLoginPage />} />
        <Route path="/staff/capacity" element={<h1>Staff capacity</h1>} />
        <Route
          path="/staff/reservations"
          element={<h1>Staff reservations</h1>}
        />
        <Route path="/my-bookings" element={<h1>My bookings</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

it("waits for the session before showing the staff login form", () => {
  openLogin(null, true);

  expect(screen.getByRole("status").textContent).toBe("Loading Mountain Hut…");
  expect(screen.queryByLabelText("Email address")).toBeNull();
});

it.each(["employee", "warden"])(
  "redirects an authenticated %s to capacity",
  async (role) => {
    openLogin({ id: 11, role });

    expect(
      await screen.findByRole("heading", { name: "Staff capacity" }),
    ).toBeTruthy();
  },
);

it("returns staff to the page that asked them to sign in", async () => {
  openLogin({ id: 11, role: "employee" }, false, {
    from: "/staff/reservations",
  });

  expect(
    await screen.findByRole("heading", { name: "Staff reservations" }),
  ).toBeTruthy();
});

it.each([
  [{ from: "/my-bookings" }],
  [{ from: "/staff/login" }],
  [{ from: 42 }],
  [{}],
])("opens capacity when the return page is not a staff page (%j)", async (state) => {
  openLogin({ id: 11, role: "warden" }, false, state);

  expect(
    await screen.findByRole("heading", { name: "Staff capacity" }),
  ).toBeTruthy();
});
