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
import { sendBookingConfirmationEmail } from "./booking-confirmation-service.js";
import { buildWaitingListOfferEmail } from "./waiting-list-offer-content.js";
import { withSlotNotificationLock } from "./slot-notification-lock.js";

/**
 * @typedef {import('../dao/waiting-list-dao.js').WaitingListRequest} WaitingListRequest
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 */

// A slot is also processed before its seats are booked or requested, so lapsed
// offers cannot leak seats: this interval only delays the next notification
// when nobody books in the meantime.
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

  // Seats of a lapsed offer belong to the requests already waiting.
  await processWaitingListBeforeBooking(bookingDate, slotId);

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
  return withdrawAndProcessNextOffer(hikerId, requestId);
}

/**
 * Withdraws an owner's active request, then reprocesses its slot.
 * Processing errors cannot undo the committed withdrawal.
 *
 * @param {number} hikerId
 * @param {number} requestId
 * @returns {Promise<WaitingListRequest>}
 */
async function withdrawAndProcessNextOffer(hikerId, requestId) {
  const withdrawn = await withdrawWaitingListRequest(hikerId, requestId);

  // [REQUIREMENT] MH-16: A withdrawn offer releases its seats for the next request.
  // The slot is processed after every withdrawal: an offer can be saved for
  // the request just before it is withdrawn, and processing only acts on
  // seats that are actually free.
  await processWaitingListAfterCapacityChange(
    withdrawn.bookingDate,
    withdrawn.slotId,
  );

  return withdrawn;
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
 * Inactive slots receive no offers, even if closure occurs between the two
 * DAO operations, but their requests still close when the meal starts.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<WaitingListRequest[]>} The offers created by this run.
 */
export async function processWaitingListSlot(bookingDate, slotId) {
  return withSlotNotificationLock(slotId, () =>
    processWaitingListSlotAndNotify(bookingDate, slotId),
  );
}

/**
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<WaitingListRequest[]>}
 */
async function processWaitingListSlotAndNotify(bookingDate, slotId) {
  await closeLapsedWaitingListRequests(bookingDate, slotId);

  // [REQUIREMENT] MH-16: When an offer expires, the next person is retrieved from the waiting list.
  const offers = await createWaitingListOffers(bookingDate, slotId);

  for (const offer of offers) {
    if (!offer.hikerEmail) continue;

    try {
      await sendBookingConfirmationEmail(
        buildWaitingListOfferEmail({
          requestId: offer.id,
          hikerName: offer.hikerName,
          hikerEmail: offer.hikerEmail,
          bookingDate: offer.bookingDate,
          slotName: offer.slotName,
          slotStartTime: offer.slotStartTime,
          slotEndTime: offer.slotEndTime,
          allocations: offer.allocations,
          dietaryRequirements: offer.dietaryRequirements,
          specialRequests: offer.specialRequests,
          partySize: offer.partySize,
          offerDeadline: offer.offerDeadline,
        }),
      );
    } catch (error) {
      // The offer and its table hold were committed before notification.
      console.error(
        `Waiting-list offer ${offer.id} was saved, but its email could not be sent:`,
        error,
      );
    }
  }

  return offers;
}

/**
 * Reprocesses a slot after a committed booking change without turning a
 * secondary waiting-list failure into a failed booking response.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<void>}
 */
export async function processWaitingListAfterCapacityChange(
  bookingDate,
  slotId,
) {
  try {
    await processWaitingListSlot(bookingDate, slotId);
  } catch (error) {
    console.error(
      `A capacity change was saved, but the waiting list for meal slot ${slotId} could not be processed:`,
      error,
    );
  }
}

/**
 * Offers the seats of lapsed offers to the next waiting requests before a
 * booking or a new request reads the free seats of a meal slot. Otherwise,
 * once an offer passes its deadline, its seats would look free to anyone
 * until the periodic processing.
 *
 * Input of the wrong type is left to the booking validation; other unknown
 * values match no slot. A processing failure does not stop the booking.
 *
 * @param {unknown} bookingDate
 * @param {unknown} slotId
 * @returns {Promise<void>}
 */
export async function processWaitingListBeforeBooking(bookingDate, slotId) {
  if (typeof bookingDate !== "string" || typeof slotId !== "number") return;

  // [REQUIREMENT] MH-16: In case of no acceptance within the deadline, a next person from the waiting list is retrieved.
  try {
    await processWaitingListSlot(bookingDate, slotId);
  } catch (error) {
    console.error(
      `The waiting list for meal slot ${slotId} could not be processed before a booking:`,
      error,
    );
  }
}

/**
 * Updates the waiting lists of all meal slots. Errors are logged instead of
 * thrown, so that one slot does not stop the others or the server, and a
 * committed capacity change is never reported as failed.
 *
 * @returns {Promise<void>}
 */
export async function processAllWaitingLists() {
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
