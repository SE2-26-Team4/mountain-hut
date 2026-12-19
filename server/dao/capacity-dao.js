import { getMealStartTimestamp } from "../services/booking-time.js";
import { withTransaction } from "../db.js";
import { ACTIVE_HOLD_CONDITION, readBooking, readHeldSeats } from "./booking-dao.js";
import { cancelWaitingListForSlot } from "./waiting-list-dao.js";

/**
 * API data types used to configure meal slots and dining tables.
 *
 * @typedef {import('../models/models.js').MealSlotDTO} MealSlotDTO
 * @typedef {import('../models/models.js').DiningTableDTO} DiningTableDTO
 * @typedef {import('../models/models.js').MealSlotInputDTO} MealSlotInputDTO
 * @typedef {import('../models/models.js').DiningTableInputDTO} DiningTableInputDTO
 * @typedef {import('../models/models.js').MealSlotCapacityDTO} MealSlotCapacityDTO
 *
 * @typedef {Omit<MealSlotDTO, 'isActive' | 'closedAt'> & {
 *   isActive: number,
 *   closedAt?: string | null
 * }} MealSlotRow
 *
 * @typedef {Omit<DiningTableDTO, 'isActive'> & {
 *   isActive: number
 * }} DiningTableRow
 *
 * @typedef {import('../db.js').TransactionQueries} TransactionQueries
 */

/* ERRORS */

/**
 * Reports table IDs that do not exist when assigning tables to a slot.
 * The API can distinguish invalid table references from a missing slot.
 */
export class DiningTablesNotFoundError extends Error {
  /**
   * @param {number[]} missingTableIds
   */
  constructor(missingTableIds) {
    super("One or more dining tables were not found.");

    this.name = "DiningTablesNotFoundError";
    this.code = "DINING_TABLES_NOT_FOUND";
    this.missingTableIds = missingTableIds;
  }
}

/**
 * Reports a name already used by another record.
 */
export class DuplicateNameError extends Error {
  /**
   * @param {'meal slot' | 'dining table'} entity
   * @param {string} name
   */
  constructor(entity, name) {
    super(`A ${entity} named "${name}" already exists.`);

    this.name = "DuplicateNameError";
    this.code = "DUPLICATE_NAME";
  }
}

/**
 * Reports configuration changes that would invalidate confirmed bookings or
 * the seats held by pending waiting-list offers.
 */
export class CapacityConflictError extends Error {
  constructor() {
    super(
      "This change conflicts with existing confirmed bookings or pending waiting-list offers.",
    );

    this.name = "CapacityConflictError";
    this.code = "CAPACITY_CONFLICT";
  }
}

/**
 * Reports a table assigned to overlapping active slots on the same date.
 */
export class TableSlotConflictError extends Error {
  /**
   * @param {string} tableName
   * @param {string} slotName
   */
  constructor(tableName, slotName) {
    super(
      `Table "${tableName}" is already assigned to the active slot "${slotName}" with overlapping times.`,
    );

    this.name = "TableSlotConflictError";
    this.code = "TABLE_SLOT_CONFLICT";
  }
}

/**
 * Reports an existing slot with the same date, name, and time range.
 */
export class DuplicateMealSlotError extends Error {
  constructor() {
    super(
      "A meal slot with the same date, name, start time and end time already exists.",
    );

    this.name = "DuplicateMealSlotError";
    this.code = "DUPLICATE_MEAL_SLOT";
  }
}

export class MealSlotOverlapError extends Error {
  constructor() {
    super("A meal slot on this date overlaps with the selected time range.");

    this.name = "MealSlotOverlapError";
    this.code = "MEAL_SLOT_OVERLAP";
  }
}

/**
 * Reports that a destination schedule cannot be replaced because it has
 * confirmed bookings referencing its meal slots.
 */
export class WeeklyScheduleConflictError extends Error {
  constructor() {
    super("The destination week contains bookings and cannot be replaced.");

    this.name = "WeeklyScheduleConflictError";
    this.code = "WEEKLY_SCHEDULE_CONFLICT";
  }
}

/* HELPERS */

/**
 * @overload
 * @param {MealSlotRow} slot
 * @returns {MealSlotDTO}
 */

/**
 * @overload
 * @param {MealSlotRow | null | undefined} slot
 * @returns {MealSlotDTO | null}
 */

/**
 * Converts the database's numeric active status to a boolean.
 * Returns null when no meal-slot record is available.
 *
 * @param {MealSlotRow | null | undefined} slot
 * @returns {MealSlotDTO | null}
 */
function normalizeMealSlot(slot) {
  if (!slot) return null;

  const { closedAt, ...fields } = slot;
  return {
    ...fields,
    isActive: Boolean(slot.isActive),
    ...(closedAt ? { closedAt } : {}),
  };
}

/**
 * @overload
 * @param {DiningTableRow} table
 * @returns {DiningTableDTO}
 */

/**
 * @overload
 * @param {DiningTableRow | null | undefined} table
 * @returns {DiningTableDTO | null}
 */

/**
 * Converts the database's numeric active status to a boolean.
 * Returns null when no dining-table record is available.
 *
 * @param {DiningTableRow | null | undefined} table
 * @returns {DiningTableDTO | null}
 */
function normalizeDiningTable(table) {
  if (!table) return null;

  return {
    ...table,
    isActive: Boolean(table.isActive),
  };
}

/**
 * Reads capacity using an already open transaction.
 * Assigned inactive tables do not contribute to capacity.
 *
 * @param {number} slotId
 * @param {TransactionQueries} queries
 * @returns {Promise<MealSlotCapacityDTO | null>}
 */
async function readMealSlotCapacity(slotId, { getAsync, allAsync }) {
  // Retrieve the slot's identity before loading its assigned tables.
  /** @type {{ slotId: number, slotName: string } | undefined} */
  const slot = await getAsync(
    `SELECT id AS slotId, name AS slotName
     FROM meal_slots
     WHERE id = ?`,
    [slotId],
  );

  if (!slot) return null;

  // Include all assigned tables, ordered by name and ID.
  /** @type {DiningTableRow[]} */
  const tables = await allAsync(
    `SELECT
       t.id,
       t.name,
       t.seat_count AS seatCount,
       t.is_active AS isActive
     FROM slot_tables AS st
     JOIN dining_tables AS t ON t.id = st.table_id
     WHERE st.slot_id = ?
     ORDER BY t.name, t.id`,
    [slotId],
  );

  // Convert database active flags to the boolean values expected by the API.
  const normalizedTables = tables.map((table) => normalizeDiningTable(table));

  // Return every assigned table, but count seats only from active tables.
  return {
    ...slot,
    tables: normalizedTables,
    totalSeatCapacity: normalizedTables.reduce(
      (total, table) => total + (table.isActive ? table.seatCount : 0),
      0,
    ),
  };
}

/**
 * Rejects a name already used by another record, ignoring letter case.
 * Runs inside the caller's transaction.
 *
 * @param {TransactionQueries['getAsync']} getAsync
 * @param {'meal_slots' | 'dining_tables'} tableName
 * @param {string} name
 * @param {number} [excludedId] - Record being updated, which may keep its name.
 * @returns {Promise<void>}
 * @throws {DuplicateNameError} If the name is already used.
 */
async function assertNameAvailable(getAsync, tableName, name, excludedId) {
  // Exclude the record being updated so it can retain its current name.
  const existing = await getAsync(
    `SELECT id
     FROM ${tableName}
     WHERE name = ? COLLATE NOCASE
       AND id <> ?`,
    [name, excludedId ?? 0],
  );

  if (existing) {
    throw new DuplicateNameError("dining table", name);
  }
}

/**
 * Returns today's calendar date in the hut's time zone.
 */
function getTodayInHutTimeZone() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  /** @param {Intl.DateTimeFormatPartTypes} type */
  const value = (type) => parts.find((part) => part.type === type)?.value;

  return `${value("year")}-${value("month")}-${value("day")}`;
}

/**
 * Rejects using the same table in overlapping active slots
 * on the same date. Consecutive slots are allowed.
 *
 * @param {TransactionQueries['getAsync']} getAsync
 * @param {number} slotId
 * @param {string} slotDate
 * @param {string} startTime
 * @param {string} endTime
 * @param {number[]} tableIds
 * @returns {Promise<void>}
 */
async function assertNoTableSlotOverlap(
  getAsync,
  slotId,
  slotDate,
  startTime,
  endTime,
  tableIds,
) {
  // An empty assignment cannot overlap with another slot.
  if (tableIds.length === 0) return;

  // Bind one SQL parameter for each table being checked.
  const placeholders = tableIds.map(() => "?").join(", ");

  // Strict time comparisons allow one slot to start when another ends.
  const conflict = await getAsync(
    `SELECT
       t.name AS tableName,
       s.name AS slotName
     FROM slot_tables AS st
     JOIN meal_slots AS s ON s.id = st.slot_id
     JOIN dining_tables AS t ON t.id = st.table_id
     WHERE st.table_id IN (${placeholders})
       AND s.id <> ?
       AND s.slot_date = ?
       AND s.is_active = 1
       AND s.start_time < ?
       AND s.end_time > ?
     ORDER BY s.start_time, s.id, t.id
     LIMIT 1`,
    [...tableIds, slotId, slotDate, endTime, startTime],
  );

  // Report the first conflicting table and slot.
  if (conflict) {
    throw new TableSlotConflictError(conflict.tableName, conflict.slotName);
  }
}

/**
 * Rejects duplicate slots on the same date.
 *
 * @param {TransactionQueries['getAsync']} getAsync
 * @param {string} slotDate
 * @param {string} name
 * @param {string} startTime
 * @param {string} endTime
 * @param {number} [excludedId]
 * @returns {Promise<void>}
 */
async function assertMealSlotAvailable(
  getAsync,
  slotDate,
  name,
  startTime,
  endTime,
  excludedId,
) {
  // Compare names without surrounding whitespace or letter-case differences.
  // Exclude the current record when checking an update.
  const existing = await getAsync(
    `SELECT id
     FROM meal_slots
     WHERE slot_date = ?
       AND trim(name) = trim(?) COLLATE NOCASE
       AND start_time = ?
       AND end_time = ?
       AND id <> ?`,
    [slotDate, name, startTime, endTime, excludedId ?? 0],
  );

  if (existing) {
    throw new DuplicateMealSlotError();
  }

  const overlappingSlot = await getAsync(
    `SELECT id
     FROM meal_slots
     WHERE slot_date = ?
       AND start_time < ?
       AND end_time > ?
       AND id <> ?
     LIMIT 1`,
    [slotDate, endTime, startTime, excludedId ?? 0],
  );

  if (overlappingSlot) {
    throw new MealSlotOverlapError();
  }
}

/**
 * Adds a number of calendar days without applying local-time conversions.
 *
 * @param {string} date
 * @param {number} days
 * @returns {string}
 */
function addCalendarDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

/* CREATE */

/**
 * Creates a meal slot after checking for duplicates.
 *
 * @param {MealSlotInputDTO} input
 * @returns {Promise<MealSlotDTO | null>}
 * @throws {DuplicateMealSlotError} If the same slot already exists.
 */
export async function createMealSlot({
  slotDate,
  name,
  startTime,
  endTime,
  isActive = true,
}) {
  // Keep the duplicate check and insertion in the same transaction.
  return withTransaction(async ({ runAsync, getAsync }) => {
    await assertMealSlotAvailable(getAsync, slotDate, name, startTime, endTime);

    // Store boolean active status as a SQLite integer.
    const result = await runAsync(
      `INSERT INTO meal_slots (
        slot_date, name, start_time, end_time, is_active
      )
      VALUES (?, ?, ?, ?, ?)`,
      [slotDate, name, startTime, endTime, isActive ? 1 : 0],
    );

    // Read the inserted record using API property names.
    /** @type {MealSlotRow | undefined} */
    const slot = await getAsync(
      `SELECT
         id,
         name,
         slot_date AS slotDate,
         start_time AS startTime,
         end_time AS endTime,
         is_active AS isActive
       FROM meal_slots
       WHERE id = ?`,
      [result.lastID],
    );

    return normalizeMealSlot(slot);
  });
}

/**
 * Creates a reusable dining table with a unique name.
 *
 * @param {DiningTableInputDTO} input
 * @returns {Promise<DiningTableDTO | null>}
 * @throws {DuplicateNameError} If another dining table uses the name.
 */
export async function createDiningTable({ name, seatCount, isActive = true }) {
  return withTransaction(async ({ runAsync, getAsync }) => {
    // Prevent case-insensitive duplicate table names.
    await assertNameAvailable(getAsync, "dining_tables", name);

    // Save the table independently of any meal-slot assignment.
    const result = await runAsync(
      `INSERT INTO dining_tables (name, seat_count, is_active)
       VALUES (?, ?, ?)`,
      [name, seatCount, isActive ? 1 : 0],
    );

    // Read and normalize the newly created table.
    /** @type {DiningTableRow | undefined} */
    const table = await getAsync(
      `SELECT
         id,
         name,
         seat_count AS seatCount,
         is_active AS isActive
       FROM dining_tables
       WHERE id = ?`,
      [result.lastID],
    );

    return normalizeDiningTable(table);
  });
}

/* READ */

/**
 * Returns meal slots, with an optional filter for configured capacity.
 *
 * @param {{ requireCapacity?: boolean }} [options]
 * @returns {Promise<MealSlotDTO[]>}
 */
export async function getMealSlots({ requireCapacity = false } = {}) {
  return withTransaction(async ({ allAsync }) => {
    /** @type {MealSlotRow[]} */
    const slots = await allAsync(
      `SELECT
         id,
         name,
         slot_date AS slotDate,
         start_time AS startTime,
         end_time AS endTime,
         is_active AS isActive, closed_at AS closedAt
       FROM meal_slots
       WHERE ? = 0 OR EXISTS (
         SELECT 1
         FROM slot_tables
         JOIN dining_tables ON dining_tables.id = slot_tables.table_id
         WHERE slot_tables.slot_id = meal_slots.id
           AND dining_tables.is_active = 1
           AND dining_tables.seat_count > 0
       )
       ORDER BY start_time, id`,
      [requireCapacity ? 1 : 0],
    );

    return slots.map((slot) => normalizeMealSlot(slot));
  });
}

/**
 * Returns all dining tables, including inactive ones.
 *
 * @returns {Promise<DiningTableDTO[]>}
 */
export async function getDiningTables() {
  return withTransaction(async ({ allAsync }) => {
    // Return reusable table definitions ordered by name and ID.
    /** @type {DiningTableRow[]} */
    const tables = await allAsync(
      `SELECT
         id,
         name,
         seat_count AS seatCount,
         is_active AS isActive
       FROM dining_tables
       ORDER BY name, id`,
    );

    return tables.map((table) => normalizeDiningTable(table));
  });
}

/**
 * Returns assigned tables and configured capacity.
 * Returns null if the slot does not exist.
 *
 * @param {number} slotId
 * @returns {Promise<MealSlotCapacityDTO | null>}
 */
export async function getMealSlotCapacity(slotId) {
  // Open a transaction and delegate the capacity calculation to the helper.
  return withTransaction((queries) => readMealSlotCapacity(slotId, queries));
}

/**
 * Reads occupancy using an already open transaction.
 * Counts booked seats from confirmed allocations and held seats from pending
 * waiting-list offers, and returns remaining capacity.
 * Inactive tables are shown but do not contribute to configured capacity.
 * Returns null if the slot is not scheduled on the booking date.
 *
 * @param {string} bookingDate
 * @param {number} slotId
 * @param {TransactionQueries} queries
 * @returns {Promise<import('../models/models.js').MealSlotOccupancyDTO | null>}
 */
async function readMealSlotOccupancy(
  bookingDate,
  slotId,
  { getAsync, allAsync },
) {
  // Bookings always use their slot's date, so the slot has no seats on any
  // other date. Malformed dates match no slot either.
  /** @type {{ slotId: number, slotName: string } | undefined} */
  const slot = await getAsync(
    `SELECT id AS slotId, name AS slotName
     FROM meal_slots
     WHERE id = ?
       AND slot_date = ?`,
    [slotId, bookingDate],
  );

  if (!slot) return null;

  // [REQUIREMENT] MH-12: Booked seats come from every confirmed allocation of the slot on that date.
  // List the assigned tables and any other table still holding such an
  // allocation, for example after staff removed it from a past service.
  /** @type {Array<DiningTableRow & { isAssigned: number, bookedSeats: number }>} */
  const tables = await allAsync(
    `SELECT
       t.id,
       t.name,
       t.seat_count AS seatCount,
       t.is_active AS isActive,
       st.table_id IS NOT NULL AS isAssigned,
       COALESCE(booked.bookedSeats, 0) AS bookedSeats
     FROM dining_tables AS t
     LEFT JOIN slot_tables AS st
       ON st.table_id = t.id
      AND st.slot_id = ?
     LEFT JOIN (
       SELECT a.table_id AS tableId, SUM(a.seats_reserved) AS bookedSeats
       FROM booking_table_allocations AS a
       JOIN bookings AS b ON b.id = a.booking_id
       WHERE b.booking_date = ?
         AND b.slot_id = ?
         AND b.status = 'confirmed'
       GROUP BY a.table_id
     ) AS booked ON booked.tableId = t.id
     WHERE st.table_id IS NOT NULL
        OR booked.tableId IS NOT NULL
     ORDER BY t.name, t.id`,
    [slotId, bookingDate, slotId],
  );

  // A table cannot leave the slot while an offer holds its seats, so the
  // tables above include every held one.
  const heldSeatsByTable = new Map(
    (await readHeldSeats({ allAsync }, bookingDate, slotId)).map(
      ({ tableId, seatsReserved }) => [tableId, seatsReserved],
    ),
  );

  /** @type {import('../models/models.js').TableOccupancyDTO[]} */
  const occupancyTables = tables.map(({ isAssigned, bookedSeats, ...table }) => {
    const normalized = normalizeDiningTable(table);

    // Only active tables assigned to the slot take bookings, as in booking-dao.js.
    const configuredSeats =
      isAssigned && normalized.isActive ? normalized.seatCount : 0;

    // [REQUIREMENT] MH-16: Seats held by a pending offer are not remaining capacity.
    const heldSeats = heldSeatsByTable.get(normalized.id) ?? 0;

    return {
      ...normalized,
      isAssigned: Boolean(isAssigned),
      configuredSeats,
      bookedSeats,
      heldSeats,
      remainingSeats: Math.max(0, configuredSeats - bookedSeats - heldSeats),
    };
  });

  /** @param {'configuredSeats' | 'bookedSeats' | 'remainingSeats'} key */
  const sumTables = (key) =>
    occupancyTables.reduce((total, table) => total + table[key], 0);

  // [REQUIREMENT] MH-12: Remaining capacity is the sum of the free seats at each table.
  // A table booked beyond its seats does not reduce the free seats of the others.
  return {
    bookingDate,
    slotId: slot.slotId,
    slotName: slot.slotName,
    tables: occupancyTables,
    totalConfiguredSeats: sumTables("configuredSeats"),
    totalBookedSeats: sumTables("bookedSeats"),
    totalRemainingSeats: sumTables("remainingSeats"),
  };
}

/**
 * Returns occupancy (booked and remaining capacity) for a slot on a specific date.
 * Returns null if the slot does not exist or is not scheduled on that date.
 *
 * @param {string} bookingDate - Format: YYYY-MM-DD.
 * @param {number} slotId
 * @returns {Promise<import('../models/models.js').MealSlotOccupancyDTO | null>}
 */
export async function getMealSlotOccupancy(bookingDate, slotId) {
  // Open a transaction and delegate the occupancy calculation to the helper.
  return withTransaction(async (queries) =>
    readMealSlotOccupancy(bookingDate, slotId, queries),
  );
}

/**
 * Returns occupancy for every meal slot scheduled on a date, including inactive slots.
 * All slots are read in one transaction, so the totals reflect the same database state.
 *
 * @param {string} bookingDate - Format: YYYY-MM-DD.
 * @returns {Promise<import('../models/models.js').MealSlotOccupancyDTO[]>}
 */
export async function getMealSlotOccupancyByDate(bookingDate) {
  return withTransaction(async (queries) => {
    // Bookings always share their slot's date, so only that day's slots can hold seats.
    /** @type {Array<{ id: number }>} */
    const slots = await queries.allAsync(
      `SELECT id
       FROM meal_slots
       WHERE slot_date = ?
       ORDER BY start_time, id`,
      [bookingDate],
    );

    /** @type {import('../models/models.js').MealSlotOccupancyDTO[]} */
    const occupancy = [];

    for (const slot of slots) {
      // The slot was just read in this transaction, so the helper cannot return null.
      occupancy.push(
        /** @type {import('../models/models.js').MealSlotOccupancyDTO} */ (
          await readMealSlotOccupancy(bookingDate, slot.id, queries)
        ),
      );
    }

    return occupancy;
  });
}

/**
 * @param {TransactionQueries} queries
 * @param {string} sourceWeekStart
 * @param {Array<{ start: string, status: string }>} weeks
 */
async function saveScheduleCopyHistory(queries, sourceWeekStart, weeks) {
  await queries.runAsync(
    `INSERT INTO schedule_copy_history (source_start, weeks_json)
     VALUES (?, ?)`,
    [sourceWeekStart, JSON.stringify(weeks)],
  );
}

/**
 * Returns saved copy operations, newest first.
 */
export async function getScheduleCopyHistory() {
  return withTransaction(async ({ allAsync }) => {
    const rows = await allAsync(
      `SELECT id, source_start AS sourceWeekStart, created_at AS createdAt,
              weeks_json AS weeksJson
       FROM schedule_copy_history
       ORDER BY id DESC`,
    );

    return rows.map((row) => ({
      id: row.id,
      sourceWeekStart: row.sourceWeekStart,
      createdAt: `${row.createdAt.replace(" ", "T")}Z`,
      weeks: JSON.parse(row.weeksJson),
    }));
  });
}

/**
 * Reads existing slots and confirmed bookings for a destination date range.
 * Both ends of the range are inclusive.
 *
 * @param {string} from
 * @param {string} to
 */
export async function getScheduleCopyPreview(from, to) {
  return withTransaction(async ({ allAsync }) => {
    const scheduledDays = await allAsync(
      `SELECT DISTINCT slot_date AS date
       FROM meal_slots
       WHERE slot_date BETWEEN ? AND ?
       ORDER BY slot_date`,
      [from, to],
    );

    const bookings = await allAsync(
      `SELECT
         b.id AS bookingId,
         b.booking_date AS bookingDate,
         b.party_size AS partySize,
         s.slot_date AS slotDate,
         s.name AS slotName,
         s.start_time AS startTime
       FROM meal_slots AS s
       JOIN bookings AS b ON b.slot_id = s.id
       WHERE s.slot_date BETWEEN ? AND ?
         AND b.status = 'confirmed'
       ORDER BY s.slot_date, s.start_time, b.id`,
      [from, to],
    );

    return {
      scheduledDates: scheduledDays.map((row) => row.date),
      bookings,
    };
  });
}

/**
 * Replaces a destination week with a copy of a source week.
 * The source records and reusable dining tables are never modified.
 * Cancelled bookings of the destination week are deleted with its slots.
 * Active waiting-list requests also prevent the destination from being replaced.
 *
 * @param {{ sourceWeekStart: string, destinationWeekStart: string }} input
 * @returns {Promise<Array<MealSlotDTO & { tableIds: number[] }>>}
 * @throws {WeeklyScheduleConflictError} If destination slots have confirmed bookings.
 * @throws {CapacityConflictError} If destination slots have active waiting-list requests.
 * @throws {DuplicateMealSlotError} If a copied slot conflicts with another slot.
 */
export async function copyWeeklySchedule(input) {
  return withTransaction(async (queries) => {
    const slots = await copyWeekWithinTransaction(input, queries);

    await saveScheduleCopyHistory(queries, input.sourceWeekStart, [
      { start: input.destinationWeekStart, status: "copied" },
    ]);

    return slots;
  });
}

/**
 * Copies all selected weeks together. A failure rolls back the entire series.
 *
 * @param {string} sourceWeekStart
 * @param {string[]} destinations
 */
export async function copySelectedWeeks(sourceWeekStart, destinations) {
  return withTransaction(async (queries) => {
    const copiedSlots = [];

    for (const destinationWeekStart of destinations) {
      const input = { sourceWeekStart, destinationWeekStart };

      try {
        const slots = await copyWeekWithinTransaction(input, queries);

        for (const slot of slots) copiedSlots.push(slot);
      } catch (error) {
        if (error instanceof WeeklyScheduleConflictError) {
          error.message =
            `The week starting ${destinationWeekStart} has confirmed bookings. ` +
            "Deselect it to continue.";
        }
        throw error;
      }
    }

    const weeks = destinations.map((start) => ({
      start,
      status: "copied",
    }));

    await saveScheduleCopyHistory(queries, sourceWeekStart, weeks);

    return copiedSlots;
  });
}

/**
 * Saves a weekly series and its actual outcome in one transaction.
 *
 * @param {string} sourceWeekStart
 * @param {string[]} destinations All candidate week starts, in calendar order.
 * @param {string[]} excludedWeeks Weeks explicitly excluded by staff.
 * @param {string[]} previewBookedWeeks Weeks shown as locked in the preview.
 */
export async function copyScheduleSeries(
  sourceWeekStart,
  destinations,
  excludedWeeks,
  previewBookedWeeks,
) {
  const excluded = new Set(excludedWeeks);
  const previewBooked = new Set(previewBookedWeeks);

  return withTransaction(async (queries) => {
    const sourceSlot = await queries.getAsync(
      `SELECT id
       FROM meal_slots
       WHERE slot_date BETWEEN ? AND ?
       LIMIT 1`,
      [sourceWeekStart, addCalendarDays(sourceWeekStart, 6)],
    );

    if (!sourceSlot) {
      const error = new CapacityConflictError();
      error.message = "The source week has no time slots to copy.";
      throw error;
    }

    const mealSlots = [];
    const weeks = [];

    for (const start of destinations) {
      if (excluded.has(start)) {
        weeks.push({ start, status: "excluded" });
        continue;
      }

      const bookings = await queries.allAsync(
        `SELECT
           b.id AS bookingId,
           b.booking_date AS bookingDate,
           b.party_size AS partySize,
           s.slot_date AS slotDate,
           s.name AS slotName,
           s.start_time AS startTime
         FROM meal_slots AS s
         JOIN bookings AS b ON b.slot_id = s.id
         WHERE s.slot_date BETWEEN ? AND ?
           AND b.status = 'confirmed'
         ORDER BY s.slot_date, s.start_time, b.id`,
        [start, addCalendarDays(start, 6)],
      );

      if (bookings.length > 0) {
        weeks.push({ start, status: "booked", bookings });
        continue;
      }

      if (previewBooked.has(start)) {
        const error = new CapacityConflictError();
        error.code = "SCHEDULE_PREVIEW_CHANGED";
        error.message =
          `The week starting ${start} is now available. ` +
          "Review your selection before copying.";
        throw error;
      }

      const slots = await copyWeekWithinTransaction(
        { sourceWeekStart, destinationWeekStart: start },
        queries,
      );

      for (const slot of slots) mealSlots.push(slot);
      weeks.push({ start, status: "copied" });
    }

    await saveScheduleCopyHistory(queries, sourceWeekStart, weeks);

    return { mealSlots, weeks };
  });
}

/**
 * @param {{sourceWeekStart: string, destinationWeekStart: string}} input
 * @param {TransactionQueries} queries
 */
async function copyWeekWithinTransaction(
  { sourceWeekStart, destinationWeekStart },
  { runAsync, getAsync, allAsync },
) {
  const sourceWeekEnd = addCalendarDays(sourceWeekStart, 7);
  const destinationWeekEnd = addCalendarDays(destinationWeekStart, 7);

  /** @type {MealSlotRow[]} */
  const sourceSlots = await allAsync(
    `SELECT
         id,
         name,
         slot_date AS slotDate,
         start_time AS startTime,
         end_time AS endTime,
         is_active AS isActive
       FROM meal_slots
       WHERE slot_date >= ?
         AND slot_date < ?
       ORDER BY slot_date, start_time, id`,
    [sourceWeekStart, sourceWeekEnd],
  );

  if (sourceSlots.length === 0) {
    const error = new CapacityConflictError();
    error.message = "The source week has no time slots to copy.";
    throw error;
  }

  /** @type {Array<{ id: number, slotDate: string, startTime: string, hasMenu: number }>} */
  const destinationSlots = await allAsync(
    `SELECT
       s.id,
       s.slot_date AS slotDate,
       s.start_time AS startTime,
       EXISTS (
         SELECT 1 FROM meal_slot_menus AS m WHERE m.slot_id = s.id
       ) AS hasMenu
     FROM meal_slots AS s
     WHERE s.slot_date >= ?
       AND s.slot_date < ?`,
    [destinationWeekStart, destinationWeekEnd],
  );

  const now = Date.now();
  const hasHistoricalMenu = destinationSlots.some(
    ({ slotDate, startTime, hasMenu }) =>
      hasMenu && getMealStartTimestamp(slotDate, startTime) <= now,
  );

  if (hasHistoricalMenu) {
    const error = new CapacityConflictError();
    error.message =
      `The week starting ${destinationWeekStart} contains a menu for a meal ` +
      "that has already started and cannot be replaced.";
    throw error;
  }

  if (destinationSlots.length > 0) {
    const destinationIds = destinationSlots.map((slot) => slot.id);
    const placeholders = destinationIds.map(() => "?").join(", ");

    // [REQUIREMENT] MH-09: Replace the entire destination week only if it has no confirmed bookings.
    // Cancelled bookings are no longer reservations, so only confirmed ones block the copy.
    const booking = await getAsync(
      `SELECT 1
         FROM bookings
         WHERE slot_id IN (${placeholders})
           AND status = 'confirmed'
         LIMIT 1`,
      destinationIds,
    );

    if (booking) {
      throw new WeeklyScheduleConflictError();
    }

    const waitingRequest = await getAsync(
      `SELECT 1
         FROM waiting_list_requests
         WHERE slot_id IN (${placeholders})
           AND status IN ('waiting', 'offered')
         LIMIT 1`,
      destinationIds,
    );

    if (waitingRequest) {
      const error = new CapacityConflictError();
      error.message =
        "The destination week contains active waiting-list requests and cannot be replaced.";
      throw error;
    }

    // bookings.slot_id has no cascading delete, so remove the remaining
    // cancelled bookings and their table allocations before the slots.
    await runAsync(
      `DELETE FROM booking_table_allocations
         WHERE booking_id IN (
           SELECT id
           FROM bookings
           WHERE slot_id IN (${placeholders})
             AND status = 'cancelled'
         )`,
      destinationIds,
    );
    await runAsync(
      `DELETE FROM bookings
         WHERE slot_id IN (${placeholders})
           AND status = 'cancelled'`,
      destinationIds,
    );
    await runAsync(
      `DELETE FROM slot_tables
         WHERE slot_id IN (${placeholders})`,
      destinationIds,
    );
    await runAsync(
      `DELETE FROM meal_slots
         WHERE id IN (${placeholders})`,
      destinationIds,
    );
  }

  const copiedSlots = [];

  // [REQUIREMENT] MH-09: Copy each source slot and its table assignments to the corresponding destination day.
  for (const sourceSlot of sourceSlots) {
    const sourceDate = new Date(`${sourceSlot.slotDate}T00:00:00Z`);
    const sourceStart = new Date(`${sourceWeekStart}T00:00:00Z`);
    const dayOffset = Math.round(
      (sourceDate.getTime() - sourceStart.getTime()) / (24 * 60 * 60 * 1000),
    );
    const destinationDate = addCalendarDays(destinationWeekStart, dayOffset);

    await assertMealSlotAvailable(
      getAsync,
      destinationDate,
      sourceSlot.name,
      sourceSlot.startTime,
      sourceSlot.endTime,
    );

    const result = await runAsync(
      `INSERT INTO meal_slots (
           slot_date, name, start_time, end_time, is_active
         )
         VALUES (?, ?, ?, ?, ?)`,
      [
        destinationDate,
        sourceSlot.name,
        sourceSlot.startTime,
        sourceSlot.endTime,
        sourceSlot.isActive,
      ],
    );

    const assignedTables = await allAsync(
      `SELECT table_id AS tableId
         FROM slot_tables
         WHERE slot_id = ?
         ORDER BY table_id`,
      [sourceSlot.id],
    );

    for (const { tableId } of assignedTables) {
      await runAsync(
        `INSERT INTO slot_tables (slot_id, table_id)
           VALUES (?, ?)`,
        [result.lastID, tableId],
      );
    }

    copiedSlots.push({
      ...normalizeMealSlot({
        ...sourceSlot,
        id: result.lastID,
        slotDate: destinationDate,
      }),
      tableIds: assignedTables.map(({ tableId }) => tableId),
    });
  }

  return copiedSlots;
}

/* UPDATE */

/**
 * Closes a slot and cancels its confirmed bookings and active waiting requests
 * atomically. Returns null if the slot does not exist.
 *
 * @param {number} slotId
 * @returns {Promise<{ mealSlot: MealSlotDTO, cancelledBookings: {
 *   booking: import('../models/models.js').BookingDTO,
 *   hiker: { full_name: string, email: string | null }
 * }[] } | null>}
 */
export async function closeMealSlot(slotId) {
  return withTransaction(async (queries) => {
    const { getAsync, runAsync } = queries;
    /** @type {MealSlotRow | undefined} */
    const slot = await getAsync(
      `SELECT id, name, slot_date AS slotDate, start_time AS startTime,
              end_time AS endTime, is_active AS isActive, closed_at AS closedAt
       FROM meal_slots WHERE id = ?`,
      [slotId],
    );
    if (!slot) return null;

    /** @type {{ id: number, full_name: string, email: string | null }[]} */
    const owners = await queries.allAsync(
      `SELECT b.id, u.full_name, u.email
       FROM bookings AS b JOIN users AS u ON u.id = b.hiker_id
       WHERE b.slot_id = ? AND b.booking_date = ? AND b.status = 'confirmed'
       ORDER BY b.id`,
      [slotId, slot.slotDate],
    );
    /** @type {{ booking: import('../models/models.js').BookingDTO,
     *   hiker: { full_name: string, email: string | null } }[]} */
    const cancelledBookings = [];
    for (const owner of owners) {
      const booking = await readBooking(queries, owner.id);
      if (!booking) throw new Error(`Booking ${owner.id} could not be read.`);
      cancelledBookings.push({
        booking: { ...booking, status: "cancelled" },
        hiker: { full_name: owner.full_name, email: owner.email },
      });
    }

    const closedAt = slot.closedAt ?? new Date().toISOString();
    await runAsync(
      "UPDATE meal_slots SET is_active = 0, closed_at = ? WHERE id = ?",
      [closedAt, slotId],
    );
    await runAsync(
      `UPDATE bookings SET status = 'cancelled'
       WHERE slot_id = ? AND booking_date = ? AND status = 'confirmed'`,
      [slotId, slot.slotDate],
    );
    await cancelWaitingListForSlot(queries, slot.slotDate, slotId);

    return {
      mealSlot: { ...slot, isActive: false, closedAt },
      cancelledBookings,
    };
  });
}

/**
 * Replaces the editable fields of a meal slot.
 * Returns null if the slot does not exist.
 *
 * @param {number} slotId
 * @param {MealSlotInputDTO & { isActive: boolean }} input
 * @returns {Promise<MealSlotDTO | null>}
 * @throws {DuplicateMealSlotError} If the same slot already exists.
 */
export async function updateMealSlot(
  slotId,
  { slotDate, name, startTime, endTime, isActive },
) {
  // Validate booking safety and save the update atomically.
  return withTransaction(async ({ runAsync, getAsync, allAsync }) => {
    // Load the existing values to determine which fields are changing.
    const existingSlot = await getAsync(
      `SELECT
        id,
        slot_date AS slotDate,
        start_time AS startTime,
        end_time AS endTime,
        is_active AS isActive
      FROM meal_slots
      WHERE id = ?`,
      [slotId],
    );

    if (!existingSlot) return null;

    const dateChanged = existingSlot.slotDate !== slotDate;
    const timesChanged =
      existingSlot.startTime !== startTime || existingSlot.endTime !== endTime;

    if (dateChanged || existingSlot.startTime !== startTime) {
      const menu = await getAsync(
        "SELECT 1 FROM meal_slot_menus WHERE slot_id = ?",
        [slotId],
      );

      if (
        menu &&
        getMealStartTimestamp(existingSlot.slotDate, existingSlot.startTime) <=
          Date.now()
      ) {
        const error = new CapacityConflictError();
        error.message =
          "The date and start time of a started slot with a menu cannot be changed.";
        throw error;
      }
    }

    // A slot with any confirmed booking or active waiting-list request cannot
    // move to another date.
    if (dateChanged) {
      const confirmedBooking = await getAsync(
        `SELECT id
        FROM bookings
        WHERE slot_id = ?
          AND status = 'confirmed'
        LIMIT 1`,
        [slotId],
      );

      if (confirmedBooking) {
        throw new CapacityConflictError();
      }

      // [REQUIREMENT] MH-16: Waiting-list requests keep the date and time chosen by the hiker.
      // Requests left on the old date could neither receive an offer nor be
      // closed when the meal starts.
      const activeRequest = await getAsync(
        `SELECT 1
        FROM waiting_list_requests
        WHERE slot_id = ?
          AND status IN ('waiting', 'offered')
        LIMIT 1`,
        [slotId],
      );

      if (activeRequest) {
        const error = new CapacityConflictError();
        error.message =
          "This meal slot has active waiting-list requests and cannot move to another date.";
        throw error;
      }
    }

    // Detect changes that could disrupt current or future reservations.
    const isBeingDeactivated = Boolean(existingSlot.isActive) && !isActive;

    // Protect confirmed bookings dated today or later.
    if (timesChanged || isBeingDeactivated) {
      const confirmedBooking = await getAsync(
        `SELECT id
        FROM bookings
        WHERE slot_id = ?
          AND status = 'confirmed'
          AND booking_date >= ?
        LIMIT 1`,
        [slotId, getTodayInHutTimeZone()],
      );

      if (confirmedBooking) {
        throw new CapacityConflictError();
      }
    }

    // [REQUIREMENT] MH-16: A pending offer keeps its date, times and seats until its deadline.
    if (dateChanged || timesChanged || isBeingDeactivated) {
      const heldSeats = await readHeldSeats(
        { allAsync },
        existingSlot.slotDate,
        slotId,
      );

      if (heldSeats.length > 0) {
        throw new CapacityConflictError();
      }
    }

    // Reject a duplicate while allowing the slot to retain its own values.
    await assertMealSlotAvailable(
      getAsync,
      slotDate,
      name,
      startTime,
      endTime,
      slotId,
    );

    if (isActive) {
      // Check existing assignments against the proposed date and time range.
      /** @type {{ tableId: number }[]} */
      const assignedTables = await allAsync(
        `SELECT table_id AS tableId
        FROM slot_tables
        WHERE slot_id = ?`,
        [slotId],
      );

      await assertNoTableSlotOverlap(
        getAsync,
        slotId,
        slotDate,
        startTime,
        endTime,
        assignedTables.map((table) => table.tableId),
      );
    }

    // Persist the slot only after every conflict check passes.
    await runAsync(
      `UPDATE meal_slots
      SET slot_date = ?,
          name = ?,
          start_time = ?,
          end_time = ?,
          is_active = ?,
          closed_at = CASE WHEN ? = 1 THEN NULL ELSE closed_at END
      WHERE id = ?`,
      [slotDate, name, startTime, endTime, isActive ? 1 : 0, isActive ? 1 : 0, slotId],
    );

    // Return the updated record with a boolean active flag.
    /** @type {MealSlotRow | undefined} */
    const slot = await getAsync(
      `SELECT
         id,
         name,
         slot_date AS slotDate,
         start_time AS startTime,
         end_time AS endTime,
         is_active AS isActive, closed_at AS closedAt
       FROM meal_slots
       WHERE id = ?`,
      [slotId],
    );

    return normalizeMealSlot(slot);
  });
}

/**
 * Replaces the editable fields of a dining table.
 * Returns null if the table does not exist.
 *
 * @param {number} tableId
 * @param {DiningTableInputDTO & { isActive: boolean }} input
 * @returns {Promise<DiningTableDTO | null>}
 * @throws {DuplicateNameError} If another dining table uses the name.
 */
export async function updateDiningTable(
  tableId,
  { name, seatCount, isActive },
) {
  return withTransaction(async ({ runAsync, getAsync }) => {
    // Report a missing table before checking for a name conflict.
    const existingTable = await getAsync(
      "SELECT id FROM dining_tables WHERE id = ?",
      [tableId],
    );

    if (!existingTable) return null;

    // Allow the table to retain its own name.
    await assertNameAvailable(getAsync, "dining_tables", name, tableId);

    // Reject capacity reductions below the seats already reserved per slot.
    // Deactivation is checked as a proposed capacity of zero.
    // [REQUIREMENT] MH-16: Bookings and pending offers sharing the table count together.
    const conflict = await getAsync(
      `SELECT 1
      FROM (
        SELECT b.booking_date AS bookingDate,
               b.slot_id AS slotId,
               a.seats_reserved AS seatsReserved
        FROM booking_table_allocations AS a
        JOIN bookings AS b ON b.id = a.booking_id
        WHERE a.table_id = ?
          AND b.status = 'confirmed'
          AND b.booking_date >= ?
        UNION ALL
        SELECT r.booking_date, r.slot_id, a.seats_reserved
        FROM waiting_list_table_allocations AS a
        JOIN waiting_list_requests AS r ON r.id = a.request_id
        WHERE a.table_id = ?
          AND ${ACTIVE_HOLD_CONDITION}
      )
      GROUP BY bookingDate, slotId
      HAVING SUM(seatsReserved) > ?
      LIMIT 1`,
      [
        tableId,
        getTodayInHutTimeZone(),
        tableId,
        new Date().toISOString(),
        isActive ? seatCount : 0,
      ],
    );

    if (conflict) {
      throw new CapacityConflictError();
    }

    // Update the reusable table definition after validating booking safety.
    await runAsync(
      `UPDATE dining_tables
       SET name = ?,
           seat_count = ?,
           is_active = ?
       WHERE id = ?`,
      [name, seatCount, isActive ? 1 : 0, tableId],
    );

    // Retrieve and normalize the saved table.
    /** @type {DiningTableRow | undefined} */
    const table = await getAsync(
      `SELECT
         id,
         name,
         seat_count AS seatCount,
         is_active AS isActive
       FROM dining_tables
       WHERE id = ?`,
      [tableId],
    );

    return normalizeDiningTable(table);
  });
}

/**
 * Replaces all table assignments in a single transaction.
 * An empty list clears assignments; duplicate IDs are ignored.
 * Inactive tables can be assigned, but do not contribute to capacity.
 * Returns null if the slot does not exist.
 *
 * @param {number} slotId
 * @param {number[]} tableIds
 * @returns {Promise<MealSlotCapacityDTO | null>}
 * @throws {TypeError} If tableIds is not an array of integers.
 * @throws {DiningTablesNotFoundError} If a requested table does not exist.
 */
export async function setMealSlotTables(slotId, tableIds) {
  // Reject values SQLite could otherwise coerce into matching numeric IDs.
  if (
    !Array.isArray(tableIds) ||
    !tableIds.every((tableId) => Number.isInteger(tableId))
  ) {
    throw new TypeError("Table IDs must be provided as an array of integers.");
  }

  // Store each table assignment only once.
  const uniqueTableIds = [...new Set(tableIds)];

  // Validate and replace assignments within the same transaction.
  return withTransaction(async (queries) => {
    const { runAsync, getAsync, allAsync } = queries;

    // Read the slot details needed for overlap checks.
    const slot = await getAsync(
      `SELECT
        id,
        slot_date AS slotDate,
        start_time AS startTime,
        end_time AS endTime,
        is_active AS isActive
      FROM meal_slots
      WHERE id = ?`,
      [slotId],
    );

    if (!slot) return null;

    // Validate every requested table before changing existing assignments.
    if (uniqueTableIds.length > 0) {
      const placeholders = uniqueTableIds.map(() => "?").join(", ");

      /** @type {{ id: number }[]} */
      const existingTables = await allAsync(
        `SELECT id
         FROM dining_tables
         WHERE id IN (${placeholders})`,
        uniqueTableIds,
      );

      const existingTableIds = new Set(existingTables.map((table) => table.id));

      // Identify requested IDs that are missing from the database.
      const missingTableIds = uniqueTableIds.filter(
        (tableId) => !existingTableIds.has(tableId),
      );

      if (missingTableIds.length > 0) {
        throw new DiningTablesNotFoundError(missingTableIds);
      }
    }

    // Active slots cannot share a table with overlapping active slots.
    if (slot.isActive) {
      await assertNoTableSlotOverlap(
        getAsync,
        slotId,
        slot.slotDate,
        slot.startTime,
        slot.endTime,
        uniqueTableIds,
      );
    }

    // Restrict the booking check to tables that would be removed.
    // With an empty selection, every existing allocation is checked.
    const retainedClause =
      uniqueTableIds.length > 0
        ? `AND a.table_id NOT IN (${uniqueTableIds.map(() => "?").join(", ")})`
        : "";

    // Prevent removing tables used by confirmed bookings dated today or later.
    const conflict = await getAsync(
      `SELECT 1
      FROM booking_table_allocations AS a
      JOIN bookings AS b ON b.id = a.booking_id
      WHERE b.slot_id = ?
        AND b.status = 'confirmed'
        AND b.booking_date >= ?
        ${retainedClause}
      LIMIT 1`,
      [slotId, getTodayInHutTimeZone(), ...uniqueTableIds],
    );

    // [REQUIREMENT] MH-16: A table cannot be removed while a pending offer holds its seats.
    const heldSeats = await readHeldSeats(queries, slot.slotDate, slotId);
    const removesHeldTable = heldSeats.some(
      ({ tableId }) => !uniqueTableIds.includes(tableId),
    );

    if (conflict || removesHeldTable) {
      throw new CapacityConflictError();
    }

    // Replace the previous assignment with the complete requested set.
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slotId]);

    for (const tableId of uniqueTableIds) {
      await runAsync(
        `INSERT INTO slot_tables (slot_id, table_id)
         VALUES (?, ?)`,
        [slotId, tableId],
      );
    }

    // Return the updated capacity without opening a nested transaction.
    return readMealSlotCapacity(slotId, queries);
  });
}
