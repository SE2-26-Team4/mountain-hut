import {
  getMealSlotAvailability,
  validateWaitingListBooking,
} from "./booking-service.js";
import { BookingError } from "../dao/booking-dao.js";
import {
  acceptWaitingListOffer,
  closeLapsedWaitingListRequests,
  createWaitingListOffers,
  createWaitingListRequest,
  listWaitingListRequests,
  listWaitingListSlots,
  withdrawWaitingListRequest,
} from "../dao/waiting-list-dao.js";

/**
 * @typedef {import('../dao/waiting-list-dao.js').WaitingListRequest} WaitingListRequest
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 */

// Deadlines are also checked when seats are booked or an offer is accepted, so
// this only delays the offer to the next hiker.
const PROCESSING_INTERVAL_MS = 60 * 1000;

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

/**
 * Accepts the specified hiker's pending offer.
 *
 * @param {number} hikerId
 * @param {number} requestId
 * @returns {Promise<BookingDTO>} The confirmed booking that replaces the offer.
 */
export function acceptOffer(hikerId, requestId) {
  validateId(hikerId, "hiker ID");
  validateId(requestId, "waiting-list request ID");
  return acceptWaitingListOffer(hikerId, requestId);
}

/* PROCESSING */

/**
 * Updates the waiting list of a meal slot: closes the lapsed requests, then
 * offers the free seats to the next ones. It can run at any time and as often
 * as needed, because it only acts on what has changed since the last run.
 * Both DAO operations ignore closed slots, even if closure occurs between them.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<WaitingListRequest[]>} The offers created by this run.
 */
export async function processWaitingListSlot(bookingDate, slotId) {
  await closeLapsedWaitingListRequests(bookingDate, slotId);

  // [REQUIREMENT] MH-16: When an offer expires, the next person is retrieved from the waiting list.
  return createWaitingListOffers(bookingDate, slotId);
}

/**
 * Updates the waiting lists of all meal slots. Errors are logged instead of
 * thrown, so that one slot does not stop the others or the server.
 *
 * @returns {Promise<void>}
 */
async function processAllWaitingLists() {
  try {
    for (const { bookingDate, slotId } of await listWaitingListSlots()) {
      try {
        await processWaitingListSlot(bookingDate, slotId);
      } catch (error) {
        console.error(
          `Could not process the waiting list of meal slot ${slotId}:`,
          error,
        );
      }
    }
  } catch (error) {
    console.error("Could not read the waiting lists:", error);
  }
}

/**
 * Processes the saved waiting lists immediately, to recover what lapsed while
 * the server was stopped, and then periodically.
 *
 * @param {number} [intervalMs]
 * @returns {Promise<ReturnType<typeof setInterval>>} The periodic timer.
 */
export async function startWaitingListProcessing(
  intervalMs = PROCESSING_INTERVAL_MS,
) {
  await processAllWaitingLists();
  return setInterval(processAllWaitingLists, intervalMs);
}
