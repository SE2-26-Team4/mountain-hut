import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const emailMocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../services/booking-confirmation-service.js', () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

import {
  CapacityConflictError,
  closeMealSlot,
  createDiningTable,
  createMealSlot,
  getDiningTables,
  getMealSlotCapacity,
  setMealSlotTables,
  updateDiningTable,
  getMealSlots,
  updateMealSlot,
} from '../../dao/capacity-dao.js';

import {
  allAsync,
  getAsync,
  initializeDatabase,
  runAsync,
} from '../../db.js';
import { createBooking, getBookingById } from '../../dao/booking-dao.js';
import * as BookingDAO from '../../dao/booking-dao.js';
import {
  createWaitingListOffers,
  listWaitingListSlots,
} from '../../dao/waiting-list-dao.js';
import {
  acceptOffer,
  processWaitingListSlot,
} from '../../services/waiting-list-service.js';
import { sendBookingConfirmation } from '../../services/booking-notification-service.js';
import { withSlotNotificationLock } from '../../services/slot-notification-lock.js';

// Keep each test's account, slot, and tables available for cleanup.
let userId;
let slot;
let table;
let spareTable;

// Track bookings and additional dated slots created by the helper.
const bookingIds = [];
const additionalSlots = new Map();

// Initialize the database schema before the suite.
beforeAll(async () => {
  await initializeDatabase();
});

// Create fresh fixtures with a fixed clock before each test.
beforeEach(async () => {
  emailMocks.send.mockReset().mockResolvedValue({ id: 'test-email' });
  // Mock only Date, leaving database timers unaffected.
  vi.useFakeTimers({ toFake: ['Date'] });

  // In Rome it is January 2, while in UTC it is still January 1.
  vi.setSystemTime(new Date('2030-01-01T23:30:00Z'));

  const suffix = Math.random().toString(36).slice(2);

  // Insert a hiker directly because these tests do not exercise authentication.
  const user = await runAsync(
    `INSERT INTO users (
       full_name, email, password_hash, role
     )
     VALUES (?, ?, ?, ?)`,
    [
      'Capacity safety test',
      `capacity-safety-${suffix}@example.org`,
      'unused-test-hash',
      'hiker',
    ],
  );

  userId = user.lastID;

  // Create a future slot for the default booking scenarios.
  slot = await createMealSlot({
    slotDate: '2030-01-03',
    name: `Safety slot ${suffix}`,
    startTime: '12:00',
    endTime: '13:00',
  });

  // The helper allocates bookings to the eight-seat table.
  table = await createDiningTable({
    name: `Booked table ${suffix}`,
    seatCount: 8,
  });

  // Keep a second table available for assignment-removal tests.
  spareTable = await createDiningTable({
    name: `Spare table ${suffix}`,
    seatCount: 4,
  });

  await setMealSlotTables(
    slot.id,
    [table.id, spareTable.id],
  );
});

// Restore the clock and remove only records created by these tests.
afterEach(async () => {
  vi.useRealTimers();

  // Delete allocations before their parent bookings.
  for (const bookingId of bookingIds.splice(0)) {
    await runAsync(
      'DELETE FROM booking_table_allocations WHERE booking_id = ?',
      [bookingId],
    );

    await runAsync(
      'DELETE FROM bookings WHERE id = ?',
      [bookingId],
    );
  }

  // Remove additional dated slots created by addBooking.
  for (const additionalSlot of additionalSlots.values()) {
    await runAsync(
      'DELETE FROM slot_tables WHERE slot_id = ?',
      [additionalSlot.id],
    );

    await runAsync(
      'DELETE FROM meal_slots WHERE id = ?',
      [additionalSlot.id],
    );
  }

  additionalSlots.clear();

  // Remove the primary slot after its bookings have been deleted.
  if (slot) {
    await runAsync(
      'DELETE FROM slot_tables WHERE slot_id = ?',
      [slot.id],
    );

    await runAsync(
      'DELETE FROM meal_slots WHERE id = ?',
      [slot.id],
    );
  }

  // Delete reusable tables after removing all assignments.
  for (const diningTable of [table, spareTable]) {
    if (diningTable) {
      await runAsync(
        'DELETE FROM dining_tables WHERE id = ?',
        [diningTable.id],
      );
    }
  }

  if (userId) {
    await runAsync(
      'DELETE FROM users WHERE id = ?',
      [userId],
    );
  }

  // Clear fixture references before the next test.
  userId = undefined;
  slot = undefined;
  table = undefined;
  spareTable = undefined;
});

/**
 * Inserts a booking and its allocation directly to isolate
 * capacity checks from booking validation and email delivery.
 */
async function addBooking(
  seats,
  bookingDate = '2030-01-03',
  status = 'confirmed',
) {
  let bookingSlot = slot;

  // Use a separate slot when the requested booking date differs.
  if (bookingDate !== slot.slotDate) {
    bookingSlot = additionalSlots.get(bookingDate);

    if (!bookingSlot) {
      // Reuse the primary service details on the additional date.
      bookingSlot = await createMealSlot({
        slotDate: bookingDate,
        name: slot.name,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });

      additionalSlots.set(bookingDate, bookingSlot);

      await setMealSlotTables(
        bookingSlot.id,
        [table.id],
      );
    }
  }

  // Insert the requested status directly, including cancelled test bookings.
  const booking = await runAsync(
    `INSERT INTO bookings (
       hiker_id, booking_date, slot_id, party_size, status
     )
     VALUES (?, ?, ?, ?, ?)`,
    [userId, bookingDate, bookingSlot.id, seats, status],
  );

  bookingIds.push(booking.lastID);

  // Allocate all requested seats to the primary table.
  await runAsync(
    `INSERT INTO booking_table_allocations (
       booking_id, table_id, seats_reserved
     )
     VALUES (?, ?, ?)`,
    [booking.lastID, table.id, seats],
  );
}

// Change capacity or active status while preserving the table's name.
function changeTable(seatCount, isActive = true) {
  return updateDiningTable(table.id, {
    name: table.name,
    seatCount,
    isActive,
  });
}

describe('capacity changes preserve confirmed bookings', () => {
  // Capacity checks must count all parties sharing the same service.
  it('rejects a reduction below the total seats reserved by multiple parties', async () => {
    await addBooking(3);
    await addBooking(3);

    await expect(
      changeTable(5),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    // A rejected change must preserve the original table configuration.
    const savedTable = (await getDiningTables()).find(
      (item) => item.id === table.id,
    );

    expect(savedTable).toMatchObject({
      seatCount: 8,
      isActive: true,
    });
  });

  // Reducing capacity to the occupied seat count remains valid.
  it('allows reducing capacity to exactly the occupied seats', async () => {
    await addBooking(6);

    await expect(
      changeTable(6),
    ).resolves.toMatchObject({
      seatCount: 6,
      isActive: true,
    });
  });

  // Reservations on separate dates must not be added into one occupancy total.
  it('does not add together seats reserved on different dates', async () => {
    await addBooking(4, '2030-01-03');
    await addBooking(4, '2030-01-04');

    await expect(
      changeTable(4),
    ).resolves.toMatchObject({
      seatCount: 4,
    });
  });

  // Deactivation would remove capacity needed by confirmed bookings.
  it('rejects deactivating a table with confirmed bookings', async () => {
    await addBooking(2);

    await expect(
      changeTable(8, false),
    ).rejects.toMatchObject({
      code: 'CAPACITY_CONFLICT',
    });

    const savedTable = (await getDiningTables()).find(
      (item) => item.id === table.id,
    );

    expect(savedTable.isActive).toBe(true);
  });

  // Removing an occupied table must fail without altering any assignments.
  it('rejects removing an occupied table and preserves all assignments', async () => {
    await addBooking(6);

    await expect(
      setMealSlotTables(slot.id, [spareTable.id]),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    const capacity = await getMealSlotCapacity(slot.id);

    expect(
      capacity.tables.map((item) => item.id),
    ).toEqual(
      expect.arrayContaining([table.id, spareTable.id]),
    );

    expect(capacity.tables).toHaveLength(2);
    expect(capacity.totalSeatCapacity).toBe(12);
  });

  // Clearing an occupied slot must preserve its tables and capacity.
  it('rejects clearing all tables from an occupied slot', async () => {
    await addBooking(6);

    await expect(
      setMealSlotTables(slot.id, []),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    const capacity = await getMealSlotCapacity(slot.id);

    expect(capacity.tables).toHaveLength(2);
    expect(capacity.totalSeatCapacity).toBe(12);
  });

  // Unoccupied tables may be removed if all occupied tables remain assigned.
  it('allows removing an unoccupied table while retaining the occupied one', async () => {
    await addBooking(6);

    const capacity = await setMealSlotTables(
      slot.id,
      [table.id],
    );

    expect(
      capacity.tables.map((item) => item.id),
    ).toEqual([table.id]);

    expect(capacity.totalSeatCapacity).toBe(8);
  });

  // Booking protection uses the Rome calendar date rather than the UTC date.
  it('protects bookings for today according to the Rome timezone', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-02',
    });

    await addBooking(6, '2030-01-02');

    await expect(
      changeTable(2),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    await expect(
      setMealSlotTables(slot.id, []),
    ).rejects.toBeInstanceOf(CapacityConflictError);
  });

  // Past bookings and cancelled future bookings do not block capacity changes.
  it('ignores past bookings and cancelled future bookings', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-01',
    });

    await addBooking(6, '2030-01-01');
    await addBooking(6, '2030-01-03', 'cancelled');

    await expect(
      changeTable(2, false),
    ).resolves.toMatchObject({
      seatCount: 2,
      isActive: false,
    });

    await expect(
      setMealSlotTables(slot.id, []),
    ).resolves.toMatchObject({
      tables: [],
      totalSeatCapacity: 0,
    });
  });

  // Empty slots can have every table assignment removed.
  it('allows clearing a slot without bookings', async () => {
    await expect(
      setMealSlotTables(slot.id, []),
    ).resolves.toMatchObject({
      tables: [],
      totalSeatCapacity: 0,
    });
  });

  // Confirmed future bookings prevent changes to the service start time.
  it('rejects changing the start time of a booked slot', async () => {
    await addBooking(4);

    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: slot.name,
        startTime: '11:30',
        endTime: slot.endTime,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    // Verify that the rejected update left the original service unchanged.
    const savedSlot = (await getMealSlots()).find(
      (item) => item.id === slot.id,
    );

    expect(savedSlot).toMatchObject({
      startTime: slot.startTime,
      endTime: slot.endTime,
      isActive: true,
    });
  });

  // Confirmed future bookings also prevent changes to the service end time.
  it('rejects changing the end time of a booked slot', async () => {
    await addBooking(4);

    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: slot.name,
        startTime: slot.startTime,
        endTime: '14:00',
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(CapacityConflictError);
  });

  it('still protects bookings when changing the end time of a started slot with a menu', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-02',
    });
    await addBooking(4, '2030-01-02');
    await runAsync(
      'INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)',
      [slot.id, 'Original menu'],
    );
    vi.setSystemTime(new Date('2030-01-02T11:00:00Z'));

    await expect(
      updateMealSlot(slot.id, { ...slot, endTime: '14:00' }),
    ).rejects.toBeInstanceOf(CapacityConflictError);
    expect((await getMealSlots()).find((item) => item.id === slot.id))
      .toMatchObject({ endTime: slot.endTime });
  });

  // A service with confirmed bookings today cannot be deactivated.
  it('rejects deactivating a slot with bookings today', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-02',
    });

    await addBooking(4, '2030-01-02');

    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: slot.name,
        startTime: slot.startTime,
        endTime: slot.endTime,
        isActive: false,
      }),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    const savedSlot = (await getMealSlots()).find(
      (item) => item.id === slot.id,
    );

    expect(savedSlot.isActive).toBe(true);
  });

  // Renaming remains allowed when date, times, and active status stay unchanged.
  it('allows renaming a booked slot without changing its service', async () => {
    await addBooking(4);

    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: `${slot.name} renamed`,
        startTime: slot.startTime,
        endTime: slot.endTime,
        isActive: true,
      }),
    ).resolves.toMatchObject({
      name: `${slot.name} renamed`,
      startTime: slot.startTime,
      endTime: slot.endTime,
      isActive: true,
    });
  });

  // Time and active-status changes ignore past or cancelled reservations.
  it('allows slot changes when only past or cancelled bookings exist', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-01',
    });

    await addBooking(4, '2030-01-01');
    await addBooking(4, '2030-01-03', 'cancelled');

    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: slot.name,
        startTime: '18:00',
        endTime: '20:00',
        isActive: false,
      }),
    ).resolves.toMatchObject({
      startTime: '18:00',
      endTime: '20:00',
      isActive: false,
    });
  });

  // A slot without bookings can freely change its times and active status.
  it('allows changing times and deactivating a slot without bookings', async () => {
    await expect(
      updateMealSlot(slot.id, {
        slotDate: slot.slotDate,
        name: slot.name,
        startTime: '18:00',
        endTime: '20:00',
        isActive: false,
      }),
    ).resolves.toMatchObject({
      startTime: '18:00',
      endTime: '20:00',
      isActive: false,
    });
  });

  // Moving a slot must not break its confirmed future bookings' date association.
  it('rejects moving a slot with a confirmed future booking', async () => {
    await addBooking(4);

    await expect(
      updateMealSlot(slot.id, {
        ...slot,
        slotDate: '2030-01-04',
      }),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    const savedSlot = (await getMealSlots()).find(
      (item) => item.id === slot.id,
    );

    expect(savedSlot.slotDate).toBe('2030-01-03');
  });

  // Date changes also preserve the date association of confirmed past bookings.
  it('rejects moving a slot with a confirmed past booking', async () => {
    slot = await updateMealSlot(slot.id, {
      ...slot,
      slotDate: '2030-01-01',
    });

    await addBooking(4, '2030-01-01');

    await expect(
      updateMealSlot(slot.id, {
        ...slot,
        slotDate: '2030-01-04',
      }),
    ).rejects.toBeInstanceOf(CapacityConflictError);

    const savedSlot = (await getMealSlots()).find(
      (item) => item.id === slot.id,
    );

    expect(savedSlot.slotDate).toBe('2030-01-01');
  });

  // A slot without bookings can move to another date.
  it('allows moving a slot without bookings to another date', async () => {
    await expect(
      updateMealSlot(slot.id, {
        ...slot,
        slotDate: '2030-01-04',
      }),
    ).resolves.toMatchObject({
      id: slot.id,
      slotDate: '2030-01-04',
    });
  });
});

describe('meal slot closure', () => {
  async function addRequest(target, order, status) {
    const result = await runAsync(
      `INSERT INTO waiting_list_requests
         (hiker_id, booking_date, slot_id, party_size, request_order, status, offer_deadline)
       VALUES (?, ?, ?, 2, ?, ?, ?)`,
      [userId, target.slotDate, target.id, order, status,
        status === 'offered' ? '2030-01-02T05:30:00.000Z' : null],
    );
    if (status === 'offered') {
      await runAsync(
        `INSERT INTO waiting_list_table_allocations (request_id, table_id, seats_reserved)
         VALUES (?, ?, 2)`,
        [result.lastID, table.id],
      );
    }
    return result.lastID;
  }

  async function requestState(requestId) {
    return getAsync(
      `SELECT status, offer_deadline AS offerDeadline,
              (SELECT COUNT(*) FROM waiting_list_table_allocations
               WHERE request_id = r.id) AS holds
       FROM waiting_list_requests AS r WHERE id = ?`,
      [requestId],
    );
  }

  it('waits for an in-flight offer email before closing the slot', async () => {
    const waiting = await addRequest(slot, 1, 'waiting');
    let unblockEmail;
    let emailStarted;
    const started = new Promise((resolve) => { emailStarted = resolve; });
    emailMocks.send.mockImplementationOnce(() => {
      emailStarted();
      return new Promise((resolve) => { unblockEmail = resolve; });
    });

    const processing = processWaitingListSlot(slot.slotDate, slot.id);
    await started;
    let closureFinished = false;
    const closure = withSlotNotificationLock(slot.id, () => closeMealSlot(slot.id))
      .then((result) => { closureFinished = true; return result; });

    expect(await getAsync('SELECT is_active AS active FROM meal_slots WHERE id = ?', [slot.id]))
      .toEqual({ active: 1 });
    expect(closureFinished).toBe(false);
    unblockEmail({ id: 'offer-email' });
    await processing;
    expect((await closure).mealSlot.isActive).toBe(false);
    expect(await requestState(waiting)).toMatchObject({ status: 'cancelled', holds: 0 });
  });

  it('waits for a booking confirmation in flight before cancelling the booking', async () => {
    await addBooking(2);
    const booking = await getBookingById(bookingIds[0]);
    const hiker = await getAsync('SELECT full_name, email FROM users WHERE id = ?', [userId]);
    let unblockEmail;
    let emailStarted;
    const started = new Promise((resolve) => { emailStarted = resolve; });
    emailMocks.send.mockImplementationOnce(() => {
      emailStarted();
      return new Promise((resolve) => { unblockEmail = resolve; });
    });

    const confirmation = sendBookingConfirmation(hiker, booking);
    await started;
    const closure = withSlotNotificationLock(slot.id, () => closeMealSlot(slot.id));
    expect(await getAsync('SELECT status FROM bookings WHERE id = ?', [booking.id]))
      .toEqual({ status: 'confirmed' });
    unblockEmail({ id: 'confirmation-email' });
    expect(await confirmation).toBe(true);
    expect((await closure).cancelledBookings).toHaveLength(1);
    expect(await getAsync('SELECT status FROM bookings WHERE id = ?', [booking.id]))
      .toEqual({ status: 'cancelled' });
  });

  it('suppresses a confirmation queued after closure has cancelled its booking', async () => {
    await addBooking(2);
    const booking = await getBookingById(bookingIds[0]);
    const hiker = await getAsync('SELECT full_name, email FROM users WHERE id = ?', [userId]);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const closure = withSlotNotificationLock(slot.id, () => closeMealSlot(slot.id));
      const confirmation = sendBookingConfirmation(hiker, booking);
      await closure;
      expect(await confirmation).toBe(false);
      expect(emailMocks.send).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(
        `Booking ${booking.id} changed before its confirmation email could be sent.`,
      );
    } finally {
      error.mockRestore();
    }
  });

  it('does not send a confirmation when the booking cannot be checked', async () => {
    await addBooking(2);
    const booking = await getBookingById(bookingIds[0]);
    const hiker = await getAsync('SELECT full_name, email FROM users WHERE id = ?', [userId]);
    const failure = new Error('Database unavailable');
    const lookup = vi.spyOn(BookingDAO, 'getBookingById').mockRejectedValueOnce(failure);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(await sendBookingConfirmation(hiker, booking)).toBe(false);
      expect(emailMocks.send).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(
        `Could not verify booking ${booking.id} before sending its confirmation email:`,
        failure,
      );
    } finally {
      lookup.mockRestore();
      error.mockRestore();
    }
  });

  it('still closes the slot when an in-flight offer email fails', async () => {
    const waiting = await addRequest(slot, 1, 'waiting');
    let rejectEmail;
    let emailStarted;
    const started = new Promise((resolve) => { emailStarted = resolve; });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    emailMocks.send.mockImplementationOnce(() => {
      emailStarted();
      return new Promise((_, reject) => { rejectEmail = reject; });
    });

    try {
      const processing = processWaitingListSlot(slot.slotDate, slot.id);
      await started;
      const closure = withSlotNotificationLock(slot.id, () => closeMealSlot(slot.id));
      rejectEmail(new Error('Provider unavailable'));
      await processing;
      expect((await closure).mealSlot.isActive).toBe(false);
      expect(await requestState(waiting)).toMatchObject({ status: 'cancelled', holds: 0 });
      expect(error).toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it('does not delay a different slot while an email is in flight', async () => {
    let unblock;
    let started;
    const firstStarted = new Promise((resolve) => { started = resolve; });
    const first = withSlotNotificationLock(slot.id, async () => {
      started();
      await new Promise((resolve) => { unblock = resolve; });
    });
    await firstStarted;
    await expect(withSlotNotificationLock(slot.id + 1000000, async () => 'done'))
      .resolves.toBe('done');
    unblock();
    await first;
  });

  it('releases the slot lock after an operation fails', async () => {
    const failure = new Error('Operation failed');
    const first = withSlotNotificationLock(slot.id, async () => { throw failure; });
    const second = withSlotNotificationLock(slot.id, async () => 'continued');

    await expect(first).rejects.toBe(failure);
    await expect(second).resolves.toBe('continued');
  });

  it('cancels only the selected slot and retains booking history', async () => {
    await addBooking(3);
    await addBooking(1, slot.slotDate, 'cancelled');
    await addBooking(2, '2030-01-04');
    const [confirmedId, cancelledId, otherBookingId] = bookingIds;
    const otherSlot = additionalSlots.get('2030-01-04');
    const sameDaySlot = await createMealSlot({
      slotDate: slot.slotDate, name: `${slot.name} evening`,
      startTime: '18:00', endTime: '19:00',
    });
    additionalSlots.set('same-day', sameDaySlot);
    await setMealSlotTables(sameDaySlot.id, [table.id]);
    const sameDayBooking = await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
       VALUES (?, ?, ?, 1, 'confirmed')`,
      [userId, slot.slotDate, sameDaySlot.id],
    );
    bookingIds.push(sameDayBooking.lastID);
    const offered = await addRequest(slot, 1, 'offered');
    const waiting = await addRequest(slot, 2, 'waiting');
    const accepted = await addRequest(slot, 3, 'accepted');
    const otherOffer = await addRequest(otherSlot, 1, 'offered');
    const sameDayOffer = await addRequest(sameDaySlot, 1, 'offered');

    const result = await closeMealSlot(slot.id);
    expect(result).toMatchObject({
      mealSlot: { id: slot.id, isActive: false, closedAt: expect.any(String) },
      cancelledBookings: [{ booking: { id: confirmedId, status: 'cancelled' } }],
    });
    expect((await getMealSlots()).find((item) => item.id === slot.id)).toMatchObject({
      isActive: false,
      closedAt: result.mealSlot.closedAt,
    });
    expect(await allAsync(
      'SELECT id, status FROM bookings WHERE id IN (?, ?, ?) ORDER BY id',
      [confirmedId, cancelledId, otherBookingId],
    )).toEqual([
      { id: confirmedId, status: 'cancelled' },
      { id: cancelledId, status: 'cancelled' },
      { id: otherBookingId, status: 'confirmed' },
    ]);
    expect(await getAsync(
      'SELECT table_id AS tableId, seats_reserved AS seats FROM booking_table_allocations WHERE booking_id = ?',
      [confirmedId],
    )).toEqual({ tableId: table.id, seats: 3 });
    expect(await requestState(offered)).toEqual({ status: 'cancelled', offerDeadline: null, holds: 0 });
    expect(await requestState(waiting)).toEqual({ status: 'cancelled', offerDeadline: null, holds: 0 });
    expect(await requestState(accepted)).toMatchObject({ status: 'accepted' });
    expect(await requestState(otherOffer)).toMatchObject({ status: 'offered', holds: 1 });
    expect(await requestState(sameDayOffer)).toMatchObject({ status: 'offered', holds: 1 });
    expect(await getAsync('SELECT status FROM bookings WHERE id = ?', [sameDayBooking.lastID]))
      .toEqual({ status: 'confirmed' });
    expect((await getMealSlots()).find((item) => item.id === sameDaySlot.id).isActive).toBe(true);
    expect((await getMealSlots()).find((item) => item.id === otherSlot.id).isActive).toBe(true);

    await expect(createBooking({
      hikerId: userId, bookingDate: slot.slotDate, slotId: slot.id,
      partySize: 1, dietaryRequirements: '',
    })).rejects.toMatchObject({ code: 'SLOT_INACTIVE' });
    await expect(acceptOffer(userId, offered)).rejects.toMatchObject({
      code: 'WAITING_LIST_OFFER_NOT_PENDING',
    });
    expect(await createWaitingListOffers(slot.slotDate, slot.id)).toEqual([]);
    expect(await processWaitingListSlot(slot.slotDate, slot.id)).toEqual([]);
    expect(await listWaitingListSlots()).toContainEqual({
      bookingDate: otherSlot.slotDate, slotId: otherSlot.id,
    });
    expect(await listWaitingListSlots()).not.toContainEqual({
      bookingDate: slot.slotDate, slotId: slot.id,
    });
    expect(await closeMealSlot(slot.id)).toMatchObject({
      mealSlot: { isActive: false, closedAt: result.mealSlot.closedAt }, cancelledBookings: [],
    });
    expect(await closeMealSlot(Number.MAX_SAFE_INTEGER)).toBeNull();
  });

  it('clears the closure timestamp on reactivation and keeps normal deactivation distinct', async () => {
    const closed = await closeMealSlot(slot.id);
    expect(closed.mealSlot).toMatchObject({
      isActive: false,
      closedAt: expect.any(String),
    });

    const reopened = await updateMealSlot(slot.id, { ...slot, isActive: true });
    expect(reopened.isActive).toBe(true);
    expect(reopened).not.toHaveProperty('closedAt');

    const inactive = await updateMealSlot(slot.id, { ...slot, isActive: false });
    expect(inactive.isActive).toBe(false);
    expect(inactive).not.toHaveProperty('closedAt');
    expect((await getMealSlots()).find(({ id }) => id === slot.id)).toEqual(inactive);
  });

  it('rolls back slot, bookings, waiting requests and holds if cancellation fails', async () => {
    await addBooking(3);
    const offered = await addRequest(slot, 1, 'offered');
    const waiting = await addRequest(slot, 2, 'waiting');
    await runAsync(`CREATE TRIGGER fail_slot_closure
      BEFORE UPDATE OF status ON waiting_list_requests
      WHEN NEW.status = 'cancelled'
      BEGIN SELECT RAISE(ABORT, 'closure failed'); END`);
    try {
      await expect(closeMealSlot(slot.id)).rejects.toThrow('closure failed');
    } finally {
      await runAsync('DROP TRIGGER fail_slot_closure');
    }

    expect((await getMealSlots()).find((item) => item.id === slot.id).isActive).toBe(true);
    expect(await getAsync('SELECT status FROM bookings WHERE id = ?', [bookingIds[0]]))
      .toEqual({ status: 'confirmed' });
    expect(await requestState(offered)).toEqual({
      status: 'offered', offerDeadline: '2030-01-02T05:30:00.000Z', holds: 1,
    });
    expect(await requestState(waiting)).toMatchObject({ status: 'waiting' });
  });

  it.each([
    ['inactive', 'UPDATE meal_slots SET is_active = 0 WHERE id = ?', [], true],
    ['moved to another date', 'UPDATE meal_slots SET slot_date = ? WHERE id = ?', ['2030-01-04'], false],
  ])('rejects acceptance and processing for a slot %s with a stale offer', async (_scenario, sql, parameters, listed) => {
    const offered = await addRequest(slot, 1, 'offered');
    const waiting = await addRequest(slot, 2, 'waiting');
    await runAsync(sql, [...parameters, slot.id]);
    await expect(acceptOffer(userId, offered)).rejects.toMatchObject({ code: 'SLOT_INACTIVE' });

    // An inactive slot stays listed so that its requests close when the meal
    // starts; a moved slot no longer matches the date of its requests.
    expect((await listWaitingListSlots()).some(
      ({ bookingDate, slotId }) => bookingDate === slot.slotDate && slotId === slot.id,
    )).toBe(listed);
    expect(await processWaitingListSlot(slot.slotDate, slot.id)).toEqual([]);
    expect(await requestState(offered)).toMatchObject({ status: 'offered', holds: 1 });
    expect(await requestState(waiting)).toMatchObject({ status: 'waiting', holds: 0 });
  });

  it('serializes closure and acceptance so no confirmed booking survives closure', async () => {
    const offered = await addRequest(slot, 1, 'offered');
    const [accepted, closed] = await Promise.all([
      acceptOffer(userId, offered),
      closeMealSlot(slot.id),
    ]);
    bookingIds.push(accepted.id);
    expect(closed).toMatchObject({ mealSlot: { isActive: false } });
    expect(await getAsync('SELECT status FROM bookings WHERE id = ?', [accepted.id]))
      .toEqual({ status: 'cancelled' });
    expect(await requestState(offered)).toMatchObject({ status: 'accepted', holds: 0 });
  });

  it('rejects a concurrent acceptance when closure starts first', async () => {
    const offered = await addRequest(slot, 1, 'offered');
    const [closed, acceptance] = await Promise.allSettled([
      closeMealSlot(slot.id),
      acceptOffer(userId, offered),
    ]);
    expect(closed.status).toBe('fulfilled');
    expect(acceptance).toMatchObject({
      status: 'rejected', reason: { code: 'WAITING_LIST_OFFER_NOT_PENDING' },
    });
    expect(await requestState(offered)).toMatchObject({ status: 'cancelled', holds: 0 });
    expect(await allAsync('SELECT id FROM bookings WHERE slot_id = ?', [slot.id])).toEqual([]);
  });
});

// [REQUIREMENT] MH-16: While an acceptance is pending, the offered seats stay reserved.
describe('capacity changes preserve pending waiting-list offers', () => {
  const pendingDeadline = '2030-01-02T05:30:00.000Z';

  /** Holds seats at the primary table; the slot cleanup deletes the request. */
  async function addOffer(seats, deadline = pendingDeadline) {
    const request = await runAsync(
      `INSERT INTO waiting_list_requests (
         hiker_id, booking_date, slot_id, party_size,
         request_order, status, offer_deadline
       )
       VALUES (?, ?, ?, ?, 1, 'offered', ?)`,
      [userId, slot.slotDate, slot.id, seats, deadline],
    );

    await runAsync(
      `INSERT INTO waiting_list_table_allocations (
         request_id, table_id, seats_reserved
       )
       VALUES (?, ?, ?)`,
      [request.lastID, table.id, seats],
    );
  }

  it('counts held and booked seats together when reducing a table', async () => {
    await addBooking(3);
    await addOffer(3);

    await expect(changeTable(5)).rejects.toMatchObject({
      code: 'CAPACITY_CONFLICT',
      message:
        'This change conflicts with existing confirmed bookings or pending waiting-list offers.',
    });
    await expect(changeTable(6)).resolves.toMatchObject({ seatCount: 6 });
  });

  it('does not add held seats to bookings of another slot', async () => {
    await addBooking(4, '2030-01-04');
    await addOffer(4);

    await expect(changeTable(4)).resolves.toMatchObject({ seatCount: 4 });
  });

  it('rejects deactivating a table with held seats', async () => {
    await addOffer(2);

    await expect(changeTable(8, false)).rejects.toBeInstanceOf(
      CapacityConflictError,
    );
  });

  it('rejects removing a table with held seats but allows removing others', async () => {
    await addOffer(2);

    for (const tableIds of [[], [spareTable.id]]) {
      await expect(
        setMealSlotTables(slot.id, tableIds),
      ).rejects.toBeInstanceOf(CapacityConflictError);
    }
    expect((await getMealSlotCapacity(slot.id)).tables).toHaveLength(2);

    await expect(
      setMealSlotTables(slot.id, [table.id]),
    ).resolves.toMatchObject({ totalSeatCapacity: 8 });
  });

  it.each([
    ['date', { slotDate: '2030-01-04' }],
    ['start time', { startTime: '11:30' }],
    ['end time', { endTime: '13:30' }],
    ['active status', { isActive: false }],
  ])('rejects changing the %s of a slot with a pending offer', async (_field, change) => {
    await addOffer(2);

    await expect(
      updateMealSlot(slot.id, { ...slot, ...change }),
    ).rejects.toBeInstanceOf(CapacityConflictError);
    await expect(
      updateMealSlot(slot.id, { ...slot, name: `${slot.name} renamed` }),
    ).resolves.toMatchObject({ name: `${slot.name} renamed` });
  });

  it('ignores an offer whose deadline has passed', async () => {
    // The current time is the first instant at which the hold is over.
    await addOffer(8, '2030-01-01T23:30:00.000Z');

    await expect(changeTable(1)).resolves.toMatchObject({ seatCount: 1 });
    await expect(
      setMealSlotTables(slot.id, [spareTable.id]),
    ).resolves.toMatchObject({ totalSeatCapacity: 4 });
    await expect(
      updateMealSlot(slot.id, { ...slot, startTime: '11:30' }),
    ).resolves.toMatchObject({ startTime: '11:30' });
  });
});
