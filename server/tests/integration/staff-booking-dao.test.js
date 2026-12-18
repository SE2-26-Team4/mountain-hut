import { randomUUID } from 'node:crypto';

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { getUserByEmail } from '../../dao/auth-dao.js';
import { getMealSlotOccupancy } from '../../dao/capacity-dao.js';
import {
  createBooking,
  createStaffBooking,
  getBookingsByDateAndSlot,
  getBookingsByHiker,
  getStaffReservationById,
  listStaffReservations,
  registerHiker,
  updateStaffBookingDetails,
} from '../../dao/booking-dao.js';
import {
  allAsync,
  getAsync,
  initializeDatabase,
  runAsync,
} from '../../db.js';
import { initializeAccounts } from '../../init/init-accounts.js';
import { hashPassword, verifyPassword } from '../../services/password.js';
import { updateBookingByStaff } from '../../services/booking-service.js';

// staff enter bookings for existing, new or temporary hikers.

const uniqueSuffix = randomUUID();

const seededHikerEmail = (
  process.env.TEST_HIKER_EMAIL ?? 'hiker@example.com'
).trim().toLowerCase();

const seededEmployeeEmail = (
  process.env.TEST_EMPLOYEE_EMAIL ?? 'employee@example.com'
).trim().toLowerCase();

// A far date for the general rules, and a date used with a fake clock.
const bookingDate = '2099-11-20';
const timedDate = '2030-03-10';

// The timed slot starts at 12:00 in Rome, i.e. 11:00 UTC (winter time).
const timedSlotStart = '2030-03-10T11:00:00.000Z';

const initialPassword = 'Initial-Password-1';

let existingHikerId;
let employeeId;
let slotId;
let timedSlotId;
let fourSeatTableId;
let sixSeatTableId;
let passwordHash;

beforeAll(async () => {
  await initializeDatabase();
  await initializeAccounts();

  existingHikerId = (
    await getAsync('SELECT id FROM users WHERE email = ?', [
      seededHikerEmail,
    ])
  ).id;

  employeeId = (
    await getAsync('SELECT id FROM users WHERE email = ?', [
      seededEmployeeEmail,
    ])
  ).id;

  slotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '12:00', '14:00')`,
      [bookingDate, `Staff booking slot ${uniqueSuffix}`]
    )
  ).lastID;

  timedSlotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '12:00', '14:00')`,
      [timedDate, `Staff booking timed slot ${uniqueSuffix}`]
    )
  ).lastID;

  fourSeatTableId = (
    await runAsync(
      `INSERT INTO dining_tables (name, seat_count) VALUES (?, 4)`,
      [`Staff booking table A ${uniqueSuffix}`]
    )
  ).lastID;

  sixSeatTableId = (
    await runAsync(
      `INSERT INTO dining_tables (name, seat_count) VALUES (?, 6)`,
      [`Staff booking table B ${uniqueSuffix}`]
    )
  ).lastID;

  passwordHash = await hashPassword(initialPassword);
});

// Delete allocations before bookings to respect foreign keys.
async function clearBookings() {
  await runAsync(
    `DELETE FROM booking_table_allocations
     WHERE booking_id IN (
       SELECT id FROM bookings WHERE slot_id IN (?, ?)
     )`,
    [slotId, timedSlotId]
  );

  await runAsync(
    'DELETE FROM bookings WHERE slot_id IN (?, ?)',
    [slotId, timedSlotId]
  );
}

// Delete the hikers created by these tests, recognisable by the suffix.
async function clearCreatedHikers() {
  await runAsync(
    'DELETE FROM users WHERE full_name LIKE ?',
    [`%${uniqueSuffix}%`]
  );
}

// Every test starts with no bookings and only the four-seat table assigned.
beforeEach(async () => {
  await clearBookings();
  await clearCreatedHikers();

  await runAsync(
    'DELETE FROM slot_tables WHERE slot_id IN (?, ?)',
    [slotId, timedSlotId]
  );

  await runAsync(
    'UPDATE meal_slots SET is_active = 1 WHERE id IN (?, ?)',
    [slotId, timedSlotId]
  );

  for (const id of [slotId, timedSlotId]) {
    await runAsync(
      'INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)',
      [id, fourSeatTableId]
    );
  }
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await clearBookings();
  await clearCreatedHikers();

  await runAsync(
    'DELETE FROM slot_tables WHERE slot_id IN (?, ?)',
    [slotId, timedSlotId]
  );

  await runAsync(
    'DELETE FROM meal_slots WHERE id IN (?, ?)',
    [slotId, timedSlotId]
  );

  await runAsync(
    'DELETE FROM dining_tables WHERE id IN (?, ?)',
    [fourSeatTableId, sixSeatTableId]
  );
});

/* FIXTURES */

function newHikerRecord(overrides = {}) {
  return {
    fullName: `New Hiker ${uniqueSuffix}`,
    email: `new-hiker-${uniqueSuffix}@example.com`,
    phone: '+393331234567',
    notes: 'Registered mountain guide',
    emergencyContact: 'Anna +39 333 7654321',
    passwordHash,
    isTemporary: false,
    mustChangePassword: true,
    ...overrides,
  };
}

function temporaryHikerRecord(overrides = {}) {
  return {
    fullName: `Walk-in Hiker ${uniqueSuffix}`,
    email: null,
    phone: '+41791234567',
    notes: null,
    emergencyContact: null,
    passwordHash: null,
    isTemporary: true,
    mustChangePassword: false,
    ...overrides,
  };
}

function staffBooking(hiker, overrides = {}) {
  return {
    hiker,
    bookingDate,
    slotId,
    partySize: 3,
    ...overrides,
  };
}

async function countUsersNamed(fullName) {
  const { total } = await getAsync(
    'SELECT COUNT(*) AS total FROM users WHERE full_name = ?',
    [fullName]
  );

  return total;
}

function setNow(instant) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
}

/* TESTS */

describe('staff bookings for an existing hiker', () => {
  it('associates the booking with the selected hiker', async () => {
    const { booking, hiker } = await createStaffBooking(
      staffBooking(
        { existingHikerId },
        { specialRequests: '  1 vegan, peanut allergy  ' }
      )
    );

    expect(booking).toMatchObject({
      hikerId: existingHikerId,
      bookingDate,
      slotId,
      partySize: 3,
      specialRequests: '1 vegan, peanut allergy',
      status: 'confirmed',
      allocations: [{ tableId: fourSeatTableId, seatsReserved: 3 }],
    });

    expect(hiker).toMatchObject({
      id: existingHikerId,
      email: seededHikerEmail,
      isTemporary: false,
    });

    // The hiker sees the booking among their own reservations.
    const hikerBookings = await getBookingsByHiker(existingHikerId);

    expect(hikerBookings.map(({ id }) => id)).toContain(booking.id);
  });

  it('can book an existing temporary hiker again', async () => {
    const { hiker: walkIn } = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord() }, { partySize: 1 })
    );

    await clearBookings();

    const { booking, hiker } = await createStaffBooking(
      staffBooking({ existingHikerId: walkIn.id }, { partySize: 2 })
    );

    expect(booking.hikerId).toBe(walkIn.id);
    expect(hiker).toEqual(walkIn);
  });

  it.each([
    ['a staff account', () => employeeId],
    ['a missing account', () => Number.MAX_SAFE_INTEGER],
  ])('rejects %s as the hiker', async (_label, id) => {
    await expect(
      createStaffBooking(staffBooking({ existingHikerId: id() }))
    ).rejects.toMatchObject({ code: 'HIKER_NOT_FOUND' });

    expect(
      await getBookingsByDateAndSlot(bookingDate, slotId)
    ).toHaveLength(0);
  });

  // only one booking per hiker for each date and meal service.
  it('rejects a second booking of the same hiker for the slot', async () => {
    await createBooking({
      hikerId: existingHikerId,
      bookingDate,
      slotId,
      partySize: 1,
    });

    await expect(
      createStaffBooking(staffBooking({ existingHikerId }))
    ).rejects.toMatchObject({
      code: 'DUPLICATE_BOOKING',
      message:
        'This hiker already has a confirmed booking for this date and meal service.',
    });
  });
});

describe('staff bookings for a new registered hiker', () => {
  it('creates an account that can log in and must change the password', async () => {
    const { booking, hiker } = await createStaffBooking(
      staffBooking({ newHiker: newHikerRecord() })
    );

    expect(hiker).toEqual({
      id: expect.any(Number),
      fullName: `New Hiker ${uniqueSuffix}`,
      email: `new-hiker-${uniqueSuffix}@example.com`,
      phone: '+393331234567',
      notes: 'Registered mountain guide',
      emergencyContact: 'Anna +39 333 7654321',
      isTemporary: false,
      mustChangePassword: true,
    });

    expect(booking).toMatchObject({
      hikerId: hiker.id,
      partySize: 3,
      status: 'confirmed',
    });

    // The login finds the account and accepts the communicated password.
    const account = await getUserByEmail(hiker.email);

    expect(account).toMatchObject({ id: hiker.id, role: 'hiker' });

    await expect(
      verifyPassword(initialPassword, account.password_hash)
    ).resolves.toBe(true);
  });

  it('rejects an email already used by another account', async () => {
    await expect(
      createStaffBooking(
        staffBooking({
          newHiker: newHikerRecord({
            email: seededHikerEmail.toUpperCase(),
          }),
        })
      )
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED' });

    expect(await countUsersNamed(`New Hiker ${uniqueSuffix}`)).toBe(0);

    expect(
      await getBookingsByDateAndSlot(bookingDate, slotId)
    ).toHaveLength(0);
  });
});

describe('staff bookings for a temporary hiker', () => {
  it('creates a hiker without email or password, who cannot log in', async () => {
    const { booking, hiker } = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord() }, { partySize: 2 })
    );

    expect(hiker).toEqual({
      id: expect.any(Number),
      fullName: `Walk-in Hiker ${uniqueSuffix}`,
      email: null,
      phone: '+41791234567',
      notes: null,
      emergencyContact: null,
      isTemporary: true,
      mustChangePassword: false,
    });

    expect(booking).toMatchObject({
      hikerId: hiker.id,
      partySize: 2,
      status: 'confirmed',
    });

    expect(
      await getAsync(
        'SELECT email, password_hash, role FROM users WHERE id = ?',
        [hiker.id]
      )
    ).toEqual({ email: null, password_hash: null, role: 'hiker' });
  });

  it('accepts a temporary hiker without phone', async () => {
    const { hiker } = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord({ phone: null }) })
    );

    expect(hiker).toMatchObject({ phone: null, isTemporary: true });
  });
});

describe('availability rules shared with hiker bookings', () => {
  it('splits a large party across tables like a hiker booking', async () => {
    await runAsync(
      'INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)',
      [slotId, sixSeatTableId]
    );

    const { booking } = await createStaffBooking(
      staffBooking({ existingHikerId }, { partySize: 8 })
    );

    expect(booking.allocations).toEqual([
      { tableId: sixSeatTableId, seatsReserved: 6 },
      { tableId: fourSeatTableId, seatsReserved: 2 },
    ]);
  });

  it('counts seats booked by hikers and by staff together', async () => {
    await createBooking({
      hikerId: existingHikerId,
      bookingDate,
      slotId,
      partySize: 3,
    });

    await expect(
      createStaffBooking(
        staffBooking({ newHiker: temporaryHikerRecord() }, { partySize: 2 })
      )
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });

    // The remaining seat is shared at the same table.
    const { booking } = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord() }, { partySize: 1 })
    );

    expect(booking.allocations).toEqual([
      { tableId: fourSeatTableId, seatsReserved: 1 },
    ]);
  });

  it.each([
    ['inactive', 'SLOT_INACTIVE'],
    ['on another date', 'INVALID_BOOKING'],
  ])('rejects a slot that is %s', async (condition, code) => {
    if (condition === 'inactive') {
      await runAsync(
        'UPDATE meal_slots SET is_active = 0 WHERE id = ?',
        [slotId]
      );
    }

    await expect(
      createStaffBooking(
        staffBooking(
          { existingHikerId },
          condition === 'inactive' ? {} : { bookingDate: '2099-11-21' }
        )
      )
    ).rejects.toMatchObject({ code });
  });

  it.each([
    ['party size', { partySize: 0 }, 'INVALID_PARTY_SIZE'],
    ['special requests', { specialRequests: 42 }, 'INVALID_BOOKING'],
  ])('validates the %s before creating the hiker', async (_label, changes, code) => {
    await expect(
      createStaffBooking(
        staffBooking({ newHiker: newHikerRecord() }, changes)
      )
    ).rejects.toMatchObject({ code });

    expect(await countUsersNamed(`New Hiker ${uniqueSuffix}`)).toBe(0);
  });
});

describe('atomic creation of hiker and booking', () => {
  // If the booking is rejected, no account must be left behind.
  it.each([
    ['a new registered hiker', () => newHikerRecord()],
    ['a temporary hiker', () => temporaryHikerRecord()],
  ])('does not keep %s when there are not enough seats', async (_label, record) => {
    const newHiker = record();

    await expect(
      createStaffBooking(staffBooking({ newHiker }, { partySize: 5 }))
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });

    expect(await countUsersNamed(newHiker.fullName)).toBe(0);

    // The rolled-back transaction does not block the next booking.
    const { booking } = await createStaffBooking(
      staffBooking({ newHiker }, { partySize: 4 })
    );

    expect(booking.status).toBe('confirmed');
  });
});

describe('staff reservation detail updates', () => {
  async function createTimedReservation() {
    setNow('2030-03-07T10:00:00.000Z');
    return (await createStaffBooking(staffBooking(
      { existingHikerId },
      {
        bookingDate: timedDate,
        slotId: timedSlotId,
        partySize: 2,
        dietaryRequirements: 'Original',
        specialRequests: 'Window',
      }
    ))).booking;
  }

  it('updates and reallocates seats before the meal while preserving other details', async () => {
    const booking = await createTimedReservation();
    setNow(Date.parse(timedSlotStart) - 1);
    const dietaryRequirements = '[{"description":"Nuts","hasAllergies":true}]';

    const updated = await updateBookingByStaff(booking.id, {
      partySize: 4,
      dietaryRequirements,
    });

    expect(updated).toMatchObject({
      id: booking.id,
      hikerId: existingHikerId,
      bookingDate: timedDate,
      slotId: timedSlotId,
      partySize: 4,
      dietaryRequirements,
      specialRequests: 'Window',
      allocations: [{ tableId: fourSeatTableId, seatsReserved: 4 }],
    });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 4,
      dietaryRequirements,
      specialRequests: 'Window',
    });
  });

  it('updates allergies without changing existing table allocations', async () => {
    const booking = await createTimedReservation();
    setNow(Date.parse(timedSlotStart) - 1);
    const dietaryRequirements = '[{"description":"Nuts","hasAllergies":true}]';

    const updated = await updateBookingByStaff(booking.id, {
      partySize: 2,
      dietaryRequirements,
    });

    expect(updated.dietaryRequirements).toBe(dietaryRequirements);
    expect(updated.allocations).toEqual(booking.allocations);
  });

  it.each([2, 4])('rejects party size %i at the exact service start', async (partySize) => {
    const booking = await createTimedReservation();
    setNow(timedSlotStart);

    await expect(updateBookingByStaff(booking.id, {
      partySize,
      dietaryRequirements: 'Changed',
    })).rejects.toMatchObject({ code: 'BOOKING_EDIT_TOO_LATE' });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 2,
      dietaryRequirements: 'Original',
    });
  });

  it('rejects updates during the service and leaves the hiker deadline unchanged', async () => {
    const booking = await createTimedReservation();
    setNow('2030-03-10T10:00:00.000Z');
    await expect(createBooking({
      hikerId: existingHikerId,
      bookingDate: timedDate,
      slotId: timedSlotId,
      partySize: 2,
      dietaryRequirements: 'Changed',
    }, booking.id)).rejects.toMatchObject({ code: 'BOOKING_EDIT_TOO_LATE' });

    setNow('2030-03-10T11:30:00.000Z');
    await expect(updateBookingByStaff(booking.id, {
      partySize: 2,
      dietaryRequirements: 'Changed',
    })).rejects.toMatchObject({ code: 'BOOKING_EDIT_TOO_LATE' });
  });

  it('rolls back changes when the party exceeds available seats', async () => {
    const booking = await createTimedReservation();

    await expect(updateBookingByStaff(booking.id, {
      partySize: 5,
      dietaryRequirements: 'Changed',
    })).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 2,
      dietaryRequirements: 'Original',
      allocations: [{ tableId: fourSeatTableId, seatsReserved: 2 }],
    });
  });

  it('rejects cancelled and missing reservations', async () => {
    const booking = await createTimedReservation();
    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [booking.id]);

    for (const id of [booking.id, 999999999]) {
      await expect(updateBookingByStaff(id, {
        partySize: 2,
        dietaryRequirements: '',
      })).rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND' });
    }
  });
});

describe('atomic staff table reassignment', () => {
  async function assignSecondTable() {
    await runAsync(
      'INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)',
      [slotId, sixSeatTableId]
    );
  }

  async function createReservation(overrides = {}) {
    return (await createStaffBooking(staffBooking(
      { existingHikerId },
      { partySize: 3, dietaryRequirements: 'Original', ...overrides }
    ))).booking;
  }

  it('rejects larger combinations and accepts equivalent optimal choices', async () => {
    await assignSecondTable();
    const extraTableId = (await runAsync(
      'INSERT INTO dining_tables (name, seat_count) VALUES (?, 6)',
      [`Staff booking extra table ${uniqueSuffix}`]
    )).lastID;
    await runAsync(
      'INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)',
      [slotId, extraTableId]
    );
    try {
      const booking = await createReservation();
      await expect(updateStaffBookingDetails(booking.id, {
        partySize: 8,
        dietaryRequirements: 'Changed',
        allocations: [
          { tableId: sixSeatTableId, seatsReserved: 6 },
          { tableId: extraTableId, seatsReserved: 2 },
        ],
      })).rejects.toMatchObject({ code: 'INVALID_TABLE_ASSIGNMENT' });
      expect(await getStaffReservationById(booking.id)).toMatchObject({
        partySize: 3,
        allocations: booking.allocations,
      });

      for (const tableId of [sixSeatTableId, extraTableId]) {
        const allocations = [
          { tableId: fourSeatTableId, seatsReserved: 4 },
          { tableId, seatsReserved: 4 },
        ];
        expect(await updateStaffBookingDetails(booking.id, {
          partySize: 8,
          dietaryRequirements: 'Changed',
          allocations,
        })).toMatchObject({ allocations });
      }
    } finally {
      await clearBookings();
      await runAsync('DELETE FROM slot_tables WHERE table_id = ?', [extraTableId]);
      await runAsync('DELETE FROM dining_tables WHERE id = ?', [extraTableId]);
    }
  });

  it('moves a party across multiple tables and saves details together', async () => {
    await assignSecondTable();
    const booking = await createReservation();
    const allocations = [
      { tableId: fourSeatTableId, seatsReserved: 4 },
      { tableId: sixSeatTableId, seatsReserved: 3 },
    ];

    const updated = await updateStaffBookingDetails(booking.id, {
      partySize: 7,
      dietaryRequirements: 'Allergy',
      allocations,
    });

    expect(updated).toMatchObject({
      partySize: 7,
      dietaryRequirements: 'Allergy',
      allocations,
    });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 7,
      dietaryRequirements: 'Allergy',
      allocations,
    });
  });

  it('moves a party without changing its size and excludes its own occupied seats', async () => {
    await assignSecondTable();
    const booking = await createReservation({ partySize: 7 });
    const allocations = [
      { tableId: fourSeatTableId, seatsReserved: 4 },
      { tableId: sixSeatTableId, seatsReserved: 3 },
    ];

    const updated = await updateStaffBookingDetails(booking.id, {
      partySize: 7,
      dietaryRequirements: 'Changed',
      allocations,
    });

    expect(updated.allocations).toEqual(allocations);
    expect(await getStaffReservationById(booking.id)).toMatchObject({ allocations });
  });

  it.each([
    ['unnecessary split', 6, 4, 2],
    ['two partially filled tables', 7, 3, 4],
  ])('rejects an %s and keeps the booking unchanged', async (_label, size, first, second) => {
    await assignSecondTable();
    const booking = await createReservation();

    await expect(updateStaffBookingDetails(booking.id, {
      partySize: size,
      dietaryRequirements: 'Changed',
      allocations: [
        { tableId: fourSeatTableId, seatsReserved: first },
        { tableId: sixSeatTableId, seatsReserved: second },
      ],
    })).rejects.toMatchObject({ code: 'INVALID_TABLE_ASSIGNMENT' });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 3,
      dietaryRequirements: 'Original',
      allocations: booking.allocations,
    });
  });

  it('keeps an existing split when only dietary details change', async () => {
    await assignSecondTable();
    const booking = await createReservation();
    await runAsync(
      'UPDATE booking_table_allocations SET seats_reserved = 1 WHERE booking_id = ?',
      [booking.id],
    );
    await runAsync(
      'INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved) VALUES (?, ?, ?)',
      [booking.id, sixSeatTableId, 2],
    );
    const allocations = [
      { tableId: fourSeatTableId, seatsReserved: 1 },
      { tableId: sixSeatTableId, seatsReserved: 2 },
    ];

    const updated = await updateStaffBookingDetails(booking.id, {
      partySize: 3,
      dietaryRequirements: 'Changed',
      allocations: [...allocations].reverse(),
    });
    expect(updated).toMatchObject({ dietaryRequirements: 'Changed' });
    expect(updated.allocations).toHaveLength(2);
    expect(updated.allocations).toEqual(expect.arrayContaining(allocations));
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      dietaryRequirements: 'Changed',
      allocations,
    });
  });

  it('moves the whole party to another table and frees the seats it left', async () => {
    await assignSecondTable();
    await runAsync('UPDATE dining_tables SET seat_count = 4 WHERE id = ?', [sixSeatTableId]);
    try {
      const booking = await createReservation({ partySize: 4 });
      expect(booking.allocations).toEqual([
        { tableId: fourSeatTableId, seatsReserved: 4 },
      ]);
      const allocations = [{ tableId: sixSeatTableId, seatsReserved: 4 }];

      await updateStaffBookingDetails(booking.id, {
        partySize: 4,
        dietaryRequirements: 'Original',
        allocations,
      });

      const { tables } = await getMealSlotOccupancy(bookingDate, slotId);
      const bookedSeatsAt = (tableId) =>
        tables.find((table) => table.id === tableId).bookedSeats;
      expect(bookedSeatsAt(fourSeatTableId)).toBe(0);
      expect(bookedSeatsAt(sixSeatTableId)).toBe(4);

      const { booking: other } = await createStaffBooking(staffBooking(
        { newHiker: temporaryHikerRecord() },
        { partySize: 4 }
      ));
      expect(other.allocations).toEqual([
        { tableId: fourSeatTableId, seatsReserved: 4 },
      ]);
    } finally {
      await runAsync('UPDATE dining_tables SET seat_count = 6 WHERE id = ?', [sixSeatTableId]);
    }
  });

  it('chooses by free seats when another booking already occupies a table', async () => {
    await assignSecondTable();
    const booking = await createReservation({ partySize: 3 });
    const { booking: other } = await createStaffBooking(staffBooking(
      { newHiker: temporaryHikerRecord() },
      { partySize: 3 }
    ));
    expect(other.allocations).toEqual([
      { tableId: sixSeatTableId, seatsReserved: 3 },
    ]);

    const allocations = [{ tableId: sixSeatTableId, seatsReserved: 3 }];
    expect(await updateStaffBookingDetails(booking.id, {
      partySize: 3,
      dietaryRequirements: 'Original',
      allocations,
    })).toMatchObject({ allocations });
  });

  it('rejects a move onto seats held by another reservation and keeps both unchanged', async () => {
    await assignSecondTable();
    const booking = await createReservation({ partySize: 3 });
    const { booking: other } = await createStaffBooking(staffBooking(
      { newHiker: temporaryHikerRecord() },
      { partySize: 5 }
    ));
    expect(other.allocations).toEqual([
      { tableId: sixSeatTableId, seatsReserved: 5 },
    ]);

    await expect(updateStaffBookingDetails(booking.id, {
      partySize: 3,
      dietaryRequirements: 'Changed',
      allocations: [
        { tableId: fourSeatTableId, seatsReserved: 1 },
        { tableId: sixSeatTableId, seatsReserved: 2 },
      ],
    })).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });

    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 3,
      dietaryRequirements: 'Original',
      allocations: booking.allocations,
    });
    expect(await getStaffReservationById(other.id)).toMatchObject({
      partySize: 5,
      allocations: other.allocations,
    });
  });

  it.each([
    ['empty', () => []],
    ['duplicate', () => [
      { tableId: fourSeatTableId, seatsReserved: 1 },
      { tableId: fourSeatTableId, seatsReserved: 2 },
    ]],
    ['non-positive table ID', () => [{ tableId: 0, seatsReserved: 3 }]],
    ['fractional seats', () => [{ tableId: fourSeatTableId, seatsReserved: 1.5 }]],
    ['zero seats', () => [{ tableId: fourSeatTableId, seatsReserved: 0 }]],
    ['too few seats', () => [{ tableId: fourSeatTableId, seatsReserved: 2 }]],
    ['too many seats', () => [{ tableId: fourSeatTableId, seatsReserved: 4 }]],
    ['missing table', () => [{ tableId: Number.MAX_SAFE_INTEGER, seatsReserved: 3 }]],
    ['unassigned table', () => [{ tableId: sixSeatTableId, seatsReserved: 3 }]],
  ])('rejects %s assignments without changing the reservation', async (_label, proposal) => {
    const booking = await createReservation();

    await expect(updateStaffBookingDetails(booking.id, {
      partySize: 3,
      dietaryRequirements: 'Changed',
      allocations: proposal(),
    })).rejects.toMatchObject({ code: 'INVALID_TABLE_ASSIGNMENT' });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      partySize: 3,
      dietaryRequirements: 'Original',
      allocations: booking.allocations,
    });
  });

  it('rejects inactive tables at save time', async () => {
    await assignSecondTable();
    const booking = await createReservation();
    await runAsync('UPDATE dining_tables SET is_active = 0 WHERE id = ?', [sixSeatTableId]);
    try {
      await expect(updateStaffBookingDetails(booking.id, {
        partySize: 3,
        dietaryRequirements: 'Changed',
        allocations: [{ tableId: sixSeatTableId, seatsReserved: 3 }],
      })).rejects.toMatchObject({ code: 'INVALID_TABLE_ASSIGNMENT' });
      expect(await getStaffReservationById(booking.id)).toMatchObject({
        dietaryRequirements: 'Original',
        allocations: booking.allocations,
      });
    } finally {
      await runAsync('UPDATE dining_tables SET is_active = 1 WHERE id = ?', [sixSeatTableId]);
    }
  });

  it('rejects manual reassignment when the meal has started', async () => {
    setNow('2030-03-07T10:00:00.000Z');
    const booking = await createReservation({
      bookingDate: timedDate,
      slotId: timedSlotId,
    });
    setNow(timedSlotStart);

    await expect(updateStaffBookingDetails(booking.id, {
      partySize: 3,
      dietaryRequirements: 'Changed',
      allocations: [{ tableId: fourSeatTableId, seatsReserved: 3 }],
    })).rejects.toMatchObject({ code: 'BOOKING_EDIT_TOO_LATE' });
    expect(await getStaffReservationById(booking.id)).toMatchObject({
      dietaryRequirements: 'Original',
      allocations: booking.allocations,
    });
  });

  it('serializes competing updates and rejects the one exceeding table capacity', async () => {
    await assignSecondTable();
    const first = await createReservation({ partySize: 2 });
    const { booking: second } = await createStaffBooking(
      staffBooking(
        { newHiker: temporaryHikerRecord() },
        { partySize: 2, dietaryRequirements: 'Original' }
      )
    );
    const update = (id) => updateStaffBookingDetails(id, {
      partySize: 4,
      dietaryRequirements: 'Changed',
      allocations: [{ tableId: sixSeatTableId, seatsReserved: 4 }],
    });

    const results = await Promise.allSettled([update(first.id), update(second.id)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.objectContaining({ code: 'NO_AVAILABILITY' }) }),
    ]);

    const reservations = await Promise.all([
      getStaffReservationById(first.id),
      getStaffReservationById(second.id),
    ]);
    expect(reservations.filter((reservation) => reservation.partySize === 4)).toHaveLength(1);
    expect(reservations.filter((reservation) =>
      reservation.partySize === 2 &&
      reservation.dietaryRequirements === 'Original' &&
      reservation.allocations[0].tableId === fourSeatTableId
    )).toHaveLength(1);
  });

  it('rolls back details and allocations if an insert fails after changes begin', async () => {
    await assignSecondTable();
    const booking = await createReservation();
    await runAsync(
      `CREATE TRIGGER fail_staff_assignment BEFORE INSERT ON booking_table_allocations
       WHEN NEW.table_id = ${sixSeatTableId}
       BEGIN SELECT RAISE(ABORT, 'test allocation failure'); END`
    );
    try {
      await expect(updateStaffBookingDetails(booking.id, {
        partySize: 7,
        dietaryRequirements: 'Changed',
        allocations: [
          { tableId: fourSeatTableId, seatsReserved: 4 },
          { tableId: sixSeatTableId, seatsReserved: 3 },
        ],
      })).rejects.toThrow('test allocation failure');
      expect(await getStaffReservationById(booking.id)).toMatchObject({
        partySize: 3,
        dietaryRequirements: 'Original',
        allocations: booking.allocations,
      });
    } finally {
      await runAsync('DROP TRIGGER fail_staff_assignment');
    }
  });
});

describe('time limit for staff bookings', () => {
  function timedBooking(hiker) {
    return staffBooking(hiker, {
      bookingDate: timedDate,
      slotId: timedSlotId,
    });
  }

  // Hikers must book two hours ahead; staff can still book at the door.
  it('accepts a staff booking within two hours of the meal service', async () => {
    setNow('2030-03-10T10:00:00.000Z');

    await expect(
      createBooking({
        hikerId: existingHikerId,
        bookingDate: timedDate,
        slotId: timedSlotId,
        partySize: 3,
      })
    ).rejects.toMatchObject({
      code: 'BOOKING_TOO_LATE',
      message: 'Bookings close two hours before the meal service starts.',
    });

    const { booking } = await createStaffBooking(
      timedBooking({ existingHikerId })
    );

    expect(booking).toMatchObject({
      hikerId: existingHikerId,
      slotId: timedSlotId,
      status: 'confirmed',
    });
  });

  it('accepts a staff booking until the last moment before the start', async () => {
    setNow(Date.parse(timedSlotStart) - 1);

    const { booking } = await createStaffBooking(
      timedBooking({ newHiker: temporaryHikerRecord() })
    );

    expect(booking.status).toBe('confirmed');
  });

  it.each([
    ['at the start', timedSlotStart],
    ['during the service', '2030-03-10T12:30:00.000Z'],
    ['after the service', '2030-03-10T15:00:00.000Z'],
  ])('rejects a staff booking %s of the meal service', async (_label, instant) => {
    setNow(instant);

    await expect(
      createStaffBooking(timedBooking({ existingHikerId }))
    ).rejects.toMatchObject({
      code: 'BOOKING_TOO_LATE',
      message: 'Bookings cannot be made after the meal service has started.',
    });

    expect(
      await getBookingsByDateAndSlot(timedDate, timedSlotId)
    ).toHaveLength(0);
  });

  it('does not create the hiker of a rejected late booking', async () => {
    setNow(timedSlotStart);

    await expect(
      createStaffBooking(timedBooking({ newHiker: newHikerRecord() }))
    ).rejects.toMatchObject({ code: 'BOOKING_TOO_LATE' });

    expect(await countUsersNamed(`New Hiker ${uniqueSuffix}`)).toBe(0);
  });
});

describe('registering a hiker without a booking', () => {
  it('registers a full hiker who must change the password', async () => {
    const hiker = await registerHiker(newHikerRecord());

    expect(hiker).toMatchObject({
      email: `new-hiker-${uniqueSuffix}@example.com`,
      isTemporary: false,
      mustChangePassword: true,
    });

    const bookings = await allAsync(
      'SELECT id FROM bookings WHERE hiker_id = ?',
      [hiker.id]
    );

    expect(bookings).toHaveLength(0);
  });

  it('registers temporary hikers with the same name separately', async () => {
    const first = await registerHiker(temporaryHikerRecord());
    const second = await registerHiker(temporaryHikerRecord());

    expect(second.id).not.toBe(first.id);
    expect(await countUsersNamed(`Walk-in Hiker ${uniqueSuffix}`)).toBe(2);
  });

  it('rejects an email already registered', async () => {
    await registerHiker(newHikerRecord());

    await expect(
      registerHiker(
        newHikerRecord({ fullName: `Duplicate Hiker ${uniqueSuffix}` })
      )
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED' });

    expect(
      await countUsersNamed(`Duplicate Hiker ${uniqueSuffix}`)
    ).toBe(0);
  });
});

describe('temporary hikers who left an email', () => {
  const temporaryEmail = `walk-in-${uniqueSuffix}@example.com`;

  it('turns the temporary hiker into a full account that keeps its bookings', async () => {
    const { hiker: temporary } = await createStaffBooking(
      staffBooking({
        newHiker: temporaryHikerRecord({ email: temporaryEmail }),
      })
    );

    const upgraded = await registerHiker(
      newHikerRecord({
        fullName: `Registered Walk-in ${uniqueSuffix}`,
        email: temporaryEmail.toUpperCase(),
        phone: null,
      })
    );

    expect(upgraded).toEqual({
      id: temporary.id,
      fullName: `Registered Walk-in ${uniqueSuffix}`,
      email: temporaryEmail.toUpperCase(),
      // The phone left by the walk-in is kept when no new one is given.
      phone: '+41791234567',
      notes: 'Registered mountain guide',
      emergencyContact: 'Anna +39 333 7654321',
      isTemporary: false,
      mustChangePassword: true,
    });

    expect(await getBookingsByHiker(temporary.id)).toHaveLength(1);

    const account = await getUserByEmail(temporaryEmail);

    expect(account).toMatchObject({ id: temporary.id, is_temporary: 0 });
    await expect(
      verifyPassword(initialPassword, account.password_hash)
    ).resolves.toBe(true);
  });

  it('keeps the hiker temporary when the booking of the new account is rejected', async () => {
    const { hiker: temporary } = await createStaffBooking(
      staffBooking({
        newHiker: temporaryHikerRecord({ email: temporaryEmail }),
      })
    );

    // The same person cannot book the same slot twice.
    await expect(
      createStaffBooking(
        staffBooking({
          newHiker: newHikerRecord({ email: temporaryEmail }),
        }, { partySize: 1 })
      )
    ).rejects.toMatchObject({ code: 'DUPLICATE_BOOKING' });

    expect(
      await getAsync(
        'SELECT is_temporary, password_hash FROM users WHERE id = ?',
        [temporary.id]
      )
    ).toEqual({ is_temporary: 1, password_hash: null });
  });

  it.each([
    [
      'another temporary hiker',
      () => registerHiker(temporaryHikerRecord({ email: temporaryEmail })),
      'A temporary hiker with this email already exists. Select them under Existing.',
    ],
    [
      'a registered hiker',
      async () => {},
      'A registered hiker with this email already exists. Select them under Existing.',
      seededHikerEmail,
    ],
    [
      'a staff account',
      async () => {},
      'An account with this email already exists.',
      seededEmployeeEmail,
    ],
  ])(
    'asks staff to select the existing hiker when the email belongs to %s',
    async (_label, createOwner, message, email = temporaryEmail) => {
      await createOwner();

      await expect(
        createStaffBooking(
          staffBooking({
            newHiker: temporaryHikerRecord({
              fullName: `Second Walk-in ${uniqueSuffix}`,
              email,
            }),
          })
        )
      ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED', message });

      expect(
        await countUsersNamed(`Second Walk-in ${uniqueSuffix}`)
      ).toBe(0);
    }
  );
});


describe('staff reservation listing and details', () => {
  it('returns an empty list for filters with no matching reservations', async () => {
    expect(
      await listStaffReservations({ bookingDate, slotId: timedSlotId })
    ).toEqual([]);
    expect(await listStaffReservations({ bookingDate: '2098-01-01' }))
      .toEqual([]);
    expect(await getStaffReservationById(Number.MAX_SAFE_INTEGER))
      .toBeNull();
  });

  it('filters by both date and slot, and includes confirmed and cancelled statuses', async () => {
    const first = await createStaffBooking(
      staffBooking({ existingHikerId }, { partySize: 2 })
    );
    const second = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord() }, { partySize: 1 })
    );
    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [second.booking.id]);

    // This booking has a different date and slot: it must not leak into the result.
    const other = await createStaffBooking({
      hiker: { existingHikerId },
      bookingDate: timedDate,
      slotId: timedSlotId,
      partySize: 1,
    });

    const listed = await listStaffReservations({ bookingDate, slotId });
    expect(listed.map(({ id }) => id)).toEqual([
      first.booking.id,
      second.booking.id,
    ]);
    expect(listed[0]).toMatchObject({
      bookingDate,
      slotId,
      slotName: expect.any(String),
      hikerId: existingHikerId,
      hikerName: expect.any(String),
      isTemporaryHiker: false,
      partySize: 2,
      status: 'confirmed',
    });
    expect(listed[1]).toMatchObject({
      bookingDate,
      slotId,
      hikerId: second.hiker.id,
      hikerName: second.hiker.fullName,
      hikerEmail: null,
      isTemporaryHiker: true,
      partySize: 1,
      status: 'cancelled',
    });

    expect(await listStaffReservations({ slotId })).toHaveLength(2);
    expect(await listStaffReservations({ bookingDate })).toHaveLength(2);
    expect(await listStaffReservations({ bookingDate: timedDate, slotId }))
      .toEqual([]);

    expect(
      (await listStaffReservations({ bookingDate, slotId, confirmedOnly: true }))
        .map(({ id }) => id)
    ).toEqual([first.booking.id]);
    expect(
      (await listStaffReservations({ bookingDate, slotId, confirmedOnly: false }))
        .map(({ id }) => id)
    ).toEqual([first.booking.id, second.booking.id]);

    const ids = [first.booking.id, second.booking.id, other.booking.id];
    const unfiltered = (await listStaffReservations())
      .filter(({ id }) => ids.includes(id));
    expect(unfiltered.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: first.booking.id, status: 'confirmed' },
      { id: second.booking.id, status: 'cancelled' },
      { id: other.booking.id, status: 'confirmed' },
    ]);
  });

  it('reads temporary hiker details and all table allocations', async () => {
    await runAsync(
      'INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)',
      [slotId, sixSeatTableId]
    );
    const { booking, hiker } = await createStaffBooking(
      staffBooking({ newHiker: temporaryHikerRecord() }, {
        partySize: 8,
        dietaryRequirements: 'Vegetarian',
        specialRequests: 'Near window',
      })
    );

    const detail = await getStaffReservationById(booking.id);
    expect(detail).toMatchObject({
      id: booking.id,
      bookingDate,
      slotId,
      hikerId: hiker.id,
      hikerName: hiker.fullName,
      hikerEmail: null,
      isTemporaryHiker: true,
      partySize: 8,
      status: 'confirmed',
      dietaryRequirements: 'Vegetarian',
      specialRequests: 'Near window',
    });
    expect(detail.allocations).toHaveLength(2);
    expect(detail.allocations.reduce((sum, allocation) => sum + allocation.seatsReserved, 0))
      .toBe(8);
    expect(detail.allocations).toEqual(expect.arrayContaining([
      expect.objectContaining({ tableId: fourSeatTableId, tableName: expect.any(String) }),
      expect.objectContaining({ tableId: sixSeatTableId, tableName: expect.any(String) }),
    ]));
    expect(detail).not.toHaveProperty('passwordHash');
  });
});
