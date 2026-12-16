import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../src/App.jsx";
import BookingAPI from "../../src/API/booking-api.js";
import { getMyBookings } from "../../src/API/my-bookings-api.js";
import { useAuthLogic } from "../../src/hooks/useAuthLogic.js";

vi.mock("../../src/hooks/useAuthLogic.js", () => ({
  useAuthLogic: vi.fn(),
}));

vi.mock("../../src/API/my-bookings-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getMyBookings: vi.fn(),
  getWaitingListRequests: vi.fn(async () => []),
}));

vi.mock("../../src/pages/StaffCapacityPage.jsx", () => ({
  default: () => <h1>Capacity workspace</h1>,
}));

const hiker = { id: 11, role: "hiker", full_name: "Anna Rossi" };
const employee = { id: 12, role: "employee", full_name: "Staff member" };
const warden = { id: 13, role: "warden", full_name: "Hut warden" };

let media;

beforeEach(() => {
  media = {
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([]);
  vi.mocked(getMyBookings).mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function RouteLocation() {
  const { pathname, search } = useLocation();

  return (
    <output aria-label="Current route">
      {pathname}
      {search}
    </output>
  );
}

function open(path, overrides = {}) {
  const auth = {
    user: null,
    isLoading: false,
    isSubmitting: false,
    isChangingPassword: false,
    errorMessage: "",
    feedbackMessage: "",
    handleLogin: vi.fn().mockResolvedValue(false),
    handleLogout: vi.fn().mockResolvedValue(undefined),
    handleChangePassword: vi.fn(),
    handleSessionExpired: vi.fn(),
    clearFeedbackMessage: vi.fn(),
    ...overrides,
  };

  vi.mocked(useAuthLogic).mockReturnValue(auth);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <RouteLocation />
    </MemoryRouter>,
  );

  return auth;
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function currentRoute() {
  return screen.getByLabelText("Current route").textContent;
}

describe("application route access", () => {
  it.each(["/staff/bookings", "/staff/reservations"])(
    "redirects an anonymous visitor from %s to staff sign in",
    async (path) => {
      open(path);

      expect(
        await screen.findByRole("heading", { name: "Staff sign in" }),
      ).toBeTruthy();
      expect(currentRoute()).toBe("/staff/login");
      expect(BookingAPI.listStaffReservations).not.toHaveBeenCalled();
      expect(BookingAPI.getMealSlots).not.toHaveBeenCalled();
    },
  );

  it.each(["/staff/bookings", "/staff/reservations"])(
    "redirects a hiker from %s to the home page",
    async (path) => {
      open(path, { user: hiker });

      await waitFor(() => expect(currentRoute()).toBe("/"));
      expect(
        screen.getByRole("heading", { name: "Reserve your table" }),
      ).toBeTruthy();
    },
  );

  it("redirects an anonymous My bookings visitor without requesting bookings", async () => {
    open("/my-bookings");

    await waitFor(() => expect(currentRoute()).toBe("/?signIn=1"));
    expect(getMyBookings).not.toHaveBeenCalled();
  });

  it("loads My bookings for a signed-in hiker", async () => {
    open("/my-bookings", { user: hiker });

    expect(screen.getByRole("heading", { name: "My bookings" })).toBeTruthy();
    expect(await screen.findByText("You have no bookings yet.")).toBeTruthy();
    expect(getMyBookings).toHaveBeenCalledTimes(1);
  });

  it("requires a temporary password change before opening the booking page", () => {
    open("/my-bookings", { user: { ...hiker, mustChangePassword: true } });

    expect(
      screen.getByRole("heading", { name: "Change your password" }),
    ).toBeTruthy();
    expect(getMyBookings).not.toHaveBeenCalled();
  });

  it("asks staff to sign out before opening a hiker route", async () => {
    const { handleLogout } = open("/my-bookings", {
      user: employee,
      errorMessage: "Previous sign-out failed.",
    });

    expect(
      screen.getByRole("heading", { name: "Sign out to continue" }),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Previous sign-out failed.",
    );
    expect(
      screen
        .getByRole("link", { name: /back to staff account/i })
        .getAttribute("href"),
    ).toBe("/staff/capacity");
    expect(getMyBookings).not.toHaveBeenCalled();

    click("Sign out and continue");
    await waitFor(() => expect(handleLogout).toHaveBeenCalledOnce());
  });

  it("shows a return-home link for unknown routes and allows dismissing auth feedback", () => {
    const { clearFeedbackMessage } = open("/unknown", {
      feedbackMessage: "You are signed in.",
    });

    expect(
      screen.getByRole("heading", { name: "Page not found" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Return to home" }).getAttribute("href"),
    ).toBe("/");

    click("Close notification");
    expect(clearFeedbackMessage).toHaveBeenCalledOnce();
  });
});

describe("staff page interactions", () => {
  it("submits credentials to the staff sign-in area", async () => {
    const { handleLogin } = open("/staff/login");
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "employee@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "example test password" },
    });
    click("Sign in");

    await waitFor(() => {
      expect(handleLogin).toHaveBeenCalledExactlyOnceWith(
        { email: "employee@example.com", password: "example test password" },
        "staff",
      );
    });
  });

  it("sends authenticated staff away from the sign-in page", async () => {
    open("/staff/login", { user: warden });

    expect(
      await screen.findByRole("heading", { name: "Capacity workspace" }),
    ).toBeTruthy();
    expect(currentRoute()).toBe("/staff/capacity");
  });

  it("signs a hiker out of staff sign in and returns to the home page", async () => {
    const { handleLogout } = open("/staff/login", { user: hiker });

    expect(screen.getByRole("alert").textContent).toMatch(
      /reserved for staff/i,
    );
    click("Sign out");

    await waitFor(() => expect(currentRoute()).toBe("/"));
    expect(handleLogout).toHaveBeenCalledOnce();
  });

  it("collapses the booking sidebar and navigates to capacity on cancel", async () => {
    open("/staff/bookings", { user: employee });

    expect(
      screen.getByRole("heading", { name: "Create Booking" }),
    ).toBeTruthy();

    const main = within(screen.getByRole("main"));
    fireEvent.click(main.getByRole("button", { name: "Close navigation" }));
    expect(
      main
        .getByRole("button", { name: "Open navigation" })
        .getAttribute("aria-expanded"),
    ).toBe("false");

    fireEvent.click(main.getByRole("button", { name: "Cancel" }));
    expect(
      await screen.findByRole("heading", { name: "Capacity workspace" }),
    ).toBeTruthy();
  });

  it("opens mobile navigation, closes it when switching to desktop, and signs out", async () => {
    const { handleLogout } = open("/staff/reservations", { user: warden });

    expect(screen.getByRole("heading", { name: "Reservations" })).toBeTruthy();
    const sidebar = within(screen.getByRole("complementary"));
    fireEvent.click(sidebar.getByRole("button", { name: "Open navigation" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();

    const resize = media.addEventListener.mock.calls.find(
      ([event]) => event === "change",
    )[1];
    act(() => {
      media.matches = true;
      resize();
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    click("Sign out");
    await waitFor(() => expect(currentRoute()).toBe("/"));
    expect(handleLogout).toHaveBeenCalledOnce();
  });
});

it("shows a loading state while the application resolves the session", () => {
  open("/menu", { isLoading: true });

  expect(screen.getByText("Loading Mountain Hut…").getAttribute("role")).toBe(
    "status",
  );
  expect(screen.queryByRole("heading", { name: "Find a menu" })).toBeNull();
});

it.each([
  ["Sign in", "/?signIn=1"],
  ["Sign up", "/?signUp=1"],
])(
  "opens the corresponding home route when a menu visitor selects %s",
  async (label, route) => {
    const request = vi.fn().mockResolvedValue(Response.json({ mealSlots: [] }));
    vi.stubGlobal("fetch", request);
    open("/menu");

    click(label);

    await waitFor(() => expect(currentRoute()).toBe(route));
  },
);

it("closes public mobile navigation when the viewport becomes desktop-sized", async () => {
  open("/");
  click("Open navigation");
  expect(await screen.findByRole("dialog")).toBeTruthy();

  const resize = media.addEventListener.mock.calls.find(
    ([event]) => event === "change",
  )[1];
  act(() => {
    media.matches = true;
    resize();
  });

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
