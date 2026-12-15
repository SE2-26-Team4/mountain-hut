import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  closeLapsedWaitingListRequests: vi.fn(),
  createWaitingListOffers: vi.fn(),
  listWaitingListSlots: vi.fn(),
}));

vi.mock("../../dao/waiting-list-dao.js", () => mocks);

import { startWaitingListProcessing } from "../../services/waiting-list-service.js";

const lunch = { bookingDate: "2099-06-17", slotId: 1 };
const dinner = { bookingDate: "2099-06-17", slotId: 2 };

let timer;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.listWaitingListSlots.mockResolvedValue([lunch, dinner]);
  mocks.createWaitingListOffers.mockResolvedValue([]);
});

afterEach(() => {
  clearInterval(timer);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("processes every waiting list at startup and then once a minute", async () => {
  timer = await startWaitingListProcessing();

  for (const step of [
    mocks.closeLapsedWaitingListRequests,
    mocks.createWaitingListOffers,
  ]) {
    expect(step.mock.calls).toEqual([
      [lunch.bookingDate, lunch.slotId],
      [dinner.bookingDate, dinner.slotId],
    ]);
  }

  await vi.advanceTimersByTimeAsync(59_999);
  expect(mocks.listWaitingListSlots).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.listWaitingListSlots).toHaveBeenCalledTimes(2);
  expect(mocks.createWaitingListOffers).toHaveBeenCalledTimes(4);
});

it("continues with the other slots when one fails", async () => {
  const failure = new Error("slot failure");
  mocks.closeLapsedWaitingListRequests.mockRejectedValueOnce(failure);

  timer = await startWaitingListProcessing();

  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "Could not process the waiting list of meal slot 1:",
    failure,
  );
  expect(mocks.createWaitingListOffers.mock.calls).toEqual([
    [dinner.bookingDate, dinner.slotId],
  ]);
});

it("starts and retries later when the waiting lists cannot be read", async () => {
  const failure = new Error("database failure");
  mocks.listWaitingListSlots.mockRejectedValueOnce(failure);

  timer = await startWaitingListProcessing(1000);

  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "Could not read the waiting lists:",
    failure,
  );
  expect(mocks.createWaitingListOffers).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1000);
  expect(mocks.createWaitingListOffers).toHaveBeenCalledTimes(2);
});
