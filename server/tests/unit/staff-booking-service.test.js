import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// validation of staff bookings, independent of the database.

const mocks = vi.hoisted(() => {
  class BookingError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "BookingError";
      this.code = code;
    }
  }

  return {
    BookingError,
    createBooking: vi.fn(),
    createStaffBooking: vi.fn(),
    updateStaffBookingDetails: vi.fn(),
    registerHiker: vi.fn(),
    getBookingById: vi.fn(),
    getBookingsByDateAndSlot: vi.fn(),
    searchHikers: vi.fn(),
    getMealSlotCapacity: vi.fn(),
    getMealSlots: vi.fn(),
    generateInitialPassword: vi.fn(),
    hashPassword: vi.fn(),
  };
});

vi.mock("../../dao/booking-dao.js", () => ({
  BookingError: mocks.BookingError,
  createBooking: mocks.createBooking,
  createStaffBooking: mocks.createStaffBooking,
  updateStaffBookingDetails: mocks.updateStaffBookingDetails,
  registerHiker: mocks.registerHiker,
  getBookingById: mocks.getBookingById,
  getBookingsByDateAndSlot: mocks.getBookingsByDateAndSlot,
}));

vi.mock("../../dao/auth-dao.js", () => ({
  searchHikers: mocks.searchHikers,
}));

vi.mock("../../dao/capacity-dao.js", () => ({
  getMealSlotCapacity: mocks.getMealSlotCapacity,
  getMealSlots: mocks.getMealSlots,
}));

// No waiting-list offer holds seats in these tests.
vi.mock("../../dao/waiting-list-dao.js", () => ({
  listActiveWaitingListHolds: async () => [],
}));

vi.mock("../../services/password.js", () => ({
  generateInitialPassword: mocks.generateInitialPassword,
  hashPassword: mocks.hashPassword,
}));

import {
  createBookingByStaff,
  findHikers,
  registerHikerByStaff,
  updateBookingByStaff,
} from "../../services/booking-service.js";

const GENERATED_PASSWORD = "Generated_Pass-01";
const PASSWORD_HASH = "scrypt$generated-hash";

// Today in Rome is 2026-11-11 for every test.
const today = "2026-11-11";

const savedBooking = {
  id: 100,
  hikerId: 7,
  bookingDate: today,
  slotId: 1,
  partySize: 2,
  specialRequests: "",
  status: "confirmed",
  allocations: [{ tableId: 10, seatsReserved: 2 }],
};

function hikerProfile(overrides = {}) {
  return {
    id: 7,
    fullName: "Mario Rossi",
    email: "mario.rossi@example.com",
    phone: "+393331234567",
    notes: null,
    emergencyContact: null,
    isTemporary: false,
    mustChangePassword: false,
    ...overrides,
  };
}

function bookingRequest(hiker, overrides = {}) {
  return {
    hiker,
    bookingDate: today,
    slotId: 1,
    partySize: 2,
    ...overrides,
  };
}

function newHikerInput(overrides = {}) {
  return {
    type: "new",
    fullName: "  Mario Rossi  ",
    email: "  Mario.Rossi@Example.COM ",
    phone: "+39 333 123-4567",
    notes: "  Registered mountain guide ",
    emergencyContact: "",
    ...overrides,
  };
}

function temporaryHikerInput(overrides = {}) {
  return {
    type: "temporary",
    fullName: " Walk-in Party ",
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-11T09:00:00Z"));

  mocks.generateInitialPassword.mockReturnValue(GENERATED_PASSWORD);
  mocks.hashPassword.mockResolvedValue(PASSWORD_HASH);
  mocks.createStaffBooking.mockImplementation(async ({ hiker }) => ({
    booking: savedBooking,
    hiker:
      "newHiker" in hiker
        ? hikerProfile({ id: 8, ...hiker.newHiker })
        : hikerProfile({ id: hiker.existingHikerId }),
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createBookingByStaff", () => {
  it("books an existing hiker selected by ID", async () => {
    const result = await createBookingByStaff(
      bookingRequest(
        { type: "existing", hikerId: 7 },
        {
          dietaryRequirements: "  2 vegetarians  ",
          specialRequests: "  Window seat  ",
        },
      ),
    );

    expect(mocks.createStaffBooking).toHaveBeenCalledWith({
      hiker: { existingHikerId: 7 },
      bookingDate: today,
      slotId: 1,
      partySize: 2,
      dietaryRequirements: "2 vegetarians",
      specialRequests: "Window seat",
    });

    expect(result).toEqual({
      booking: savedBooking,
      hiker: hikerProfile(),
    });

    expect(mocks.hashPassword).not.toHaveBeenCalled();
  });

  it("creates a new hiker with a generated password to communicate", async () => {
    const result = await createBookingByStaff(bookingRequest(newHikerInput()));

    // Values are trimmed, the email is lowercase and the phone has no separators.
    expect(mocks.createStaffBooking).toHaveBeenCalledWith({
      hiker: {
        newHiker: {
          fullName: "Mario Rossi",
          email: "mario.rossi@example.com",
          phone: "+393331234567",
          notes: "Registered mountain guide",
          emergencyContact: null,
          passwordHash: PASSWORD_HASH,
          isTemporary: false,
          mustChangePassword: true,
        },
      },
      bookingDate: today,
      slotId: 1,
      partySize: 2,
      dietaryRequirements: "",
      specialRequests: "",
    });

    // Only the hash is saved; the plain password is kept for email delivery.
    expect(mocks.hashPassword).toHaveBeenCalledWith(GENERATED_PASSWORD);
    expect(result.initialPassword).toBe(GENERATED_PASSWORD);
    expect(result.hiker).toMatchObject({ mustChangePassword: true });
  });

  it("accepts a new hiker without the optional fields", async () => {
    await createBookingByStaff(
      bookingRequest(
        newHikerInput({ notes: undefined, emergencyContact: null }),
      ),
    );

    expect(mocks.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        hiker: {
          newHiker: expect.objectContaining({
            notes: null,
            emergencyContact: null,
          }),
        },
      }),
    );
  });

  it("creates a temporary hiker with only a name and a phone", async () => {
    const result = await createBookingByStaff(
      bookingRequest(temporaryHikerInput({ phone: " (0165) 12.34.56 " })),
    );

    expect(mocks.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        hiker: {
          newHiker: {
            fullName: "Walk-in Party",
            email: null,
            phone: "0165123456",
            notes: null,
            emergencyContact: null,
            passwordHash: null,
            isTemporary: true,
            mustChangePassword: false,
          },
        },
      }),
    );

    // Temporary hikers cannot log in, so no password is generated.
    expect(mocks.generateInitialPassword).not.toHaveBeenCalled();
    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("initialPassword");
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["blank", "   "],
  ])("accepts a temporary hiker with a %s phone", async (_label, phone) => {
    await createBookingByStaff(bookingRequest(temporaryHikerInput({ phone })));

    expect(mocks.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        hiker: {
          newHiker: expect.objectContaining({ phone: null }),
        },
      }),
    );
  });

  // The start time of the slot is checked by the DAO in the transaction.
  it("allows staff bookings for today", async () => {
    await createBookingByStaff(
      bookingRequest({ type: "existing", hikerId: 7 }),
    );

    expect(mocks.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({ bookingDate: today }),
    );
  });

  it.each([
    ["a past date", { bookingDate: "2026-11-10" }, "INVALID_BOOKING"],
    ["an impossible date", { bookingDate: "2026-02-30" }, "INVALID_BOOKING"],
    ["an invalid slot", { slotId: 0 }, "INVALID_BOOKING"],
    ["a zero party size", { partySize: 0 }, "INVALID_PARTY_SIZE"],
    ["a fractional party size", { partySize: 1.5 }, "INVALID_PARTY_SIZE"],
    ["non-text requests", { specialRequests: 3 }, "INVALID_BOOKING"],
    [
      "too long requests",
      { specialRequests: "a".repeat(1001) },
      "INVALID_BOOKING",
    ],
  ])("rejects %s before creating any hiker", async (_label, changes, code) => {
    await expect(
      createBookingByStaff(bookingRequest(newHikerInput(), changes)),
    ).rejects.toMatchObject({ code });

    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(mocks.createStaffBooking).not.toHaveBeenCalled();
  });

  it.each([
    ["no hiker", undefined],
    ["a hiker that is not an object", "Mario Rossi"],
    ["a hiker without type", { fullName: "Mario Rossi" }],
    ["an unknown hiker type", { type: "guest", fullName: "Mario Rossi" }],
    ["an existing hiker without ID", { type: "existing" }],
    ["an existing hiker with ID 0", { type: "existing", hikerId: 0 }],
    ["an existing hiker with a text ID", { type: "existing", hikerId: "7" }],
    [
      "an existing hiker with a fractional ID",
      { type: "existing", hikerId: 1.5 },
    ],
    ["a new hiker without name", newHikerInput({ fullName: undefined })],
    ["a new hiker with a blank name", newHikerInput({ fullName: "   " })],
    ["a new hiker with a non-text name", newHikerInput({ fullName: 42 })],
    [
      "a new hiker with a too long name",
      newHikerInput({ fullName: "a".repeat(101) }),
    ],
    ["a new hiker without email", newHikerInput({ email: undefined })],
    [
      "a new hiker with an invalid email",
      newHikerInput({ email: "mario.example.com" }),
    ],
    [
      "a new hiker with an email without domain",
      newHikerInput({ email: "mario@example" }),
    ],
    [
      "a new hiker with a too long email",
      newHikerInput({ email: `${"a".repeat(250)}@example.com` }),
    ],
    ["a new hiker with a too short phone", newHikerInput({ phone: "12345" })],
    [
      "a new hiker with a too long phone",
      newHikerInput({ phone: "1234567890123456" }),
    ],
    [
      "a new hiker with letters in the phone",
      newHikerInput({ phone: "333-ABC-4567" }),
    ],
    [
      "a new hiker with a phone over 30 characters",
      newHikerInput({ phone: `+39 ${" ".repeat(30)}3331234567` }),
    ],
    ["a new hiker with non-text notes", newHikerInput({ notes: 12 })],
    [
      "a new hiker with too long notes",
      newHikerInput({ notes: "a".repeat(501) }),
    ],
    [
      "a new hiker with a too long emergency contact",
      newHikerInput({ emergencyContact: "a".repeat(501) }),
    ],
    ["a temporary hiker without name", temporaryHikerInput({ fullName: "" })],
    [
      "a temporary hiker with an invalid phone",
      temporaryHikerInput({ phone: "12" }),
    ],
    [
      "a temporary hiker with a numeric phone",
      temporaryHikerInput({ phone: 3331234567 }),
    ],
  ])("rejects %s", async (_label, hiker) => {
    await expect(
      createBookingByStaff(bookingRequest(hiker)),
    ).rejects.toMatchObject({ code: "INVALID_HIKER" });

    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(mocks.createStaffBooking).not.toHaveBeenCalled();
  });

  it("propagates errors reported by the DAO", async () => {
    const error = new mocks.BookingError(
      "EMAIL_ALREADY_REGISTERED",
      "An account with this email already exists.",
    );

    mocks.createStaffBooking.mockRejectedValue(error);

    await expect(
      createBookingByStaff(bookingRequest(newHikerInput())),
    ).rejects.toBe(error);
  });
});

describe("updateBookingByStaff", () => {
  it("validates and saves a changed party size and allergy details", async () => {
    const dietaryRequirements = JSON.stringify([
      { description: "Peanuts", hasAllergies: true },
      { description: "Vegetarian", hasAllergies: false },
    ]);
    mocks.updateStaffBookingDetails.mockResolvedValue(savedBooking);

    await expect(
      updateBookingByStaff(100, {
        partySize: 3,
        dietaryRequirements: `  ${dietaryRequirements}  `,
      }),
    ).resolves.toBe(savedBooking);

    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(100, {
      partySize: 3,
      dietaryRequirements,
    });
  });

  it("allows clearing dietary requirements", async () => {
    await updateBookingByStaff(100, { partySize: 1, dietaryRequirements: "  " });

    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(100, {
      partySize: 1,
      dietaryRequirements: "",
    });
  });

  it.each([
    [0, { partySize: 2, dietaryRequirements: "" }, "INVALID_BOOKING"],
    [1.5, { partySize: 2, dietaryRequirements: "" }, "INVALID_BOOKING"],
    [100, null, "INVALID_BOOKING"],
    [100, { partySize: 0, dietaryRequirements: "" }, "INVALID_PARTY_SIZE"],
    [100, { partySize: 1.5, dietaryRequirements: "" }, "INVALID_PARTY_SIZE"],
    [100, { partySize: 2, dietaryRequirements: null }, "INVALID_BOOKING"],
    [100, { partySize: 2, dietaryRequirements: "a".repeat(1001) }, "INVALID_BOOKING"],
    [100, { partySize: 2, dietaryRequirements: "[invalid" }, "INVALID_BOOKING"],
    [100, { partySize: 2, dietaryRequirements: '[{"description":"Nuts","hasAllergies":"yes"}]' }, "INVALID_BOOKING"],
    [100, { partySize: 1, dietaryRequirements: '[{"description":"Nuts","hasAllergies":true},{"description":"Vegan","hasAllergies":false}]' }, "INVALID_BOOKING"],
  ])("rejects invalid details before saving", async (id, details, code) => {
    await expect(updateBookingByStaff(id, details)).rejects.toMatchObject({ code });
    expect(mocks.updateStaffBookingDetails).not.toHaveBeenCalled();
  });

  it("propagates the staff timing error from the DAO", async () => {
    const error = new mocks.BookingError("BOOKING_EDIT_TOO_LATE", "Too late.");
    mocks.updateStaffBookingDetails.mockRejectedValue(error);

    await expect(
      updateBookingByStaff(100, { partySize: 2, dietaryRequirements: "" }),
    ).rejects.toBe(error);
  });

  it("leaves the table assignment to the DAO when staff propose none", async () => {
    await updateBookingByStaff(100, { partySize: 3, dietaryRequirements: "" });

    expect(mocks.getBookingById).not.toHaveBeenCalled();
    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(100, {
      partySize: 3,
      dietaryRequirements: "",
      allocations: undefined,
    });
  });
});

describe("updateBookingByStaff with a manual table assignment", () => {
  // Reservation 100 holds 2 seats at T1 and is the one being edited.
  const editedBooking = savedBooking;

  // T1 and T2 are active, T3 is inactive. Table 99 is not in the slot.
  const slotCapacity = {
    slotId: 1,
    slotName: "Dinner",
    tables: [
      { id: 10, name: "T1", seatCount: 4, isActive: true },
      { id: 11, name: "T2", seatCount: 6, isActive: true },
      { id: 12, name: "T3", seatCount: 2, isActive: false },
    ],
    totalSeatCapacity: 10,
  };

  // Another party holds 4 of the 6 seats at T2.
  const otherBooking = {
    ...savedBooking,
    id: 101,
    hikerId: 8,
    partySize: 4,
    allocations: [{ tableId: 11, seatsReserved: 4 }],
  };

  beforeEach(() => {
    mocks.getBookingById.mockResolvedValue(editedBooking);
    mocks.getMealSlotCapacity.mockResolvedValue(slotCapacity);
    mocks.getBookingsByDateAndSlot.mockResolvedValue([
      editedBooking,
      otherBooking,
    ]);
    mocks.updateStaffBookingDetails.mockResolvedValue(savedBooking);
  });

  /**
   * @param {unknown} partySize
   * @param {unknown} allocations
   */
  function updateTables(partySize, allocations) {
    return updateBookingByStaff(100, {
      partySize,
      dietaryRequirements: "",
      allocations,
    });
  }

  function expectNothingSaved() {
    expect(mocks.updateStaffBookingDetails).not.toHaveBeenCalled();
  }

  it("passes a valid multi-table assignment to the DAO", async () => {
    await expect(
      updateTables(5, [
        { tableId: 10, seatsReserved: 3, tableName: "T1" },
        { tableId: 11, seatsReserved: 2 },
      ]),
    ).resolves.toBe(savedBooking);

    expect(mocks.getBookingById).toHaveBeenCalledWith(100);
    expect(mocks.getMealSlotCapacity).toHaveBeenCalledWith(1);
    expect(mocks.getBookingsByDateAndSlot).toHaveBeenCalledWith(today, 1);

    // Only the table ID and the seat count reach the DAO.
    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(100, {
      partySize: 5,
      dietaryRequirements: "",
      allocations: [
        { tableId: 10, seatsReserved: 3 },
        { tableId: 11, seatsReserved: 2 },
      ],
    });
  });

  it("moves the whole party to a single table", async () => {
    await updateTables(2, [{ tableId: 11, seatsReserved: 2 }]);

    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(
      100,
      expect.objectContaining({
        allocations: [{ tableId: 11, seatsReserved: 2 }],
      }),
    );
  });

  it("counts the seats of the edited reservation as free", async () => {
    // T1 has 4 seats and 2 of them belong to reservation 100 itself.
    await updateTables(4, [{ tableId: 10, seatsReserved: 4 }]);

    expect(mocks.updateStaffBookingDetails).toHaveBeenCalledWith(
      100,
      expect.objectContaining({
        partySize: 4,
        allocations: [{ tableId: 10, seatsReserved: 4 }],
      }),
    );
  });

  it.each([
    ["null instead of a list", 3, null],
    ["text instead of a list", 3, "10:3"],
    ["an object instead of a list", 3, { tableId: 10, seatsReserved: 3 }],
    ["an empty list", 3, []],
    ["a missing entry", 3, [null]],
    ["an entry that is not an object", 3, [10]],
    ["a missing table ID", 3, [{ seatsReserved: 3 }]],
    ["table ID 0", 3, [{ tableId: 0, seatsReserved: 3 }]],
    ["a negative table ID", 3, [{ tableId: -10, seatsReserved: 3 }]],
    ["a text table ID", 3, [{ tableId: "10", seatsReserved: 3 }]],
    ["a fractional table ID", 3, [{ tableId: 10.5, seatsReserved: 3 }]],
    [
      "a duplicate table",
      3,
      [
        { tableId: 10, seatsReserved: 1 },
        { tableId: 10, seatsReserved: 2 },
      ],
    ],
    ["a missing seat count", 3, [{ tableId: 10 }]],
    [
      "zero seats at a table",
      3,
      [
        { tableId: 10, seatsReserved: 3 },
        { tableId: 11, seatsReserved: 0 },
      ],
    ],
    [
      "a negative seat count",
      3,
      [
        { tableId: 10, seatsReserved: 4 },
        { tableId: 11, seatsReserved: -1 },
      ],
    ],
    [
      "fractional seat counts",
      3,
      [
        { tableId: 10, seatsReserved: 1.5 },
        { tableId: 11, seatsReserved: 1.5 },
      ],
    ],
    ["a text seat count", 3, [{ tableId: 10, seatsReserved: "3" }]],
    ["fewer seats than the party", 3, [{ tableId: 10, seatsReserved: 2 }]],
    [
      "more seats than the party",
      3,
      [
        { tableId: 10, seatsReserved: 2 },
        { tableId: 11, seatsReserved: 2 },
      ],
    ],
  ])(
    "rejects %s before reading availability",
    async (_label, partySize, allocations) => {
      await expect(updateTables(partySize, allocations)).rejects.toMatchObject(
        { code: "INVALID_TABLE_ASSIGNMENT" },
      );

      expect(mocks.getBookingById).not.toHaveBeenCalled();
      expectNothingSaved();
    },
  );

  it("reports duplicate tables and seat totals that differ from the party size", async () => {
    await expect(
      updateTables(3, [
        { tableId: 11, seatsReserved: 1 },
        { tableId: 11, seatsReserved: 2 },
      ]),
    ).rejects.toThrow("Table 11 is assigned more than once.");

    await expect(
      updateTables(5, [{ tableId: 10, seatsReserved: 4 }]),
    ).rejects.toThrow("The assigned seats (4) must match the party size (5).");
  });

  it("validates the revised party size before the assignment", async () => {
    await expect(
      updateTables(0, [{ tableId: 10, seatsReserved: 1 }]),
    ).rejects.toMatchObject({ code: "INVALID_PARTY_SIZE" });

    expect(mocks.getBookingById).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it.each([
    [
      "a table not assigned to the meal slot",
      2,
      [{ tableId: 99, seatsReserved: 2 }],
      "INVALID_TABLE_ASSIGNMENT",
    ],
    [
      "an inactive table",
      2,
      [{ tableId: 12, seatsReserved: 2 }],
      "INVALID_TABLE_ASSIGNMENT",
    ],
    [
      "more seats than a table has free",
      3,
      [{ tableId: 11, seatsReserved: 3 }],
      "NO_AVAILABILITY",
    ],
    [
      "one overbooked table in a multi-table move",
      6,
      [
        { tableId: 10, seatsReserved: 3 },
        { tableId: 11, seatsReserved: 3 },
      ],
      "NO_AVAILABILITY",
    ],
    [
      "more seats than the table has in total",
      5,
      [{ tableId: 10, seatsReserved: 5 }],
      "NO_AVAILABILITY",
    ],
  ])(
    "rejects %s without saving",
    async (_label, partySize, allocations, code) => {
      await expect(updateTables(partySize, allocations)).rejects.toMatchObject(
        { code },
      );

      expectNothingSaved();
    },
  );

  it.each([
    [4, "Table T2 has only 2 available seats."],
    [5, "Table T2 has only 1 available seat."],
  ])(
    "names the table and its free seats when %i seats are taken",
    async (takenSeats, message) => {
      mocks.getBookingsByDateAndSlot.mockResolvedValue([
        editedBooking,
        {
          ...otherBooking,
          partySize: takenSeats,
          allocations: [{ tableId: 11, seatsReserved: takenSeats }],
        },
      ]);

      await expect(
        updateTables(3, [{ tableId: 11, seatsReserved: 3 }]),
      ).rejects.toThrow(message);
    },
  );

  it("names a table that cannot be used in the meal slot", async () => {
    await expect(
      updateTables(2, [{ tableId: 12, seatsReserved: 2 }]),
    ).rejects.toThrow("Table 12 is not active or not assigned to this meal slot.");
  });

  it.each([
    ["missing", null],
    ["cancelled", { ...savedBooking, status: "cancelled" }],
  ])("rejects a %s reservation", async (_label, booking) => {
    mocks.getBookingById.mockResolvedValue(booking);

    await expect(
      updateTables(2, [{ tableId: 10, seatsReserved: 2 }]),
    ).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });

    expect(mocks.getMealSlotCapacity).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("rejects the assignment when the meal slot no longer exists", async () => {
    mocks.getMealSlotCapacity.mockResolvedValue(null);

    await expect(
      updateTables(2, [{ tableId: 10, seatsReserved: 2 }]),
    ).rejects.toMatchObject({ code: "SLOT_NOT_FOUND" });

    expectNothingSaved();
  });

  it("propagates a conflict found by the DAO when saving", async () => {
    // Another booking took the seats after the check in the service.
    const error = new mocks.BookingError(
      "NO_AVAILABILITY",
      "There are not enough available seats at the selected table.",
    );
    mocks.updateStaffBookingDetails.mockRejectedValue(error);

    await expect(
      updateTables(2, [{ tableId: 11, seatsReserved: 2 }]),
    ).rejects.toBe(error);
  });
});

describe("registerHikerByStaff", () => {
  it("registers a new hiker and returns the initial password", async () => {
    mocks.registerHiker.mockImplementation(async (record) =>
      hikerProfile({ id: 9, ...record }),
    );

    const result = await registerHikerByStaff(newHikerInput());

    expect(mocks.registerHiker).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "mario.rossi@example.com",
        passwordHash: PASSWORD_HASH,
        mustChangePassword: true,
      }),
    );

    expect(result).toMatchObject({
      hiker: { id: 9, email: "mario.rossi@example.com" },
      initialPassword: GENERATED_PASSWORD,
    });
  });

  it("registers a temporary hiker without password", async () => {
    mocks.registerHiker.mockImplementation(async (record) =>
      hikerProfile({ id: 10, ...record }),
    );

    const result = await registerHikerByStaff(
      temporaryHikerInput({ phone: "+41 79 123 45 67" }),
    );

    expect(mocks.registerHiker).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: "+41791234567",
        isTemporary: true,
        passwordHash: null,
      }),
    );

    expect(result).toEqual({
      hiker: expect.objectContaining({ id: 10, isTemporary: true }),
    });
  });

  it.each([
    ["an existing hiker", { type: "existing", hikerId: 7 }],
    ["a missing hiker", null],
    ["an unknown type", { type: "guest", fullName: "Mario Rossi" }],
    ["an invalid new hiker", newHikerInput({ email: "invalid" })],
  ])("rejects %s", async (_label, hiker) => {
    await expect(registerHikerByStaff(hiker)).rejects.toMatchObject({
      code: "INVALID_HIKER",
    });

    expect(mocks.registerHiker).not.toHaveBeenCalled();
  });
});

describe("findHikers", () => {
  it("searches with the trimmed term", async () => {
    const hikers = [hikerProfile()];

    mocks.searchHikers.mockResolvedValue(hikers);

    await expect(findHikers("  rossi ")).resolves.toBe(hikers);
    expect(mocks.searchHikers).toHaveBeenCalledWith("rossi");
  });

  it.each([
    ["a missing term", undefined],
    ["a non-text term", 42],
    ["a one-character term", " r "],
    ["a too long term", "a".repeat(101)],
  ])("rejects %s", async (_label, term) => {
    await expect(findHikers(term)).rejects.toMatchObject({
      code: "INVALID_HIKER",
    });

    expect(mocks.searchHikers).not.toHaveBeenCalled();
  });
});
