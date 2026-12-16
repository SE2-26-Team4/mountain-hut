import { expect, it, vi } from "vitest";

vi.mock("../../db.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    withTransaction: (callback) => callback({
      allAsync: vi.fn().mockResolvedValue([{ id: 1 }]),
      getAsync: vi.fn().mockResolvedValue(undefined),
    }),
  };
});

import { listWaitingListRequests } from "../../dao/waiting-list-dao.js";

it("omits a request that cannot be read while listing", async () => {
  await expect(listWaitingListRequests(1)).resolves.toEqual([]);
});
