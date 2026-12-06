import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { useAuth } from "../../src/contexts/auth-context.js";
import MyBookingsPage from "../../src/pages/MyBookingsPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: vi.fn() }));

vi.mock("../../src/components/layout/SiteHeader.jsx", () => ({
  default: () => null,
}));

vi.mock("../../src/components/layout/SiteFooter.jsx", () => ({
  default: () => null,
}));

vi.mock("../../src/components/booking/MyBookingsList.jsx", () => ({
  default: ({ hikerId }) => <p>Reservations for hiker {hikerId}</p>,
}));

afterEach(cleanup);

function SignInDestination() {
  const { search } = useLocation();
  return <h1>Home {search}</h1>;
}

function openPage(user, isLoading = false) {
  vi.mocked(useAuth).mockReturnValue({
    user,
    isLoading,
    handleLogout: vi.fn(),
  });

  render(
    <MemoryRouter initialEntries={["/my-bookings"]}>
      <Routes>
        <Route path="/my-bookings" element={<MyBookingsPage />} />
        <Route path="/" element={<SignInDestination />} />
        <Route path="/staff/capacity" element={<h1>Staff capacity</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

it("waits for the session before redirecting", () => {
  openPage(null, true);

  expect(screen.getByRole("status").textContent).toBe("Loading Mountain Hut…");
  expect(screen.queryByRole("heading")).toBeNull();
});

it.each([
  [null, "Home ?signIn=1"],
  [{ role: "employee" }, "Staff capacity"],
])(
  "redirects users who cannot view My bookings (%j)",
  async (user, destination) => {
    openPage(user);

    expect(
      await screen.findByRole("heading", { name: destination }),
    ).toBeTruthy();
  },
);

it("loads bookings for the signed-in hiker", () => {
  openPage({ id: 11, role: "hiker" });

  expect(screen.getByRole("heading", { name: "My bookings" })).toBeTruthy();
  expect(screen.getByText("Reservations for hiker 11")).toBeTruthy();
});
