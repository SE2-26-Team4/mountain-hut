import {
  getMealSlotAvailability,
  validateWaitingListBooking,
} from "./booking-service.js";
import { BookingError } from "../dao/booking-dao.js";
import {
  createWaitingListRequest,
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

  // The available seats already exclude those held by pending offers.
  if (availability.totalAvailableSeats >= partySize) {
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
