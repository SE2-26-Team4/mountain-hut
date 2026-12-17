import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

// Keep the booking error class and DAO mocks available to the module factories.
const mocks = vi.hoisted(() => {
  class BookingError extends Error {
    constructor(code, message) {
      super(message);

      this.name = 'BookingError';
      this.code = code;
    }
  }

  return {
    BookingError,
    createBooking: vi.fn(),
    getBookingsByDateAndSlot: vi.fn(),
    getMealSlotCapacity: vi.fn(),
    getMealSlots: vi.fn(),
  };
});

// Replace booking persistence and reservation queries.
vi.mock('../../dao/booking-dao.js', () => ({
  BookingError: mocks.BookingError,
  createBooking: mocks.createBooking,
  getBookingsByDateAndSlot: mocks.getBookingsByDateAndSlot,
}));

// Replace meal-slot configuration and capacity queries.
vi.mock('../../dao/capacity-dao.js', () => ({
  getMealSlotCapacity: mocks.getMealSlotCapacity,
  getMealSlots: mocks.getMealSlots,
}));

// No waiting-list offer holds seats in these tests.
vi.mock('../../dao/waiting-list-dao.js', () => ({
  listActiveWaitingListHolds: async () => [],
}));

import {
  createBookingForHiker,
  getMealSlotAvailability,
} from '../../services/booking-service.js';

// Define an active meal slot shared by the availability tests.
const testMealSlot = {
  id: 1,
  slotDate: '2099-12-30',
  name: 'Dinner',
  startTime: '18:00',
  endTime: '20:00',
  isActive: true,
};

// Include an inactive table to verify that its seats remain unavailable.
const testTables = [
  {
    id: 10,
    name: 'Table 10',
    seatCount: 4,
    isActive: true,
  },
  {
    id: 11,
    name: 'Table 11',
    seatCount: 2,
    isActive: false,
  },
];

/**
 * Creates a confirmed booking fixture with optional field overrides.
 */
function booking(overrides = {}) {
  return {
    id: 100,
    hikerId: 7,
    bookingDate: '2099-12-30',
    slotId: 1,
    partySize: 1,
    status: 'confirmed',
    allocations: [
      { tableId: 10, seatsReserved: 1 },
    ],
    ...overrides,
  };
}

// Reset mocks and provide an active slot with no existing bookings.
beforeEach(() => {
  vi.resetAllMocks();

  mocks.getMealSlots.mockResolvedValue([
    { ...testMealSlot },
  ]);

  mocks.getMealSlotCapacity.mockResolvedValue({
    slotId: testMealSlot.id,
    slotName: testMealSlot.name,
    tables: testTables.map((table) => ({ ...table })),
    totalSeatCapacity: 4,
  });

  mocks.getBookingsByDateAndSlot.mockResolvedValue([]);
});

describe('booking availability', () => {
  // Empty active tables contribute their full capacity; inactive tables contribute none.
  it('makes empty active tables available', async () => {
    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability).toMatchObject({
      bookingDate: '2099-12-30',
      bookingClosesAt: '2099-12-30T15:00:00.000Z',
      slotId: 1,
      slotName: 'Dinner',
      startTime: '18:00',
      endTime: '20:00',
      totalAvailableSeats: 4,
      tables: [
        { id: 10, reservedSeats: 0, availableSeats: 4 },
        { id: 11, reservedSeats: 0, availableSeats: 0 },
      ],
    });
  });

  // A partially occupied table must retain its remaining available seats.
  it('keeps unreserved seats of an occupied table available', async () => {
    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      booking(),
    ]);

    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability).toMatchObject({
      totalAvailableSeats: 3,
      tables: [
        { id: 10, reservedSeats: 1, availableSeats: 3 },
        { id: 11, reservedSeats: 0, availableSeats: 0 },
      ],
    });

    expect(mocks.getBookingsByDateAndSlot).toHaveBeenCalledWith(
      '2099-12-30',
      1,
    );
  });

  // Total availability must include free seats on both empty and occupied tables.
  it('counts free seats across empty and partially occupied tables', async () => {
    mocks.getMealSlotCapacity.mockResolvedValue({
      slotId: 1,
      slotName: 'Dinner',
      tables: [
        { id: 10, name: 'A', seatCount: 3, isActive: true },
        { id: 11, name: 'B', seatCount: 6, isActive: true },
      ],
      totalSeatCapacity: 9,
    });

    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      booking({
        partySize: 3,
        allocations: [
          { tableId: 11, seatsReserved: 3 },
        ],
      }),
    ]);

    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability).toMatchObject({
      totalAvailableSeats: 6,
      tables: [
        { id: 10, reservedSeats: 0, availableSeats: 3 },
        { id: 11, reservedSeats: 3, availableSeats: 3 },
      ],
    });
  });

  // Split bookings must reserve seats on every table included in their allocations.
  it('tracks reserved seats on every table of a split booking', async () => {
    mocks.getMealSlotCapacity.mockResolvedValue({
      slotId: 1,
      slotName: 'Dinner',
      tables: [
        { id: 10, name: 'A', seatCount: 4, isActive: true },
        { id: 11, name: 'B', seatCount: 2, isActive: true },
        { id: 12, name: 'C', seatCount: 2, isActive: true },
      ],
      totalSeatCapacity: 8,
    });

    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      booking({
        partySize: 6,
        allocations: [
          { tableId: 10, seatsReserved: 4 },
          { tableId: 11, seatsReserved: 2 },
        ],
      }),
    ]);

    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability).toMatchObject({
      totalAvailableSeats: 2,
      tables: [
        { id: 10, reservedSeats: 4, availableSeats: 0 },
        { id: 11, reservedSeats: 2, availableSeats: 0 },
        { id: 12, reservedSeats: 0, availableSeats: 2 },
      ],
    });
  });

  // Cancelled bookings must not reduce available capacity.
  it('ignores cancelled bookings', async () => {
    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      booking({ status: 'cancelled' }),
    ]);

    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability).toMatchObject({
      totalAvailableSeats: 4,
      tables: [
        { id: 10, reservedSeats: 0, availableSeats: 4 },
        { id: 11, reservedSeats: 0, availableSeats: 0 },
      ],
    });
  });

  // Bookings without allocations must not subtract any seats.
  it('handles an empty allocations array', async () => {
    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      booking({ allocations: [] }),
    ]);

    const availability = await getMealSlotAvailability(
      '2099-12-30',
      1,
    );

    expect(availability?.totalAvailableSeats).toBe(4);
  });

  // Missing slots must return null before querying capacity or bookings.
  it('returns null for a missing slot', async () => {
    mocks.getMealSlots.mockResolvedValue([]);

    await expect(
      getMealSlotAvailability('2099-12-30', 999),
    ).resolves.toBeNull();

    expect(mocks.getMealSlotCapacity).not.toHaveBeenCalled();
    expect(mocks.getBookingsByDateAndSlot).not.toHaveBeenCalled();
  });

  // Inactive slots must not expose booking availability.
  it('returns null for an inactive slot', async () => {
    mocks.getMealSlots.mockResolvedValue([
      { ...testMealSlot, isActive: false },
    ]);

    await expect(
      getMealSlotAvailability('2099-12-30', 1),
    ).resolves.toBeNull();

    expect(mocks.getBookingsByDateAndSlot).not.toHaveBeenCalled();
  });

  // Missing capacity data must stop availability calculation.
  it('returns null when slot capacity is missing', async () => {
    mocks.getMealSlotCapacity.mockResolvedValue(null);

    await expect(
      getMealSlotAvailability('2099-12-30', 1),
    ).resolves.toBeNull();

    expect(mocks.getBookingsByDateAndSlot).not.toHaveBeenCalled();
  });

  // Invalid dates and slot IDs must be rejected before accessing the DAO.
  it.each([
    ['2099-02-30', 1],
    ['0000-01-01', 1],
    ['30-12-2099', 1],
    ['2099-12-30', 0],
    ['2099-12-30', '1'],
    ['2099-12-30', 1.5],
  ])('rejects invalid date/slot: %s, %s', async (date, slotId) => {
    await expect(
      getMealSlotAvailability(date, slotId),
    ).rejects.toMatchObject({
      code: 'INVALID_BOOKING',
    });

    expect(mocks.getMealSlots).not.toHaveBeenCalled();
    expect(mocks.getBookingsByDateAndSlot).not.toHaveBeenCalled();
  });

  // A slot must only expose availability for its configured date.
  it('does not return availability for a slot on another date', async () => {
    const availability = await getMealSlotAvailability(
      '2099-12-31',
      testMealSlot.id,
    );

    expect(availability).toBeNull();

    expect(
      mocks.getBookingsByDateAndSlot,
    ).not.toHaveBeenCalled();

    expect(
      mocks.getMealSlotCapacity,
    ).not.toHaveBeenCalled();
  });
});

describe('booking creation', () => {
  // Define a valid booking request shared by the creation tests.
  const input = {
    hikerId: 7,
    bookingDate: '2099-12-30',
    slotId: 1,
    partySize: 3,
  };

  // Fix the current date while leaving other timer functions unaffected.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(new Date('2026-11-04T12:00:00Z'));
  });

  // Restore the real clock after each creation test.
  afterEach(() => {
    vi.useRealTimers();
  });

  // Past booking dates must be rejected before persistence.
  it('rejects past dates without calling the DAO', async () => {
    await expect(
      createBookingForHiker({
        ...input,
        bookingDate: '2026-11-03',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_BOOKING',
    });

    expect(mocks.createBooking).not.toHaveBeenCalled();
  });

  // Today's date and future dates must pass service-level date validation.
  it.each([
    ['today', '2026-11-04'],
    ['a future date', '2026-11-05'],
  ])('allows bookings for %s', async (_label, bookingDate) => {
    const request = { ...input, bookingDate };
    const savedBooking = booking(request);

    mocks.createBooking.mockResolvedValue(savedBooking);

    await expect(
      createBookingForHiker(request),
    ).resolves.toEqual(savedBooking);

    expect(mocks.createBooking).toHaveBeenCalledWith({
      ...request,
      specialRequests: '',
    });
  });

  // Date validation must follow Rome's calendar in both winter and summer.
  it.each([
    ['winter', '2026-11-04T23:30:00Z', '2026-11-04', '2026-11-05'],
    ['summer', '2026-07-04T22:30:00Z', '2026-07-04', '2026-07-05'],
  ])(
    'uses the Rome calendar date in %s',
    async (_season, instant, pastDate, today) => {
      vi.setSystemTime(new Date(instant));

      // The previous UTC date is already in the past according to Rome's calendar.
      await expect(
        createBookingForHiker({
          ...input,
          bookingDate: pastDate,
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_BOOKING',
      });

      expect(mocks.createBooking).not.toHaveBeenCalled();

      const request = { ...input, bookingDate: today };
      const savedBooking = booking(request);

      mocks.createBooking.mockResolvedValue(savedBooking);

      await expect(
        createBookingForHiker(request),
      ).resolves.toEqual(savedBooking);

      expect(mocks.createBooking).toHaveBeenCalledTimes(1);

      expect(mocks.createBooking).toHaveBeenCalledWith({
        ...request,
        specialRequests: '',
      });
    },
  );

  // Valid requests must delegate creation and atomic availability checks to the DAO.
  it('delegates valid creation to the DAO', async () => {
    const savedBooking = booking({
      ...input,
      allocations: [
        { tableId: 10, seatsReserved: 3 },
      ],
    });

    mocks.createBooking.mockResolvedValue(savedBooking);

    await expect(
      createBookingForHiker(input),
    ).resolves.toEqual(savedBooking);

    expect(mocks.createBooking).toHaveBeenCalledTimes(1);

    expect(mocks.createBooking).toHaveBeenCalledWith({
      ...input,
      specialRequests: '',
    });

    // Creation must use the DAO's atomic availability check.
    expect(mocks.getMealSlots).not.toHaveBeenCalled();
    expect(mocks.getMealSlotCapacity).not.toHaveBeenCalled();
    expect(mocks.getBookingsByDateAndSlot).not.toHaveBeenCalled();
  });

  // Invalid request fields must return the appropriate error before persistence.
  it.each([
    ['impossible date', { bookingDate: '2099-02-30' }, 'INVALID_BOOKING'],
    ['invalid slot', { slotId: 0 }, 'INVALID_BOOKING'],
    ['string slot', { slotId: '1' }, 'INVALID_BOOKING'],
    ['invalid hiker', { hikerId: 0 }, 'INVALID_BOOKING'],
    ['zero party size', { partySize: 0 }, 'INVALID_PARTY_SIZE'],
    ['negative party size', { partySize: -1 }, 'INVALID_PARTY_SIZE'],
    ['fractional party size', { partySize: 2.5 }, 'INVALID_PARTY_SIZE'],
    ['string party size', { partySize: '3' }, 'INVALID_PARTY_SIZE'],
  ])('rejects %s', async (_label, changes, code) => {
    await expect(
      createBookingForHiker({ ...input, ...changes }),
    ).rejects.toMatchObject({ code });

    expect(mocks.createBooking).not.toHaveBeenCalled();
  });

  // Availability errors from atomic booking creation must reach the caller unchanged.
  it('propagates availability errors from the DAO', async () => {
    const error = new mocks.BookingError(
      'NO_AVAILABILITY',
      'There are not enough available seats.',
    );

    mocks.createBooking.mockRejectedValue(error);

    await expect(
      createBookingForHiker(input),
    ).rejects.toBe(error);
  });

  // Unexpected persistence failures must also reach the caller unchanged.
  it('propagates unexpected DAO errors', async () => {
    const error = new Error('Unexpected database failure');

    mocks.createBooking.mockRejectedValue(error);

    await expect(
      createBookingForHiker(input),
    ).rejects.toBe(error);
  });
});

// Missing current-date components must prevent booking persistence.
it.each(['year', 'month', 'day'])(
  'does not persist a booking if the current %s cannot be determined',
  async (missingPart) => {
    const original = Intl.DateTimeFormat.prototype.formatToParts;

    // Remove one calendar component from the formatter's result.
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'formatToParts')
      .mockImplementation(function (date) {
        return original
          .call(this, date)
          .filter((part) => part.type !== missingPart);
      });

    try {
      await expect(
        createBookingForHiker({
          hikerId: 7,
          bookingDate: '2099-12-30',
          slotId: 1,
          partySize: 2,
        }),
      ).rejects.toThrow('Unable to determine the current date.');

      expect(mocks.createBooking).not.toHaveBeenCalled();
    } finally {
      // Restore the formatter even if an assertion fails.
      spy.mockRestore();
    }
  },
);