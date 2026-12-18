import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  allAsync: vi.fn(),
  getAsync: vi.fn(),
  runAsync: vi.fn(),
}));

vi.mock("../../db.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    withTransaction: (callback) => callback(db),
  };
});

import {
  createWaitingListRequest,
  listWaitingListRequests,
} from "../../dao/waiting-list-dao.js";

beforeEach(() => {
  vi.resetAllMocks();
});

it("omits a request that cannot be read while listing", async () => {
  db.allAsync.mockResolvedValue([{ id: 1 }]);
  db.getAsync.mockResolvedValue(undefined);

  await expect(listWaitingListRequests(1)).resolves.toEqual([]);
});

it("rejects a stored meal time that is not valid in the hut time zone", async () => {
  db.getAsync
    .mockResolvedValueOnce({ id: 7 })
    .mockResolvedValueOnce({ startTime: "invalid" });

  await expect(
    createWaitingListRequest({
      hikerId: 7,
      bookingDate: "2099-12-30",
      slotId: 1,
      partySize: 2,
      dietaryRequirements: "",
    }),
  ).rejects.toMatchObject({
    code: "INVALID_BOOKING",
    message: "The selected meal time is not valid in the hut time zone.",
  });

  // The request is rejected before seats are read or anything is saved.
  expect(db.allAsync).not.toHaveBeenCalled();
  expect(db.runAsync).not.toHaveBeenCalled();
});
