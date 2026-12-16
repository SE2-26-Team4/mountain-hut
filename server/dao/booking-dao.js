import { withTransaction } from "../db.js";
import {
  getBookingDeadline,
  getBookingEditDeadline,
  getMealEndTimestamp,
  getMealStartTimestamp,
} from "../services/booking-time.js";
import {
  createHiker,
  findAccountByEmail,
  getHikerById,
  upgradeTemporaryHiker,
} from "./auth-dao.js";

/**
 * Data types used to create and retrieve bookings.
 *
 * @typedef {import('../models/models.js').CreateBookingRequestDTO} CreateBookingRequestDTO
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 * @typedef {import('../models/models.js').BookingTableAllocationDTO} BookingTableAllocationDTO
 * @typedef {import('../models/models.js').HikerDTO} HikerDTO
 * @typedef {import('./auth-dao.js').NewHikerRecord} NewHikerRecord
 * @typedef {import('../db.js').TransactionQueries} TransactionQueries
 */

/**
 * Booking input enriched with the authenticated hiker's ID.
 *
 * @typedef {CreateBookingRequestDTO & {
 *   hikerId: number
 * }} BookingInsertData
 */

/**
 * Hiker chosen by staff: an existing hiker or a new account to create.
 *
 * @typedef {(
 *   { existingHikerId: number } |
 *   { newHiker: NewHikerRecord }
 * )} StaffBookingHiker
 */

/**
 * Booking fields stored separately from table allocations.
 *
 * @typedef {Omit<BookingDTO, 'allocations'>} BookingRow
 */

// Represent booking failures with a code that API routes can handle.
export class BookingError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);

    this.name = "BookingError";
    this.code = code;
  }
}

/**
 * Validates the booking fields that do not require the database.
 *
 * @param {number} partySize
 * @param {string} specialRequests
 */
function validateBookingFields(partySize, specialRequests) {
  // Require a positive whole number of guests within the safe integer range.
  if (!Number.isSafeInteger(partySize) || partySize <= 0) {
    throw new BookingError(
      "INVALID_PARTY_SIZE",
      "Party size must be a positive integer.",
    );
  }

  // Require optional requests to be text with at most 1,000 characters.
  if (typeof specialRequests !== "string" || specialRequests.length > 1000) {
    throw new BookingError(
      "INVALID_BOOKING",
      "Special requests must be text of at most 1000 characters.",
    );
  }
}

/* SEAT AVAILABILITY */

/**
 * SQL condition for a waiting-list request (alias r) whose offer still holds
 * its seats. Bind the current time as an ISO timestamp.
 * An expired offer stops holding seats even before its request is processed.
 */
export const ACTIVE_HOLD_CONDITION =
  "r.status = 'offered' AND r.offer_deadline > ?";

/**
 * Reads the seats held at each table by the pending offers of a meal slot.
 * It must run inside an open transaction.
 *
 * @param {Pick<TransactionQueries, 'allAsync'>} queries
 * @param {string} bookingDate
 * @param {number} slotId
 * @returns {Promise<BookingTableAllocationDTO[]>}
 */
export function readHeldSeats({ allAsync }, bookingDate, slotId) {
  return allAsync(
    `SELECT a.table_id AS tableId,
            SUM(a.seats_reserved) AS seatsReserved
     FROM waiting_list_table_allocations AS a
     JOIN waiting_list_requests AS r ON r.id = a.request_id
     WHERE r.booking_date = ?
       AND r.slot_id = ?
       AND ${ACTIVE_HOLD_CONDITION}
     GROUP BY a.table_id
     ORDER BY a.table_id`,
    [bookingDate, slotId, new Date().toISOString()],
  );
}

/**
 * Reads the free seats of the active tables assigned to a meal slot.
 * It must run inside the transaction that allocates the seats, so that they
 * cannot be taken in the meantime.
 *
 * @param {Pick<TransactionQueries, 'allAsync'>} queries
 * @param {string} bookingDate
 * @param {number} slotId
 * @param {number} [excludedBookingId] - Booking whose own seats count as free.
 * @returns {Promise<{ tableId: number, availableSeats: number }[]>}
 */
export async function readAvailableTables(
  queries,
  bookingDate,
  slotId,
  excludedBookingId,
) {
  // Only confirmed bookings for the same date and slot occupy seats.
  /** @type {{ tableId: number, unbookedSeats: number }[]} */
  const tables = await queries.allAsync(
    `SELECT
       t.id AS tableId,
       t.seat_count - COALESCE((
         SELECT SUM(a.seats_reserved)
         FROM booking_table_allocations AS a
         JOIN bookings AS b ON b.id = a.booking_id
         WHERE a.table_id = t.id
           AND b.booking_date = ?
           AND b.slot_id = ?
           AND b.status = 'confirmed'
           AND b.id IS NOT ?
       ), 0) AS unbookedSeats
     FROM slot_tables AS st
     JOIN dining_tables AS t ON t.id = st.table_id
     WHERE st.slot_id = ?
       AND t.is_active = 1
     ORDER BY t.id`,
    [bookingDate, slotId, excludedBookingId ?? null, slotId],
  );

  // [REQUIREMENT] MH-16: While an acceptance is pending, the seats of the waiting-list request are kept reserved.
  const heldSeatsByTable = new Map(
    (await readHeldSeats(queries, bookingDate, slotId)).map(
      ({ tableId, seatsReserved }) => [tableId, seatsReserved],
    ),
  );

  return tables.map(({ tableId, unbookedSeats }) => ({
    tableId,
    availableSeats: Math.max(
      0,
      unbookedSeats - (heldSeatsByTable.get(tableId) ?? 0),
    ),
  }));
}

/**
 * Chooses the tables for a party. Bookings and waiting-list offers share
 * these rules.
 *
 * @param {{ tableId: number, availableSeats: number }[]} tables
 * @param {number} partySize
 * @returns {BookingTableAllocationDTO[]}
 * @throws {BookingError} If the tables do not have enough available seats.
 */
export function allocateTables(tables, partySize) {
  const singleTable = tables
    .filter((table) => table.availableSeats >= partySize)
    .sort(
      (a, b) => a.availableSeats - b.availableSeats || a.tableId - b.tableId,
    )[0];

  if (singleTable) {
    return [{ tableId: singleTable.tableId, seatsReserved: partySize }];
  }

  const candidates = tables
    .filter((table) => table.availableSeats > 0)
    .sort(
      (a, b) => b.availableSeats - a.availableSeats || a.tableId - b.tableId,
    );
  let minimumTableCount = 0;
  let maximumSeats = 0;

  for (const table of candidates) {
    maximumSeats += table.availableSeats;
    minimumTableCount += 1;
    if (maximumSeats >= partySize) break;
  }

  if (maximumSeats < partySize) {
    throw new BookingError(
      "NO_AVAILABILITY",
      "There are not enough available seats.",
    );
  }

  /** @type {Map<number, typeof candidates>[]} */
  const combinations = Array.from(
    { length: minimumTableCount },
    () => new Map(),
  );
  combinations[0].set(0, []);

  // The largest minimumTableCount tables already form a feasible combination.
  let bestCombination = candidates.slice(0, minimumTableCount);
  let bestCapacity = maximumSeats;

  for (const table of candidates) {
    for (let count = minimumTableCount - 1; count >= 0; count -= 1) {
      for (const [capacity, selected] of combinations[count]) {
        const nextCapacity = capacity + table.availableSeats;
        const nextSelected = [...selected, table];

        if (count + 1 === minimumTableCount) {
          if (nextCapacity >= partySize && nextCapacity < bestCapacity) {
            bestCapacity = nextCapacity;
            bestCombination = nextSelected;
          }
        } else if (
          nextCapacity < partySize &&
          !combinations[count + 1].has(nextCapacity)
        ) {
          combinations[count + 1].set(nextCapacity, nextSelected);
        }
      }
    }
  }

  /** @type {BookingTableAllocationDTO[]} */
  const allocations = [];
  let remainingSeats = partySize;
  for (const table of bestCombination) {
    const seatsReserved = Math.min(table.availableSeats, remainingSeats);
    allocations.push({ tableId: table.tableId, seatsReserved });
    remainingSeats -= seatsReserved;
    if (remainingSeats === 0) break;
  }
  return allocations;
}

/**
 * Checks availability, allocates seats and saves a booking.
 * It must run inside an open transaction, so that the checks and the
 * inserts are atomic together with any other change of the caller.
 *
 * Hikers can book up to two hours before the meal service starts;
 * staff can book until the service starts.
 *
 * @param {TransactionQueries} queries
 * @param {BookingInsertData & { specialRequests: string }} bookingData
 * @param {boolean} bookedByStaff
 * @param {number} [editBookingId] - Confirmed booking to update.
 * @param {BookingTableAllocationDTO[]} [requestedAllocations] - Staff's proposed table assignments.
 * @returns {Promise<BookingDTO>}
 */
async function saveBooking(
  queries,
  {
    hikerId,
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements,
    specialRequests,
  },
  bookedByStaff,
  editBookingId,
  requestedAllocations,
) {
  const { runAsync, getAsync, allAsync } = queries;

  // Load the original meal and verify that the authenticated hiker owns the confirmed booking.
  const originalBooking =
    editBookingId === undefined
      ? null
      : await getAsync(
          `SELECT b.booking_date AS bookingDate,
            b.slot_id AS slotId,
            b.party_size AS partySize,
            b.dietary_requirements AS dietaryRequirements,
            s.start_time AS startTime
     FROM bookings AS b
     JOIN meal_slots AS s ON s.id = b.slot_id
     WHERE b.id = ? AND b.hiker_id = ? AND b.status = 'confirmed'`,
          [editBookingId, hikerId],
        );

  if (editBookingId !== undefined && !originalBooking) {
    throw new BookingError(
      "BOOKING_NOT_FOUND",
      "The requested booking was not found.",
    );
  }

  if (originalBooking) {
    if (
      bookedByStaff &&
      Date.now() >=
        getMealStartTimestamp(
          originalBooking.bookingDate,
          originalBooking.startTime,
        )
    ) {
      throw new BookingError(
        "BOOKING_EDIT_TOO_LATE",
        "Staff changes close when the meal service starts.",
      );
    }

    // MH-06: Hiker changes close 48 hours before the original meal starts.
    if (
      !bookedByStaff &&
      Date.now() >
        getBookingEditDeadline(
          originalBooking.bookingDate,
          originalBooking.startTime,
        )
    ) {
      throw new BookingError(
        "BOOKING_EDIT_TOO_LATE",
        "Changes close 48 hours before the original meal service starts.",
      );
    }
  }

  const savedDietaryRequirements =
    dietaryRequirements ?? originalBooking?.dietaryRequirements ?? "";

  const sameSlot =
    originalBooking?.slotId === slotId &&
    originalBooking?.bookingDate === bookingDate;

  // Load the existing table allocations when the date and meal slot stay the same.
  /** @type {BookingTableAllocationDTO[]} */
  const originalAllocations =
    editBookingId !== undefined && sameSlot
      ? await allAsync(
          `SELECT table_id AS tableId, seats_reserved AS seatsReserved
            FROM booking_table_allocations
            WHERE booking_id = ?
            ORDER BY table_id`,
          [editBookingId],
        )
      : [];

  // Keep the current allocations when the edit only affects dietary requirements.
  if (
    editBookingId !== undefined &&
    sameSlot &&
    originalBooking?.partySize === partySize &&
    requestedAllocations === undefined
  ) {
    await runAsync(
      `UPDATE bookings
   SET dietary_requirements = ?, special_requests = ?
   WHERE id = ?`,
      [savedDietaryRequirements, specialRequests, editBookingId],
    );

    return {
      id: editBookingId,
      hikerId,
      bookingDate,
      slotId,
      partySize,
      dietaryRequirements: savedDietaryRequirements,
      specialRequests,
      status: "confirmed",
      allocations: originalAllocations,
    };
  }

  // Retrieve the selected slot's date, start time, and active status.
  const slot = await getAsync(
    `SELECT
       id,
       slot_date AS slotDate,
       start_time AS startTime,
       is_active AS isActive
     FROM meal_slots
     WHERE id = ?`,
    [slotId],
  );

  // Reject a slot that does not exist.
  if (!slot) {
    throw new BookingError("SLOT_NOT_FOUND", "Meal slot not found.");
  }

  // Prevent booking a slot using a date different from its configured date.
  if (slot.slotDate !== bookingDate) {
    throw new BookingError(
      "INVALID_BOOKING",
      "The selected meal slot does not belong to the booking date.",
    );
  }

  // Reject slots that staff have made inactive.
  if (!slot.isActive) {
    throw new BookingError("SLOT_INACTIVE", "This meal slot is not available.");
  }

  // Calculate the booking deadline using the hut's time zone:
  // two hours before the service for hikers, its start for staff.
  let bookingDeadline;

  try {
    bookingDeadline = bookedByStaff
      ? getMealStartTimestamp(bookingDate, slot.startTime)
      : getBookingDeadline(bookingDate, slot.startTime);
  } catch {
    throw new BookingError(
      "INVALID_BOOKING",
      "The selected meal time is not valid in the hut time zone.",
    );
  }

  if (bookedByStaff) {
    // Staff cannot book a service that has already started.
    if (Date.now() >= bookingDeadline) {
      throw new BookingError(
        "BOOKING_TOO_LATE",
        "Bookings cannot be made after the meal service has started.",
      );
    }
  } else if (Date.now() > bookingDeadline) {
    // Hikers can book up to the deadline, including the deadline itself.
    throw new BookingError(
      "BOOKING_TOO_LATE",
      "Bookings close two hours before the meal service starts.",
    );
  }

  // Check whether this hiker already has a confirmed booking for the slot.
  const existingBooking = await getAsync(
    `SELECT id
     FROM bookings
     WHERE hiker_id = ?
       AND booking_date = ?
       AND slot_id = ?
       AND status = 'confirmed'
       AND id IS NOT ?
     LIMIT 1`,
    [hikerId, bookingDate, slotId, editBookingId ?? null],
  );

  if (existingBooking) {
    throw new BookingError(
      "DUPLICATE_BOOKING",
      bookedByStaff
        ? "This hiker already has a confirmed booking for this date and meal service."
        : "You already have a confirmed booking for this date and meal service.",
    );
  }

  // [REQUIREMENT] MH-06: When the party size changes, reassign seats across all active tables for the slot using the same rules as a new booking.
  // Seats held by pending waiting-list offers are not free.
  const tables = await readAvailableTables(
    queries,
    bookingDate,
    slotId,
    editBookingId,
  );

  // Collect the exact number of seats reserved at each selected table.
  /** @type {BookingTableAllocationDTO[]} */
  const allocations = [];

  if (requestedAllocations !== undefined) {
    // [REQUIREMENT] MH-13: Staff can rearrange people across tables. The seats
    // are checked again here, so a move fails if another booking took them.
    const availableByTable = new Map(
      tables.map((table) => [table.tableId, table.availableSeats]),
    );

    let partiallyFilled = 0;
    for (const allocation of requestedAllocations) {
      const availableSeats = availableByTable.get(allocation.tableId);
      if (availableSeats === undefined) {
        throw new BookingError(
          "INVALID_TABLE_ASSIGNMENT",
          "Each table must be active and assigned to the meal slot.",
        );
      }
      if (allocation.seatsReserved > availableSeats) {
        throw new BookingError(
          "NO_AVAILABILITY",
          "There are not enough available seats at the selected table.",
        );
      }
      if (allocation.seatsReserved < availableSeats) {
        partiallyFilled += 1;
      }
      allocations.push(allocation);
    }

    const unchangedAssignment =
      originalBooking?.partySize === partySize &&
      originalAllocations.length === requestedAllocations.length &&
      originalAllocations.every((original) =>
        requestedAllocations.some(
          (allocation) =>
            allocation.tableId === original.tableId &&
            allocation.seatsReserved === original.seatsReserved,
        ),
      );

    if (!unchangedAssignment) {
      const optimalAllocations = allocateTables(tables, partySize);
      const capacity = (/** @type {BookingTableAllocationDTO[]} */ selected) =>
        tables
          .filter(({ tableId }) =>
            selected.some((allocation) => allocation.tableId === tableId),
          )
          .reduce((sum, table) => sum + table.availableSeats, 0);

      if (
        requestedAllocations.length !== optimalAllocations.length ||
        capacity(requestedAllocations) !== capacity(optimalAllocations) ||
        partiallyFilled > 1
      ) {
        throw new BookingError(
          "INVALID_TABLE_ASSIGNMENT",
          "Use the fewest tables and smallest available capacity, and fill all but one assigned table.",
        );
      }
    }
  } else {
    // [REQUIREMENT] MH-01: Keep the party together and use the smallest set of seats.
    allocations.push(...allocateTables(tables, partySize));
  }

  // Save the booking and replace its allocations within the same transaction.
  let bookingId;

  if (editBookingId === undefined) {
    const result = await runAsync(
      `INSERT INTO bookings
     (hiker_id, booking_date, slot_id, party_size, dietary_requirements, special_requests)
   VALUES (?, ?, ?, ?, ?, ?)`,
      [
        hikerId,
        bookingDate,
        slotId,
        partySize,
        savedDietaryRequirements,
        specialRequests,
      ],
    );
    bookingId = result.lastID;
  } else {
    bookingId = editBookingId;

    await runAsync(
      `UPDATE bookings
   SET booking_date = ?, slot_id = ?, party_size = ?,
       dietary_requirements = ?, special_requests = ?
   WHERE id = ?`,
      [
        bookingDate,
        slotId,
        partySize,
        savedDietaryRequirements,
        specialRequests,
        bookingId,
      ],
    );

    await runAsync(
      "DELETE FROM booking_table_allocations WHERE booking_id = ?",
      [bookingId],
    );
  }

  // Persist each table allocation within the same transaction.
  for (const allocation of allocations) {
    await runAsync(
      `INSERT INTO booking_table_allocations (
         booking_id,
         table_id,
         seats_reserved
       )
       VALUES (?, ?, ?)`,
      [bookingId, allocation.tableId, allocation.seatsReserved],
    );
  }

  // Read the saved booking using the property names expected by the API.
  /** @type {BookingRow} */
  const savedBooking = await getAsync(
    `SELECT
       id,
       hiker_id AS hikerId,
       booking_date AS bookingDate,
       slot_id AS slotId,
       party_size AS partySize,
       dietary_requirements AS dietaryRequirements,
       special_requests AS specialRequests,
       status
     FROM bookings
     WHERE id = ?`,
    [bookingId],
  );

  // Return the saved booking together with its seat allocations.
  return { ...savedBooking, allocations };
}

/**
 * Saves a hiker booking and its allocations atomically.
 *
 * @param {BookingInsertData} bookingData
 * @param {number} [editBookingId]
 * @returns {Promise<BookingDTO>}
 */
export async function createBooking(
  {
    hikerId,
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements,
    specialRequests = "",
  },
  editBookingId,
) {
  validateBookingFields(partySize, specialRequests);

  // Check availability and save all booking records atomically.
  return withTransaction((queries) =>
    saveBooking(
      queries,
      {
        hikerId,
        bookingDate,
        slotId,
        partySize,
        dietaryRequirements: dietaryRequirements?.trim(),
        specialRequests: specialRequests.trim(),
      },
      false,
      editBookingId,
    ),
  );
}

/* STAFF BOOKINGS */

/**
 * Updates the party size and dietary requirements without changing the owner,
 * meal slot or special requests. If allocations are provided, they replace
 * the current assignments; otherwise the existing automatic allocation rules
 * apply. Eligibility, capacity and timing are checked in the transaction.
 *
 * @param {number} bookingId
 * @param {{ partySize: number, dietaryRequirements: string, allocations?: BookingTableAllocationDTO[] }} details
 * @returns {Promise<BookingDTO>}
 */
export async function updateStaffBookingDetails(
  bookingId,
  { partySize, dietaryRequirements, allocations },
) {
  validateBookingFields(partySize, "");

  /** @type {BookingTableAllocationDTO[] | undefined} */
  let requestedAllocations;
  if (allocations !== undefined) {
    if (!Array.isArray(allocations) || allocations.length === 0) {
      throw new BookingError(
        "INVALID_TABLE_ASSIGNMENT",
        "At least one table assignment is required.",
      );
    }

    const tableIds = new Set();
    let remainingSeats = partySize;
    requestedAllocations = allocations.map((allocation) => {
      if (
        !allocation ||
        !Number.isSafeInteger(allocation.tableId) ||
        allocation.tableId <= 0 ||
        tableIds.has(allocation.tableId) ||
        !Number.isSafeInteger(allocation.seatsReserved) ||
        allocation.seatsReserved <= 0 ||
        allocation.seatsReserved > remainingSeats
      ) {
        throw new BookingError(
          "INVALID_TABLE_ASSIGNMENT",
          "Table assignments must have unique valid IDs and positive seat counts matching the party size.",
        );
      }
      tableIds.add(allocation.tableId);
      remainingSeats -= allocation.seatsReserved;
      return {
        tableId: allocation.tableId,
        seatsReserved: allocation.seatsReserved,
      };
    });

    if (remainingSeats !== 0) {
      throw new BookingError(
        "INVALID_TABLE_ASSIGNMENT",
        "Table assignments must reserve exactly the party size.",
      );
    }
  }

  return withTransaction(async (queries) => {
    const booking = await queries.getAsync(
      `SELECT hiker_id AS hikerId, booking_date AS bookingDate,
              slot_id AS slotId, special_requests AS specialRequests
       FROM bookings WHERE id = ? AND status = 'confirmed'`,
      [bookingId],
    );

    if (!booking) {
      throw new BookingError(
        "BOOKING_NOT_FOUND",
        "The requested booking was not found.",
      );
    }

    return saveBooking(
      queries,
      { ...booking, partySize, dietaryRequirements },
      true,
      bookingId,
      requestedAllocations,
    );
  });
}

/**
 * Inserts a hiker created by staff when the email is free, or turns the
 * temporary hiker with the same email into a full account.
 * It must run inside an open transaction.
 *
 * @param {TransactionQueries} queries
 * @param {NewHikerRecord} newHiker
 * @returns {Promise<HikerDTO>}
 */
async function insertNewHiker(queries, newHiker) {
  // Temporary hikers without an email cannot conflict with other accounts.
  if (newHiker.email === null) {
    return createHiker(queries, newHiker);
  }

  const existingAccount = await findAccountByEmail(queries, newHiker.email);

  if (!existingAccount) {
    return createHiker(queries, newHiker);
  }

  // [REQUIREMENT] MH-07: If the hiker is missing, it is possible to enter the full
  // details and create a regular hiker profile that can later use the system web
  // interface. A temporary hiker who left this email is the same person, so the
  // profile becomes a full account and keeps its bookings.
  if (!newHiker.isTemporary && existingAccount.isTemporary) {
    return upgradeTemporaryHiker(queries, existingAccount.id, newHiker);
  }

  // [REQUIREMENT] MH-07: The hiker can be already present in the system
  // (can be matched by name, phone or email): staff must select that hiker.
  let message = "An account with this email already exists.";

  if (newHiker.isTemporary && existingAccount.role === "hiker") {
    message = existingAccount.isTemporary
      ? "A temporary hiker with this email already exists. Select them under Existing."
      : "A registered hiker with this email already exists. Select them under Existing.";
  }

  throw new BookingError("EMAIL_ALREADY_REGISTERED", message);
}

/**
 * Registers a full or temporary hiker on behalf of staff, without a booking.
 *
 * @param {NewHikerRecord} newHiker
 * @returns {Promise<HikerDTO>}
 */
export async function registerHiker(newHiker) {
  return withTransaction((queries) => insertNewHiker(queries, newHiker));
}

/**
 * Creates a booking entered by staff for an existing hiker or for a hiker
 * created together with the booking. Both are saved in one transaction:
 * if the booking is rejected (e.g. no availability), no account is created.
 *
 * @param {CreateBookingRequestDTO & { hiker: StaffBookingHiker }} bookingData
 * @returns {Promise<{ booking: BookingDTO, hiker: HikerDTO }>}
 */
export async function createStaffBooking({
  hiker,
  bookingDate,
  slotId,
  partySize,
  dietaryRequirements,
  specialRequests = "",
}) {
  validateBookingFields(partySize, specialRequests);

  return withTransaction(async (queries) => {
    /** @type {HikerDTO | undefined} */
    let bookedHiker;

    if ("newHiker" in hiker) {
      bookedHiker = await insertNewHiker(queries, hiker.newHiker);
    } else {
      // Staff accounts are reported as missing: only hikers can be booked.
      bookedHiker = await getHikerById(queries, hiker.existingHikerId);

      if (!bookedHiker) {
        throw new BookingError(
          "HIKER_NOT_FOUND",
          "The selected hiker was not found.",
        );
      }
    }

    // Reuse the same availability checks and table allocation as hikers,
    // with the staff time limit.
    const booking = await saveBooking(
      queries,
      {
        hikerId: bookedHiker.id,
        bookingDate,
        slotId,
        partySize,
        dietaryRequirements: dietaryRequirements?.trim(),
        specialRequests: specialRequests.trim(),
      },
      true,
    );

    return { booking, hiker: bookedHiker };
  });
}

/**
 * Reads a booking and its table allocations using an already open transaction.
 *
 * @param {TransactionQueries} queries
 * @param {number} id
 * @returns {Promise<BookingDTO | null>}
 */
export async function readBooking({ getAsync, allAsync }, id) {
  // Retrieve the booking record, including its special requests.
  /** @type {BookingRow | undefined} */
  const booking = await getAsync(
    `SELECT
       id,
       hiker_id AS hikerId,
       booking_date AS bookingDate,
       slot_id AS slotId,
       party_size AS partySize,
       dietary_requirements AS dietaryRequirements,
       special_requests AS specialRequests,
       status
     FROM bookings
     WHERE id = ?`,
    [id],
  );

  // Report a missing booking without querying its allocations.
  if (!booking) return null;

  // Retrieve the seats assigned to each table in a stable order.
  /** @type {BookingTableAllocationDTO[]} */
  const allocations = await allAsync(
    `SELECT
       table_id AS tableId,
       seats_reserved AS seatsReserved
     FROM booking_table_allocations
     WHERE booking_id = ?
     ORDER BY table_id`,
    [id],
  );

  // Combine the booking details and table allocations.
  return { ...booking, allocations };
}

/**
 * Retrieves a booking together with its table allocations.
 *
 * @param {number} id
 * @returns {Promise<BookingDTO | null>}
 */
export async function getBookingById(id) {
  // Read booking details and allocations within the same transaction.
  return withTransaction((queries) => readBooking(queries, id));
}

/**
 * Retrieves all bookings made by a specific hiker.
 *
 * @param {number} hikerId
 * @returns {Promise<BookingDTO[]>}
 */
export async function getBookingsByHiker(hikerId) {
  // Read the hiker's bookings and their allocations in one transaction.
  return withTransaction(async ({ allAsync }) => {
    // Include every status and list the most recent booking dates first.
    /** @type {(BookingRow & { slotStartTime: string })[]} */
    const bookings = await allAsync(
      `SELECT
        b.id,
        b.hiker_id AS hikerId,
        b.booking_date AS bookingDate,
        b.slot_id AS slotId,
        b.party_size AS partySize,
        b.dietary_requirements AS dietaryRequirements,
        b.special_requests AS specialRequests,
        b.status,
        s.name AS slotName,
        s.start_time AS slotStartTime,
        s.end_time AS slotEndTime
      FROM bookings AS b
      JOIN meal_slots AS s ON s.id = b.slot_id
      WHERE b.hiker_id = ?
      ORDER BY b.booking_date DESC, b.id DESC`,
      [hikerId],
    );

    // Load allocations for each booking and return the complete records.
    return Promise.all(
      bookings.map(async (booking) => {
        /** @type {BookingTableAllocationDTO[]} */
        const allocations = await allAsync(
          `SELECT
            a.table_id AS tableId,
            a.seats_reserved AS seatsReserved,
            t.name AS tableName
          FROM booking_table_allocations AS a
          LEFT JOIN dining_tables AS t ON t.id = a.table_id
          WHERE a.booking_id = ?
          ORDER BY a.table_id`,
          [booking.id],
        );

        // Expose the same edit deadline enforced when saving a booking change.
        const editClosesAt = new Date(
          getBookingEditDeadline(booking.bookingDate, booking.slotStartTime),
        ).toISOString();

        return { ...booking, allocations, editClosesAt };
      }),
    );
  });
}

/**
 * Returns confirmed bookings for a date and slot.
 *
 * @param {string} bookingDate - Format: YYYY-MM-DD.
 * @param {number} slotId
 * @returns {Promise<BookingDTO[]>}
 */
export async function getBookingsByDateAndSlot(bookingDate, slotId) {
  // Read confirmed bookings and their allocations in one transaction.
  return withTransaction(async ({ allAsync }) => {
    // Exclude cancelled bookings because they no longer occupy seats.
    /** @type {BookingRow[]} */
    const bookings = await allAsync(
      `SELECT
         id,
         hiker_id AS hikerId,
         booking_date AS bookingDate,
         slot_id AS slotId,
         party_size AS partySize,
         dietary_requirements AS dietaryRequirements,
         special_requests AS specialRequests,
         status
       FROM bookings
       WHERE booking_date = ?
         AND slot_id = ?
         AND status = 'confirmed'
       ORDER BY id`,
      [bookingDate, slotId],
    );

    // Attach table allocations so callers can calculate occupied seats.
    return Promise.all(
      bookings.map(async (booking) => {
        /** @type {BookingTableAllocationDTO[]} */
        const allocations = await allAsync(
          `SELECT
             table_id AS tableId,
             seats_reserved AS seatsReserved
           FROM booking_table_allocations
           WHERE booking_id = ?
           ORDER BY table_id`,
          [booking.id],
        );

        return { ...booking, allocations };
      }),
    );
  });
}

/**
 * Lists reservations for staff, including cancelled reservations.
 * Filters are optional; when present they are combined with AND.
 * Unlike getBookingsByDateAndSlot, this is not an occupancy query.
 *
 * @param {{ bookingDate?: string, slotId?: number, confirmedOnly?: boolean }} [filters]
 * @returns {Promise<{
 *   id: number, bookingDate: string, slotId: number, slotName: string,
 *   slotStartTime: string, slotEndTime: string, hikerId: number,
 *   hikerName: string, hikerEmail: string | null, hikerPhone: string | null,
 *   isTemporaryHiker: boolean,
 *   partySize: number, status: 'confirmed' | 'cancelled'
 * }[]>}
 */
export async function listStaffReservations({
  bookingDate,
  slotId,
  confirmedOnly = false,
} = {}) {
  return withTransaction(async ({ allAsync }) => {
    const conditions = [];
    const parameters = [];

    if (bookingDate !== undefined) {
      conditions.push("b.booking_date = ?");
      parameters.push(bookingDate);
    }

    if (slotId !== undefined) {
      conditions.push("b.slot_id = ?");
      parameters.push(slotId);
    }

    if (confirmedOnly) {
      conditions.push("b.status = 'confirmed'");
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const reservations = await allAsync(
      `SELECT
         b.id,
         b.booking_date AS bookingDate,
         b.slot_id AS slotId,
         s.name AS slotName,
         s.start_time AS slotStartTime,
         s.end_time AS slotEndTime,
         b.hiker_id AS hikerId,
         u.full_name AS hikerName,
         u.email AS hikerEmail,
         u.phone AS hikerPhone,
         u.is_temporary AS isTemporaryHiker,
         b.party_size AS partySize,
         b.status
       FROM bookings AS b
       JOIN meal_slots AS s ON s.id = b.slot_id
       JOIN users AS u ON u.id = b.hiker_id
       ${where}
       ORDER BY b.booking_date DESC, s.start_time, b.id`,
      parameters,
    );

    // SQLite stores flags as 0/1; expose booleans like the other DTOs.
    return reservations.map((reservation) => ({
      ...reservation,
      isTemporaryHiker: Boolean(reservation.isTemporaryHiker),
    }));
  });
}

/**
 * Reads staff reservation details with all assigned tables.
 * Includes cancelled bookings and temporary hikers, without exposing passwords.
 *
 * @param {number} id
 * @returns {Promise<{
 *   id: number, bookingDate: string, slotId: number, slotName: string,
 *   slotStartTime: string, slotEndTime: string, hikerId: number,
 *   hikerName: string, hikerEmail: string | null, isTemporaryHiker: boolean,
 *   partySize: number, dietaryRequirements: string | null,
 *   specialRequests: string | null, status: 'confirmed' | 'cancelled',
 *   allocations: { tableId: number, tableName: string, seatCount: number,
 *     isActive: boolean, seatsReserved: number }[]
 * } | null>}
 */
export async function getStaffReservationById(id) {
  return withTransaction(async ({ getAsync, allAsync }) => {
    const reservation = await getAsync(
      `SELECT
         b.id,
         b.booking_date AS bookingDate,
         b.slot_id AS slotId,
         s.name AS slotName,
         s.start_time AS slotStartTime,
         s.end_time AS slotEndTime,
         b.hiker_id AS hikerId,
         u.full_name AS hikerName,
         u.email AS hikerEmail,
         u.is_temporary AS isTemporaryHiker,
         b.party_size AS partySize,
         b.dietary_requirements AS dietaryRequirements,
         b.special_requests AS specialRequests,
         b.status
       FROM bookings AS b
       JOIN meal_slots AS s ON s.id = b.slot_id
       JOIN users AS u ON u.id = b.hiker_id
       WHERE b.id = ?`,
      [id],
    );

    if (!reservation) return null;

    const allocations = await allAsync(
      `SELECT a.table_id AS tableId,
              t.name AS tableName,
              t.seat_count AS seatCount,
              t.is_active AS isActive,
              a.seats_reserved AS seatsReserved
       FROM booking_table_allocations AS a
       JOIN dining_tables AS t ON t.id = a.table_id
       WHERE a.booking_id = ?
       ORDER BY a.table_id`,
      [id],
    );

    // SQLite stores flags as 0/1; expose booleans like the other DTOs.
    return {
      ...reservation,
      isTemporaryHiker: Boolean(reservation.isTemporaryHiker),
      allocations: allocations.map((allocation) => ({
        ...allocation,
        isActive: Boolean(allocation.isActive),
      })),
    };
  });
}

/**
 * Cancels a confirmed booking and releases its seats.
 * The booking is read and updated in the same transaction, so the result
 * always describes the booking that has just been cancelled.
 *
 * @param {number} id
 * @param {number} [hikerId] - Restricts cancellation to the owner.
 * @returns {Promise<BookingDTO | null>} The cancelled booking with its meal
 *   details, or null when no matching confirmed booking exists.
 * @throws {BookingError} If the meal service has already ended.
 */
export async function cancelBooking(id, hikerId) {
  return withTransaction(async ({ runAsync, getAsync, allAsync }) => {
    // Restrict the search to the owner when a hiker ID is provided.
    const ownerCondition = hikerId === undefined ? "" : " AND b.hiker_id = ?";

    // Match the parameters to the optional ownership condition.
    const params = hikerId === undefined ? [id] : [id, hikerId];

    // Load the confirmed booking with the meal details shown to the hiker.
    /** @type {(BookingRow & { slotEndTime: string }) | undefined} */
    const booking = await getAsync(
      `SELECT
         b.id,
         b.hiker_id AS hikerId,
         b.booking_date AS bookingDate,
         b.slot_id AS slotId,
         b.party_size AS partySize,
         b.dietary_requirements AS dietaryRequirements,
         b.special_requests AS specialRequests,
         b.status,
         s.name AS slotName,
         s.start_time AS slotStartTime,
         s.end_time AS slotEndTime
       FROM bookings AS b
       JOIN meal_slots AS s ON s.id = b.slot_id
       WHERE b.id = ?
         AND b.status = 'confirmed'${ownerCondition}`,
      params,
    );

    // Missing, already cancelled and unowned bookings are reported alike.
    if (!booking) return null;

    // [REQUIREMENT] MH-08: A hiker can cancel a confirmed booking to release its seats.
    // The application accepts cancellations until the meal service ends.
    let mealEnd;

    try {
      mealEnd = getMealEndTimestamp(booking.bookingDate, booking.slotEndTime);
    } catch {
      // An end time that does not exist in the hut time zone cannot be
      // compared, so it does not restrict the cancellation.
      mealEnd = Infinity;
    }

    if (Date.now() >= mealEnd) {
      throw new BookingError(
        "BOOKING_CANCEL_TOO_LATE",
        "This meal service has already ended, so the booking can no longer be cancelled.",
      );
    }

    // [REQUIREMENT] MH-08: Cancelling a booking lets the hut make the places
    // available to other guests. Only the status changes and the stored
    // allocations are kept: availability ignores cancelled bookings.
    await runAsync(
      `UPDATE bookings
       SET status = 'cancelled'
       WHERE id = ?`,
      [id],
    );

    // Return the allocations for the cancellation email and the client.
    /** @type {BookingTableAllocationDTO[]} */
    const allocations = await allAsync(
      `SELECT
         table_id AS tableId,
         seats_reserved AS seatsReserved
       FROM booking_table_allocations
       WHERE booking_id = ?
       ORDER BY table_id`,
      [id],
    );

    return { ...booking, status: "cancelled", allocations };
  });
}
