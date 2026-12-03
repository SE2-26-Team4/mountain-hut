import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import CapacityAPI from "../../src/API/capacity-api.js";
import useStaffCapacity from "../../src/hooks/useStaffCapacity.js";

const table = { id: 7, name: "Table A", seatCount: 6, isActive: true };
const lunch = {
  id: 42,
  name: "Lunch",
  slotDate: "2092-12-02",
  startTime: "12:00",
  endTime: "13:00",
  isActive: true,
  tableIds: [],
};

function occupancy(date, booked, total = 6) {
  return {
    slotId: lunch.id,
    slotName: lunch.name,
    bookingDate: date,
    totalConfiguredSeats: total,
    totalBookedSeats: booked,
    totalRemainingSeats: total - booked,
    tables: total
      ? [
          {
            ...table,
            configuredSeats: total,
            bookedSeats: booked,
            remainingSeats: total - booked,
          },
        ]
      : [],
  };
}

function mockConfiguration() {
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [lunch],
    diningTables: [table],
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(["resolves", "rejects"])(
  "keeps the newest date when an older occupancy request %s later",
  async (outcome) => {
    mockConfiguration();
    const requests = new Map();

    vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(
      (date, signal) =>
        new Promise((resolve, reject) => {
          requests.set(date, { signal, resolve, reject });
        }),
    );

    const { result } = renderHook(() => useStaffCapacity());
    const firstDate = lunch.slotDate;
    const secondDate = "2092-12-03";

    act(() => result.current.changeSelectedDate(firstDate));
    await waitFor(() => expect(requests.has(firstDate)).toBe(true));

    act(() => result.current.changeSelectedDate(secondDate));
    await waitFor(() => expect(requests.has(secondDate)).toBe(true));
    expect(requests.get(firstDate).signal.aborted).toBe(true);
    expect(result.current.isLoadingOccupancy).toBe(true);

    await act(async () =>
      requests.get(secondDate).resolve([occupancy(secondDate, 4)]),
    );
    await act(async () => {
      if (outcome === "rejects") {
        requests.get(firstDate).reject(new Error("Old request failed."));
      } else {
        requests.get(firstDate).resolve([occupancy(firstDate, 1)]);
      }
    });

    expect(result.current.occupancyError).toBe("");

    expect(result.current.occupancyBySlotId.get(lunch.id)).toEqual(
      occupancy(secondDate, 4),
    );
    expect(result.current.isLoadingOccupancy).toBe(false);
  },
);

it("ignores an older occupancy request failure after a newer date succeeds", async () => {
  mockConfiguration();
  const requests = new Map();
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(
    (date) => new Promise((resolve, reject) => {
      requests.set(date, { resolve, reject });
    }),
  );

  const { result } = renderHook(() => useStaffCapacity());
  act(() => result.current.changeSelectedDate(lunch.slotDate));
  await waitFor(() => expect(requests.has(lunch.slotDate)).toBe(true));

  const nextDate = "2092-12-03";
  act(() => result.current.changeSelectedDate(nextDate));
  await waitFor(() => expect(requests.has(nextDate)).toBe(true));
  await act(async () => requests.get(nextDate).resolve([occupancy(nextDate, 4)]));
  await act(async () => requests.get(lunch.slotDate).reject(new Error("Old failure")));

  expect(result.current.occupancyError).toBe("");
  expect(result.current.occupancyBySlotId.get(lunch.id))
    .toEqual(occupancy(nextDate, 4));
});

it("refreshes the per-slot totals and table detail after saving assignments", async () => {
  mockConfiguration();
  let assigned = false;

  const getOccupancy = vi
    .spyOn(CapacityAPI, "getOccupancy")
    .mockImplementation(async (date) => [occupancy(date, 0, assigned ? 6 : 0)]);

  const save = vi
    .spyOn(CapacityAPI, "saveMealSlotTables")
    .mockImplementation(async () => {
      assigned = true;
      return { tables: [table] };
    });

  const { result } = renderHook(() => useStaffCapacity());

  act(() => result.current.changeSelectedDate(lunch.slotDate));
  await waitFor(() => {
    expect(
      result.current.occupancyBySlotId?.get(lunch.id)?.totalConfiguredSeats,
    ).toBe(0);
  });

  const callsBeforeSave = getOccupancy.mock.calls.length;
  act(() => result.current.openAssignmentModal(lunch));
  act(() => result.current.toggleTableAssignment(table.id));
  await act(async () => result.current.saveAssignments());

  expect(save).toHaveBeenCalledWith(lunch.id, [table.id]);
  expect(getOccupancy).toHaveBeenCalledTimes(callsBeforeSave + 1);
  expect(result.current.occupancyBySlotId.get(lunch.id)).toEqual(
    occupancy(lunch.slotDate, 0),
  );
});

it("reports an occupancy request failure without showing the previous date's totals", async () => {
  mockConfiguration();
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(async (date) => {
    if (date === "2092-12-03") throw new Error("Occupancy unavailable.");
    return [occupancy(date, 2)];
  });

  const { result } = renderHook(() => useStaffCapacity());

  act(() => result.current.changeSelectedDate(lunch.slotDate));
  await waitFor(() => {
    expect(
      result.current.occupancyBySlotId?.get(lunch.id)?.totalBookedSeats,
    ).toBe(2);
  });

  act(() => result.current.changeSelectedDate("2092-12-03"));
  await waitFor(() => {
    expect(result.current.occupancyError).toBe("Occupancy unavailable.");
  });

  expect(result.current.isLoadingOccupancy).toBe(false);
  expect(result.current.occupancyBySlotId.size).toBe(0);
});
