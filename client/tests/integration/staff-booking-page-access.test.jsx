import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { useAuth } from "../../src/contexts/auth-context.js";
import StaffBookingPage from "../../src/pages/StaffBookingPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: vi.fn() }));

vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: ({ onLogout }) => <button onClick={onLogout}>Sign out</button>,
}));

vi.mock("../../src/components/staff-booking/StaffBookingForm.jsx", () => ({
  default: ({ onCancel }) => (
    <button onClick={onCancel}>Cancel booking draft</button>
  ),
}));

afterEach(cleanup);

function openPage(user, isLoading = false) {
  const handleLogout = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useAuth).mockReturnValue({ user, isLoading, handleLogout });

  render(
    <MemoryRouter initialEntries={["/staff/booking"]}>
      <Routes>
        <Route path="/staff/booking" element={<StaffBookingPage />} />
        <Route path="/staff/login" element={<h1>Staff login</h1>} />
        <Route path="/staff/capacity" element={<h1>Capacity</h1>} />
        <Route path="/" element={<h1>Home</h1>} />
      </Routes>
    </MemoryRouter>,
  );

  return handleLogout;
}

it("waits for authentication before redirecting", () => {
  openPage(null, true);

  expect(screen.getByRole("status").textContent).toBe("Loading Mountain Hut…");
  expect(screen.queryByRole("heading")).toBeNull();
});

it.each([
  [null, "Staff login"],
  [{ role: "hiker" }, "Home"],
])("redirects unauthorized users (%j)", async (user, destination) => {
  openPage(user);

  expect(
    await screen.findByRole("heading", { name: destination }),
  ).toBeTruthy();
});

it("allows an employee to collapse the sidebar and cancel the booking draft", async () => {
  openPage({ role: "employee" });

  expect(screen.getByRole("heading", { name: "Create Booking" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));

  expect(
    screen
      .getByRole("button", { name: "Open navigation" })
      .getAttribute("aria-expanded"),
  ).toBe("false");

  fireEvent.click(screen.getByRole("button", { name: "Cancel booking draft" }));

  expect(await screen.findByRole("heading", { name: "Capacity" })).toBeTruthy();
});

it("allows a warden to sign out and return home", async () => {
  const logout = openPage({ role: "warden" });

  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  expect(await screen.findByRole("heading", { name: "Home" })).toBeTruthy();
  expect(logout).toHaveBeenCalledTimes(1);
});
