import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  createDiningTable,
  createMealSlot,
  copyScheduleSeries,
  copySelectedWeeks,
  copyWeeklySchedule,
  DiningTablesNotFoundError,
  DuplicateMealSlotError,
  DuplicateNameError,
  getDiningTables,
  WeeklyScheduleConflictError,
  getMealSlotCapacity,
  getMealSlotOccupancy,
  getMealSlotOccupancyByDate,
  getMealSlots,
  setMealSlotTables,
  updateDiningTable,
  updateMealSlot,
} from "../../dao/capacity-dao.js";

import { getAsync, initializeDatabase, runAsync } from "../../db.js";

// Generate unique names for the shared test fixtures.
const uniqueSuffix = `${Date.now()}-${Math.random()}`;

// Keep the shared slot and table available for updates and cleanup.
let slotId;
let tableId;

// Initialize the database and create the shared fixtures before the suites.
beforeAll(async () => {
  await initializeDatabase();

  const slot = await createMealSlot({
    slotDate: "2099-12-30",
    name: `Capacity test slot ${uniqueSuffix}`,
    startTime: "18:00",
    endTime: "20:00",
  });

  slotId = slot.id;

  const table = await createDiningTable({
    name: `Capacity test table ${uniqueSuffix}`,
    seatCount: 4,
  });

  tableId = table.id;
});

// Remove assignments before deleting the shared slot and table.
afterAll(async () => {
  if (slotId) {
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slotId]);

    await runAsync("DELETE FROM meal_slots WHERE id = ?", [slotId]);
  }

  if (tableId) {
    await runAsync("DELETE FROM slot_tables WHERE table_id = ?", [tableId]);

    await runAsync("DELETE FROM dining_tables WHERE id = ?", [tableId]);
  }
});

describe("meal-slot and dining-table data access", () => {
  it("preserves a past slot and its menu when copying a weekly schedule", async () => {
    const sourceWeekStart = "2020-01-06";
    const destinationWeekStart = "2020-01-13";
    const sourceName = `Copy source ${uniqueSuffix}`;
    const destinationName = `Historical lunch ${uniqueSuffix}`;
    const menuContent = "**Polenta**\n- Mountain cheese";

    try {
      await runAsync(
        `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
         VALUES (?, ?, '12:00', '13:00')`,
        [sourceWeekStart, sourceName],
      );

      const destination = await runAsync(
        `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
         VALUES (?, ?, '12:00', '13:00')`,
        [destinationWeekStart, destinationName],
      );

      await runAsync(
        "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
        [destination.lastID, menuContent],
      );

      await expect(
        copyWeeklySchedule({ sourceWeekStart, destinationWeekStart }),
      ).rejects.toThrow(/contains a menu for a meal that has already started/);

      expect(
        await getAsync(
          `SELECT s.name, m.content
           FROM meal_slots AS s
           JOIN meal_slot_menus AS m ON m.slot_id = s.id
           WHERE s.id = ?`,
          [destination.lastID],
        ),
      ).toEqual({ name: destinationName, content: menuContent });
    } finally {
      await runAsync("DELETE FROM meal_slots WHERE name IN (?, ?)", [
        sourceName,
        destinationName,
      ]);
    }
  });

  it("copies a weekly schedule with new slots and table assignments", async () => {
    const suffix = `${Date.now()}-${Math.random()}`;
    const table = await createDiningTable({
      name: `Weekly copy table ${suffix}`,
      seatCount: 4,
      isActive: false,
    });

    const sourceSlots = [];
    const destinationSlots = [];

    try {
      sourceSlots.push(
        await createMealSlot({
          slotDate: "2098-01-05",
          name: `Weekly copy dinner ${suffix}`,
          startTime: "18:00",
          endTime: "20:00",
          isActive: false,
        }),
        await createMealSlot({
          slotDate: "2098-01-06",
          name: `Weekly copy lunch ${suffix}`,
          startTime: "12:00",
          endTime: "14:00",
        }),
      );
      await setMealSlotTables(sourceSlots[0].id, [table.id]);

      destinationSlots.push(
        await createMealSlot({
          slotDate: "2098-02-05",
          name: `Old destination slot ${suffix}`,
          startTime: "10:00",
          endTime: "11:00",
        }),
      );

      const copied = await copyWeeklySchedule({
        sourceWeekStart: "2098-01-05",
        destinationWeekStart: "2098-02-02",
      });

      expect(copied).toHaveLength(2);
      expect(copied).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            slotDate: "2098-02-02",
            name: `Weekly copy dinner ${suffix}`,
            startTime: "18:00",
            endTime: "20:00",
            isActive: false,
            tableIds: [table.id],
          }),
          expect.objectContaining({
            slotDate: "2098-02-03",
            name: `Weekly copy lunch ${suffix}`,
            isActive: true,
            tableIds: [],
          }),
        ]),
      );
      expect(
        copied.every(
          (slot) => !sourceSlots.some((source) => source.id === slot.id),
        ),
      ).toBe(true);

      const remainingDestination = await getMealSlots();
      expect(
        remainingDestination.some((slot) => slot.id === destinationSlots[0].id),
      ).toBe(false);
    } finally {
      const slotsToDelete = [...sourceSlots, ...destinationSlots];
      const copiedSlots = await getMealSlots();
      const testSlots = copiedSlots.filter((slot) =>
        slot.name.endsWith(suffix),
      );

      for (const slot of [...slotsToDelete, ...testSlots]) {
        await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slot.id]);
        await runAsync("DELETE FROM meal_slots WHERE id = ?", [slot.id]);
      }
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.id]);
    }
  });

  it("does not replace a destination week that contains bookings", async () => {
    const suffix = `${Date.now()}-${Math.random()}`;
    const sourceSlot = await createMealSlot({
      slotDate: "2098-03-02",
      name: `Source lunch ${suffix}`,
      startTime: "12:00",
      endTime: "13:00",
    });
    const destinationSlot = await createMealSlot({
      slotDate: "2098-04-07",
      name: `Booked destination slot ${suffix}`,
      startTime: "18:00",
      endTime: "20:00",
    });
    const hiker = await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, ?, 'hiker')`,
      [
        `Weekly copy hiker ${suffix}`,
        `weekly-copy-${suffix}@example.com`,
        "test-password-hash",
      ],
    );
    const booking = await runAsync(
      `INSERT INTO bookings (
         hiker_id, booking_date, slot_id, party_size, status
       )
       VALUES (?, ?, ?, ?, 'confirmed')`,
      [hiker.lastID, destinationSlot.slotDate, destinationSlot.id, 1],
    );

    try {
      await expect(
        copyWeeklySchedule({
          sourceWeekStart: "2098-03-02",
          destinationWeekStart: "2098-04-06",
        }),
      ).rejects.toBeInstanceOf(WeeklyScheduleConflictError);

      const unchanged = await getMealSlots();
      expect(unchanged.some((slot) => slot.id === destinationSlot.id)).toBe(
        true,
      );
    } finally {
      await runAsync(
        "DELETE FROM booking_table_allocations WHERE booking_id = ?",
        [booking.lastID],
      );
      await runAsync("DELETE FROM bookings WHERE id = ?", [booking.lastID]);

      await runAsync("DELETE FROM slot_tables WHERE slot_id IN (?, ?)", [
        destinationSlot.id,
        sourceSlot.id,
      ]);
      await runAsync("DELETE FROM meal_slots WHERE id IN (?, ?)", [
        destinationSlot.id,
        sourceSlot.id,
      ]);

      await runAsync("DELETE FROM users WHERE id = ?", [hiker.lastID]);
    }
  });

  it.each(["waiting", "offered"])(
    "preserves %s waiting-list requests when copying a schedule",
    async (status) => {
      const sourceWeekStart = "2098-09-01";
      const destinationWeekStart = "2098-09-08";
      const sourceSlot = await createMealSlot({
        slotDate: sourceWeekStart,
        name: `Waiting source ${uniqueSuffix}`,
        startTime: "12:00",
        endTime: "13:00",
      });
      const destinationSlot = await createMealSlot({
        slotDate: destinationWeekStart,
        name: `Waiting destination ${uniqueSuffix}`,
        startTime: "12:00",
        endTime: "13:00",
      });
      const hiker = await runAsync(
        `INSERT INTO users (full_name, email, password_hash, role)
         VALUES (?, ?, 'hash', 'hiker')`,
        [`Waiting hiker ${uniqueSuffix}`, `waiting-${uniqueSuffix}@example.com`],
      );
      const waitingRequest = await runAsync(
        `INSERT INTO waiting_list_requests
         (hiker_id, booking_date, slot_id, party_size, request_order, status)
         VALUES (?, ?, ?, 2, 1, ?)`,
        [hiker.lastID, destinationWeekStart, destinationSlot.id, status],
      );
      await runAsync(
        `INSERT INTO waiting_list_table_allocations
         (request_id, table_id, seats_reserved) VALUES (?, ?, 2)`,
        [waitingRequest.lastID, tableId],
      );

      try {
        const copyActions = [
          () => copyWeeklySchedule({ sourceWeekStart, destinationWeekStart }),
          () => copySelectedWeeks(sourceWeekStart, [destinationWeekStart]),
          () => copyScheduleSeries(sourceWeekStart, [destinationWeekStart], [], []),
        ];
        for (const copy of copyActions) {
          await expect(copy()).rejects.toMatchObject({
            code: "CAPACITY_CONFLICT",
            message: "The destination week contains active waiting-list requests and cannot be replaced.",
          });
        }

        expect(await getAsync(
          "SELECT slot_id, status FROM waiting_list_requests WHERE id = ?",
          [waitingRequest.lastID],
        )).toEqual({ slot_id: destinationSlot.id, status });
        expect(await getAsync(
          "SELECT table_id, seats_reserved FROM waiting_list_table_allocations WHERE request_id = ?",
          [waitingRequest.lastID],
        )).toEqual({ table_id: tableId, seats_reserved: 2 });
        expect(await getAsync("SELECT id FROM meal_slots WHERE id = ?", [
          destinationSlot.id,
        ])).toEqual({ id: destinationSlot.id });
      } finally {
        await runAsync("DELETE FROM waiting_list_requests WHERE id = ?", [
          waitingRequest.lastID,
        ]);
        await runAsync("DELETE FROM meal_slots WHERE id IN (?, ?)", [
          sourceSlot.id,
          destinationSlot.id,
        ]);
        await runAsync("DELETE FROM users WHERE id = ?", [hiker.lastID]);
      }
    },
  );

  // Cancelled bookings are not reservations, so they must not block the copy.
  it("replaces a destination week with only cancelled bookings and waiting-list requests", async () => {
    const suffix = `${Date.now()}-${Math.random()}`;
    const table = await createDiningTable({
      name: `Cancelled booking table ${suffix}`,
      seatCount: 4,
      isActive: false,
    });
    const sourceSlot = await createMealSlot({
      slotDate: "2098-05-05",
      name: `Cancelled booking source slot ${suffix}`,
      startTime: "12:00",
      endTime: "14:00",
    });
    const destinationSlot = await createMealSlot({
      slotDate: "2098-06-08",
      name: `Cancelled booking destination slot ${suffix}`,
      startTime: "18:00",
      endTime: "20:00",
    });
    await setMealSlotTables(destinationSlot.id, [table.id]);

    const hiker = await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, ?, 'hiker')`,
      [
        `Cancelled booking hiker ${suffix}`,
        `cancelled-booking-${suffix}@example.com`,
        "test-password-hash",
      ],
    );
    const booking = await runAsync(
      `INSERT INTO bookings (
         hiker_id, booking_date, slot_id, party_size, status
       )
       VALUES (?, ?, ?, ?, 'cancelled')`,
      [hiker.lastID, destinationSlot.slotDate, destinationSlot.id, 2],
    );
    await runAsync(
      `INSERT INTO booking_table_allocations (
         booking_id, table_id, seats_reserved
       )
       VALUES (?, ?, ?)`,
      [booking.lastID, table.id, 2],
    );
    const waitingRequest = await runAsync(
      `INSERT INTO waiting_list_requests
       (hiker_id, booking_date, slot_id, party_size, request_order, status)
       VALUES (?, ?, ?, 2, 1, 'cancelled')`,
      [hiker.lastID, destinationSlot.slotDate, destinationSlot.id],
    );

    try {
      const copied = await copyWeeklySchedule({
        sourceWeekStart: "2098-05-04",
        destinationWeekStart: "2098-06-08",
      });

      expect(copied).toEqual([
        expect.objectContaining({
          slotDate: "2098-06-09",
          name: sourceSlot.name,
        }),
      ]);

      // The old destination slot is replaced together with its dependent rows.
      expect(
        await getAsync("SELECT 1 FROM meal_slots WHERE id = ?", [
          destinationSlot.id,
        ]),
      ).toBeUndefined();
      expect(
        await getAsync("SELECT 1 FROM slot_tables WHERE slot_id = ?", [
          destinationSlot.id,
        ]),
      ).toBeUndefined();
      expect(
        await getAsync("SELECT 1 FROM bookings WHERE id = ?", [booking.lastID]),
      ).toBeUndefined();
      expect(
        await getAsync(
          "SELECT 1 FROM booking_table_allocations WHERE booking_id = ?",
          [booking.lastID],
        ),
      ).toBeUndefined();
      expect(
        await getAsync("SELECT 1 FROM waiting_list_requests WHERE id = ?", [
          waitingRequest.lastID,
        ]),
      ).toBeUndefined();
    } finally {
      await runAsync("DELETE FROM waiting_list_requests WHERE id = ?", [
        waitingRequest.lastID,
      ]);
      await runAsync(
        "DELETE FROM booking_table_allocations WHERE booking_id = ?",
        [booking.lastID],
      );
      await runAsync("DELETE FROM bookings WHERE id = ?", [booking.lastID]);

      const testSlots = (await getMealSlots()).filter((slot) =>
        slot.name.endsWith(suffix),
      );

      for (const slot of testSlots) {
        await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slot.id]);
        await runAsync("DELETE FROM meal_slots WHERE id = ?", [slot.id]);
      }
      await runAsync("DELETE FROM users WHERE id = ?", [hiker.lastID]);
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.id]);
    }
  });

  // Created records must be returned with their configured values.
  it("reads the created meal slot and dining table", async () => {
    const slots = await getMealSlots();
    const tables = await getDiningTables();

    expect(slots.find((slot) => slot.id === slotId)).toMatchObject({
      slotDate: "2099-12-30",
      name: `Capacity test slot ${uniqueSuffix}`,
      startTime: "18:00",
      endTime: "20:00",
      isActive: true,
    });

    expect(tables.find((table) => table.id === tableId)).toMatchObject({
      name: `Capacity test table ${uniqueSuffix}`,
      seatCount: 4,
      isActive: true,
    });
  });

  // Updates must return the new values while preserving record IDs.
  it("updates a meal slot and a dining table", async () => {
    const updatedSlot = await updateMealSlot(slotId, {
      slotDate: "2099-12-30",
      name: `Updated capacity test slot ${uniqueSuffix}`,
      startTime: "19:00",
      endTime: "21:00",
      isActive: true,
    });

    const updatedTable = await updateDiningTable(tableId, {
      name: `Updated capacity test table ${uniqueSuffix}`,
      seatCount: 6,
      isActive: true,
    });

    expect(updatedSlot).toMatchObject({
      id: slotId,
      slotDate: "2099-12-30",
      name: `Updated capacity test slot ${uniqueSuffix}`,
      startTime: "19:00",
      endTime: "21:00",
      isActive: true,
    });

    expect(updatedTable).toMatchObject({
      id: tableId,
      name: `Updated capacity test table ${uniqueSuffix}`,
      seatCount: 6,
      isActive: true,
    });
  });

  // Updating a missing record must return null.
  it("returns null when updating a meal slot or table that does not exist", async () => {
    const missingSlot = await updateMealSlot(-1, {
      slotDate: "2099-12-30",
      name: "Missing slot",
      startTime: "18:00",
      endTime: "20:00",
      isActive: true,
    });

    const missingTable = await updateDiningTable(-1, {
      name: "Missing table",
      seatCount: 2,
      isActive: true,
    });

    expect(missingSlot).toBeNull();
    expect(missingTable).toBeNull();
  });

  // Inactive records must retain their status and remain available in listings.
  it("creates inactive meal slots and dining tables", async () => {
    let inactiveSlotId;
    let inactiveTableId;

    try {
      const slot = await createMealSlot({
        slotDate: "2099-12-30",
        name: `Inactive slot ${uniqueSuffix}`,
        startTime: "08:00",
        endTime: "09:00",
        isActive: false,
      });

      inactiveSlotId = slot.id;

      const table = await createDiningTable({
        name: `Inactive table ${uniqueSuffix}`,
        seatCount: 4,
        isActive: false,
      });

      inactiveTableId = table.id;

      expect(slot.isActive).toBe(false);
      expect(table.isActive).toBe(false);

      expect(await getMealSlots()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: inactiveSlotId,
            isActive: false,
          }),
        ]),
      );

      expect(await getDiningTables()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: inactiveTableId,
            isActive: false,
          }),
        ]),
      );
    } finally {
      // Remove local fixtures even if an assertion fails.
      if (inactiveSlotId) {
        await runAsync("DELETE FROM meal_slots WHERE id = ?", [inactiveSlotId]);
      }

      if (inactiveTableId) {
        await runAsync("DELETE FROM dining_tables WHERE id = ?", [
          inactiveTableId,
        ]);
      }
    }
  });

  // Duplicate checks must ignore letter case and prevent duplicate records.
  it("rejects duplicate names on creation, ignoring letter case", async () => {
    const slotName = `Duplicate slot ${uniqueSuffix}`;
    const tableName = `Duplicate table ${uniqueSuffix}`;

    let duplicateSlotId;
    let duplicateTableId;

    try {
      duplicateSlotId = (
        await createMealSlot({
          slotDate: "2099-12-30",
          name: slotName,
          startTime: "08:00",
          endTime: "09:00",
        })
      )?.id;

      duplicateTableId = (
        await createDiningTable({
          name: tableName,
          seatCount: 2,
        })
      )?.id;

      await expect(
        createMealSlot({
          slotDate: "2099-12-30",
          name: slotName.toUpperCase(),
          startTime: "08:00",
          endTime: "09:00",
        }),
      ).rejects.toBeInstanceOf(DuplicateMealSlotError);

      await expect(
        createDiningTable({
          name: tableName.toLowerCase(),
          seatCount: 4,
        }),
      ).rejects.toThrow(
        `A dining table named "${tableName.toLowerCase()}" already exists.`,
      );

      // A rejected creation must leave only the original table.
      const sameNameTables = (await getDiningTables()).filter(
        (table) => table.name.toLowerCase() === tableName.toLowerCase(),
      );

      expect(sameNameTables).toHaveLength(1);
    } finally {
      if (duplicateSlotId) {
        await runAsync("DELETE FROM meal_slots WHERE id = ?", [
          duplicateSlotId,
        ]);
      }

      if (duplicateTableId) {
        await runAsync("DELETE FROM dining_tables WHERE id = ?", [
          duplicateTableId,
        ]);
      }
    }
  });

  // Updates must reject conflicting names while allowing a record's own name.
  it("rejects renaming to another record name but allows keeping its own", async () => {
    const createdSlotIds = [];
    const createdTableIds = [];

    try {
      const firstSlot = await createMealSlot({
        slotDate: "2099-12-30",
        name: `Rename slot A ${uniqueSuffix}`,
        startTime: "06:00",
        endTime: "07:00",
      });

      const secondSlot = await createMealSlot({
        slotDate: "2099-12-30",
        name: `Rename slot B ${uniqueSuffix}`,
        startTime: "07:00",
        endTime: "08:00",
      });

      const firstTable = await createDiningTable({
        name: `Rename table A ${uniqueSuffix}`,
        seatCount: 2,
      });

      const secondTable = await createDiningTable({
        name: `Rename table B ${uniqueSuffix}`,
        seatCount: 2,
      });

      createdSlotIds.push(firstSlot?.id, secondSlot?.id);
      createdTableIds.push(firstTable?.id, secondTable?.id);

      await expect(
        updateMealSlot(secondSlot?.id ?? -1, {
          slotDate: "2099-12-30",
          name: `Rename slot A ${uniqueSuffix}`,
          startTime: "06:00",
          endTime: "07:00",
          isActive: true,
        }),
      ).rejects.toBeInstanceOf(DuplicateMealSlotError);

      await expect(
        updateDiningTable(secondTable?.id ?? -1, {
          name: `RENAME TABLE A ${uniqueSuffix}`,
          seatCount: 2,
          isActive: true,
        }),
      ).rejects.toBeInstanceOf(DuplicateNameError);

      // A failed rename must preserve the table's original name.
      expect(
        (await getDiningTables()).find((table) => table.id === secondTable?.id)
          ?.name,
      ).toBe(`Rename table B ${uniqueSuffix}`);

      // Keeping the same name with different letter case remains valid.
      const sameSlot = await updateMealSlot(firstSlot?.id ?? -1, {
        slotDate: "2099-12-30",
        name: `RENAME SLOT A ${uniqueSuffix}`,
        startTime: "06:00",
        endTime: "07:00",
        isActive: true,
      });

      expect(sameSlot?.name).toBe(`RENAME SLOT A ${uniqueSuffix}`);
    } finally {
      for (const id of createdSlotIds.filter(Boolean)) {
        await runAsync("DELETE FROM meal_slots WHERE id = ?", [id]);
      }

      for (const id of createdTableIds.filter(Boolean)) {
        await runAsync("DELETE FROM dining_tables WHERE id = ?", [id]);
      }
    }
  });

  // A missing record must return null even when the requested name is taken.
  it("reports a missing record as null even if its new name is taken", async () => {
    const takenName = `Updated capacity test table ${uniqueSuffix}`;

    await updateDiningTable(tableId, {
      name: takenName,
      seatCount: 6,
      isActive: true,
    });

    await expect(
      updateDiningTable(-1, {
        name: takenName,
        seatCount: 2,
        isActive: true,
      }),
    ).resolves.toBeNull();
  });
});

// [REQUIREMENT] MH-02: A meal slot's capacity comes from the tables assigned to that slot.
describe("slot-table assignment and capacity aggregation", () => {
  // Use dedicated fixtures with known seat counts for capacity assertions.
  const assignmentSlotName = `Assignment test slot ${uniqueSuffix}`;

  let assignmentSlotId;
  let fourSeatTableId;
  let twoSeatTableId;
  let inactiveTableId;

  /**
   * Returns a sorted copy of the IDs for order-independent comparisons.
   *
   * @param {number[]} ids
   * @returns {number[]}
   */
  const sortIds = (ids) =>
    [...ids].sort((firstId, secondId) => firstId - secondId);

  /**
   * Reads the persisted assignment and its total active seat capacity.
   *
   * @returns {Promise<{ tableIds: number[], totalSeatCapacity: number }>}
   */
  async function readSavedAssignment() {
    const capacity = await getMealSlotCapacity(assignmentSlotId);

    return {
      tableIds: sortIds(capacity.tables.map((table) => table.id)),
      totalSeatCapacity: capacity.totalSeatCapacity,
    };
  }

  // Create one slot, two active tables, and one inactive table.
  beforeAll(async () => {
    const slot = await createMealSlot({
      slotDate: "2099-12-30",
      name: assignmentSlotName,
      startTime: "12:00",
      endTime: "13:00",
    });

    assignmentSlotId = slot.id;

    const fourSeatTable = await createDiningTable({
      name: `Four-seat assignment table ${uniqueSuffix}`,
      seatCount: 4,
    });

    fourSeatTableId = fourSeatTable.id;

    const twoSeatTable = await createDiningTable({
      name: `Two-seat assignment table ${uniqueSuffix}`,
      seatCount: 2,
    });

    twoSeatTableId = twoSeatTable.id;

    const inactiveTable = await createDiningTable({
      name: `Inactive assignment table ${uniqueSuffix}`,
      seatCount: 6,
      isActive: false,
    });

    inactiveTableId = inactiveTable.id;
  });

  // Remove all fixture assignments before deleting their slot and tables.
  afterAll(async () => {
    if (assignmentSlotId) {
      await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [
        assignmentSlotId,
      ]);

      await runAsync("DELETE FROM meal_slots WHERE id = ?", [assignmentSlotId]);
    }

    for (const id of [fourSeatTableId, twoSeatTableId, inactiveTableId]) {
      if (id) {
        await runAsync("DELETE FROM slot_tables WHERE table_id = ?", [id]);

        await runAsync("DELETE FROM dining_tables WHERE id = ?", [id]);
      }
    }
  });

  // Assigned active tables must contribute their seats to the saved capacity.
  it("assigns tables to a meal slot and calculates its total seat capacity", async () => {
    const capacity = await setMealSlotTables(assignmentSlotId, [
      fourSeatTableId,
      twoSeatTableId,
    ]);

    expect(capacity).toMatchObject({
      slotId: assignmentSlotId,
      slotName: assignmentSlotName,
      totalSeatCapacity: 6,
    });

    expect(sortIds(capacity.tables.map((table) => table.id))).toEqual(
      sortIds([fourSeatTableId, twoSeatTableId]),
    );

    await expect(getMealSlotCapacity(assignmentSlotId)).resolves.toEqual(
      capacity,
    );
  });

  // Inactive tables remain listed but do not contribute to seat capacity.
  it("excludes assigned inactive tables from the total seat capacity", async () => {
    const capacity = await setMealSlotTables(assignmentSlotId, [
      fourSeatTableId,
      inactiveTableId,
    ]);

    expect(
      capacity.tables.find((table) => table.id === inactiveTableId),
    ).toMatchObject({
      seatCount: 6,
      isActive: false,
    });

    expect(capacity.totalSeatCapacity).toBe(4);
  });

  // Deactivating an assigned table must remove its seats from capacity.
  it("excludes an assigned table from capacity after deactivation", async () => {
    await setMealSlotTables(assignmentSlotId, [twoSeatTableId]);

    try {
      const updatedSlot = await updateMealSlot(assignmentSlotId, {
        slotDate: "2099-12-30",
        name: assignmentSlotName,
        startTime: "12:00",
        endTime: "13:00",
        isActive: false,
      });

      const updatedTable = await updateDiningTable(twoSeatTableId, {
        name: `Two-seat assignment table ${uniqueSuffix}`,
        seatCount: 2,
        isActive: false,
      });

      expect(updatedSlot.isActive).toBe(false);
      expect(updatedTable.isActive).toBe(false);

      await expect(
        getMealSlotCapacity(assignmentSlotId),
      ).resolves.toMatchObject({
        totalSeatCapacity: 0,
        tables: [
          {
            id: twoSeatTableId,
            seatCount: 2,
            isActive: false,
          },
        ],
      });
    } finally {
      // Restore active status for the remaining assignment tests.
      await runAsync("UPDATE meal_slots SET is_active = 1 WHERE id = ?", [
        assignmentSlotId,
      ]);

      await runAsync("UPDATE dining_tables SET is_active = 1 WHERE id = ?", [
        twoSeatTableId,
      ]);
    }
  });

  // Each assignment replaces the previous list and stores each table once.
  it("replaces previous assignments and ignores duplicate table IDs", async () => {
    await setMealSlotTables(assignmentSlotId, [
      fourSeatTableId,
      twoSeatTableId,
    ]);

    const capacity = await setMealSlotTables(assignmentSlotId, [
      twoSeatTableId,
      twoSeatTableId,
    ]);

    expect(capacity.tables.map((table) => table.id)).toEqual([twoSeatTableId]);

    expect(capacity.totalSeatCapacity).toBe(2);
  });

  // An empty table list must remove every assignment and reset capacity.
  it("clears all assignments when no tables are requested", async () => {
    await setMealSlotTables(assignmentSlotId, [fourSeatTableId]);

    const capacity = await setMealSlotTables(assignmentSlotId, []);

    expect(capacity.tables).toEqual([]);
    expect(capacity.totalSeatCapacity).toBe(0);
  });

  // Missing table IDs must reject the update and preserve saved assignments.
  it("preserves existing assignments when a requested table does not exist", async () => {
    await setMealSlotTables(assignmentSlotId, [
      fourSeatTableId,
      twoSeatTableId,
    ]);

    const missingTableId = -1;

    const failedAssignment = setMealSlotTables(assignmentSlotId, [
      twoSeatTableId,
      missingTableId,
    ]);

    await expect(failedAssignment).rejects.toBeInstanceOf(
      DiningTablesNotFoundError,
    );

    await expect(failedAssignment).rejects.toMatchObject({
      code: "DINING_TABLES_NOT_FOUND",
      message: "One or more dining tables were not found.",
      missingTableIds: [missingTableId],
    });

    await expect(readSavedAssignment()).resolves.toEqual({
      tableIds: sortIds([fourSeatTableId, twoSeatTableId]),
      totalSeatCapacity: 6,
    });
  });

  // A failure during assignment persistence must roll back all partial changes.
  it("rolls back partial changes when saving an assignment fails", async () => {
    await setMealSlotTables(assignmentSlotId, [
      fourSeatTableId,
      twoSeatTableId,
    ]);

    // Fail the second insert after deleting old rows and saving the first new row.
    await runAsync(
      `CREATE TEMP TRIGGER fail_slot_table_insert
       BEFORE INSERT ON slot_tables
       WHEN NEW.slot_id = ${assignmentSlotId}
         AND NEW.table_id = ${inactiveTableId}
       BEGIN
         SELECT RAISE(ABORT, 'Forced assignment failure');
       END`,
    );

    try {
      await expect(
        setMealSlotTables(assignmentSlotId, [twoSeatTableId, inactiveTableId]),
      ).rejects.toThrow("Forced assignment failure");
    } finally {
      // Always remove the temporary failure trigger.
      await runAsync("DROP TRIGGER IF EXISTS fail_slot_table_insert");
    }

    // The original assignment and capacity must survive the failed transaction.
    await expect(readSavedAssignment()).resolves.toEqual({
      tableIds: sortIds([fourSeatTableId, twoSeatTableId]),
      totalSeatCapacity: 6,
    });
  });

  // Invalid inputs must fail without changing the persisted assignment.
  it("rejects table IDs that are not integers without changing assignments", async () => {
    await setMealSlotTables(assignmentSlotId, [fourSeatTableId]);

    await expect(
      setMealSlotTables(assignmentSlotId, null),
    ).rejects.toBeInstanceOf(TypeError);

    await expect(
      setMealSlotTables(assignmentSlotId, String(fourSeatTableId)),
    ).rejects.toBeInstanceOf(TypeError);

    await expect(
      setMealSlotTables(assignmentSlotId, [String(twoSeatTableId)]),
    ).rejects.toBeInstanceOf(TypeError);

    await expect(
      setMealSlotTables(assignmentSlotId, [true]),
    ).rejects.toBeInstanceOf(TypeError);

    await expect(readSavedAssignment()).resolves.toEqual({
      tableIds: [fourSeatTableId],
      totalSeatCapacity: 4,
    });
  });

  // Capacity reads and assignment updates must return null for a missing slot.
  it("returns null when requesting capacity for a meal slot that does not exist", async () => {
    await expect(getMealSlotCapacity(-1)).resolves.toBeNull();

    await expect(setMealSlotTables(-1, [fourSeatTableId])).resolves.toBeNull();
  });
});

describe("dated meal-slot configuration", () => {
  // Track dated fixtures separately for cleanup.
  const slotIds = [];
  const tableIds = [];

  const suffix = `${Date.now()}-${Math.random()}`;

  /**
   * Creates and tracks a slot with the same service details on the given date.
   */
  async function createDatedSlot(slotDate) {
    const slot = await createMealSlot({
      slotDate,
      name: `Dated lunch ${suffix}`,
      startTime: "12:00",
      endTime: "13:00",
    });

    slotIds.push(slot.id);

    return slot;
  }

  // Remove dated slot assignments before deleting slots and reusable tables.
  afterAll(async () => {
    for (const id of slotIds) {
      await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [id]);

      await runAsync("DELETE FROM meal_slots WHERE id = ?", [id]);
    }

    for (const id of tableIds) {
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [id]);
    }
  });

  // Identical service details must be allowed when their dates differ.
  it("allows identical names and times on different dates", async () => {
    const first = await createDatedSlot("2099-11-01");
    const second = await createDatedSlot("2099-11-02");

    expect(first.id).not.toBe(second.id);

    expect(first.slotDate).toBe("2099-11-01");
    expect(second.slotDate).toBe("2099-11-02");

    const savedSlots = await getMealSlots();

    expect(savedSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          slotDate: "2099-11-01",
        }),
        expect.objectContaining({
          id: second.id,
          slotDate: "2099-11-02",
        }),
      ]),
    );
  });

  // The same table may serve matching time slots on separate dates.
  it("allows reusing the same table at the same time on different dates", async () => {
    const first = await createDatedSlot("2099-11-03");
    const second = await createDatedSlot("2099-11-04");

    const table = await createDiningTable({
      name: `Reusable dated table ${suffix}`,
      seatCount: 4,
    });

    tableIds.push(table.id);

    await setMealSlotTables(first.id, [table.id]);

    await expect(
      setMealSlotTables(second.id, [table.id]),
    ).resolves.toMatchObject({
      totalSeatCapacity: 4,
    });
  });

  // Moving a slot must reject an identical service already present on that date.
  it("rejects moving a slot onto an existing identical slot", async () => {
    const first = await createDatedSlot("2099-11-05");
    const second = await createDatedSlot("2099-11-06");

    await expect(
      updateMealSlot(second.id, {
        slotDate: first.slotDate,
        name: second.name,
        startTime: second.startTime,
        endTime: second.endTime,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(DuplicateMealSlotError);

    // A rejected date change must preserve the slot's original date.
    const savedSlot = (await getMealSlots()).find(
      (slot) => slot.id === second.id,
    );

    expect(savedSlot.slotDate).toBe("2099-11-06");
  });
});

describe("meal slot occupancy monitoring", () => {
  // Create test fixtures for occupancy tests.
  let occupancySlotId;
  let occupancyDate;
  let table1Id;
  let table2Id;
  let table3Id;

  beforeAll(async () => {
    // Create a future date for testing.
    occupancyDate = "2099-11-20";

    // Create a slot for the occupancy tests.
    const slot = await createMealSlot({
      slotDate: occupancyDate,
      name: `Occupancy test slot ${Date.now()}`,
      startTime: "19:00",
      endTime: "21:00",
    });

    occupancySlotId = slot.id;

    // Create tables with different seat counts for testing table split scenarios.
    table1Id = (
      await createDiningTable({
        name: `Occupancy test table 1 ${Date.now()}`,
        seatCount: 4,
      })
    ).id;

    table2Id = (
      await createDiningTable({
        name: `Occupancy test table 2 ${Date.now()}`,
        seatCount: 6,
      })
    ).id;

    table3Id = (
      await createDiningTable({
        name: `Occupancy test table 3 ${Date.now()}`,
        seatCount: 2,
        isActive: false,
      })
    ).id;

    // Assign all tables (including the inactive one) to the slot.
    await setMealSlotTables(occupancySlotId, [table1Id, table2Id, table3Id]);
  });

  afterAll(async () => {
    // Clean up all test bookings for the occupancy date.
    // Start by cleaning booking allocations first (foreign key dependency).
    await runAsync(
      `DELETE FROM booking_table_allocations
       WHERE booking_id IN (
         SELECT id FROM bookings
         WHERE booking_date IN (?, '2099-11-21')
           AND slot_id = ?
       )`,
      [occupancyDate, occupancySlotId],
    );

    // Then delete all bookings for both dates.
    await runAsync(
      `DELETE FROM bookings
       WHERE booking_date IN (?, '2099-11-21')
         AND slot_id = ?`,
      [occupancyDate, occupancySlotId],
    );

    // Clean up all temporary users created by occupancy tests
    // (this is a safety cleanup for any failed tests).
    await runAsync(
      `DELETE FROM users
       WHERE role = 'hiker' AND is_temporary = 1
         AND full_name LIKE '%Hiker%'`,
    );

    // Clean up table assignments.
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [
      occupancySlotId,
    ]);

    // Clean up slot and tables.
    await runAsync("DELETE FROM meal_slots WHERE id = ?", [occupancySlotId]);
    await runAsync("DELETE FROM dining_tables WHERE id IN (?, ?, ?)", [
      table1Id,
      table2Id,
      table3Id,
    ]);
  });

  it("returns null for an invalid booking date format", async () => {
    const occupancy = await getMealSlotOccupancy("not-a-date", occupancySlotId);

    expect(occupancy).toBeNull();
  });

  it("returns null for a non-existent slot", async () => {
    const occupancy = await getMealSlotOccupancy(occupancyDate, -1);

    expect(occupancy).toBeNull();
  });

  it("returns null when the slot is not scheduled on the requested date", async () => {
    // Bookings always use their slot's date, so another date has no seats to offer.
    const occupancy = await getMealSlotOccupancy("2099-11-21", occupancySlotId);

    expect(occupancy).toBeNull();
  });

  it("returns empty occupancy for a slot with no bookings", async () => {
    const occupancy = await getMealSlotOccupancy(
      occupancyDate,
      occupancySlotId,
    );

    expect(occupancy).not.toBeNull();
    expect(occupancy.bookingDate).toBe(occupancyDate);
    expect(occupancy.slotId).toBe(occupancySlotId);
    expect(occupancy.totalConfiguredSeats).toBe(10); // 4 + 6 (inactive table not counted)
    expect(occupancy.totalBookedSeats).toBe(0);
    expect(occupancy.totalRemainingSeats).toBe(10);

    // Verify table-level details.
    expect(occupancy.tables).toHaveLength(3);

    // Table 1: active, 4 seats, nothing booked.
    const table1 = occupancy.tables.find((t) => t.id === table1Id);
    expect(table1).toMatchObject({
      seatCount: 4,
      isActive: true,
      isAssigned: true,
      configuredSeats: 4,
      bookedSeats: 0,
      remainingSeats: 4,
    });

    // Table 2: active, 6 seats, nothing booked.
    const table2 = occupancy.tables.find((t) => t.id === table2Id);
    expect(table2).toMatchObject({
      seatCount: 6,
      isActive: true,
      configuredSeats: 6,
      bookedSeats: 0,
      remainingSeats: 6,
    });

    // Table 3: inactive, 2 seats, configured seats should be 0.
    const table3 = occupancy.tables.find((t) => t.id === table3Id);
    expect(table3).toMatchObject({
      seatCount: 2,
      isActive: false,
      isAssigned: true,
      configuredSeats: 0,
      bookedSeats: 0,
      remainingSeats: 0,
    });
  });

  it("calculates partial occupancy with single-table allocations", async () => {
    // Create a hiker for the booking.
    const hikerId = (
      await runAsync(
        "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
        ["Test Hiker", "hiker", 1],
      )
    ).lastID;

    try {
      // Create a booking with a party of 3 at table 1.
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, ?, ?)`,
        [hikerId, occupancyDate, occupancySlotId, 3, "confirmed"],
      );

      const bookingId = (
        await getAsync(
          `SELECT id FROM bookings WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?`,
          [hikerId, occupancyDate, occupancySlotId],
        )
      ).id;

      // Allocate 3 seats to table 1.
      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?)`,
        [bookingId, table1Id, 3],
      );

      const occupancy = await getMealSlotOccupancy(
        occupancyDate,
        occupancySlotId,
      );

      expect(occupancy.totalConfiguredSeats).toBe(10);
      expect(occupancy.totalBookedSeats).toBe(3);
      expect(occupancy.totalRemainingSeats).toBe(7);

      const table1 = occupancy.tables.find((t) => t.id === table1Id);
      expect(table1).toMatchObject({
        configuredSeats: 4,
        bookedSeats: 3,
        remainingSeats: 1,
      });

      const table2 = occupancy.tables.find((t) => t.id === table2Id);
      expect(table2).toMatchObject({
        configuredSeats: 6,
        bookedSeats: 0,
        remainingSeats: 6,
      });
    } finally {
      // Clean up all bookings for this hiker.
      await runAsync(
        `DELETE FROM booking_table_allocations
         WHERE booking_id IN (
           SELECT id FROM bookings WHERE hiker_id = ?
         )`,
        [hikerId],
      );
      await runAsync("DELETE FROM bookings WHERE hiker_id = ?", [hikerId]);
      await runAsync("DELETE FROM users WHERE id = ?", [hikerId]);
    }
  });

  it("does not count bookings from another slot using the same table", async () => {
    const sharedSlot = await createMealSlot({
      slotDate: occupancyDate,
      name: `Shared table slot ${Date.now()}-${Math.random()}`,
      startTime: "21:00",
      endTime: "23:00",
    });
    let hikerId;
    let bookingId;

    try {
      await setMealSlotTables(sharedSlot.id, [table1Id]);

      hikerId = (
        await runAsync(
          "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
          [`Other Slot Hiker ${Date.now()}`, "hiker", 1],
        )
      ).lastID;

      bookingId = (
        await runAsync(
          `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
           VALUES (?, ?, ?, ?, ?)`,
          [hikerId, occupancyDate, sharedSlot.id, 2, "confirmed"],
        )
      ).lastID;

      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?)`,
        [bookingId, table1Id, 2],
      );

      const occupancy = await getMealSlotOccupancy(
        occupancyDate,
        occupancySlotId,
      );

      expect(occupancy.totalBookedSeats).toBe(0);
      expect(occupancy.totalRemainingSeats).toBe(10);
      expect(
        occupancy.tables.find((table) => table.id === table1Id).bookedSeats,
      ).toBe(0);
    } finally {
      if (bookingId) {
        await runAsync(
          "DELETE FROM booking_table_allocations WHERE booking_id = ?",
          [bookingId],
        );
        await runAsync("DELETE FROM bookings WHERE id = ?", [bookingId]);
      }
      if (hikerId) {
        await runAsync("DELETE FROM users WHERE id = ?", [hikerId]);
      }

      await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [
        sharedSlot.id,
      ]);
      await runAsync("DELETE FROM meal_slots WHERE id = ?", [sharedSlot.id]);
    }
  });

  it("sums multiple bookings allocated to the same table", async () => {
    const hikerIds = [];
    const bookingIds = [];

    try {
      for (const partySize of [2, 1]) {
        const hikerId = (
          await runAsync(
            "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
            [
              `Multiple Booking Hiker ${Date.now()}-${Math.random()}`,
              "hiker",
              1,
            ],
          )
        ).lastID;
        hikerIds.push(hikerId);

        const bookingId = (
          await runAsync(
            `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
             VALUES (?, ?, ?, ?, ?)`,
            [hikerId, occupancyDate, occupancySlotId, partySize, "confirmed"],
          )
        ).lastID;
        bookingIds.push(bookingId);

        await runAsync(
          `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
           VALUES (?, ?, ?)`,
          [bookingId, table1Id, partySize],
        );
      }

      const occupancy = await getMealSlotOccupancy(
        occupancyDate,
        occupancySlotId,
      );

      expect(occupancy.totalBookedSeats).toBe(3);
      expect(occupancy.totalRemainingSeats).toBe(7);
      expect(
        occupancy.tables.find((table) => table.id === table1Id),
      ).toMatchObject({
        bookedSeats: 3,
        remainingSeats: 1,
      });
    } finally {
      if (bookingIds.length > 0) {
        const placeholders = bookingIds.map(() => "?").join(", ");
        await runAsync(
          `DELETE FROM booking_table_allocations WHERE booking_id IN (${placeholders})`,
          bookingIds,
        );
        await runAsync(
          `DELETE FROM bookings WHERE id IN (${placeholders})`,
          bookingIds,
        );
      }

      if (hikerIds.length > 0) {
        const placeholders = hikerIds.map(() => "?").join(", ");
        await runAsync(
          `DELETE FROM users WHERE id IN (${placeholders})`,
          hikerIds,
        );
      }
    }
  });

  it("calculates full occupancy with multiple table allocations", async () => {
    // Create a large party split across both active tables.
    const hikerId = (
      await runAsync(
        "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
        ["Large Party Hiker", "hiker", 1],
      )
    ).lastID;

    try {
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, ?, ?)`,
        [hikerId, occupancyDate, occupancySlotId, 10, "confirmed"],
      );

      const bookingId = (
        await getAsync(
          `SELECT id FROM bookings WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?`,
          [hikerId, occupancyDate, occupancySlotId],
        )
      ).id;

      // Allocate all 4 seats to table 1 and all 6 seats to table 2.
      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?), (?, ?, ?)`,
        [bookingId, table1Id, 4, bookingId, table2Id, 6],
      );

      const occupancy = await getMealSlotOccupancy(
        occupancyDate,
        occupancySlotId,
      );

      expect(occupancy.totalConfiguredSeats).toBe(10);
      expect(occupancy.totalBookedSeats).toBe(10);
      expect(occupancy.totalRemainingSeats).toBe(0);

      const table1 = occupancy.tables.find((t) => t.id === table1Id);
      expect(table1).toMatchObject({
        configuredSeats: 4,
        bookedSeats: 4,
        remainingSeats: 0,
      });

      const table2 = occupancy.tables.find((t) => t.id === table2Id);
      expect(table2).toMatchObject({
        configuredSeats: 6,
        bookedSeats: 6,
        remainingSeats: 0,
      });
    } finally {
      // Clean up all bookings for this hiker.
      await runAsync(
        `DELETE FROM booking_table_allocations
         WHERE booking_id IN (
           SELECT id FROM bookings WHERE hiker_id = ?
         )`,
        [hikerId],
      );
      await runAsync("DELETE FROM bookings WHERE hiker_id = ?", [hikerId]);
      await runAsync("DELETE FROM users WHERE id = ?", [hikerId]);
    }
  });

  it("excludes cancelled bookings from occupancy", async () => {
    // Create two bookings: one confirmed, one cancelled.
    const hiker1Id = (
      await runAsync(
        "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
        ["Confirmed Hiker", "hiker", 1],
      )
    ).lastID;

    const hiker2Id = (
      await runAsync(
        "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
        ["Cancelled Hiker", "hiker", 1],
      )
    ).lastID;

    try {
      // Create and confirm first booking (3 seats at table 1).
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, ?, ?)`,
        [hiker1Id, occupancyDate, occupancySlotId, 3, "confirmed"],
      );

      const booking1Id = (
        await getAsync(
          `SELECT id FROM bookings WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?`,
          [hiker1Id, occupancyDate, occupancySlotId],
        )
      ).id;

      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?)`,
        [booking1Id, table1Id, 3],
      );

      // Create and cancel second booking (5 seats at table 2).
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, ?, ?)`,
        [hiker2Id, occupancyDate, occupancySlotId, 5, "cancelled"],
      );

      const booking2Id = (
        await getAsync(
          `SELECT id FROM bookings WHERE hiker_id = ? AND booking_date = ? AND slot_id = ?`,
          [hiker2Id, occupancyDate, occupancySlotId],
        )
      ).id;

      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?)`,
        [booking2Id, table2Id, 5],
      );

      const occupancy = await getMealSlotOccupancy(
        occupancyDate,
        occupancySlotId,
      );

      // Only the confirmed booking should be counted.
      expect(occupancy.totalConfiguredSeats).toBe(10);
      expect(occupancy.totalBookedSeats).toBe(3);
      expect(occupancy.totalRemainingSeats).toBe(7);

      const table1 = occupancy.tables.find((t) => t.id === table1Id);
      expect(table1).toMatchObject({
        bookedSeats: 3,
        remainingSeats: 1,
      });

      const table2 = occupancy.tables.find((t) => t.id === table2Id);
      expect(table2).toMatchObject({
        bookedSeats: 0,
        remainingSeats: 6,
      });
    } finally {
      // Clean up all bookings for both hikers.
      await runAsync(
        `DELETE FROM booking_table_allocations
         WHERE booking_id IN (
           SELECT id FROM bookings WHERE hiker_id IN (?, ?)
         )`,
        [hiker1Id, hiker2Id],
      );
      await runAsync("DELETE FROM bookings WHERE hiker_id IN (?, ?)", [
        hiker1Id,
        hiker2Id,
      ]);
      await runAsync("DELETE FROM users WHERE id IN (?, ?)", [
        hiker1Id,
        hiker2Id,
      ]);
    }
  });

  it("handles slots with no assigned tables", async () => {
    // Use a different date and time to avoid overlap with existing slots.
    const noTablesDate = "2099-11-22";
    const noTablesSlot = await createMealSlot({
      slotDate: noTablesDate,
      name: `No tables slot ${Date.now()}`,
      startTime: "20:00",
      endTime: "22:00",
    });

    try {
      const occupancy = await getMealSlotOccupancy(
        noTablesDate,
        noTablesSlot.id,
      );

      expect(occupancy).not.toBeNull();
      expect(occupancy.tables).toEqual([]);
      expect(occupancy.totalConfiguredSeats).toBe(0);
      expect(occupancy.totalBookedSeats).toBe(0);
      expect(occupancy.totalRemainingSeats).toBe(0);
    } finally {
      await runAsync("DELETE FROM meal_slots WHERE id = ?", [noTablesSlot.id]);
    }
  });
});

// [REQUIREMENT] MH-12: Booked and remaining capacity match the stored confirmed allocations.
describe("meal slot occupancy after staff changes to a past service", () => {
  // Table changes are blocked only for bookings dated today or later, so a
  // past service can keep allocations that its current tables no longer match.
  const pastDate = "2020-03-10";

  let pastSlot;
  let bookedTable;
  let freeTable;
  let hikerId;

  beforeEach(async () => {
    const suffix = `${Date.now()}-${Math.random()}`;

    pastSlot = await createMealSlot({
      slotDate: pastDate,
      name: `Past occupancy slot ${suffix}`,
      startTime: "12:00",
      endTime: "14:00",
    });

    bookedTable = await createDiningTable({
      name: `Past booked table ${suffix}`,
      seatCount: 4,
    });

    freeTable = await createDiningTable({
      name: `Past free table ${suffix}`,
      seatCount: 4,
    });

    await setMealSlotTables(pastSlot.id, [bookedTable.id, freeTable.id]);

    hikerId = (
      await runAsync(
        "INSERT INTO users (full_name, role, is_temporary) VALUES (?, ?, ?)",
        [`Past Service Hiker ${suffix}`, "hiker", 1],
      )
    ).lastID;

    // A party of four fills the booked table; the other table stays free.
    const bookingId = (
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, ?, 'confirmed')`,
        [hikerId, pastDate, pastSlot.id, 4],
      )
    ).lastID;

    await runAsync(
      `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
       VALUES (?, ?, ?)`,
      [bookingId, bookedTable.id, 4],
    );
  });

  afterEach(async () => {
    // Allocations are removed together with their bookings.
    await runAsync("DELETE FROM bookings WHERE hiker_id = ?", [hikerId]);
    await runAsync("DELETE FROM users WHERE id = ?", [hikerId]);
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [pastSlot.id]);
    await runAsync("DELETE FROM meal_slots WHERE id = ?", [pastSlot.id]);
    await runAsync("DELETE FROM dining_tables WHERE id IN (?, ?)", [
      bookedTable.id,
      freeTable.id,
    ]);
  });

  it("keeps the free seats of active tables after a booked table is deactivated", async () => {
    await updateDiningTable(bookedTable.id, {
      name: bookedTable.name,
      seatCount: 4,
      isActive: false,
    });

    const occupancy = await getMealSlotOccupancy(pastDate, pastSlot.id);

    // The inactive table adds no capacity, but its guests are still booked.
    expect(occupancy).toMatchObject({
      totalConfiguredSeats: 4,
      totalBookedSeats: 4,
      totalRemainingSeats: 4,
    });
    expect(occupancy.tables).toEqual([
      expect.objectContaining({
        id: bookedTable.id,
        isActive: false,
        isAssigned: true,
        configuredSeats: 0,
        bookedSeats: 4,
        remainingSeats: 0,
      }),
      expect.objectContaining({
        id: freeTable.id,
        isActive: true,
        isAssigned: true,
        configuredSeats: 4,
        bookedSeats: 0,
        remainingSeats: 4,
      }),
    ]);
  });

  it("does not offset an overbooked table against free seats elsewhere", async () => {
    await updateDiningTable(bookedTable.id, {
      name: bookedTable.name,
      seatCount: 2,
      isActive: true,
    });

    const occupancy = await getMealSlotOccupancy(pastDate, pastSlot.id);

    // The two guests over the reduced table do not take the free table's seats.
    expect(occupancy).toMatchObject({
      totalConfiguredSeats: 6,
      totalBookedSeats: 4,
      totalRemainingSeats: 4,
    });
    expect(occupancy.tables).toEqual([
      expect.objectContaining({
        id: bookedTable.id,
        configuredSeats: 2,
        bookedSeats: 4,
        remainingSeats: 0,
      }),
      expect.objectContaining({
        id: freeTable.id,
        configuredSeats: 4,
        bookedSeats: 0,
        remainingSeats: 4,
      }),
    ]);
  });

  it("still counts the guests at a table removed from the slot", async () => {
    await setMealSlotTables(pastSlot.id, [freeTable.id]);

    const occupancy = (await getMealSlotOccupancyByDate(pastDate)).find(
      (slot) => slot.slotId === pastSlot.id,
    );

    // The removed table is listed with its guests but offers no capacity.
    expect(occupancy).toMatchObject({
      totalConfiguredSeats: 4,
      totalBookedSeats: 4,
      totalRemainingSeats: 4,
    });
    expect(occupancy.tables).toEqual([
      expect.objectContaining({
        id: bookedTable.id,
        isActive: true,
        isAssigned: false,
        configuredSeats: 0,
        bookedSeats: 4,
        remainingSeats: 0,
      }),
      expect.objectContaining({
        id: freeTable.id,
        isAssigned: true,
        configuredSeats: 4,
        bookedSeats: 0,
        remainingSeats: 4,
      }),
    ]);
  });

  it("drops a removed table once its booking is cancelled", async () => {
    await setMealSlotTables(pastSlot.id, [freeTable.id]);
    await runAsync(
      "UPDATE bookings SET status = 'cancelled' WHERE hiker_id = ?",
      [hikerId],
    );

    const occupancy = await getMealSlotOccupancy(pastDate, pastSlot.id);

    // The cancellation releases the seats, so only the assigned table is left.
    expect(occupancy).toMatchObject({
      totalConfiguredSeats: 4,
      totalBookedSeats: 0,
      totalRemainingSeats: 4,
    });
    expect(occupancy.tables.map((table) => table.id)).toEqual([freeTable.id]);
  });
});
