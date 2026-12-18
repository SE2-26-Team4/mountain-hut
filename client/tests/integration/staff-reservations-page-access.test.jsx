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

function openPage(user, isLoading = false, path = "/staff/reservations") {
  const handleLogout = vi.fn().mockResolvedValue(undefined);
  const handleSessionExpired = vi.fn();
  vi.mocked(useAuth).mockReturnValue({
    user,
    isLoading,
    handleLogout,
    handleSessionExpired,
  });

  render(
    <MemoryRouter initialEntries={[path]}>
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

const confirmedSlotView = "/staff/reservations?bookingDate=2026-12-25&slotId=2&status=confirmed";
const cancelledSlotView = "/staff/reservations?bookingDate=2026-12-25&slotId=2&status=cancelled";

it.each([
  [confirmedSlotView, "Affected reservations", "Only reservations affected by the selected meal slot action are shown."],
  [`${cancelledSlotView}#notification-bookings=12&notification-outcome=failed`, "Reservations with failed notifications", "Only reservations linked to this notification result are shown."],
  [`${confirmedSlotView}#notification-bookings=13&notification-outcome=skipped`, "Reservations without email", "Only reservations linked to this notification result are shown."],
  [`${confirmedSlotView}#notification-bookings=13`, "Reservations requiring follow-up", "Only reservations linked to this notification result are shown."],
])("shows the contextual title and one return link for %s", (path, title, explanation) => {
  openPage({ role: "warden" }, false, path);

  const heading = screen.getByRole("heading", { name: title });
  const links = screen.getAllByRole("link", { name: "View all reservations" });

  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe("/staff/reservations");
  expect(links[0].closest("p").textContent).toContain(explanation);
  expect(heading.parentElement.nextElementSibling).toBe(links[0].closest("p"));
});

it("omits the return link on the regular reservations page", () => {
  openPage({ role: "warden" });

  expect(screen.getByRole("heading", { name: "Reservations" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "View all reservations" })).toBeNull();
});
