import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  closeLapsedWaitingListRequests: vi.fn(),
  createWaitingListOffers: vi.fn(),
  listWaitingListSlots: vi.fn(),
  sendBookingConfirmationEmail: vi.fn(),
}));

vi.mock("../../dao/waiting-list-dao.js", () => mocks);
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: mocks.sendBookingConfirmationEmail,
}));

import {
  processWaitingListAfterCapacityChange,
  processWaitingListBeforeBooking,
  processWaitingListSlot,
  startWaitingListProcessing,
} from "../../services/waiting-list-service.js";
import { buildWaitingListOfferEmail } from "../../services/waiting-list-offer-content.js";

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

it("rejects incomplete waiting list offer email data", () => {
  expect(() => buildWaitingListOfferEmail({
    requestId: 7,
    hikerName: "Test Hiker",
    hikerEmail: "",
    bookingDate: lunch.bookingDate,
    slotName: "Lunch",
    slotStartTime: "12:00",
    partySize: 2,
    offerDeadline: "2099-06-17T10:00:00Z",
  })).toThrow("Complete waiting-list offer details are required.");
});

it("describes a single seat and plain-text dietary requirements in an offer", () => {
  const input = {
    requestId: 7,
    hikerName: "Test Hiker",
    hikerEmail: "hiker@example.test",
    bookingDate: lunch.bookingDate,
    slotName: "Lunch",
    slotStartTime: "12:00",
    slotEndTime: "13:00",
    partySize: 1,
    offerDeadline: "2099-06-17T10:00:00Z",
    allocations: [{ tableName: "Table A", seatsReserved: 1 }],
    dietaryRequirements: "No onions",
  };
  const email = buildWaitingListOfferEmail(input);

  expect(email.html).toContain("/my-bookings?waitingListId=7");
  expect(email.text).toContain("/my-bookings?waitingListId=7");
  expect(email.text).toContain("Table A: 1 seat");
  expect(email.text).toContain("Dietary requirements:\nNo onions");
  const allergy = buildWaitingListOfferEmail({
    ...input,
    dietaryRequirements: JSON.stringify([{ description: "Nuts", hasAllergies: true }]),
  });
  expect(allergy.text).toContain("[FOOD ALLERGY] Nuts");
});

it("keeps an offer without an email address without trying to send it", async () => {
  const offer = { id: 7, hikerEmail: null };
  mocks.createWaitingListOffers.mockResolvedValueOnce([offer]);

  await expect(processWaitingListSlot(lunch.bookingDate, lunch.slotId))
    .resolves.toEqual([offer]);
  expect(mocks.sendBookingConfirmationEmail).not.toHaveBeenCalled();
});

it.each([
  ["a missing date", undefined, lunch.slotId],
  ["a slot ID sent as text", lunch.bookingDate, "1"],
])("leaves %s to the booking validation", async (_input, bookingDate, slotId) => {
  await expect(processWaitingListBeforeBooking(bookingDate, slotId))
    .resolves.toBeUndefined();
  expect(mocks.closeLapsedWaitingListRequests).not.toHaveBeenCalled();
  expect(mocks.createWaitingListOffers).not.toHaveBeenCalled();
});

it("reports a waiting list error without stopping the booking", async () => {
  const failure = new Error("Database unavailable");
  mocks.closeLapsedWaitingListRequests.mockRejectedValueOnce(failure);

  await expect(processWaitingListBeforeBooking(lunch.bookingDate, lunch.slotId))
    .resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "The waiting list for meal slot 1 could not be processed before a booking:",
    failure,
  );
});

it("reports a waiting list error without rejecting a committed capacity change", async () => {
  const failure = new Error("Database unavailable");
  mocks.closeLapsedWaitingListRequests.mockRejectedValueOnce(failure);

  await expect(processWaitingListAfterCapacityChange(lunch.bookingDate, lunch.slotId))
    .resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "A capacity change was saved, but the waiting list for meal slot 1 could not be processed:",
    failure,
  );
  expect(mocks.createWaitingListOffers).not.toHaveBeenCalled();
});
