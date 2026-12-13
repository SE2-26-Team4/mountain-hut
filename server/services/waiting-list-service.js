import {
  getMealSlotAvailability,
  validateWaitingListBooking,
} from "./booking-service.js";
import { BookingError } from "../dao/booking-dao.js";
import {
  createWaitingListRequest,
  listActiveWaitingListHolds,
  listWaitingListRequests,
  withdrawWaitingListRequest,
} from "../dao/waiting-list-dao.js";

/**
 * @typedef {import('../dao/waiting-list-dao.js').WaitingListRequest} WaitingListRequest
 */

/**
 * @param {unknown} value
 * @param {string} label
 */
function validateId(value, label) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new BookingError("INVALID_BOOKING", `A valid ${label} is required.`);
  }
}

/**
 * Checks whether current free seats can accommodate a party after accounting
 * for any unexpired offers already holding table seats.
 *
 * @param {{ tables: { id: number, availableSeats: number }[] }} availability
 * @param {{ tableId: number, seatsReserved: number }[]} holds
 * @param {number} partySize
 */
function canAccommodateParty(availability, holds, partySize) {
  const heldByTable = new Map(
    holds.map(({ tableId, seatsReserved }) => [tableId, seatsReserved]),
  );
  const availableSeats = availability.tables
    .map(
      ({ id, availableSeats: freeSeats }) =>
        Math.max(0, freeSeats - (heldByTable.get(id) ?? 0)),
    )
    .sort((a, b) => b - a);

  let seats = 0;
  for (const freeSeats of availableSeats) {
    seats += freeSeats;
    if (seats >= partySize) return true;
  }
  return false;
}

/**
 * Joins the authenticated hiker to a full meal slot's waiting list.
 * The server rechecks booking availability before saving; joining never
 * reserves seats.
 *
 * @param {{ hikerId: number, bookingDate: string, slotId: number,
 *   partySize: number, dietaryRequirements?: string,
 *   specialRequests?: string }} input
 * @returns {Promise<WaitingListRequest>}
 */
export async function joinWaitingList({
  hikerId,
  bookingDate,
  slotId,
  partySize,
  dietaryRequirements = "",
  specialRequests = "",
}) {
  validateId(hikerId, "hiker ID");
  validateWaitingListBooking(
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements,
    specialRequests,
  );

  const availability = await getMealSlotAvailability(bookingDate, slotId);
  if (!availability) {
    throw new BookingError(
      "INVALID_BOOKING",
      "The selected meal service is not available.",
    );
  }

  const holds = await listActiveWaitingListHolds(bookingDate, slotId);
  if (canAccommodateParty(availability, holds, partySize)) {
    throw new BookingError(
      "WAITING_LIST_NOT_NEEDED",
      "There are still enough seats available for this party.",
    );
  }

  return createWaitingListRequest({
    hikerId,
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements: dietaryRequirements.trim(),
    specialRequests: specialRequests.trim(),
  });
}

/**
 * Lists waiting-list requests belonging only to the specified hiker.
 *
 * @param {number} hikerId
 * @returns {Promise<WaitingListRequest[]>}
 */
export function getWaitingListRequests(hikerId) {
  validateId(hikerId, "hiker ID");
  return listWaitingListRequests(hikerId);
}

/**
 * Withdraws the specified hiker's active request and releases offer holds.
 *
 * @param {number} hikerId
 * @param {number} requestId
 * @returns {Promise<WaitingListRequest>}
 */
export function withdrawFromWaitingList(hikerId, requestId) {
  validateId(hikerId, "hiker ID");
  validateId(requestId, "waiting-list request ID");
  return withdrawWaitingListRequest(hikerId, requestId);
}
