import { afterEach, expect, it, vi } from "vitest";

import CapacityAPI, { CapacityApiError } from "../../src/API/capacity-api.js";

afterEach(() => vi.unstubAllGlobals());

it("sends capacity changes and returns the server records", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ mealSlot: { id: 1 } }))
    .mockResolvedValueOnce(Response.json({ mealSlot: { id: 1, name: "Dinner" } }))
    .mockResolvedValueOnce(Response.json({ diningTable: { id: 2 } }))
    .mockResolvedValueOnce(Response.json({ diningTable: { id: 2, seatCount: 6 } }))
    .mockResolvedValueOnce(Response.json({ capacity: { tables: [{ id: 2 }] } }));
  vi.stubGlobal("fetch", fetchMock);
  const slot = { name: "Dinner" };
  const table = { name: "Table", seatCount: 6 };

  expect(await CapacityAPI.createMealSlot(slot)).toEqual({ id: 1 });
  expect(await CapacityAPI.updateMealSlot(1, slot)).toEqual({ id: 1, name: "Dinner" });
  expect(await CapacityAPI.createDiningTable(table)).toEqual({ id: 2 });
  expect(await CapacityAPI.updateDiningTable(2, table)).toEqual({ id: 2, seatCount: 6 });
  expect(await CapacityAPI.saveMealSlotTables(1, [2])).toEqual({ tables: [{ id: 2 }] });
  for (const [index, path, method, body] of [
    [0, "/api/capacity/meal-slots", "POST", slot],
    [1, "/api/capacity/meal-slots/1", "PUT", slot],
    [2, "/api/capacity/dining-tables", "POST", table],
    [3, "/api/capacity/dining-tables/2", "PUT", table],
    [4, "/api/capacity/meal-slots/1/tables", "PUT", { tableIds: [2] }],
  ]) {
    expect(fetchMock.mock.calls[index]).toEqual([
      path,
      expect.objectContaining({ method, body: JSON.stringify(body), credentials: "include" }),
    ]);
  }
});

it("passes copy requests, preview dates and cancellation signals to the API", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ copies: [] }));
  vi.stubGlobal("fetch", fetchMock);
  const signal = new AbortController().signal;
  const dates = { sourceWeekStart: "2092-12-01", destinationWeekStart: "2092-12-08" };

  await CapacityAPI.copyWeeklySchedule(dates);
  await CapacityAPI.copySelectedWeeks(dates.sourceWeekStart, [dates.destinationWeekStart]);
  await CapacityAPI.copyScheduleSeries(dates.sourceWeekStart, [dates.destinationWeekStart], ["x"], ["y"]);
  await CapacityAPI.getScheduleCopyPreview("2092-12-08", "2092-12-14", signal);
  expect(await CapacityAPI.getScheduleCopyHistory(signal)).toEqual([]);

  expect(fetchMock.mock.calls[0]).toEqual([
    "/api/capacity/meal-slots/copy-week",
    expect.objectContaining({ method: "POST", body: JSON.stringify(dates) }),
  ]);
  expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify({
    sourceWeekStart: dates.sourceWeekStart, destinations: [dates.destinationWeekStart],
  }));
  expect(fetchMock.mock.calls[2][1].body).toBe(JSON.stringify({
    mode: "series", sourceWeekStart: dates.sourceWeekStart,
    destinations: [dates.destinationWeekStart], excludedWeeks: ["x"], previewBookedWeeks: ["y"],
  }));
  expect(fetchMock.mock.calls[3]).toEqual([
    "/api/capacity/schedule-copies/preview?from=2092-12-08&to=2092-12-14",
    expect.objectContaining({ signal }),
  ]);
  expect(fetchMock.mock.calls[4]).toEqual([
    "/api/capacity/schedule-copies", expect.objectContaining({ signal }),
  ]);
});

it("surfaces API errors with the capacity error type and server details", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
    { error: { message: "Conflict", code: "WEEKLY_SCHEDULE_CONFLICT" } },
    { status: 409 },
  )));
  const error = await CapacityAPI.getConfiguration().catch((failure) => failure);
  expect(error).toBeInstanceOf(CapacityApiError);
  expect(error).toMatchObject({ name: "CapacityApiError", message: "Conflict", status: 409 });
});

it("posts a slot closure with session credentials and returns the cancellation outcomes", async () => {
  const result = {
    mealSlot: { id: 42, isActive: false },
    cancellationCount: 1,
    emailOutcomes: [{ bookingId: 7, emailRecipient: null, emailOutcome: "skipped" }],
  };
  const fetchRequest = vi.fn().mockResolvedValue(Response.json(result));
  vi.stubGlobal("fetch", fetchRequest);

  await expect(CapacityAPI.closeMealSlot(42)).resolves.toEqual(result);
  expect(fetchRequest).toHaveBeenCalledExactlyOnceWith(
    "/api/capacity/meal-slots/42/close",
    expect.objectContaining({ method: "POST", credentials: "include" }),
  );
});

it("loads the closure preview from the dedicated endpoint with the session and abort signal", async () => {
  const preview = {
    slotId: 42,
    bookingDate: "2099-12-17",
    bookings: [
      { reference: "#7", hikerName: "Test Hiker", partySize: 2, email: null, phone: null },
    ],
  };
  const fetchRequest = vi.fn().mockResolvedValue(Response.json(preview));
  const { signal } = new AbortController();
  vi.stubGlobal("fetch", fetchRequest);

  await expect(CapacityAPI.getMealSlotClosurePreview(42, signal)).resolves.toEqual(preview);
  expect(fetchRequest).toHaveBeenCalledExactlyOnceWith(
    "/api/capacity/meal-slots/42/closure-preview",
    expect.objectContaining({ credentials: "include", signal }),
  );
  expect(fetchRequest.mock.calls[0][1].method ?? "GET").toBe("GET");
});
