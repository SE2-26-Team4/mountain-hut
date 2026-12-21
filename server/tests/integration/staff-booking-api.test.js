import { randomUUID } from "node:crypto";

import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// Create the email mock before importing modules that use the sending service.
const emailMocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

// Exercise the real routes and template without sending real emails.
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

vi.mock("../../dao/booking-dao.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getBookingById: vi.fn(actual.getBookingById),
    getStaffReservationById: vi.fn(actual.getStaffReservationById),
  };
});

import app from "../../app.js";
import { getBookingById, getStaffReservationById } from "../../dao/booking-dao.js";
import { allAsync, getAsync, initializeDatabase, runAsync } from "../../db.js";
import { initializeAccounts } from "../../init/init-accounts.js";
import { hashPassword, verifyPassword } from "../../services/password.js";

// Staff enter bookings for existing, new or temporary hikers.

const uniqueSuffix = randomUUID();

const hikerEmail = (process.env.TEST_HIKER_EMAIL ?? "hiker@example.com")
  .trim()
  .toLowerCase();
const hikerPassword = process.env.TEST_HIKER_PASSWORD ?? "HikerTest123!";

const employeeEmail = (
  process.env.TEST_EMPLOYEE_EMAIL ?? "employee@example.com"
)
  .trim()
  .toLowerCase();
const employeePassword =
  process.env.TEST_EMPLOYEE_PASSWORD ?? "EmployeeTest123!";

const wardenEmail = `staff-api-warden-${uniqueSuffix}@example.com`;
const wardenPassword = "WardenTest123!";

// A far date for the general rules, and a date used with a fake clock.
const bookingDate = "2099-09-15";
const timedDate = "2031-03-12";

// Existing hiker found by staff through name, email or phone.
const existingHiker = {
  fullName: `Staff API Hiker ${uniqueSuffix}`,
  email: `staff-api-hiker-${uniqueSuffix}@example.com`,
  phone: "+393401112233",
};

let existingHikerId;
let employeeId;
let slotId;
let timedSlotId;
let tableId;
let secondTableId;
let hikerAgent;
let employeeAgent;
let wardenAgent;

/* HELPERS */

// Authenticate an account and preserve its session cookie.
async function loginAgent(email, password, area = "hiker") {
  const agent = request.agent(app);

  const response = await agent
    .post(area === "staff" ? "/api/staff/sessions" : "/api/sessions")
    .send({ email, password });

  if (response.status !== 201) {
    throw new Error(`Could not sign in test account: ${email}`);
  }

  return agent;
}

function newHikerInput(overrides = {}) {
  return {
    type: "new",
    fullName: `Staff API New Hiker ${uniqueSuffix}`,
    email: `staff-api-new-${uniqueSuffix}@example.com`,
    phone: "+39 333 765 4321",
    ...overrides,
  };
}

function temporaryHikerInput(overrides = {}) {
  return {
    type: "temporary",
    fullName: `Staff API Walk-in ${uniqueSuffix}`,
    phone: "+41 79 123 45 67",
    ...overrides,
  };
}

function staffBooking(hiker, overrides = {}) {
  return {
    hiker,
    bookingDate,
    slotId,
    partySize: 2,
    ...overrides,
  };
}

// Freeze only the clock, so that timers and sessions keep working.
function setNow(instant) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(instant));
}

async function clearBookings() {
  await runAsync(
    `DELETE FROM booking_table_allocations
     WHERE booking_id IN (
       SELECT id FROM bookings WHERE slot_id IN (?, ?)
     )`,
    [slotId, timedSlotId],
  );

  await runAsync("DELETE FROM bookings WHERE slot_id IN (?, ?)", [
    slotId,
    timedSlotId,
  ]);
}

// Remove hikers created by the tests, identified by the unique suffix.
async function clearCreatedHikers() {
  await runAsync(
    `DELETE FROM users
     WHERE role = 'hiker'
       AND id <> ?
       AND full_name LIKE ?`,
    [existingHikerId, `%${uniqueSuffix}%`],
  );
}

/* SETUP */

beforeAll(async () => {
  await initializeDatabase();
  await initializeAccounts();

  // A hiker with a phone, searchable by staff.
  existingHikerId = (
    await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role, phone)
       VALUES (?, ?, ?, 'hiker', ?)`,
      [
        existingHiker.fullName,
        existingHiker.email,
        await hashPassword("ExistingHiker123!"),
        existingHiker.phone,
      ],
    )
  ).lastID;

  // A warden account, the second staff role.
  await runAsync(
    `INSERT INTO users (full_name, email, password_hash, role)
     VALUES (?, ?, ?, 'warden')`,
    [
      `Staff API Warden ${uniqueSuffix}`,
      wardenEmail,
      await hashPassword(wardenPassword),
    ],
  );

  employeeId = (
    await getAsync("SELECT id FROM users WHERE email = ?", [employeeEmail])
  ).id;

  // One four-seat table shared by the far-date slot and the timed slot.
  // The timed slot starts at 12:00 in Rome, i.e. 11:00 UTC (winter time).
  slotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '19:00', '21:00')`,
      [bookingDate, `Staff API slot ${uniqueSuffix}`],
    )
  ).lastID;

  timedSlotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '12:00', '14:00')`,
      [timedDate, `Staff API timed slot ${uniqueSuffix}`],
    )
  ).lastID;

  tableId = (
    await runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES (?, 4)",
      [`Staff API table ${uniqueSuffix}`],
    )
  ).lastID;

  secondTableId = (
    await runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES (?, 4)",
      [`Staff API second table ${uniqueSuffix}`],
    )
  ).lastID;

  for (const id of [slotId, timedSlotId]) {
    await runAsync(
      "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
      [id, tableId],
    );
  }

  hikerAgent = await loginAgent(hikerEmail, hikerPassword);
  employeeAgent = await loginAgent(employeeEmail, employeePassword, "staff");
  wardenAgent = await loginAgent(wardenEmail, wardenPassword, "staff");
});

beforeEach(async () => {
  await clearBookings();
  await clearCreatedHikers();

  emailMocks.send.mockReset();
  emailMocks.send.mockResolvedValue({ id: "test-email-id" });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await clearBookings();
  await clearCreatedHikers();

  await runAsync("DELETE FROM slot_tables WHERE slot_id IN (?, ?)", [
    slotId,
    timedSlotId,
  ]);

  await runAsync("DELETE FROM meal_slots WHERE id IN (?, ?)", [
    slotId,
    timedSlotId,
  ]);

  await runAsync("DELETE FROM dining_tables WHERE id IN (?, ?)", [
    tableId,
    secondTableId,
  ]);

  await runAsync("DELETE FROM users WHERE id = ? OR email = ?", [
    existingHikerId,
    wardenEmail,
  ]);
});

/* TESTS */

describe("staff booking API authorization", () => {
  const endpoints = [
    ["GET", "/api/staff/hikers?search=Staff"],
    ["POST", "/api/staff/hikers"],
    ["POST", "/api/staff/bookings"],
  ];

  it.each(endpoints)("%s %s requires login", async (method, path) => {
    const response = await request(app)[method.toLowerCase()](path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it.each(endpoints)("%s %s is forbidden to hikers", async (method, path) => {
    const pending = hikerAgent[method.toLowerCase()](path);
    const response = await (method === "POST"
      ? pending.send(staffBooking({ type: "existing", hikerId: 1 }))
      : pending);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });
});

describe("PUT /api/staff/bookings/:id", () => {
  const details = (overrides = {}) => ({
    partySize: 2,
    dietaryRequirements: JSON.stringify([
      { description: "Peanuts", hasAllergies: true },
    ]),
    allocations: [{ tableId, seatsReserved: 2 }],
    ...overrides,
  });

  async function createExistingBooking() {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(
        { type: "existing", hikerId: existingHikerId },
        { specialRequests: "Window seat" },
      ));
    expect(response.status).toBe(201);
    return response.body.booking;
  }

  it("does not send an update email when the reservation is unchanged", async () => {
    const booking = await createExistingBooking();
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${booking.id}`)
      .send({
        partySize: booking.partySize,
        dietaryRequirements: booking.dietaryRequirements ?? "",
        allocations: booking.allocations,
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking,
      emailSent: false,
      emailRecipient: null,
      emailOutcome: "skipped",
    });
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("treats missing saved dietary requirements as empty when checking for changes", async () => {
    const booking = await createExistingBooking();
    const savedBooking = await getBookingById(booking.id);
    expect(savedBooking).not.toBeNull();

    vi.mocked(getBookingById).mockResolvedValueOnce({
      ...savedBooking,
      dietaryRequirements: undefined,
    });
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${booking.id}`)
      .send({
        partySize: booking.partySize,
        dietaryRequirements: "",
        allocations: booking.allocations,
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { id: booking.id, allocations: booking.allocations },
      emailSent: false,
      emailOutcome: "skipped",
    });
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("saves a table reassignment and sends an email when the other details are unchanged", async () => {
    const booking = await createExistingBooking();
    await runAsync(
      "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
      [slotId, secondTableId],
    );

    try {
      emailMocks.send.mockClear();
      const allocations = [
        { tableId: secondTableId, seatsReserved: booking.partySize },
      ];

      const response = await employeeAgent
        .put(`/api/staff/bookings/${booking.id}`)
        .send({
          partySize: booking.partySize,
          dietaryRequirements: booking.dietaryRequirements ?? "",
          allocations,
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        booking: { id: booking.id, partySize: booking.partySize, allocations },
        emailSent: true,
        emailOutcome: "accepted",
      });
      expect(await getBookingById(booking.id)).toMatchObject({ allocations });
      expect(emailMocks.send).toHaveBeenCalledTimes(1);
    } finally {
      await runAsync(
        "DELETE FROM slot_tables WHERE slot_id = ? AND table_id = ?",
        [slotId, secondTableId],
      );
    }
  });

  it("rejects an unchanged update when the reservation is no longer available", async () => {
    const booking = await createExistingBooking();
    vi.mocked(getStaffReservationById).mockResolvedValueOnce(null);
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${booking.id}`)
      .send({
        partySize: booking.partySize,
        dietaryRequirements: booking.dietaryRequirements ?? "",
        allocations: booking.allocations,
      });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("BOOKING_NOT_FOUND");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("requires authentication and rejects hikers", async () => {
    const booking = await createExistingBooking();
    const path = `/api/staff/bookings/${booking.id}`;

    const unauthenticated = await request(app).put(path).send(details());
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe("UNAUTHENTICATED");

    const forbidden = await hikerAgent.put(path).send(details());
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
    const saved = await getAsync(
      "SELECT party_size AS partySize FROM bookings WHERE id = ?",
      [booking.id],
    );
    expect(saved.partySize).toBe(2);
  });

  it.each(["employee", "warden"])(
    "allows %s to save an update and returns the selected allocations",
    async (role) => {
      const booking = await createExistingBooking();
      await runAsync(
        "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
        [slotId, secondTableId],
      );
      try {
        const proposed = details({
          partySize: 3,
          allocations: [{ tableId: secondTableId, seatsReserved: 3 }],
        });
        const agent = role === "employee" ? employeeAgent : wardenAgent;
        emailMocks.send.mockClear();
        let persistedAtSend = false;
        emailMocks.send.mockImplementationOnce(async () => {
          const stored = await getAsync(
            "SELECT party_size AS partySize, dietary_requirements AS dietaryRequirements FROM bookings WHERE id = ?",
            [booking.id],
          );
          persistedAtSend =
            stored.partySize === 3 &&
            stored.dietaryRequirements === proposed.dietaryRequirements;
          return { id: "test-email-id" };
        });
        const response = await agent
          .put(`/api/staff/bookings/${booking.id}`)
          .send(proposed);

        expect(response.status).toBe(200);
        expect(response.body.booking).toMatchObject({
          id: booking.id,
          partySize: 3,
          dietaryRequirements: proposed.dietaryRequirements,
          allocations: proposed.allocations,
        });
        expect(response.body.emailSent).toBe(true);
        expect(response.body.emailOutcome).toBe("accepted");
        expect(response.body.emailRecipient).toBe(existingHiker.email);
        expect(emailMocks.send).toHaveBeenCalledTimes(1);
        expect(persistedAtSend).toBe(true);
        expect(emailMocks.send).toHaveBeenCalledWith(
          expect.objectContaining({
            to: existingHiker.email,
            subject: expect.stringContaining(`Booking updated #${booking.id}`),
            text: expect.stringContaining(`Hello ${existingHiker.fullName},`),
          }),
        );
        const message = emailMocks.send.mock.calls[0][0];
        expect(message.text).toContain(`Booking reference: #${booking.id}`);
        expect(message.text).toContain("Date: Tuesday 15 September 2099");
        expect(message.text).toContain(`Staff API slot ${uniqueSuffix}, 19:00-21:00`);
        expect(message.text).toContain("Party size: 3");
        expect(message.text).toContain(`Staff API second table ${uniqueSuffix}: 3 seats`);
        expect(message.text).toContain("[FOOD ALLERGY] Peanuts");
        expect(message.text).toContain("Window seat");
        const rows = await getAsync(
          "SELECT party_size AS partySize, dietary_requirements AS dietaryRequirements FROM bookings WHERE id = ?",
          [booking.id],
        );
        expect(rows).toEqual({
          partySize: 3,
          dietaryRequirements: proposed.dietaryRequirements,
        });
        const allocations = await allAsync(
          `SELECT table_id AS tableId, seats_reserved AS seatsReserved
           FROM booking_table_allocations WHERE booking_id = ? ORDER BY table_id`,
          [booking.id],
        );
        expect(allocations).toEqual(proposed.allocations);
      } finally {
        await runAsync(
          "DELETE FROM slot_tables WHERE slot_id = ? AND table_id = ?",
          [slotId, secondTableId],
        );
      }
    },
  );

  it("rejects moving to a larger table without saving or sending an email", async () => {
    const booking = await createExistingBooking();
    await runAsync("UPDATE dining_tables SET seat_count = 6 WHERE id = ?", [secondTableId]);
    await runAsync(
      "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
      [slotId, secondTableId],
    );
    try {
      emailMocks.send.mockClear();
      const response = await employeeAgent
        .put(`/api/staff/bookings/${booking.id}`)
        .send(details({ allocations: [{ tableId: secondTableId, seatsReserved: 2 }] }));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_TABLE_ASSIGNMENT");
      expect(emailMocks.send).not.toHaveBeenCalled();
      expect(await allAsync(
        "SELECT table_id AS tableId, seats_reserved AS seatsReserved FROM booking_table_allocations WHERE booking_id = ?",
        [booking.id],
      )).toEqual([{ tableId, seatsReserved: 2 }]);
    } finally {
      await runAsync("DELETE FROM slot_tables WHERE slot_id = ? AND table_id = ?", [slotId, secondTableId]);
      await runAsync("UPDATE dining_tables SET seat_count = 4 WHERE id = ?", [secondTableId]);
    }
  });

  it("rejects an unnecessary split without saving or sending an email", async () => {
    const booking = await createExistingBooking();
    await runAsync(
      "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
      [slotId, secondTableId],
    );
    try {
      emailMocks.send.mockClear();
      const response = await employeeAgent
        .put(`/api/staff/bookings/${booking.id}`)
        .send(
          details({
            partySize: 3,
            allocations: [
              { tableId, seatsReserved: 1 },
              { tableId: secondTableId, seatsReserved: 2 },
            ],
          }),
        );
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_TABLE_ASSIGNMENT");
      expect(
        await getAsync(
          "SELECT party_size AS partySize FROM bookings WHERE id = ?",
          [booking.id],
        ),
      ).toEqual({ partySize: 2 });
    } finally {
      await runAsync(
        "DELETE FROM slot_tables WHERE slot_id = ? AND table_id = ?",
        [slotId, secondTableId],
      );
    }
  });

  it.each([
    [
      "invalid party size",
      () => details({ partySize: 0 }),
      "INVALID_PARTY_SIZE",
    ],
    [
      "invalid allergy flag",
      () =>
        details({
          dietaryRequirements: '[{"description":"Nuts","hasAllergies":"yes"}]',
        }),
      "INVALID_BOOKING",
    ],
    [
      "duplicate tables",
      () =>
        details({
          allocations: [
            { tableId, seatsReserved: 1 },
            { tableId, seatsReserved: 1 },
          ],
        }),
      "INVALID_TABLE_ASSIGNMENT",
    ],
    [
      "seat count mismatch",
      () => details({ allocations: [{ tableId, seatsReserved: 1 }] }),
      "INVALID_TABLE_ASSIGNMENT",
    ],
    [
      "unassigned table",
      () =>
        details({
          allocations: [{ tableId: secondTableId, seatsReserved: 2 }],
        }),
      "INVALID_TABLE_ASSIGNMENT",
    ],
  ])("rejects %s without changing the booking", async (_label, input, code) => {
    const booking = await createExistingBooking();
    emailMocks.send.mockClear();
    const response = await employeeAgent
      .put(`/api/staff/bookings/${booking.id}`)
      .send(input());

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe(code);
    expect(emailMocks.send).not.toHaveBeenCalled();
    const saved = await getAsync(
      "SELECT party_size AS partySize, dietary_requirements AS dietaryRequirements FROM bookings WHERE id = ?",
      [booking.id],
    );
    expect(saved).toEqual({ partySize: 2, dietaryRequirements: "" });
  });

  it("rejects capacity conflicts without changing the reservation", async () => {
    const booking = await createExistingBooking();
    const other = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { partySize: 1 }));
    expect(other.status).toBe(201);
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${booking.id}`)
      .send(
        details({ partySize: 4, allocations: [{ tableId, seatsReserved: 4 }] }),
      );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("NO_AVAILABILITY");
    expect(emailMocks.send).not.toHaveBeenCalled();
    expect(
      await getAsync(
        "SELECT party_size AS partySize FROM bookings WHERE id = ?",
        [booking.id],
      ),
    ).toEqual({ partySize: 2 });
  });

  it("rejects updates once the meal starts", async () => {
    setNow("2031-03-12T10:00:00.000Z");
    const employee = await loginAgent(employeeEmail, employeePassword, "staff");
    const created = await employee
      .post("/api/staff/bookings")
      .send(
        staffBooking(
          { type: "existing", hikerId: existingHikerId },
          { bookingDate: timedDate, slotId: timedSlotId },
        ),
      );
    expect(created.status).toBe(201);
    setNow("2031-03-12T11:00:00.000Z");

    const booking = created.body.booking;
    const path = `/api/staff/bookings/${booking.id}`;
    emailMocks.send.mockClear();

    const response = await employee.put(path).send(details());
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("BOOKING_EDIT_TOO_LATE");

    const unchanged = await employee.put(path).send({
      partySize: booking.partySize,
      dietaryRequirements: booking.dietaryRequirements ?? "",
      allocations: booking.allocations,
    });
    expect(unchanged.status).toBe(409);
    expect(unchanged.body.error.code).toBe("BOOKING_EDIT_TOO_LATE");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("saves a temporary hiker's change without an email address", async () => {
    const created = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput()));
    expect(created.status).toBe(201);
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${created.body.booking.id}`)
      .send(
        details({ partySize: 3, allocations: [{ tableId, seatsReserved: 3 }] }),
      );

    expect(response.status).toBe(200);
    expect(response.body.booking).toMatchObject({ partySize: 3 });
    expect(response.body).toMatchObject({ emailSent: false, emailRecipient: null });
    expect(response.body.emailOutcome).toBe("skipped");
    expect(emailMocks.send).not.toHaveBeenCalled();

    expect(await getAsync(
      "SELECT party_size AS partySize, dietary_requirements AS dietaryRequirements FROM bookings WHERE id = ?",
      [created.body.booking.id],
    )).toEqual({
      partySize: 3,
      dietaryRequirements: details().dietaryRequirements,
    });

    expect(await allAsync(
      "SELECT table_id AS tableId, seats_reserved AS seatsReserved FROM booking_table_allocations WHERE booking_id = ?",
      [created.body.booking.id],
    )).toEqual([{ tableId, seatsReserved: 3 }]);
  });

  it("sends an update to a temporary hiker's stored email", async () => {
    const email = `staff-api-update-${uniqueSuffix}@example.com`;
    const created = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { confirmationEmail: email }));
    expect(created.status).toBe(201);
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .put(`/api/staff/bookings/${created.body.booking.id}`)
      .send(details());

    expect(response.status).toBe(200);
    expect(response.body.booking).toMatchObject({
      id: created.body.booking.id,
    });
    expect(response.body).toMatchObject({ emailSent: true, emailRecipient: email });
    expect(response.body.emailOutcome).toBe("accepted");
    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: email,
      subject: expect.stringContaining("Booking updated"),
      text: expect.stringContaining(`Hello ${temporaryHikerInput().fullName},`),
    }));
  });

  it("preserves the saved edit when email delivery fails", async () => {
    const booking = await createExistingBooking();
    const error = new Error("Email service unavailable");
    emailMocks.send.mockReset();
    emailMocks.send.mockRejectedValueOnce(error);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => { });

    try {
      const response = await employeeAgent
        .put(`/api/staff/bookings/${booking.id}`)
        .send(details({ partySize: 3, allocations: [{ tableId, seatsReserved: 3 }] }));
      expect(response.status).toBe(200);
      expect(response.body.emailOutcome).toBe("failed");
      expect(emailMocks.send).toHaveBeenCalledTimes(1);
      expect(response.body).toMatchObject({
        booking: { partySize: 3 },
        emailSent: false,
        emailRecipient: existingHiker.email,
      });
      expect(await getAsync(
        "SELECT party_size AS partySize FROM bookings WHERE id = ?",
        [booking.id],
      )).toEqual({ partySize: 3 });
      expect(await allAsync(
        "SELECT table_id AS tableId, seats_reserved AS seatsReserved FROM booking_table_allocations WHERE booking_id = ?",
        [booking.id],
      )).toEqual([{ tableId, seatsReserved: 3 }]);
      expect(errorSpy).toHaveBeenCalledWith(
        "Booking saved, but confirmation email could not be sent:",
        error,
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it.each(["lookup failure", "missing reservation"])(
    "preserves the saved edit after an owner %s",

    async (scenario) => {
      const booking = await createExistingBooking();
      const lookup = vi.mocked(getStaffReservationById);
      if (scenario === "lookup failure") {
        lookup.mockRejectedValueOnce(new Error("Lookup unavailable"));
      } else {
        lookup.mockResolvedValueOnce(null);
      }
      emailMocks.send.mockClear();
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => { });
      try {
        const response = await employeeAgent
          .put(`/api/staff/bookings/${booking.id}`)
          .send(details({ partySize: 3, allocations: [{ tableId, seatsReserved: 3 }] }));
        expect(response.status).toBe(200);
        expect(response.body.emailOutcome).toBe("failed");
        expect(response.body).toMatchObject({
          booking: { partySize: 3 },
          emailSent: false,
          emailRecipient: null,
        });

        expect(await getAsync(
          "SELECT party_size AS partySize FROM bookings WHERE id = ?",
          [booking.id],
        )).toEqual({ partySize: 3 });

        expect(emailMocks.send).not.toHaveBeenCalled();

        expect(errorSpy).toHaveBeenCalledWith(
          "Booking saved, but its owner could not be retrieved:",
          expect.any(Error),
        );






      } finally {
        errorSpy.mockRestore();
      }
    },
  );

  it("rejects invalid IDs, missing bookings and missing bodies", async () => {
    const invalid = await employeeAgent
      .put("/api/staff/bookings/01")
      .send(details());
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_BOOKING");
    const missing = await employeeAgent
      .put("/api/staff/bookings/999999999")
      .send(details());
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("BOOKING_NOT_FOUND");
    const noBody = await employeeAgent.put("/api/staff/bookings/1");
    expect(noBody.status).toBe(400);
    expect(noBody.body.error.code).toBe("INVALID_BOOKING");
  });
});

describe("GET /api/staff/hikers", () => {
  it.each([
    ["name", `api hiker ${uniqueSuffix.slice(0, 8)}`],
    ["email", `STAFF-API-HIKER-${uniqueSuffix}`],
    ["phone typed with separators", "340 111-22"],
  ])("finds a hiker by %s", async (_label, search) => {
    const response = await employeeAgent
      .get("/api/staff/hikers")
      .query({ search });

    expect(response.status).toBe(200);
    expect(response.body.hikers).toEqual([
      {
        id: existingHikerId,
        fullName: existingHiker.fullName,
        email: existingHiker.email,
        phone: existingHiker.phone,
        notes: null,
        emergencyContact: null,
        isTemporary: false,
        mustChangePassword: false,
      },
    ]);
  });

  it("is available to wardens and never returns staff accounts", async () => {
    const response = await wardenAgent
      .get("/api/staff/hikers")
      .query({ search: wardenEmail });

    expect(response.status).toBe(200);
    expect(response.body.hikers).toEqual([]);
  });

  it.each([
    ["missing", ""],
    ["too short", "?search=%20a%20"],
    ["repeated", "?search=ab&search=cd"],
  ])("rejects a %s search term", async (_label, query) => {
    const response = await employeeAgent.get(`/api/staff/hikers${query}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
  });
});

describe("POST /api/staff/hikers", () => {
  it("registers a full hiker and emails the initial password", async () => {
    const input = newHikerInput();

    const response = await employeeAgent.post("/api/staff/hikers").send(input);

    expect(response.status).toBe(201);
    expect(response.body.hiker).toMatchObject({
      fullName: input.fullName,
      email: input.email,
      phone: "+393337654321",
      isTemporary: false,
      mustChangePassword: true,
    });
    expect(response.body.hiker).not.toHaveProperty("passwordHash");
    expect(response.body.passwordSent).toBe(true);
    expect(response.body).not.toHaveProperty("initialPassword");
    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: input.email,
        subject: "Your Mountain Hut account is ready",
        text: expect.stringContaining("Temporary password:"),
      }),
    );
  });

  // [REQUIREMENT] MH-07: Staff can register a temporary hiker without creating sign-in credentials.
  it("registers a temporary hiker without email or password", async () => {
    const response = await wardenAgent
      .post("/api/staff/hikers")
      .send(temporaryHikerInput({ phone: null }));

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      hiker: expect.objectContaining({
        fullName: `Staff API Walk-in ${uniqueSuffix}`,
        email: null,
        phone: null,
        isTemporary: true,
        mustChangePassword: false,
      }),
      passwordSent: false,
    });
  });

  it("rejects an email already used by any account", async () => {
    const response = await employeeAgent
      .post("/api/staff/hikers")
      .send(newHikerInput({ email: employeeEmail.toUpperCase() }));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
  });

  it.each([
    ["an existing hiker", { type: "existing", hikerId: 1 }],
    ["an unknown hiker type", { type: "guest", fullName: "Guest" }],
    ["an invalid email", newHikerInput({ email: "not-an-email" })],
    ["a missing name", temporaryHikerInput({ fullName: "  " })],
  ])("rejects %s", async (_label, input) => {
    const response = await employeeAgent.post("/api/staff/hikers").send(input);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
  });

  it("rejects a request without a body", async () => {
    const response = await employeeAgent.post("/api/staff/hikers");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["blank", "   "],
  ])("rejects a new hiker account with a %s phone", async (_label, phone) => {
    const response = await employeeAgent
      .post("/api/staff/hikers")
      .send(newHikerInput({ phone }));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
  });

  it.each([
    ["a null", null],
    ["a blank", "   "],
  ])("treats %s temporary hiker email as missing", async (_label, email) => {
    const response = await employeeAgent
      .post("/api/staff/hikers")
      .send(temporaryHikerInput({ email }));

    expect(response.status).toBe(201);
    expect(response.body.hiker).toMatchObject({
      email: null,
      isTemporary: true,
    });
  });

  it("keeps the account when the initial password email fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => { });

    emailMocks.send.mockRejectedValue(new Error("Email provider down"));

    try {
      const response = await employeeAgent
        .post("/api/staff/hikers")
        .send(newHikerInput());

      expect(response.status).toBe(201);
      expect(response.body.passwordSent).toBe(false);
      expect(
        await getAsync("SELECT id FROM users WHERE id = ?", [
          response.body.hiker.id,
        ]),
      ).toEqual({ id: response.body.hiker.id });
      expect(consoleError).toHaveBeenCalledWith(
        "Hiker account saved, but initial password email could not be sent:",
        expect.any(Error),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("turns a temporary hiker with the same email into a full account", async () => {
    const email = `staff-api-upgrade-${uniqueSuffix}@example.com`;

    const temporary = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { confirmationEmail: email }));

    expect(temporary.status).toBe(201);
    emailMocks.send.mockClear();

    const response = await employeeAgent
      .post("/api/staff/hikers")
      .send(newHikerInput({ email: email.toUpperCase() }));

    expect(response.status).toBe(201);
    expect(response.body.hiker).toMatchObject({
      id: temporary.body.hiker.id,
      fullName: newHikerInput().fullName,
      email,
      phone: "+393337654321",
      isTemporary: false,
      mustChangePassword: true,
    });
    expect(response.body.passwordSent).toBe(true);
    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: email }),
    );

    // The booking made as a walk-in now belongs to the full account.
    const booking = await getAsync(
      "SELECT hiker_id AS hikerId FROM bookings WHERE id = ?",
      [temporary.body.booking.id],
    );
    expect(booking).toEqual({ hikerId: temporary.body.hiker.id });
  });

  it("asks staff to select a temporary hiker entered again with the same email", async () => {
    const email = `staff-api-again-${uniqueSuffix}@example.com`;

    await employeeAgent
      .post("/api/staff/hikers")
      .send(temporaryHikerInput({ email }));

    const response = await employeeAgent
      .post("/api/staff/hikers")
      .send(temporaryHikerInput({ email }));

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: "EMAIL_ALREADY_REGISTERED",
      message:
        "A temporary hiker with this email already exists. Select them under Existing.",
    });
  });
});

describe("POST /api/staff/bookings", () => {
  it("books an existing hiker and sends the confirmation email", async () => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(
        staffBooking(
          { type: "existing", hikerId: existingHikerId },
          { specialRequests: "  Gluten free  " },
        ),
      );

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      booking: {
        hikerId: existingHikerId,
        bookingDate,
        slotId,
        partySize: 2,
        specialRequests: "Gluten free",
        status: "confirmed",
        allocations: [{ tableId, seatsReserved: 2 }],
      },
      hiker: { id: existingHikerId, email: existingHiker.email },
      emailSent: true,
    });
    expect(response.body).not.toHaveProperty("initialPassword");
    expect(response.body.passwordSent).toBe(false);

    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: existingHiker.email,
        text: expect.stringContaining(existingHiker.fullName),
      }),
    );
  });

  it("creates a new hiker together with the booking", async () => {
    const input = newHikerInput();

    const response = await wardenAgent
      .post("/api/staff/bookings")
      .send(staffBooking(input));

    expect(response.status).toBe(201);
    expect(response.body.hiker).toMatchObject({
      email: input.email,
      isTemporary: false,
      mustChangePassword: true,
    });
    expect(response.body.booking.hikerId).toBe(response.body.hiker.id);
    expect(response.body).not.toHaveProperty("initialPassword");
    expect(response.body.passwordSent).toBe(true);
    expect(response.body.emailSent).toBe(true);

    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: input.email }),
    );

    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: input.email,
        subject: "Your Mountain Hut account is ready",
        text: expect.stringContaining("Temporary password:"),
      }),
    );
  });

  it("books a temporary hiker without sending an email", async () => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput()));

    expect(response.status).toBe(201);
    expect(response.body.hiker).toMatchObject({
      email: null,
      phone: "+41791234567",
      isTemporary: true,
    });
    expect(response.body.booking.hikerId).toBe(response.body.hiker.id);
    expect(response.body.emailSent).toBe(false);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("treats a null confirmation email as missing", async () => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { confirmationEmail: null }));

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      hiker: { email: null, isTemporary: true },
      emailRecipient: null,
      emailSent: false,
    });
  });

  it("stores a temporary hiker email and sends both booking requests", async () => {
    const email = `staff-api-temporary-${uniqueSuffix}@example.com`;

    const response = await employeeAgent.post("/api/staff/bookings").send(
      staffBooking(temporaryHikerInput({ phone: null }), {
        confirmationEmail: `  ${email}  `,
        dietaryRequirements: "  Peanut allergy  ",
        specialRequests: "  We may arrive late  ",
      }),
    );

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      hiker: { email, phone: null, isTemporary: true },
      booking: {
        dietaryRequirements: "Peanut allergy",
        specialRequests: "We may arrive late",
      },
      emailRecipient: email,
      emailSent: true,
    });
    expect(response.body).not.toHaveProperty("initialPassword");

    const row = await getAsync(
      "SELECT email, password_hash FROM users WHERE id = ?",
      [response.body.hiker.id],
    );
    expect(row).toEqual({ email, password_hash: null });

    const search = await employeeAgent
      .get("/api/staff/hikers")
      .query({ search: email });

    expect(search.status).toBe(200);
    expect(search.body.hikers).toEqual([
      expect.objectContaining({ id: response.body.hiker.id, email }),
    ]);

    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    const [message] = emailMocks.send.mock.calls[0];
    expect(message.to).toBe(email);

    for (const body of [message.text, message.html]) {
      expect(body).toContain("Peanut allergy");
      expect(body).toContain("We may arrive late");
    }
  });

  // [REQUIREMENT] MH-05: Multiple requirements are recorded separately, and only entries involving an allergy are flagged.
  it("stores separate dietary entries and flags only the allergy in the email", async () => {
    const dietaryRequirements = JSON.stringify([
      { description: "Peanut allergy", hasAllergies: true },
      { description: "Vegetarian meal", hasAllergies: false },
    ]);

    const response = await employeeAgent.post("/api/staff/bookings").send(
      staffBooking(temporaryHikerInput(), {
        partySize: 2,
        confirmationEmail: `staff-api-dietary-${uniqueSuffix}@example.com`,
        dietaryRequirements,
      }),
    );

    expect(response.status).toBe(201);
    expect(response.body.booking.dietaryRequirements).toBe(dietaryRequirements);
    expect(response.body.emailSent).toBe(true);
    expect(emailMocks.send).toHaveBeenCalledTimes(1);

    const [message] = emailMocks.send.mock.calls[0];
    expect(message.text).toContain("[FOOD ALLERGY] Peanut allergy");
    expect(message.text).toContain("Vegetarian meal");
    expect(message.text).not.toContain("[FOOD ALLERGY] Vegetarian meal");
    expect(message.html).toMatch(
      /<strong>\[FOOD ALLERGY\]<\/strong>\s+Peanut allergy/,
    );
    expect(message.html).toContain("Vegetarian meal");
    expect(message.html.match(/\[FOOD ALLERGY\]/g)).toHaveLength(1);
  });

  it.each([
    ["malformed JSON", "[", "Dietary requirements must contain a valid list."],
    [
      "a missing description",
      JSON.stringify([{ hasAllergies: true }]),
      "Each dietary requirement needs a description and an allergy flag.",
    ],
    [
      "a blank description",
      JSON.stringify([{ description: " ", hasAllergies: true }]),
      "Each dietary requirement needs a description and an allergy flag.",
    ],
    [
      "a missing allergy flag",
      JSON.stringify([{ description: "Vegetarian meal" }]),
      "Each dietary requirement needs a description and an allergy flag.",
    ],
    [
      "more entries than guests",
      JSON.stringify([
        { description: "Peanut allergy", hasAllergies: true },
        { description: "Vegetarian meal", hasAllergies: false },
      ]),
      "You can add at most one dietary requirement per guest.",
    ],
  ])(
    "rejects dietary requirements with %s",
    async (_label, dietaryRequirements, message) => {
      const response = await employeeAgent.post("/api/staff/bookings").send(
        staffBooking(temporaryHikerInput(), {
          partySize: 1,
          dietaryRequirements,
        }),
      );

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: "INVALID_BOOKING",
        message,
      });
      expect(emailMocks.send).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a non-string address", 42],
    ["an address with invalid syntax", "not-an-email"],
    ["an address exceeding 254 characters", `${"a".repeat(255)}@example.com`],
  ])("rejects %s for a temporary hiker", async (_label, confirmationEmail) => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { confirmationEmail }));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("rejects a confirmation email override for an existing hiker", async () => {
    const response = await employeeAgent.post("/api/staff/bookings").send(
      staffBooking(
        { type: "existing", hikerId: existingHikerId },
        {
          confirmationEmail: "other@example.com",
        },
      ),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it.each([42, "a".repeat(1001)])(
    "rejects invalid dietary requirements",
    async (dietaryRequirements) => {
      const response = await employeeAgent.post("/api/staff/bookings").send(
        staffBooking(
          { type: "existing", hikerId: existingHikerId },
          {
            dietaryRequirements,
          },
        ),
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_BOOKING");
      expect(emailMocks.send).not.toHaveBeenCalled();
    },
  );

  it("keeps the booking when the confirmation email fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => { });

    emailMocks.send.mockRejectedValue(new Error("Email provider down"));

    try {
      const response = await employeeAgent
        .post("/api/staff/bookings")
        .send(staffBooking({ type: "existing", hikerId: existingHikerId }));

      expect(response.status).toBe(201);
      expect(response.body.emailSent).toBe(false);
      expect(consoleError).toHaveBeenCalledWith(
        "Booking saved, but confirmation email could not be sent:",
        expect.any(Error),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it.each([
    ["an unknown hiker", "unknown"],
    ["a staff account", "employee"],
  ])("reports %s as not found", async (_label, kind) => {
    const hikerId = kind === "employee" ? employeeId : 2147483647;

    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking({ type: "existing", hikerId }));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("HIKER_NOT_FOUND");
  });

  it.each([
    ["a missing hiker", undefined],
    ["a hiker ID sent as text", { type: "existing", hikerId: String(1) }],
  ])("rejects %s", async (_label, hiker) => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(hiker));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_HIKER");
  });

  it.each([
    ["an invalid party size", { partySize: 0 }, "INVALID_PARTY_SIZE"],
    ["a malformed date", { bookingDate: "15/09/2099" }, "INVALID_BOOKING"],
    ["a past date", { bookingDate: "2000-01-01" }, "INVALID_BOOKING"],
  ])("rejects %s", async (_label, overrides, code) => {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(
        staffBooking({ type: "existing", hikerId: existingHikerId }, overrides),
      );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe(code);
  });

  it("rejects a request without a body", async () => {
    const response = await employeeAgent.post("/api/staff/bookings");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_BOOKING");
  });

  it("does not create the new hiker when the booking is rejected", async () => {
    const input = newHikerInput();

    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(input, { partySize: 5 }));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("NO_AVAILABILITY");

    const created = await getAsync("SELECT id FROM users WHERE email = ?", [
      input.email,
    ]);

    expect(created).toBeUndefined();
  });

  it("rejects a second booking of the same hiker for the slot", async () => {
    const booking = staffBooking({
      type: "existing",
      hikerId: existingHikerId,
    });

    expect(
      (await employeeAgent.post("/api/staff/bookings").send(booking)).status,
    ).toBe(201);

    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(booking);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("DUPLICATE_BOOKING");
  });
});

describe("time limit for staff bookings", () => {
  // Fresh sessions are created under the fake clock, so that the
  // shared sessions (created with the real clock) are never touched.
  it("accepts staff bookings within two hours of the meal, unlike hikers", async () => {
    setNow("2031-03-12T10:00:00.000Z");

    const hiker = await loginAgent(hikerEmail, hikerPassword);
    const employee = await loginAgent(employeeEmail, employeePassword, "staff");

    const hikerResponse = await hiker.post("/api/bookings").send({
      bookingDate: timedDate,
      slotId: timedSlotId,
      partySize: 2,
    });

    expect(hikerResponse.status).toBe(409);
    expect(hikerResponse.body.error.code).toBe("BOOKING_TOO_LATE");

    const staffResponse = await employee
      .post("/api/staff/bookings")
      .send(
        staffBooking(
          { type: "existing", hikerId: existingHikerId },
          { bookingDate: timedDate, slotId: timedSlotId },
        ),
      );

    expect(staffResponse.status).toBe(201);
    expect(staffResponse.body.booking.slotId).toBe(timedSlotId);
  });

  it("rejects staff bookings once the meal has started", async () => {
    setNow("2031-03-12T11:30:00.000Z");

    const employee = await loginAgent(employeeEmail, employeePassword, "staff");

    const response = await employee.post("/api/staff/bookings").send(
      staffBooking(temporaryHikerInput(), {
        bookingDate: timedDate,
        slotId: timedSlotId,
      }),
    );

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("BOOKING_TOO_LATE");
  });
});

describe("POST /api/staff/hikers/:id/initial-password-email", () => {
  const path = (id) => `/api/staff/hikers/${id}/initial-password-email`;

  async function createAccount() {
    const input = newHikerInput();
    const result = await employeeAgent.post("/api/staff/hikers").send(input);
    expect(result.status).toBe(201);
    return { id: result.body.hiker.id, email: input.email };
  }

  function emailedPassword() {
    const message = emailMocks.send.mock.lastCall[0];
    const match = message.text.match(/^Temporary password: (.+)$/m);
    expect(match).toBeTruthy();
    return match[1];
  }

  const login = (email, password) =>
    request(app).post("/api/sessions").send({ email, password });

  it.each(["abc", "0"])("rejects invalid ID %s", async (id) => {
    const result = await employeeAgent.post(path(id));

    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("INVALID_HIKER_ID");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("rejects an employee account before sending", async () => {
    const result = await employeeAgent.post(path(employeeId));

    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe("FIRST_LOGIN_EMAIL_UNAVAILABLE");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("activates the newly emailed password and invalidates the old one", async () => {
    const { id, email } = await createAccount();
    const original = emailedPassword();

    const result = await employeeAgent.post(path(id));

    expect(result.status).toBe(204);
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
    expect(emailMocks.send.mock.lastCall[0].to).toBe(email);
    expect((await login(email, original)).status).toBe(401);
    expect((await login(email, emailedPassword())).status).toBe(201);
  });

  it("keeps the original password if delivery fails", async () => {
    const { id, email } = await createAccount();
    const original = emailedPassword();
    emailMocks.send.mockRejectedValueOnce(
      new Error("Email provider unavailable"),
    );

    const result = await employeeAgent.post(path(id));

    expect(result.status).toBe(502);
    expect(result.body.error.code).toBe("FIRST_LOGIN_EMAIL_FAILED");
    expect((await login(email, original)).status).toBe(201);
  });

  it("preserves a password changed while the email is being sent", async () => {
    const { id, email } = await createAccount();
    const chosen = "A new password chosen by the hiker";
    const hash = await hashPassword(chosen);

    emailMocks.send.mockImplementationOnce(async () => {
      await runAsync(
        "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?",
        [hash, id],
      );
      return { id: "test-email-id" };
    });

    const result = await employeeAgent.post(path(id));

    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe("FIRST_LOGIN_ACCOUNT_CHANGED");
    expect((await login(email, emailedPassword())).status).toBe(401);
    expect((await login(email, chosen)).status).toBe(201);
  });
});

/* STAFF RESERVATION LISTING */

describe("GET /api/staff/bookings and /api/staff/bookings/:id", () => {
  it.each(["/api/staff/bookings", "/api/staff/bookings/1"])(
    "requires authentication for %s",
    async (url) => {
      const response = await request(app).get(url);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    },
  );

  it.each(["/api/staff/bookings", "/api/staff/bookings/1"])(
    "rejects hiker access to %s",
    async (url) => {
      const response = await hikerAgent.get(url);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    },
  );

  it("returns an empty list for date and slot filters with no bookings", async () => {
    const response = await employeeAgent.get(
      `/api/staff/bookings?bookingDate=${bookingDate}&slotId=${slotId}`,
    );
    expect(response.status).toBe(200);
    expect(response.body.bookings).toEqual([]);
  });

  it("filters by date and slot and includes cancelled reservations", async () => {
    const created = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking({ type: "existing", hikerId: existingHikerId }));
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id;

    const otherSlot = await employeeAgent.get(
      `/api/staff/bookings?slotId=${timedSlotId}`,
    );
    expect(otherSlot.status).toBe(200);
    expect(otherSlot.body.bookings.some((b) => b.id === bookingId)).toBe(false);

    const otherDate = await employeeAgent.get(
      "/api/staff/bookings?bookingDate=2099-09-16",
    );
    expect(otherDate.status).toBe(200);
    expect(otherDate.body.bookings.some((b) => b.id === bookingId)).toBe(false);

    const matched = await employeeAgent.get(
      `/api/staff/bookings?bookingDate=${bookingDate}&slotId=${slotId}`,
    );
    expect(matched.status).toBe(200);
    expect(matched.body.bookings).toContainEqual(
      expect.objectContaining({
        id: bookingId,
        bookingDate,
        slotId,
        partySize: 2,
        status: "confirmed",
        hikerId: existingHikerId,
        hikerName: existingHiker.fullName,
        isTemporaryHiker: false,
      }),
    );

    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [
      bookingId,
    ]);
    const afterCancellation = await employeeAgent.get(
      `/api/staff/bookings?bookingDate=${bookingDate}&slotId=${slotId}`,
    );
    expect(afterCancellation.body.bookings).toContainEqual(
      expect.objectContaining({ id: bookingId, status: "cancelled" }),
    );
  });

  it("lets wardens read a temporary hiker and the editor's table allocations", async () => {
    const created = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { partySize: 3 }));
    expect(created.status).toBe(201);

    const response = await wardenAgent.get(
      `/api/staff/bookings/${created.body.booking.id}`,
    );
    expect(response.status).toBe(200);
    expect(response.body.booking).toMatchObject({
      id: created.body.booking.id,
      bookingDate,
      slotId,
      partySize: 3,
      status: "confirmed",
      isTemporaryHiker: true,
      allocations: [
        {
          tableId,
          tableName: `Staff API table ${uniqueSuffix}`,
          seatCount: 4,
          isActive: true,
          seatsReserved: 3,
        },
      ],
    });
    expect(response.body.booking).not.toHaveProperty("passwordHash");
  });

  it("returns 404 for a missing reservation", async () => {
    const response = await employeeAgent.get("/api/staff/bookings/2147483647");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("BOOKING_NOT_FOUND");
  });

  it.each([
    "/api/staff/bookings/0",
    "/api/staff/bookings/abc",
    "/api/staff/bookings/9007199254740993",
  ])("rejects malformed detail IDs: %s", async (url) => {
    const response = await employeeAgent.get(url);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_BOOKING_ID");
  });

  it.each([
    "/api/staff/bookings?bookingDate=2099-02-30",
    "/api/staff/bookings?bookingDate=not-a-date",
    "/api/staff/bookings?slotId=0",
    "/api/staff/bookings?slotId=abc",
    "/api/staff/bookings?slotId=9007199254740993",
  ])("rejects invalid filters: %s", async (url) => {
    const response = await employeeAgent.get(url);
    expect(response.status).toBe(400);
  });
});

describe("staff reservation access after the session changes", () => {
  // The reservations page sends these requests with the browser's cookie.
  async function reservationRequests(agent, bookingId) {
    return [
      await agent.get(`/api/staff/bookings?bookingDate=${bookingDate}`),
      await agent.get(`/api/staff/bookings/${bookingId}`),
      await agent.put(`/api/staff/bookings/${bookingId}`).send({
        partySize: 3,
        dietaryRequirements: "",
        allocations: [{ tableId, seatsReserved: 3 }],
      }),
    ];
  }

  async function createReservation() {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking({ type: "existing", hikerId: existingHikerId }));
    expect(response.status).toBe(201);
    return response.body.booking.id;
  }

  it("refuses a staff cookie once staff have signed out", async () => {
    const bookingId = await createReservation();
    const agent = await loginAgent(employeeEmail, employeePassword, "staff");
    expect((await agent.get("/api/staff/bookings")).status).toBe(200);

    expect((await agent.delete("/api/sessions/current")).status).toBe(204);

    for (const response of await reservationRequests(agent, bookingId)) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    }
    expect(
      await getAsync(
        "SELECT party_size AS partySize FROM bookings WHERE id = ?",
        [bookingId],
      ),
    ).toEqual({ partySize: 2 });
  });

  it("refuses the same browser once a hiker signs in", async () => {
    const bookingId = await createReservation();
    const agent = await loginAgent(wardenEmail, wardenPassword, "staff");

    const hikerLogin = await agent
      .post("/api/sessions")
      .send({ email: hikerEmail, password: hikerPassword });
    expect(hikerLogin.status).toBe(201);

    for (const response of await reservationRequests(agent, bookingId)) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    }
    expect(
      await getAsync(
        "SELECT party_size AS partySize FROM bookings WHERE id = ?",
        [bookingId],
      ),
    ).toEqual({ partySize: 2 });
  });
});


describe("DELETE /api/staff/bookings/:id", () => {
  async function createReservation(hiker = { type: "existing", hikerId: existingHikerId }) {
    const response = await employeeAgent.post("/api/staff/bookings")
      .send(staffBooking(hiker));
    expect(response.status).toBe(201);
    emailMocks.send.mockClear();
    return response.body.booking;
  }

  async function availableSeats() {
    const response = await request(app).get("/api/bookings/availability")
      .query({ bookingDate, slotId });
    expect(response.status).toBe(200);
    return response.body.availability.totalAvailableSeats;
  }

  async function expectCancelled(id) {
    expect(await getAsync("SELECT status FROM bookings WHERE id = ?", [id]))
      .toEqual({ status: "cancelled" });
    expect(await availableSeats()).toBe(4);
  }

  it("rejects unauthenticated users, hikers and employees without changing the booking", async () => {
    const booking = await createReservation();
    const path = `/api/staff/bookings/${booking.id}`;
    expect((await request(app).delete(path)).status).toBe(401);
    expect((await hikerAgent.delete(path)).status).toBe(403);
    expect((await employeeAgent.delete(path)).status).toBe(403);
    expect(await getAsync("SELECT status FROM bookings WHERE id = ?", [booking.id]))
      .toEqual({ status: "confirmed" });
    expect(await availableSeats()).toBe(2);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("cancels, releases seats, emails the owner once and rejects a repeat request", async () => {
    const booking = await createReservation();
    expect(await availableSeats()).toBe(2);
    const path = `/api/staff/bookings/${booking.id}`;
    const invalid = await wardenAgent.delete(path).send({ requestedBy: "unknown" });
    expect(invalid.status).toBe(400);
    expect(await availableSeats()).toBe(2);

    const response = await wardenAgent.delete(path).send({ requestedBy: "hiker" });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { id: booking.id, status: "cancelled" },
      emailSent: true, emailRecipient: existingHiker.email, emailOutcome: "accepted",
    });
    await expectCancelled(booking.id);
    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: existingHiker.email,
      subject: expect.stringContaining("Your cancellation request is confirmed"),
      html: expect.stringContaining("cid:booking-cancellation-mark"),
    }));
    expect((await wardenAgent.delete(path)).status).toBe(404);
    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    await expectCancelled(booking.id);
  });

  it("preserves cancellation for an owner without email", async () => {
    const booking = await createReservation(temporaryHikerInput());
    const response = await wardenAgent.delete(`/api/staff/bookings/${booking.id}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { status: "cancelled" }, emailSent: false,
      emailRecipient: null, emailOutcome: "skipped",
    });
    await expectCancelled(booking.id);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("preserves cancellation after provider failure and does not retry on repeat DELETE", async () => {
    const booking = await createReservation();
    emailMocks.send.mockRejectedValueOnce(new Error("Email provider unavailable"));
    const path = `/api/staff/bookings/${booking.id}`;
    const response = await wardenAgent.delete(path);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { status: "cancelled" }, emailSent: false,
      emailRecipient: existingHiker.email, emailOutcome: "failed",
    });
    await expectCancelled(booking.id);
    expect((await wardenAgent.delete(path)).status).toBe(404);
    expect(emailMocks.send).toHaveBeenCalledTimes(1);
  });

  it.each(["lookup failure", "missing reservation"])(
    "preserves cancellation after an owner %s",
    async (scenario) => {
      const booking = await createReservation();
      const lookup = vi.mocked(getStaffReservationById);

      if (scenario === "lookup failure") {
        lookup.mockRejectedValueOnce(new Error("Lookup unavailable"));
      } else {
        lookup.mockResolvedValueOnce(null);
      }

      const response = await wardenAgent.delete(`/api/staff/bookings/${booking.id}`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        booking: { status: "cancelled" },
        emailSent: false,
        emailRecipient: null,
        emailOutcome: "failed",
      });
      await expectCancelled(booking.id);
      expect(emailMocks.send).not.toHaveBeenCalled();
    },
  );

  it("rejects invalid and missing booking IDs without sending email", async () => {
    expect((await wardenAgent.delete("/api/staff/bookings/01")).status).toBe(400);
    expect((await wardenAgent.delete("/api/staff/bookings/2147483647")).status).toBe(404);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });
});

describe("POST /api/staff/bookings/:id/update-email", () => {
  function resendPath(id) {
    return `/api/staff/bookings/${id}/update-email`;
  }

  async function createTemporaryBooking(confirmationEmail) {
    const response = await employeeAgent
      .post("/api/staff/bookings")
      .send(staffBooking(temporaryHikerInput(), { confirmationEmail }));
    expect(response.status).toBe(201);
    emailMocks.send.mockClear();
    return response.body.booking.id;
  }

  it.each(["invalid", "9007199254740992"])(
    "rejects an invalid reservation ID (%s)",
    async (id) => {
      const response = await employeeAgent.post(resendPath(id));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_BOOKING");
      expect(emailMocks.send).not.toHaveBeenCalled();
    },
  );

  it("does not allow a hiker to resend a reservation update email", async () => {
    const id = await createTemporaryBooking(
      `staff-api-resend-${uniqueSuffix}@example.com`,
    );

    const response = await hikerAgent.post(resendPath(id));

    expect(response.status).toBe(403);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("rejects a reservation that does not exist", async () => {
    const response = await employeeAgent.post(resendPath(9007199254740991));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("BOOKING_NOT_FOUND");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("rejects a cancelled reservation", async () => {
    const id = await createTemporaryBooking();
    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [id]);

    const response = await employeeAgent.post(resendPath(id));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("BOOKING_NOT_FOUND");
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("skips a reservation without an email address", async () => {
    const id = await createTemporaryBooking();

    const response = await employeeAgent.post(resendPath(id));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      emailSent: false,
      emailRecipient: null,
      emailOutcome: "skipped",
    });
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it.each([
    ["accepted", true],
    ["failed", false],
  ])("returns %s without modifying the saved reservation", async (outcome, emailSent) => {
    const email = `staff-api-resend-${uniqueSuffix}@example.com`;
    const id = await createTemporaryBooking(email);
    const before = await getAsync("SELECT * FROM bookings WHERE id = ?", [id]);

    if (outcome === "failed") {
      emailMocks.send.mockRejectedValueOnce(new Error("Provider unavailable"));
    }

    const response = await employeeAgent.post(resendPath(id));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      emailSent,
      emailRecipient: email,
      emailOutcome: outcome,
    });
    expect(emailMocks.send).toHaveBeenCalledOnce();
    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: email,
        subject: expect.stringContaining("Booking updated"),
      }),
    );
    expect(await getAsync("SELECT * FROM bookings WHERE id = ?", [id])).toEqual(before);
  });
});
