import { withTransaction } from "../db.js";
import { BookingError } from "./booking-dao.js";

/**
 * @typedef {import('../db.js').TransactionQueries} TransactionQueries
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
            r.party_size AS partySize,
            r.dietary_requirements AS dietaryRequirements,
            r.special_requests AS specialRequests,
            r.request_order AS requestOrder,
            r.status,
            r.offer_deadline AS offerDeadline
     FROM waiting_list_requests AS r
     JOIN meal_slots AS s ON s.id = r.slot_id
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
 * Adds a request after rechecking ownership, duplicates, and slot capacity.
 * A joining request never allocates or holds seats.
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
      `SELECT id FROM meal_slots
       WHERE id = ? AND slot_date = ? AND is_active = 1`,
      [slotId, bookingDate],
    );
    if (!slot) {
      throw new BookingError(
        "INVALID_BOOKING",
        "The selected meal service is not available.",
      );
    }

    const availability = await queries.getAsync(
      `SELECT COALESCE(SUM(MAX(
         0,
         t.seat_count
           - COALESCE(booked.seatsReserved, 0)
           - COALESCE(held.seatsReserved, 0)
       )), 0) AS availableSeats
       FROM slot_tables AS st
       JOIN dining_tables AS t
         ON t.id = st.table_id AND t.is_active = 1
       LEFT JOIN (
         SELECT a.table_id, SUM(a.seats_reserved) AS seatsReserved
         FROM booking_table_allocations AS a
         JOIN bookings AS b ON b.id = a.booking_id
         WHERE b.booking_date = ? AND b.slot_id = ? AND b.status = 'confirmed'
         GROUP BY a.table_id
       ) AS booked ON booked.table_id = t.id
       LEFT JOIN (
         SELECT a.table_id, SUM(a.seats_reserved) AS seatsReserved
         FROM waiting_list_table_allocations AS a
         JOIN waiting_list_requests AS r ON r.id = a.request_id
         WHERE r.booking_date = ? AND r.slot_id = ?
           AND r.status = 'offered'
           AND r.offer_deadline > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         GROUP BY a.table_id
       ) AS held ON held.table_id = t.id
       WHERE st.slot_id = ?`,
      [bookingDate, slotId, bookingDate, slotId, slotId],
    );
    if (availability.availableSeats >= partySize) {
      throw new BookingError(
        "WAITING_LIST_NOT_NEEDED",
        "There are still enough seats available for this party.",
      );
    }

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
  return withTransaction(({ allAsync }) =>
    allAsync(
      `SELECT a.table_id AS tableId,
              SUM(a.seats_reserved) AS seatsReserved
       FROM waiting_list_table_allocations AS a
       JOIN waiting_list_requests AS r ON r.id = a.request_id
       WHERE r.booking_date = ? AND r.slot_id = ?
         AND r.status = 'offered'
         AND r.offer_deadline > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       GROUP BY a.table_id`,
      [bookingDate, slotId],
    ),
  );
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
