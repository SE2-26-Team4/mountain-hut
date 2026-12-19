import { withTransaction } from "../db.js";
import {
  getBookingDeadline,
  getMealStartTimestamp,
  getWaitingListOfferDeadline,
} from "../services/booking-time.js";
import {
  ACTIVE_HOLD_CONDITION,
  allocateTables,
  BookingError,
  readAvailableTables,
  readBooking,
  readHeldSeats,
} from "./booking-dao.js";

/**
 * @typedef {import('../db.js').TransactionQueries} TransactionQueries
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 */

/**
 * @typedef {Object} WaitingListRequest
 * @property {number} id
 * @property {number} hikerId
 * @property {string} bookingDate
 * @property {number} slotId
 * @property {string} slotName
 * @property {string} slotStartTime
 * @property {string} slotEndTime
 * @property {string} hikerName
 * @property {string | null} hikerEmail
 * @property {number} partySize
 * @property {string} dietaryRequirements
 * @property {string} specialRequests
 * @property {number} requestOrder
 * @property {'waiting' | 'offered' | 'accepted' | 'expired' | 'cancelled'} status
 * @property {string | null} offerDeadline
 * @property {{ tableId: number, tableName: string, seatsReserved: number }[]} allocations
 */

/**
 * Reads a request and its current temporary table holds.
 *
 * @param {TransactionQueries} queries
 * @param {number} requestId
 * @param {number} hikerId
 * @returns {Promise<WaitingListRequest | null>}
 */
async function readRequest(queries, requestId, hikerId) {
  const request = await queries.getAsync(
    `SELECT r.id,
            r.hiker_id AS hikerId,
            r.booking_date AS bookingDate,
            r.slot_id AS slotId,
            s.name AS slotName,
            s.start_time AS slotStartTime,
            s.end_time AS slotEndTime,
            u.full_name AS hikerName,
            u.email AS hikerEmail,
            r.party_size AS partySize,
            r.dietary_requirements AS dietaryRequirements,
            r.special_requests AS specialRequests,
            r.request_order AS requestOrder,
            r.status,
            r.offer_deadline AS offerDeadline
     FROM waiting_list_requests AS r
     JOIN meal_slots AS s ON s.id = r.slot_id
     JOIN users AS u ON u.id = r.hiker_id
     WHERE r.id = ? AND r.hiker_id = ?`,
    [requestId, hikerId],
  );

  if (!request) return null;

  const allocations = await queries.allAsync(
    `SELECT a.table_id AS tableId,
            t.name AS tableName,
            a.seats_reserved AS seatsReserved
     FROM waiting_list_table_allocations AS a
     JOIN dining_tables AS t ON t.id = a.table_id
     WHERE a.request_id = ?
     ORDER BY a.table_id`,
    [requestId],
  );

  return { ...request, allocations };
}

/**
 * Counts the free seats of a meal slot, net of bookings and pending offers.
 *
 * @param {{ availableSeats: number }[]} tables
 * @returns {number}
 */
function countAvailableSeats(tables) {
  return tables.reduce((total, table) => total + table.availableSeats, 0);
}

/**
 * Rejects a hiker who already has a confirmed booking for the meal.
 *
 * @param {TransactionQueries} queries
 * @param {number} hikerId
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<void>}
 */
async function assertNoConfirmedBooking(
  queries,
  hikerId,
  bookingDate,
  slotId,
) {
  const confirmedBooking = await queries.getAsync(
    `SELECT id FROM bookings
     WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?
       AND status = 'confirmed'
     LIMIT 1`,
    [hikerId, bookingDate, slotId],
  );
  if (confirmedBooking) {
    throw new BookingError(
      "DUPLICATE_BOOKING",
      "You already have a confirmed booking for this date and meal service.",
    );
  }
}

/**
 * Adds a request after rechecking ownership, duplicates, the booking window
 * and slot capacity. A joining request never allocates or holds seats.
 *
 * @param {{ hikerId: number, bookingDate: string, slotId: number,
 *   partySize: number, dietaryRequirements: string,
 *   specialRequests?: string }} input
 * @returns {Promise<WaitingListRequest>}
 */
export async function createWaitingListRequest({
  hikerId,
  bookingDate,
  slotId,
  partySize,
  dietaryRequirements,
  specialRequests = "",
}) {
  return withTransaction(async (queries) => {
    const hiker = await queries.getAsync(
      "SELECT id FROM users WHERE id = ? AND role = 'hiker'",
      [hikerId],
    );
    if (!hiker) {
      throw new BookingError("HIKER_NOT_FOUND", "The requested hiker was not found.");
    }

    const slot = await queries.getAsync(
      `SELECT start_time AS startTime FROM meal_slots
       WHERE id = ? AND slot_date = ? AND is_active = 1`,
      [slotId, bookingDate],
    );
    if (!slot) {
      throw new BookingError(
        "INVALID_BOOKING",
        "The selected meal service is not available.",
      );
    }

    let joinDeadline;
    try {
      joinDeadline = getBookingDeadline(bookingDate, slot.startTime);
    } catch {
      throw new BookingError(
        "INVALID_BOOKING",
        "The selected meal time is not valid in the hut time zone.",
      );
    }

    // [REQUIREMENT] MH-01: A hiker can reserve a seat up to 2 hours before the due time.
    // A waiting-list request is a reservation put on hold, so it follows the same limit.
    if (Date.now() > joinDeadline) {
      throw new BookingError(
        "BOOKING_TOO_LATE",
        "The waiting list closes two hours before the meal service starts.",
      );
    }

    const tables = await readAvailableTables(queries, bookingDate, slotId);
    if (countAvailableSeats(tables) >= partySize) {
      throw new BookingError(
        "WAITING_LIST_NOT_NEEDED",
        "There are still enough seats available for this party.",
      );
    }

    // [REQUIREMENT] MH-16: Offers go to requests that match the seats available.
    // A party larger than all the active seats of the slot would never match.
    const { totalSeats } = await queries.getAsync(
      `SELECT COALESCE(SUM(t.seat_count), 0) AS totalSeats
       FROM slot_tables AS st
       JOIN dining_tables AS t ON t.id = st.table_id
       WHERE st.slot_id = ? AND t.is_active = 1`,
      [slotId],
    );
    if (partySize > totalSeats) {
      throw new BookingError(
        "NO_AVAILABILITY",
        "This meal service does not have enough seats for this party, even if all of them become free.",
      );
    }

    await assertNoConfirmedBooking(queries, hikerId, bookingDate, slotId);

    const activeRequest = await queries.getAsync(
      `SELECT id FROM waiting_list_requests
       WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?
         AND status IN ('waiting', 'offered')
       LIMIT 1`,
      [hikerId, bookingDate, slotId],
    );
    if (activeRequest) {
      throw new BookingError(
        "DUPLICATE_WAITING_LIST_REQUEST",
        "You already have an active waiting-list request for this date and meal service.",
      );
    }

    const order = await queries.getAsync(
      `SELECT COALESCE(MAX(request_order), 0) + 1 AS requestOrder
       FROM waiting_list_requests
       WHERE booking_date = ? AND slot_id = ?`,
      [bookingDate, slotId],
    );

    const inserted = await queries.runAsync(
      `INSERT INTO waiting_list_requests (
         hiker_id, booking_date, slot_id, party_size,
         dietary_requirements, special_requests, request_order, status
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting')`,
      [
        hikerId,
        bookingDate,
        slotId,
        partySize,
        dietaryRequirements,
        specialRequests,
        order.requestOrder,
      ],
    );

    const request = await readRequest(queries, inserted.lastID, hikerId);
    if (!request) {
      throw new Error("Waiting-list request could not be read after insertion.");
    }
    return request;
  });
}

/**
 * Lists only the authenticated hiker's waiting-list requests.
 *
 * @param {number} hikerId
 * @returns {Promise<WaitingListRequest[]>}
 */
export async function listWaitingListRequests(hikerId) {
  return withTransaction(async (queries) => {
    const rows = await queries.allAsync(
      `SELECT id
       FROM waiting_list_requests
       WHERE hiker_id = ?
       ORDER BY booking_date, slot_id, request_order`,
      [hikerId],
    );
    /** @type {WaitingListRequest[]} */
    const requests = [];
    for (const { id } of rows) {
      const request = await readRequest(queries, id, hikerId);
      if (request) requests.push(request);
    }
    return requests;
  });
}

/**
 * Returns outstanding table holds for offered requests in a meal slot.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<{ tableId: number, seatsReserved: number }[]>}
 */
export async function listActiveWaitingListHolds(bookingDate, slotId) {
  return withTransaction((queries) =>
    readHeldSeats(queries, bookingDate, slotId),
  );
}

/**
 * Offers the free seats of a meal slot to the waiting requests that fit and
 * holds the seats of each offer until its deadline.
 *
 * The selection, the table allocation and the holds share one transaction, so
 * a concurrent booking or offer cannot take the same seats. Calling it again
 * only offers the seats that are still free: pending offers are kept.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<WaitingListRequest[]>} The new offers, in priority order.
 */
export async function createWaitingListOffers(bookingDate, slotId) {
  return withTransaction(async (queries) => {
    const slot = await queries.getAsync(
      `SELECT start_time AS startTime FROM meal_slots
       WHERE id = ? AND slot_date = ? AND is_active = 1`,
      [slotId, bookingDate],
    );

    if (!slot) return [];

    const now = Date.now();
    const deadline = getWaitingListOfferDeadline(
      bookingDate,
      slot.startTime,
      now,
    );

    // The deadline is already over only when the service has started.
    if (deadline <= now) return [];

    // [REQUIREMENT] MH-16: Select the suitable request with the most seats; the earliest one wins a tie.
    // A hiker who has booked this meal in the meantime could not accept the
    // offer, so that request does not hold seats.
    /** @type {{ id: number, hikerId: number, partySize: number }[]} */
    const candidates = await queries.allAsync(
      `SELECT r.id, r.hiker_id AS hikerId, r.party_size AS partySize
       FROM waiting_list_requests AS r
       WHERE r.booking_date = ? AND r.slot_id = ? AND r.status = 'waiting'
         AND NOT EXISTS (
           SELECT 1 FROM bookings AS b
           WHERE b.hiker_id = r.hiker_id
             AND b.booking_date = r.booking_date
             AND b.slot_id = r.slot_id
             AND b.status = 'confirmed'
         )
       ORDER BY r.party_size DESC, r.request_order`,
      [bookingDate, slotId],
    );

    /** @type {WaitingListRequest[]} */
    const offers = [];

    // [REQUIREMENT] MH-16: Multiple offers can be pending while their parties fit in the free seats.
    // Free seats only decrease, so a party that does not fit now cannot fit
    // later and one pass over the candidates is enough.
    for (const { id, hikerId, partySize } of candidates) {
      const tables = await readAvailableTables(queries, bookingDate, slotId);
      if (countAvailableSeats(tables) < partySize) continue;

      await queries.runAsync(
        `UPDATE waiting_list_requests
         SET status = 'offered', offer_deadline = ?
         WHERE id = ?`,
        [new Date(deadline).toISOString(), id],
      );

      for (const allocation of allocateTables(tables, partySize)) {
        await queries.runAsync(
          `INSERT INTO waiting_list_table_allocations
             (request_id, table_id, seats_reserved)
           VALUES (?, ?, ?)`,
          [id, allocation.tableId, allocation.seatsReserved],
        );
      }

      // The request was just updated in this transaction, so it exists.
      offers.push(
        /** @type {WaitingListRequest} */ (
          await readRequest(queries, id, hikerId)
        ),
      );
    }

    return offers;
  });
}

/**
 * Converts a hiker's pending offer into a confirmed booking.
 *
 * The booking takes over the held seats in the same transaction, so they are
 * never free in between. An offer is valid exactly as long as it holds its
 * seats: its deadline is the earlier of six hours and the meal start.
 *
 * @param {number} hikerId
 * @param {number} requestId
 * @returns {Promise<BookingDTO>}
 */
export async function acceptWaitingListOffer(hikerId, requestId) {
  return withTransaction(async (queries) => {
    const request = await queries.getAsync(
      `SELECT r.booking_date AS bookingDate, r.slot_id AS slotId, r.status,
              s.is_active AS isActive, s.slot_date AS slotDate,
              (${ACTIVE_HOLD_CONDITION}) AS isOfferValid
       FROM waiting_list_requests AS r
       JOIN meal_slots AS s ON s.id = r.slot_id
       WHERE r.id = ? AND r.hiker_id = ?`,
      [new Date().toISOString(), requestId, hikerId],
    );

    if (!request) {
      throw new BookingError(
        "WAITING_LIST_REQUEST_NOT_FOUND",
        "The waiting-list request was not found.",
      );
    }

    // [REQUIREMENT] MH-16: An offer cannot be accepted after its deadline, even before it is marked as expired.
    if (!request.isOfferValid) {
      throw ["offered", "expired"].includes(request.status)
        ? new BookingError(
            "WAITING_LIST_OFFER_EXPIRED",
            "The deadline to accept this offer has passed.",
          )
        : new BookingError(
            "WAITING_LIST_OFFER_NOT_PENDING",
            "This waiting-list request has no offer to accept.",
          );
    }

    if (!request.isActive || request.slotDate !== request.bookingDate) {
      throw new BookingError("SLOT_INACTIVE", "This meal slot is not available.");
    }

    await assertNoConfirmedBooking(
      queries,
      hikerId,
      request.bookingDate,
      request.slotId,
    );

    // [REQUIREMENT] MH-16: The accepted request becomes a booking with the same details and the seats kept for it.
    const { lastID: bookingId } = await queries.runAsync(
      `INSERT INTO bookings (
         hiker_id, booking_date, slot_id, party_size,
         dietary_requirements, special_requests
       )
       SELECT hiker_id, booking_date, slot_id, party_size,
              dietary_requirements, special_requests
       FROM waiting_list_requests
       WHERE id = ?`,
      [requestId],
    );
    await queries.runAsync(
      `INSERT INTO booking_table_allocations (
         booking_id, table_id, seats_reserved
       )
       SELECT ?, table_id, seats_reserved
       FROM waiting_list_table_allocations
       WHERE request_id = ?`,
      [bookingId, requestId],
    );
    await queries.runAsync(
      "UPDATE waiting_list_requests SET status = 'accepted' WHERE id = ?",
      [requestId],
    );
    await queries.runAsync(
      "DELETE FROM waiting_list_table_allocations WHERE request_id = ?",
      [requestId],
    );

    // The booking was just inserted in this transaction, so it exists.
    return /** @type {BookingDTO} */ (await readBooking(queries, bookingId));
  });
}

/**
 * Lists the meal slots that still have waiting requests or pending offers.
 * Inactive slots are included: their requests must still close when the meal
 * starts, even though they receive no offers.
 *
 * @returns {Promise<{ bookingDate: string, slotId: number }[]>}
 */
export async function listWaitingListSlots() {
  return withTransaction(({ allAsync }) =>
    allAsync(
      `SELECT DISTINCT r.booking_date AS bookingDate, r.slot_id AS slotId
       FROM waiting_list_requests AS r
       JOIN meal_slots AS s ON s.id = r.slot_id AND s.slot_date = r.booking_date
       WHERE r.status IN ('waiting', 'offered')
       ORDER BY r.booking_date, r.slot_id`,
    ),
  );
}

/**
 * Cancels active requests and releases their holds inside the caller's transaction.
 *
 * @param {TransactionQueries} queries
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<void>}
 */
export async function cancelWaitingListForSlot(queries, bookingDate, slotId) {
  await queries.runAsync(
    `DELETE FROM waiting_list_table_allocations
     WHERE request_id IN (
       SELECT id FROM waiting_list_requests
       WHERE booking_date = ? AND slot_id = ? AND status IN ('waiting', 'offered')
     )`,
    [bookingDate, slotId],
  );
  await queries.runAsync(
    `UPDATE waiting_list_requests
     SET status = 'cancelled', offer_deadline = NULL
     WHERE booking_date = ? AND slot_id = ? AND status IN ('waiting', 'offered')`,
    [bookingDate, slotId],
  );
}

/**
 * Closes the requests of a meal slot that can no longer lead to a booking and
 * releases their holds. Before the meal starts these are the offers past their
 * deadline; from the meal start onwards, all the remaining requests.
 * Inactive slots are processed too, so that their requests do not stay open
 * after the meal; a closed slot has no open requests left.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<void>}
 */
export async function closeLapsedWaitingListRequests(bookingDate, slotId) {
  return withTransaction(async (queries) => {
    const slot = await queries.getAsync(
      `SELECT start_time AS startTime FROM meal_slots
       WHERE id = ? AND slot_date = ?`,
      [slotId, bookingDate],
    );

    // Missing slots, or slots moved to another date, must not be processed.
    if (!slot) return;

    const now = Date.now();

    if (getMealStartTimestamp(bookingDate, slot.startTime) <= now) {
      // [REQUIREMENT] MH-16: When the meal slot starts, all waiting requests and pending offers are cancelled.
      await cancelWaitingListForSlot(queries, bookingDate, slotId);
    } else {
      // [REQUIREMENT] MH-16: Without an acceptance within the deadline, the request leaves the waiting list.
      await queries.runAsync(
        `UPDATE waiting_list_requests
         SET status = 'expired'
         WHERE booking_date = ? AND slot_id = ?
           AND status = 'offered' AND offer_deadline <= ?`,
        [bookingDate, slotId, new Date(now).toISOString()],
      );
    }

    // Only pending offers keep their table allocations.
    await queries.runAsync(
      `DELETE FROM waiting_list_table_allocations
       WHERE request_id IN (
         SELECT id FROM waiting_list_requests
         WHERE booking_date = ? AND slot_id = ? AND status <> 'offered'
       )`,
      [bookingDate, slotId],
    );
  });
}

/**
 * Withdraws an active request and releases any temporary table holds.
 *
 * @param {number} hikerId
 * @param {number} requestId
 * @returns {Promise<WaitingListRequest>}
 */
export async function withdrawWaitingListRequest(hikerId, requestId) {
  return withTransaction(async (queries) => {
    const existing = await queries.getAsync(
      `SELECT id FROM waiting_list_requests
       WHERE id = ? AND hiker_id = ?
         AND status IN ('waiting', 'offered')`,
      [requestId, hikerId],
    );
    if (!existing) {
      throw new BookingError(
        "WAITING_LIST_REQUEST_NOT_FOUND",
        "The active waiting-list request was not found.",
      );
    }

    await queries.runAsync(
      `UPDATE waiting_list_requests
       SET status = 'cancelled', offer_deadline = NULL
       WHERE id = ? AND hiker_id = ?`,
      [requestId, hikerId],
    );
    await queries.runAsync(
      "DELETE FROM waiting_list_table_allocations WHERE request_id = ?",
      [requestId],
    );

    const request = await readRequest(queries, requestId, hikerId);
    if (!request) {
      throw new Error("Withdrawn waiting-list request could not be read.");
    }
    return request;
  });
}
