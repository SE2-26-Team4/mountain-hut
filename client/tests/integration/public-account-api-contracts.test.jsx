import { afterEach, expect, it, vi } from "vitest";

import MenuAPI from "../../src/API/menu-api.js";
import {
  getMyBookings,
  MyBookingsApiError,
} from "../../src/API/my-bookings-api.js";
import SessionAPI from "../../src/API/session-api.js";

afterEach(() => vi.unstubAllGlobals());

it("requests menu details alongside the public meal slots", async () => {
  const mealSlots = [{ id: 21, menuContent: "Polenta" }];
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ mealSlots }));
  vi.stubGlobal("fetch", fetchMock);

  expect(await MenuAPI.getMealSlotsWithMenus()).toEqual(mealSlots);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/meal-slots\?includeMenu=true$/),
    expect.objectContaining({ credentials: "include" }),
  );
});

it("returns the current user from the authenticated session", async () => {
  const user = { id: 11, role: "hiker" };
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ user }));
  vi.stubGlobal("fetch", fetchMock);

  expect(await SessionAPI.getUserInfo()).toEqual(user);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/sessions\/current$/),
    expect.objectContaining({ credentials: "include" }),
  );
});

it.each([
  [
    401,
    { error: { message: "Unauthorized" } },
    "Your session has expired. Please sign in again.",
  ],
  [409, { error: { message: "Bookings unavailable" } }, "Bookings unavailable"],
  [502, null, "Could not load your bookings."],
])(
  "reports the bookings request error for HTTP %s",
  async (status, body, message) => {
    const response = body
      ? Response.json(body, { status })
      : new Response("Bad gateway", { status });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const request = getMyBookings();

    await expect(request).rejects.toBeInstanceOf(MyBookingsApiError);
    await expect(request).rejects.toMatchObject({ status, message });
  },
);
