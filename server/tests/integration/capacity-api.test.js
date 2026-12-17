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

const emailMocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

import app from "../../app.js";
import capacityRoutes from "../../routes/capacity-routes.js";
import * as CapacityDAO from "../../dao/capacity-dao.js";
import * as CapacityValidation from "../../services/capacity-validation.js";
import {
  createDiningTable,
  createMealSlot,
  WeeklyScheduleConflictError,
  setMealSlotTables,
} from "../../dao/capacity-dao.js";
import { saveMealSlotMenu } from "../../dao/menu-dao.js";
import { allAsync, getAsync, initializeDatabase, runAsync } from "../../db.js";
import { initializeAccounts } from "../../init/init-accounts.js";
import { hashPassword } from "../../services/password.js";

// Read the seeded hiker credentials and normalize the email.
const hikerEmail = (process.env.TEST_HIKER_EMAIL ?? "hiker@example.com")
  .trim()
  .toLowerCase();

const hikerPassword = process.env.TEST_HIKER_PASSWORD ?? "HikerTest123!";

// Read the seeded employee credentials and normalize the email.
const employeeEmail = (
  process.env.TEST_EMPLOYEE_EMAIL ?? "employee@example.com"
)
  .trim()
  .toLowerCase();

const employeePassword =
  process.env.TEST_EMPLOYEE_PASSWORD ?? "EmployeeTest123!";

// Simulate upstream middleware replacing a string route parameter with a number.
// This allows a test to verify that route ID validation rejects that value.
capacityRoutes.param("slotId", (req, _res, next, value) => {
  if (value === "__normalized_id__") req.params.slotId = 1;
  next();
});

// Restore methods replaced by spies after each test.
afterEach(() => {
  vi.restoreAllMocks();
});

// Use unique names and credentials for fixtures created by this suite.
const uniqueSuffix = `${Date.now()}-${Math.random()}`;
const wardenEmail = `warden-${uniqueSuffix}@example.com`;
const wardenPassword = "WardenTest123!";

// Keep shared fixture IDs and authenticated agents available across tests.
let activeSlotId;
let inactiveSlotId;
let tableId;
let hikerAgent;
let employeeAgent;
let wardenAgent;

// Track records created by individual tests for final cleanup.
const createdSlotIds = [];
const createdTableIds = [];

// Authenticate an account and preserve its session cookie for later requests.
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

// Create shared configuration and authenticate all roles used by the suite.
beforeAll(async () => {
  await initializeDatabase();
  await initializeAccounts();

  // Add a warden account alongside the seeded employee and hiker.
  const wardenPasswordHash = await hashPassword(wardenPassword);

  await runAsync(
    `INSERT INTO users (full_name, email, password_hash, role)
     VALUES (?, ?, ?, 'warden')`,
    ["Capacity API Test Warden", wardenEmail, wardenPasswordHash],
  );

  // Create an active slot for public listing and capacity configuration tests.
  const activeSlot = await createMealSlot({
    slotDate: "2099-12-30",
    name: `Active API test slot ${uniqueSuffix}`,
    startTime: "18:00",
    endTime: "20:00",
  });

  activeSlotId = activeSlot.id;

  // Create an inactive slot to compare public and staff listings.
  const inactiveSlot = await createMealSlot({
    slotDate: "2099-12-30",
    name: `Inactive API test slot ${uniqueSuffix}`,
    startTime: "20:00",
    endTime: "22:00",
    isActive: false,
  });

  inactiveSlotId = inactiveSlot.id;

  // Assign one active four-seat table to the active slot.
  const table = await createDiningTable({
    name: `API test table ${uniqueSuffix}`,
    seatCount: 4,
  });

  tableId = table.id;

  await setMealSlotTables(activeSlotId, [tableId]);

  // Keep separate sessions for hiker, employee, and warden requests.
  hikerAgent = await loginAgent(hikerEmail, hikerPassword);
  employeeAgent = await loginAgent(employeeEmail, employeePassword, "staff");
  wardenAgent = await loginAgent(wardenEmail, wardenPassword, "staff");
});

// Remove shared fixtures and records created by individual tests.
afterAll(async () => {
  const slotIds = [activeSlotId, inactiveSlotId, ...createdSlotIds].filter(
    Boolean,
  );

  const tableIds = [tableId, ...createdTableIds].filter(Boolean);

  // Delete assignments before their referenced slots and tables.
  for (const slotId of slotIds) {
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slotId]);
  }

  for (const id of tableIds) {
    await runAsync("DELETE FROM slot_tables WHERE table_id = ?", [id]);

    await runAsync("DELETE FROM dining_tables WHERE id = ?", [id]);
  }

  for (const slotId of slotIds) {
    await runAsync("DELETE FROM meal_slots WHERE id = ?", [slotId]);
  }

  // Preserve seeded accounts and remove only the additional warden.
  await runAsync("DELETE FROM users WHERE email = ?", [wardenEmail]);
}, 30000);

describe("POST /api/capacity/meal-slots/:slotId/close", () => {
  let slot;
  let table;
  let userIds;
  let bookings;
  let additionalSlotIds;
  const date = "2098-01-03";

  beforeEach(async () => {
    emailMocks.send.mockReset().mockResolvedValue({ id: "test-email" });
    userIds = [];
    bookings = [];
    additionalSlotIds = [];
    slot = await createMealSlot({
      slotDate: date, name: `Closure ${Math.random()}`,
      startTime: "12:00", endTime: "13:00",
    });
    table = await createDiningTable({ name: `Closure table ${Math.random()}`, seatCount: 8 });
    await setMealSlotTables(slot.id, [table.id]);
    for (const [index, email] of [
      `closure-a-${Math.random()}@example.com`,
      null,
      `closure-b-${Math.random()}@example.com`,
      `closure-old-${Math.random()}@example.com`,
    ].entries()) {
      const user = await runAsync(
        `INSERT INTO users (full_name, email, role, is_temporary)
         VALUES (?, ?, 'hiker', 1)`,
        [`Closure hiker ${index}`, email],
      );
      userIds.push(user.lastID);
      const booking = await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, 1, ?)`,
        [user.lastID, date, slot.id, index === 3 ? "cancelled" : "confirmed"],
      );
      bookings.push({ id: booking.lastID, email });
      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, 1)`,
        [booking.lastID, table.id],
      );
    }
  });

  afterEach(async () => {
    if (slot) {
      await runAsync(
        `DELETE FROM booking_table_allocations
         WHERE booking_id IN (SELECT id FROM bookings WHERE slot_id = ?)`,
        [slot.id],
      );
      await runAsync("DELETE FROM bookings WHERE slot_id = ?", [slot.id]);
      await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slot.id]);
      await runAsync("DELETE FROM meal_slots WHERE id = ?", [slot.id]);
    }
    for (const additionalSlotId of additionalSlotIds) {
      await runAsync(
        `DELETE FROM booking_table_allocations
         WHERE booking_id IN (SELECT id FROM bookings WHERE slot_id = ?)`,
        [additionalSlotId],
      );
      await runAsync("DELETE FROM bookings WHERE slot_id = ?", [
        additionalSlotId,
      ]);
      await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [
        additionalSlotId,
      ]);
      await runAsync("DELETE FROM meal_slots WHERE id = ?", [
        additionalSlotId,
      ]);
    }
    if (table) await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.id]);
    for (const id of userIds) await runAsync("DELETE FROM users WHERE id = ?", [id]);
    slot = undefined;
    table = undefined;
  });

  describe("GET /api/capacity/meal-slots/:slotId/closure-preview", () => {
    it("allows wardens, rejects employees and returns confirmed bookings for the slot date only", async () => {
      const path = `/api/capacity/meal-slots/${slot.id}/closure-preview`;
      expect((await request(app).get(path)).status).toBe(401);
      expect((await hikerAgent.get(path)).status).toBe(403);
      expect((await employeeAgent.get(path)).status).toBe(403);

      const createHiker = async (label) => {
        const result = await runAsync(
          `INSERT INTO users (full_name, email, password_hash, role, phone)
           VALUES (?, ?, 'preview-test-hash', 'hiker', ?)`,
          [
            `Preview ${label}`,
            `preview-${label}-${Math.random()}@example.com`,
            `+39000000000${userIds.length}`,
          ],
        );
        userIds.push(result.lastID);
        return result.lastID;
      };

      const dateMismatchHiker = await createHiker("other-date");
      const dateMismatch = await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, '2098-01-04', ?, 5, 'confirmed')`,
        [dateMismatchHiker, slot.id],
      );
      const otherSlot = await createMealSlot({
        slotDate: date,
        name: `Same date other slot ${Math.random()}`,
        startTime: "14:00",
        endTime: "15:00",
      });
      additionalSlotIds.push(otherSlot.id);
      const otherSlotHiker = await createHiker("other-slot");
      await runAsync(
        `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
         VALUES (?, ?, ?, 6, 'confirmed')`,
        [otherSlotHiker, date, otherSlot.id],
      );
      await runAsync("UPDATE users SET phone = ? WHERE id = ?", [
        "+39000111222",
        userIds[0],
      ]);

      const response = await wardenAgent.get(path);
      expect(response.status).toBe(200);
      expect(response.body.bookingDate).toBe(date);
      expect(response.body.slotId).toBe(slot.id);
      expect(response.body.bookings).toEqual([
        {
          reference: `#${bookings[0].id}`,
          hikerName: "Closure hiker 0",
          partySize: 1,
          email: bookings[0].email,
          phone: "+39000111222",
        },
        {
          reference: `#${bookings[1].id}`,
          hikerName: "Closure hiker 1",
          partySize: 1,
          email: null,
          phone: null,
        },
        {
          reference: `#${bookings[2].id}`,
          hikerName: "Closure hiker 2",
          partySize: 1,
          email: bookings[2].email,
          phone: null,
        },
      ]);
      expect(response.body.bookings).not.toContainEqual(
        expect.objectContaining({ reference: `#${dateMismatch.lastID}` }),
      );
    });

    it("returns an empty booking list for a slot with no confirmed reservations", async () => {
      const emptySlot = await createMealSlot({
        slotDate: date,
        name: `Empty closure preview ${Math.random()}`,
        startTime: "16:00",
        endTime: "17:00",
      });
      additionalSlotIds.push(emptySlot.id);

      const response = await wardenAgent.get(
        `/api/capacity/meal-slots/${emptySlot.id}/closure-preview`,
      );
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        slotId: emptySlot.id,
        bookingDate: date,
        bookings: [],
      });
    });

    it("does not change the slot, bookings or allocations, or send emails", async () => {
      const readState = async () => ({
        slot: await getAsync("SELECT * FROM meal_slots WHERE id = ?", [slot.id]),
        bookings: await allAsync(
          "SELECT * FROM bookings WHERE slot_id = ? ORDER BY id",
          [slot.id],
        ),
        allocations: await allAsync(
          `SELECT a.* FROM booking_table_allocations AS a
           JOIN bookings AS b ON b.id = a.booking_id
           WHERE b.slot_id = ? ORDER BY a.booking_id, a.table_id`,
          [slot.id],
        ),
      });
      const before = await readState();

      const response = await wardenAgent.get(
        `/api/capacity/meal-slots/${slot.id}/closure-preview`,
      );

      expect(response.status).toBe(200);
      expect(response.body.bookings).toHaveLength(3);
      expect(await readState()).toEqual(before);
      expect(emailMocks.send).not.toHaveBeenCalled();
    });

    it.each(["0", "1.5", "9007199254740992", "__normalized_id__"])(
      "rejects invalid slot ID %s",
      async (slotId) => {
        const response = await wardenAgent.get(
          `/api/capacity/meal-slots/${slotId}/closure-preview`,
        );

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("INVALID_INPUT");
      },
    );

    it("returns 404 for a missing slot", async () => {
      const response = await wardenAgent.get(
        `/api/capacity/meal-slots/${Number.MAX_SAFE_INTEGER}/closure-preview`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("NOT_FOUND");
    });
  });

  it("allows only wardens and leaves bookings unchanged when access is denied", async () => {
    const path = `/api/capacity/meal-slots/${slot.id}/close`;
    expect((await request(app).post(path)).status).toBe(401);
    expect((await hikerAgent.post(path)).status).toBe(403);
    expect((await employeeAgent.post(path)).status).toBe(403);
    expect(await getAsync("SELECT is_active AS active FROM meal_slots WHERE id = ?", [slot.id]))
      .toEqual({ active: 1 });
    expect(await getAsync("SELECT status FROM bookings WHERE id = ?", [bookings[0].id]))
      .toEqual({ status: "confirmed" });
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("returns per-booking outcomes after committing, and does not resend on repeat", async () => {
    let committedAtSend = true;
    emailMocks.send.mockImplementation(async () => {
      const state = await getAsync(
        `SELECT s.is_active AS active, COUNT(b.id) AS confirmed
         FROM meal_slots s LEFT JOIN bookings b
           ON b.slot_id = s.id AND b.status = 'confirmed'
         WHERE s.id = ? GROUP BY s.id`,
        [slot.id],
      );
      committedAtSend &&= state.active === 0 && state.confirmed === 0;
      return { id: "test-email" };
    });
    const path = `/api/capacity/meal-slots/${slot.id}/close`;
    const response = await wardenAgent.post(path);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      mealSlot: { id: slot.id, isActive: false },
      cancellationCount: 3,
      emailOutcomes: [
        { bookingId: bookings[0].id, emailRecipient: bookings[0].email, emailOutcome: "accepted" },
        { bookingId: bookings[1].id, emailRecipient: null, emailOutcome: "skipped" },
        { bookingId: bookings[2].id, emailRecipient: bookings[2].email, emailOutcome: "accepted" },
      ],
    });
    expect(committedAtSend).toBe(true);
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
    expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: bookings[0].email,
      subject: expect.stringContaining("Mountain Hut has cancelled your reservation"),
      text: expect.stringContaining(`Booking reference: #${bookings[0].id}`),
    }));
    expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: bookings[2].email,
      text: expect.stringContaining(`Booking reference: #${bookings[2].id}`),
    }));
    const repeat = await wardenAgent.post(path);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toMatchObject({ cancellationCount: 0, emailOutcomes: [] });
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
  });

  it("preserves closure on email failure and continues sending to other hikers", async () => {
    const error = new Error("Email provider unavailable");
    emailMocks.send.mockRejectedValueOnce(error);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const path = `/api/capacity/meal-slots/${slot.id}/close`;
    const response = await wardenAgent.post(path);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      mealSlot: { isActive: false }, cancellationCount: 3,
      emailOutcomes: [
        { bookingId: bookings[0].id, emailOutcome: "failed" },
        { bookingId: bookings[1].id, emailOutcome: "skipped" },
        { bookingId: bookings[2].id, emailOutcome: "accepted" },
      ],
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Booking saved, but confirmation email could not be sent:", error,
    );
    expect(await getAsync("SELECT status FROM bookings WHERE id = ?", [bookings[0].id]))
      .toEqual({ status: "cancelled" });
    expect((await wardenAgent.post(path)).body).toMatchObject({ cancellationCount: 0, emailOutcomes: [] });
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
  });

  it("sends no duplicate emails for concurrent closure requests", async () => {
    const path = `/api/capacity/meal-slots/${slot.id}/close`;
    const responses = await Promise.all([wardenAgent.post(path), wardenAgent.post(path)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses.map((response) => response.body.cancellationCount).sort()).toEqual([0, 3]);
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
  });

  it("does not send emails when the closure transaction fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runAsync(`CREATE TRIGGER test_close_api_failure
      BEFORE UPDATE OF status ON bookings
      WHEN NEW.status = 'cancelled'
      BEGIN SELECT RAISE(ABORT, 'closure failed'); END`);
    try {
      const response = await wardenAgent.post(`/api/capacity/meal-slots/${slot.id}/close`);
      expect(response.status).toBe(500);
      expect(await getAsync("SELECT is_active AS active FROM meal_slots WHERE id = ?", [slot.id]))
        .toEqual({ active: 1 });
      expect(await getAsync("SELECT status FROM bookings WHERE id = ?", [bookings[0].id]))
        .toEqual({ status: "confirmed" });
      expect(emailMocks.send).not.toHaveBeenCalled();
    } finally {
      await runAsync("DROP TRIGGER test_close_api_failure");
    }
  });

  it("rejects invalid IDs and missing slots without sending email", async () => {
    expect((await wardenAgent.post("/api/capacity/meal-slots/abc/close")).status).toBe(400);
    expect((await wardenAgent.post("/api/capacity/meal-slots/999999999/close")).status).toBe(404);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });
});

describe("meal-slot and capacity API", () => {
  it("rejects an empty source week and preserves the destination and copy history", async () => {
    const destinationSlot = await createMealSlot({
      slotDate: "2097-02-04",
      name: `Existing lunch ${uniqueSuffix}`,
      startTime: "12:00",
      endTime: "13:00",
    });

    createdSlotIds.push(destinationSlot.id);
    await setMealSlotTables(destinationSlot.id, [tableId]);

    const historyBefore = await CapacityDAO.getScheduleCopyHistory();

    const response = await employeeAgent
      .post("/api/capacity/meal-slots/copy-week")
      .send({
        sourceWeekStart: "2097-01-05",
        destinationWeekStart: "2097-02-02",
      });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({
      code: "CAPACITY_CONFLICT",
      message: "The source week has no time slots to copy.",
    });

    const configuration = await employeeAgent.get("/api/capacity");
    expect(configuration.status).toBe(200);
    expect(configuration.body.mealSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: destinationSlot.id,
          slotDate: destinationSlot.slotDate,
          name: destinationSlot.name,
          startTime: "12:00",
          endTime: "13:00",
        }),
      ]),
    );

    const capacity = await CapacityDAO.getMealSlotCapacity(destinationSlot.id);
    expect(capacity.tables.map((table) => table.id)).toContain(tableId);
    expect(await CapacityDAO.getScheduleCopyHistory()).toEqual(historyBefore);
  });

  it("copies available weeks and records excluded and booked weeks", async () => {
    const source = "2097-10-01";
    const destinations = ["2097-11-01", "2097-11-08", "2097-11-15"];
    const [available, excluded, booked] = destinations;

    const makeLunch = async (slotDate) => {
      const slot = await createMealSlot({
        slotDate,
        name: `Lunch ${uniqueSuffix}`,
        startTime: "12:00",
        endTime: "13:00",
      });

      createdSlotIds.push(slot.id);
      return slot;
    };

    await makeLunch(source);
    const excludedSlot = await makeLunch(excluded);
    const bookedSlot = await makeLunch(booked);

    const booking = await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size)
       SELECT id, ?, ?, 2 FROM users WHERE email = ?`,
      [booked, bookedSlot.id, hikerEmail],
    );

    try {
      const response = await employeeAgent
        .post("/api/capacity/meal-slots/copy-weeks")
        .send({
          mode: "series",
          sourceWeekStart: source,
          destinations,
          excludedWeeks: [excluded],
          previewBookedWeeks: [booked],
        });

      expect(response.status).toBe(201);

      const { mealSlots, weeks } = response.body;
      expect(mealSlots).toHaveLength(1);
      createdSlotIds.push(mealSlots[0].id);
      expect(mealSlots[0].slotDate).toBe(available);

      expect(weeks).toMatchObject([
        { start: available, status: "copied" },
        { start: excluded, status: "excluded" },
        {
          start: booked,
          status: "booked",
          bookings: [{ bookingId: booking.lastID }],
        },
      ]);

      expect(
        await CapacityDAO.getMealSlotCapacity(excludedSlot.id),
      ).toBeTruthy();
      expect(await CapacityDAO.getMealSlotCapacity(bookedSlot.id)).toBeTruthy();

      const history = await employeeAgent.get("/api/capacity/schedule-copies");
      expect(history.status).toBe(200);
      expect(history.body.copies[0]).toMatchObject({
        sourceWeekStart: source,
        weeks,
      });
    } finally {
      await runAsync("DELETE FROM bookings WHERE id = ?", [booking.lastID]);
    }
  });

  it("rolls back the series when a previewed booking is cancelled", async () => {
    const source = "2096-03-01";
    const first = "2096-04-01";
    const second = "2096-04-08";

    const makeSlot = async (slotDate, name) => {
      const slot = await createMealSlot({
        slotDate,
        name,
        startTime: "12:00",
        endTime: "13:00",
      });

      createdSlotIds.push(slot.id);
      return slot;
    };

    await makeSlot(source, "Source lunch");
    const original = await makeSlot(first, "Original lunch");
    await setMealSlotTables(original.id, [tableId]);

    const protectedSlot = await makeSlot(second, "Booked lunch");
    const booking = await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size)
       SELECT id, ?, ?, 2 FROM users WHERE email = ?`,
      [second, protectedSlot.id, hikerEmail],
    );

    try {
      const preview = await employeeAgent
        .get("/api/capacity/schedule-copies/preview")
        .query({ from: first, to: "2096-04-14" });

      expect(preview.status).toBe(200);
      expect(preview.body.bookings).toMatchObject([
        { bookingId: booking.lastID, slotDate: second },
      ]);

      await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [
        booking.lastID,
      ]);

      const slotsBefore = await CapacityDAO.getMealSlots();
      const historyBefore = await CapacityDAO.getScheduleCopyHistory();

      const response = await employeeAgent
        .post("/api/capacity/meal-slots/copy-weeks")
        .send({
          mode: "series",
          sourceWeekStart: source,
          destinations: [first, second],
          excludedWeeks: [],
          previewBookedWeeks: [second],
        });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("SCHEDULE_PREVIEW_CHANGED");
      expect(await CapacityDAO.getMealSlots()).toEqual(slotsBefore);

      const capacity = await CapacityDAO.getMealSlotCapacity(original.id);
      expect(capacity.tables.map((table) => table.id)).toEqual([tableId]);
      expect(await CapacityDAO.getScheduleCopyHistory()).toEqual(historyBefore);
    } finally {
      await runAsync("DELETE FROM bookings WHERE id = ?", [booking.lastID]);
    }
  });

  it("copies a non-empty weekly schedule through the staff API", async () => {
    const sourceSlot = await createMealSlot({
      slotDate: "2097-07-09",
      name: `Weekly API copy ${uniqueSuffix}`,
      startTime: "10:00",
      endTime: "12:00",
    });

    createdSlotIds.push(sourceSlot.id);

    await setMealSlotTables(sourceSlot.id, [tableId]);

    const response = await employeeAgent
      .post("/api/capacity/meal-slots/copy-week")
      .send({
        sourceWeekStart: "2097-07-08",
        destinationWeekStart: "2097-08-05",
      });

    expect(response.status).toBe(201);
    expect(response.body.mealSlots).toHaveLength(1);

    const copiedSlot = response.body.mealSlots[0];

    createdSlotIds.push(copiedSlot.id);

    expect(copiedSlot).toMatchObject({
      name: sourceSlot.name,
      slotDate: "2097-08-06",
      startTime: "10:00",
      endTime: "12:00",
      tableIds: [tableId],
    });

    expect(copiedSlot.id).not.toBe(sourceSlot.id);

    const configuration = await employeeAgent.get("/api/capacity");

    expect(configuration.status).toBe(200);
    expect(configuration.body.mealSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: copiedSlot.id,
          slotDate: "2097-08-06",
        }),
      ]),
    );
  });

  it("rejects an invalid destination week through the staff API", async () => {
    const response = await employeeAgent
      .post("/api/capacity/meal-slots/copy-week")
      .send({
        sourceWeekStart: "2097-01-05",
        destinationWeekStart: "2097-02-30",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe(
      "A valid destination week start date in YYYY-MM-DD format is required.",
    );
  });

  it("reports a destination schedule conflict", async () => {
    vi.spyOn(CapacityDAO, "copyWeeklySchedule").mockRejectedValueOnce(
      new WeeklyScheduleConflictError(),
    );

    const response = await employeeAgent
      .post("/api/capacity/meal-slots/copy-week")
      .send({
        sourceWeekStart: "2097-03-03",
        destinationWeekStart: "2097-04-07",
      });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: "WEEKLY_SCHEDULE_CONFLICT",
      message: "The destination week contains bookings and cannot be replaced.",
    });
  });

  it("reports an active waiting-list conflict instead of replacing its slot", async () => {
    const source = await createMealSlot({
      slotDate: "2097-03-03",
      name: `Waiting source ${uniqueSuffix}`,
      startTime: "12:00",
      endTime: "13:00",
    });
    const destination = await createMealSlot({
      slotDate: "2097-04-07",
      name: `Waiting destination ${uniqueSuffix}`,
      startTime: "12:00",
      endTime: "13:00",
    });
    createdSlotIds.push(source.id, destination.id);
    const hiker = await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, 'hash', 'hiker')`,
      ["Waiting hiker", `waiting-${uniqueSuffix}@example.com`],
    );

    try {
      await runAsync(
        `INSERT INTO waiting_list_requests
         (hiker_id, booking_date, slot_id, party_size, request_order)
         VALUES (?, ?, ?, 2, 1)`,
        [hiker.lastID, destination.slotDate, destination.id],
      );

      const response = await employeeAgent
        .post("/api/capacity/meal-slots/copy-week")
        .send({
          sourceWeekStart: "2097-03-03",
          destinationWeekStart: "2097-04-07",
        });

      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({
        code: "CAPACITY_CONFLICT",
        message:
          "The destination week contains active waiting-list requests and cannot be replaced.",
      });
      expect(
        (await CapacityDAO.getMealSlots()).some(({ id }) => id === destination.id),
      ).toBe(true);
    } finally {
      await runAsync("DELETE FROM users WHERE id = ?", [hiker.lastID]);
    }
  });

  // Public users can opt into menu content without changing booking responses.
  it("publicly includes menu content only when requested and excludes inactive slots", async () => {
    const menuContent = "Soup of the day\nFresh bread";

    const withoutMenu = await request(app).get("/api/meal-slots?includeMenu=true");

    expect(
      withoutMenu.body.mealSlots.find((slot) => slot.id === activeSlotId),
    ).toMatchObject({ menuContent: null });

    await saveMealSlotMenu(activeSlotId, menuContent);

    const response = await request(app).get("/api/meal-slots");

    expect(response.status).toBe(200);
    expect(
      response.body.mealSlots.some((slot) => slot.id === activeSlotId),
    ).toBe(true);
    expect(
      response.body.mealSlots.some((slot) => slot.id === inactiveSlotId),
    ).toBe(false);
    expect(
      response.body.mealSlots.find((slot) => slot.id === activeSlotId),
    ).not.toHaveProperty("menuContent");

    const detailsResponse = await request(app).get(
      "/api/meal-slots?includeMenu=true",
    );

    expect(detailsResponse.status).toBe(200);
    expect(
      detailsResponse.body.mealSlots.find((slot) => slot.id === activeSlotId),
    ).toMatchObject({ menuContent });
    expect(
      detailsResponse.body.mealSlots.some(
        (slot) => slot.id === inactiveSlotId,
      ),
    ).toBe(false);
  });

  // Anonymous users cannot read staff configuration.
  it("requires authentication to read staff capacity data", async () => {
    const response = await request(app).get("/api/capacity");

    expect(response.status).toBe(401);
  });

  // An authenticated hiker still lacks staff permissions.
  it("denies hikers access to staff capacity data", async () => {
    const response = await hikerAgent.get("/api/capacity");

    expect(response.status).toBe(403);
  });

  // Both employee and warden roles can read capacity configuration.
  it.each([
    ["employee", () => employeeAgent],
    ["warden", () => wardenAgent],
  ])("allows a %s to read capacity data", async (_role, getAgent) => {
    const response = await getAgent().get("/api/capacity");

    expect(response.status).toBe(200);

    expect(
      response.body.mealSlots.some((slot) => slot.id === activeSlotId),
    ).toBe(true);

    expect(
      response.body.diningTables.some((table) => table.id === tableId),
    ).toBe(true);
  });

  // Reject a slot whose end time precedes its start time.
  it("rejects invalid meal-slot data", async () => {
    const response = await employeeAgent.post("/api/capacity/meal-slots").send({
      slotDate: "2099-12-30",
      name: "Invalid API slot",
      startTime: "20:00",
      endTime: "18:00",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  // Reject a valid time range when the meal has already started.
  it("rejects creation of a meal slot that has already started", async () => {
    const response = await employeeAgent
      .post("/api/capacity/meal-slots")
      .send({
        slotDate: "2020-11-12",
        name: "Past API slot",
        startTime: "13:00",
        endTime: "14:00",
      })
      .expect(400);

    expect(response.body.error).toEqual({
      code: "INVALID_INPUT",
      message: "The meal slot must start in the future.",
    });
  });

  // Verify slot creation defaults and subsequent updates.
  it("allows staff to create and update a meal slot", async () => {
    const createdResponse = await employeeAgent
      .post("/api/capacity/meal-slots")
      .send({
        slotDate: "2099-12-30",
        name: `Created API slot ${uniqueSuffix}`,
        startTime: "16:00",
        endTime: "18:00",
      });

    // Newly created slots are active unless specified otherwise.
    expect(createdResponse.status).toBe(201);
    expect(createdResponse.body.mealSlot).toMatchObject({
      slotDate: "2099-12-30",
      name: `Created API slot ${uniqueSuffix}`,
      startTime: "16:00",
      endTime: "18:00",
      isActive: true,
    });

    const createdSlotId = createdResponse.body.mealSlot.id;
    createdSlotIds.push(createdSlotId);

    // Update the name, time range, and active status.
    const updatedResponse = await employeeAgent
      .put(`/api/capacity/meal-slots/${createdSlotId}`)
      .send({
        slotDate: "2099-12-30",
        name: `Updated API slot ${uniqueSuffix}`,
        startTime: "15:00",
        endTime: "17:00",
        isActive: false,
      });

    expect(updatedResponse.status).toBe(200);
    expect(updatedResponse.body.mealSlot).toMatchObject({
      id: createdSlotId,
      slotDate: "2099-12-30",
      name: `Updated API slot ${uniqueSuffix}`,
      startTime: "15:00",
      endTime: "17:00",
      isActive: false,
    });
  });

  // Verify that wardens can create and modify reusable dining tables.
  it("allows a warden to create and update a dining table", async () => {
    const createdResponse = await wardenAgent
      .post("/api/capacity/dining-tables")
      .send({
        name: `Created API table ${uniqueSuffix}`,
        seatCount: 3,
      });

    expect(createdResponse.status).toBe(201);
    expect(createdResponse.body.diningTable).toMatchObject({
      name: `Created API table ${uniqueSuffix}`,
      seatCount: 3,
      isActive: true,
    });

    const createdTableId = createdResponse.body.diningTable.id;
    createdTableIds.push(createdTableId);

    const updatedResponse = await wardenAgent
      .put(`/api/capacity/dining-tables/${createdTableId}`)
      .send({
        name: `Updated API table ${uniqueSuffix}`,
        seatCount: 5,
        isActive: true,
      });

    expect(updatedResponse.status).toBe(200);
    expect(updatedResponse.body.diningTable).toMatchObject({
      id: createdTableId,
      name: `Updated API table ${uniqueSuffix}`,
      seatCount: 5,
      isActive: true,
    });
  });

  // Table capacity must be a positive integer.
  it("rejects a dining table with an invalid seat count", async () => {
    const response = await employeeAgent
      .post("/api/capacity/dining-tables")
      .send({
        name: "Invalid API table",
        seatCount: 0,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  // Assignment updates return the configured tables and total active seats.
  it("assigns tables to a meal slot and returns its capacity", async () => {
    const response = await employeeAgent
      .put(`/api/capacity/meal-slots/${activeSlotId}/tables`)
      .send({ tableIds: [tableId] });

    expect(response.status).toBe(200);
    expect(response.body.capacity).toMatchObject({
      slotId: activeSlotId,
      tables: [
        {
          id: tableId,
          seatCount: 4,
          isActive: true,
        },
      ],
      totalSeatCapacity: 4,
    });
  });

  // Unknown table IDs produce a validation error with the missing IDs.
  it("rejects assignments containing a table that does not exist", async () => {
    const response = await employeeAgent
      .put(`/api/capacity/meal-slots/${activeSlotId}/tables`)
      .send({ tableIds: [999999] });

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: "INVALID_INPUT",
      message: "One or more dining tables were not found.",
      missingTableIds: [999999],
    });
  });

  // A valid but nonexistent slot ID produces a not-found response.
  it("returns not found for an unknown meal slot capacity", async () => {
    const response = await employeeAgent.get("/api/capacity/meal-slots/999999");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});

describe("capacity API edge cases", () => {
  // Reuse valid request bodies while varying individual fields in edge cases.
  const slotInput = {
    slotDate: "2099-12-30",
    name: `Updated API test slot ${uniqueSuffix}`,
    startTime: "18:00",
    endTime: "20:00",
    isActive: true,
  };

  const tableInput = {
    name: `Updated API test table ${uniqueSuffix}`,
    seatCount: 4,
    isActive: true,
  };

  // Enumerate every staff-only capacity endpoint for authorization checks.
  function staffEndpoints() {
    return [
      ["get", "/api/capacity", undefined],
      ["get", "/api/capacity?date=2099-12-30", undefined],
      [
        "post",
        "/api/capacity/meal-slots/copy-week",
        {
          sourceWeekStart: "2097-01-05",
          destinationWeekStart: "2097-02-02",
        },
      ],
      ["get", `/api/capacity/meal-slots/${activeSlotId}`, undefined],
      ["post", "/api/capacity/meal-slots", slotInput],
      ["post", "/api/capacity/dining-tables", tableInput],
      ["put", `/api/capacity/meal-slots/${activeSlotId}`, slotInput],
      ["put", `/api/capacity/dining-tables/${tableId}`, tableInput],
      [
        "put",
        `/api/capacity/meal-slots/${activeSlotId}/tables`,
        { tableIds: [tableId] },
      ],
    ];
  }

  // All staff endpoints must reject anonymous users and authenticated hikers.
  it("protects every staff endpoint from anonymous and hiker requests", async () => {
    for (const [method, url, body] of staffEndpoints()) {
      const anonymous = await request(app)[method](url).send(body);

      expect(anonymous.status).toBe(401);

      const hiker = await hikerAgent[method](url).send(body);

      expect(hiker.status).toBe(403);
    }
  });

  // Unlike public listings, staff configuration includes inactive slots.
  it("includes inactive slots in staff configuration", async () => {
    const response = await employeeAgent.get("/api/capacity");

    expect(response.status).toBe(200);
    expect(response.body.mealSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: inactiveSlotId,
          isActive: false,
        }),
      ]),
    );
  });

  // Both staff roles can inspect an individual slot's capacity.
  it("lets both staff roles read a slot capacity", async () => {
    await setMealSlotTables(activeSlotId, [tableId]);

    for (const agent of [employeeAgent, wardenAgent]) {
      const response = await agent.get(
        `/api/capacity/meal-slots/${activeSlotId}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.capacity).toMatchObject({
        slotId: activeSlotId,
        totalSeatCapacity: 4,
      });
    }
  });

  // Validate route IDs consistently across reads, updates, and assignments.
  it.each(["abc", "0", "-1", "1.5"])(
    "rejects invalid route ID %s",
    async (id) => {
      const responses = [
        await employeeAgent.get(`/api/capacity/meal-slots/${id}`),
        await employeeAgent
          .put(`/api/capacity/meal-slots/${id}`)
          .send(slotInput),
        await employeeAgent
          .put(`/api/capacity/dining-tables/${id}`)
          .send(tableInput),
        await employeeAgent
          .put(`/api/capacity/meal-slots/${id}/tables`)
          .send({ tableIds: [] }),
      ];

      for (const response of responses) {
        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("INVALID_INPUT");
      }
    },
  );

  // Route parameter parsing must reject non-string values from middleware.
  it("rejects a route ID converted to a number by upstream parameter middleware", async () => {
    const response = await employeeAgent.get(
      "/api/capacity/meal-slots/__normalized_id__",
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  // Update routes must apply the same field validation as creation routes.
  it("rejects invalid update bodies", async () => {
    const slot = await employeeAgent
      .put(`/api/capacity/meal-slots/${activeSlotId}`)
      .send({ ...slotInput, endTime: "17:00" });

    const table = await employeeAgent
      .put(`/api/capacity/dining-tables/${tableId}`)
      .send({ ...tableInput, seatCount: 0 });

    for (const response of [slot, table]) {
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
    }
  });

  // Updates must explicitly include the active flag instead of using a default.
  it("requires explicit active status for updates", async () => {
    const { isActive: _slotActive, ...slotBody } = slotInput;
    const { isActive: _tableActive, ...tableBody } = tableInput;

    const slot = await employeeAgent
      .put(`/api/capacity/meal-slots/${activeSlotId}`)
      .send(slotBody);

    const table = await employeeAgent
      .put(`/api/capacity/dining-tables/${tableId}`)
      .send(tableBody);

    expect(slot.status).toBe(400);
    expect(slot.body.error.message).toBe(
      "Meal slot active status is required for updates.",
    );

    expect(table.status).toBe(400);
    expect(table.body.error.message).toBe(
      "Dining table active status is required for updates.",
    );
  });

  // Valid input cannot update or assign tables to nonexistent records.
  it("returns 404 for updates and assignments to missing records", async () => {
    const responses = [
      await employeeAgent
        .put("/api/capacity/meal-slots/999999")
        .send(slotInput),
      await employeeAgent
        .put("/api/capacity/dining-tables/999999")
        .send(tableInput),
      await employeeAgent
        .put("/api/capacity/meal-slots/999999/tables")
        .send({ tableIds: [] }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("NOT_FOUND");
    }
  });

  // Assignment input must be an array of unique positive integer IDs.
  it("rejects missing, malformed, duplicate, or invalid assignment IDs", async () => {
    for (const body of [
      {},
      { tableIds: "1" },
      { tableIds: [tableId, tableId] },
      { tableIds: [0] },
    ]) {
      const response = await employeeAgent
        .put(`/api/capacity/meal-slots/${activeSlotId}/tables`)
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
    }

    // A request without a body must also be rejected safely.
    const noBody = await employeeAgent.put(
      `/api/capacity/meal-slots/${activeSlotId}/tables`,
    );

    expect(noBody.status).toBe(400);
  });

  // Verify that assignment changes survive a separate read request.
  it("persists assignments and allows a warden to clear them", async () => {
    const url = `/api/capacity/meal-slots/${activeSlotId}`;

    const assigned = await wardenAgent
      .put(`${url}/tables`)
      .send({ tableIds: [tableId] });

    expect(assigned.status).toBe(200);

    const saved = await employeeAgent.get(url);

    expect(saved.body.capacity).toEqual(assigned.body.capacity);

    // An empty assignment must persist as zero configured seats.
    const cleared = await wardenAgent
      .put(`${url}/tables`)
      .send({ tableIds: [] });

    expect(cleared.status).toBe(200);
    expect(cleared.body.capacity).toMatchObject({
      tables: [],
      totalSeatCapacity: 0,
    });

    const reloaded = await employeeAgent.get(url);

    expect(reloaded.body.capacity).toEqual(cleared.body.capacity);
  });

  // Invalid replacement requests must preserve the previous assignment.
  it("preserves assignments when an unknown table is requested", async () => {
    await setMealSlotTables(activeSlotId, [tableId]);

    const url = `/api/capacity/meal-slots/${activeSlotId}`;

    const response = await employeeAgent
      .put(`${url}/tables`)
      .send({ tableIds: [tableId, 999999] });

    expect(response.status).toBe(400);
    expect(response.body.error.missingTableIds).toEqual([999999]);

    const saved = await employeeAgent.get(url);

    expect(saved.body.capacity.tables.map((table) => table.id)).toEqual([
      tableId,
    ]);
  });

  // Non-Error validation failures should receive a generic validation message.
  it("uses a generic message if validation throws a non-Error value", async () => {
    vi.spyOn(CapacityValidation, "validateMealSlot").mockImplementationOnce(
      () => {
        throw "Unexpected validation failure";
      },
    );

    const response = await employeeAgent
      .post("/api/capacity/meal-slots")
      .send(slotInput);

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: "INVALID_INPUT",
      message: "Invalid input.",
    });
  });

  // Unexpected database errors must not expose private details to clients.
  it("returns a generic 500 response when a database read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    vi.spyOn(CapacityDAO, "getMealSlots").mockRejectedValueOnce(
      new Error("Private database detail"),
    );

    const response = await request(app).get("/api/meal-slots");

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    });

    expect(response.text).not.toContain("Private database detail");
  });

  // Assignment failures must reach the error handler regardless of error type.
  it.each([new Error("Database failure"), "Unexpected rejection"])(
    "forwards unexpected assignment failures to the error handler: %s",
    async (failure) => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      vi.spyOn(CapacityDAO, "setMealSlotTables").mockRejectedValueOnce(failure);

      const response = await employeeAgent
        .put(`/api/capacity/meal-slots/${activeSlotId}/tables`)
        .send({ tableIds: [tableId] });

      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe("INTERNAL_SERVER_ERROR");
    },
  );
});

describe("capacity API name conflicts", () => {
  // A service name can be reused with different times, but not for an exact copy.
  it("allows repeated slot names with different times but rejects exact duplicates", async () => {
    const name = `Conflict API slot ${uniqueSuffix}`;

    const first = await employeeAgent.post("/api/capacity/meal-slots").send({
      slotDate: "2099-12-30",
      name,
      startTime: "07:00",
      endTime: "08:00",
    });

    expect(first.status).toBe(201);
    createdSlotIds.push(first.body.mealSlot.id);

    // The same name with a different time range remains valid.
    const differentTimes = await employeeAgent
      .post("/api/capacity/meal-slots")
      .send({
        slotDate: "2099-12-30",
        name,
        startTime: "08:00",
        endTime: "09:00",
      });

    expect(differentTimes.status).toBe(201);
    createdSlotIds.push(differentTimes.body.mealSlot.id);

    // Exact duplicates are rejected regardless of name letter case.
    for (const duplicateName of [name, name.toUpperCase()]) {
      const duplicate = await employeeAgent
        .post("/api/capacity/meal-slots")
        .send({
          slotDate: "2099-12-30",
          name: duplicateName,
          startTime: "07:00",
          endTime: "08:00",
        });

      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error.code).toBe("DUPLICATE_MEAL_SLOT");
    }
  });

  // Renaming is valid unless all identifying slot fields become duplicates.
  it("allows renaming to an existing name with different times but rejects an exact duplicate", async () => {
    const takenName = `Taken API slot ${uniqueSuffix}`;

    const first = await employeeAgent.post("/api/capacity/meal-slots").send({
      slotDate: "2099-12-30",
      name: takenName,
      startTime: "09:00",
      endTime: "10:00",
    });

    expect(first.status).toBe(201);
    createdSlotIds.push(first.body.mealSlot.id);

    const second = await employeeAgent.post("/api/capacity/meal-slots").send({
      slotDate: "2099-12-30",
      name: `Renamed API slot ${uniqueSuffix}`,
      startTime: "10:00",
      endTime: "11:00",
    });

    expect(second.status).toBe(201);
    createdSlotIds.push(second.body.mealSlot.id);

    // Reuse the first slot's name while retaining different times.
    const renamed = await employeeAgent
      .put(`/api/capacity/meal-slots/${second.body.mealSlot.id}`)
      .send({
        slotDate: "2099-12-30",
        name: takenName,
        startTime: "10:00",
        endTime: "11:00",
        isActive: true,
      });

    expect(renamed.status).toBe(200);
    expect(renamed.body.mealSlot.name).toBe(takenName);

    // Changing the times to match the first slot must be rejected.
    const duplicate = await employeeAgent
      .put(`/api/capacity/meal-slots/${second.body.mealSlot.id}`)
      .send({
        slotDate: "2099-12-30",
        name: takenName,
        startTime: "09:00",
        endTime: "10:00",
        isActive: true,
      });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_MEAL_SLOT");

    // A rejected update must preserve the previously saved name and times.
    const configuration = await employeeAgent.get("/api/capacity");

    expect(configuration.body.mealSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: second.body.mealSlot.id,
          name: takenName,
          startTime: "10:00",
          endTime: "11:00",
        }),
      ]),
    );
  });

  // A record must not conflict with itself when retaining or recasing its name.
  it("lets a meal slot keep its own name or change its letter case", async () => {
    const name = `Own name API slot ${uniqueSuffix}`;

    const created = await employeeAgent.post("/api/capacity/meal-slots").send({
      slotDate: "2099-12-30",
      name,
      startTime: "11:00",
      endTime: "12:00",
    });

    expect(created.status).toBe(201);
    createdSlotIds.push(created.body.mealSlot.id);

    for (const sameName of [name, name.toUpperCase()]) {
      const response = await employeeAgent
        .put(`/api/capacity/meal-slots/${created.body.mealSlot.id}`)
        .send({
          slotDate: "2099-12-30",
          name: sameName,
          startTime: "11:00",
          endTime: "12:30",
          isActive: true,
        });

      expect(response.status).toBe(200);
      expect(response.body.mealSlot.name).toBe(sameName);
    }
  });

  // Dining-table names must remain unique on both creation and update.
  it("rejects duplicate dining-table names on creation and update", async () => {
    const name = `Conflict API table ${uniqueSuffix}`;

    const created = await wardenAgent
      .post("/api/capacity/dining-tables")
      .send({ name, seatCount: 4 });

    const other = await wardenAgent.post("/api/capacity/dining-tables").send({
      name: `Other API table ${uniqueSuffix}`,
      seatCount: 2,
    });

    createdTableIds.push(
      created.body.diningTable.id,
      other.body.diningTable.id,
    );

    // Creating a differently cased copy of an existing name must fail.
    const duplicateCreate = await wardenAgent
      .post("/api/capacity/dining-tables")
      .send({ name: name.toLowerCase(), seatCount: 6 });

    expect(duplicateCreate.status).toBe(409);
    expect(duplicateCreate.body.error).toEqual({
      code: "DUPLICATE_NAME",
      message: `A dining table named "${name.toLowerCase()}" already exists.`,
    });

    // Renaming another table to the existing name must also fail.
    const duplicateUpdate = await wardenAgent
      .put(`/api/capacity/dining-tables/${other.body.diningTable.id}`)
      .send({ name, seatCount: 2, isActive: true });

    expect(duplicateUpdate.status).toBe(409);
    expect(duplicateUpdate.body.error.code).toBe("DUPLICATE_NAME");
  });

  // Missing-record detection takes precedence over a potential name conflict.
  it("reports a missing record before a name conflict", async () => {
    const existing = await employeeAgent
      .post("/api/capacity/dining-tables")
      .send({
        name: `Existing API table ${uniqueSuffix}`,
        seatCount: 2,
      });

    createdTableIds.push(existing.body.diningTable.id);

    const response = await employeeAgent
      .put("/api/capacity/dining-tables/999999")
      .send({
        name: `Existing API table ${uniqueSuffix}`,
        seatCount: 2,
        isActive: true,
      });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});

describe("MH-09 weekly copy requests", () => {
  const path = "/api/capacity/meal-slots/copy-weeks";
  const source = "2095-02-01";
  const first = "2095-03-01";
  const second = "2095-03-08";
  const base = { sourceWeekStart: source, destinations: [first, second] };

  it.each([
    ["missing body", undefined, "Select at least one destination week."],
    [
      "unknown mode",
      { ...base, mode: "monthly" },
      "Unknown schedule copy mode.",
    ],
    [
      "empty list",
      { ...base, destinations: [] },
      "Select at least one destination week.",
    ],
    [
      "invalid source",
      { ...base, sourceWeekStart: "2095-02-30" },
      "Choose a valid source week.",
    ],
    [
      "exclusions without series mode",
      { ...base, excludedWeeks: [first] },
      "Week exclusions require series mode.",
    ],
    [
      "duplicate weeks",
      { ...base, destinations: [first, first] },
      "Destination weeks must be distinct.",
    ],
    [
      "unrelated exclusion",
      { ...base, mode: "series", excludedWeeks: [source] },
      "Invalid destination week selection.",
    ],
    [
      "booked and excluded",
      {
        ...base,
        mode: "series",
        excludedWeeks: [first],
        previewBookedWeeks: [first],
      },
      "A booked week cannot also be manually excluded.",
    ],
    [
      "no available weeks",
      { ...base, mode: "series", excludedWeeks: [first, second] },
      "Select at least one available destination week.",
    ],
    [
      "invalid destination",
      { ...base, destinations: ["bad-date"] },
      "Choose a valid destination week.",
    ],
    [
      "gap in series",
      { ...base, mode: "series", destinations: [first, "2095-03-15"] },
      "Send every week of the series in calendar order.",
    ],
    [
      "different weekdays",
      { ...base, destinations: [first, "2095-03-09"] },
      "Destination weeks must start on the same weekday.",
    ],
  ])("rejects %s", async (_label, body, message) => {
    const result = await employeeAgent.post(path).send(body);

    expect(result.status).toBe(400);
    expect(result.body.error.message).toBe(message);
  });

  it("rejects a reversed preview range", async () => {
    const result = await employeeAgent
      .get("/api/capacity/schedule-copies/preview")
      .query({ from: second, to: first });

    expect(result.status).toBe(400);
  });

  it.each([{}, { mode: "series" }])(
    "rejects an empty source with options %j",
    async (options) => {
      const result = await employeeAgent.post(path).send({
        ...base,
        sourceWeekStart: "2093-02-01",
        ...options,
      });

      expect(result.status).toBe(409);
      expect(result.body.error.message).toBe(
        "The source week has no time slots to copy.",
      );
    },
  );

  // [REQUIREMENT] MH-09: Staff can repeat a source week's schedule across multiple selected weeks.
  it("copies selected non-consecutive weeks and records one operation", async () => {
    const slot = await createMealSlot({
      slotDate: source,
      name: "Lunch",
      startTime: "12:00",
      endTime: "13:00",
    });
    createdSlotIds.push(slot.id);

    const destinations = [first, "2095-03-15"];
    const result = await employeeAgent.post(path).send({
      sourceWeekStart: source,
      destinations,
    });

    expect(result.status).toBe(201);
    const copiedSlots = result.body.mealSlots;
    createdSlotIds.push(...copiedSlots.map((item) => item.id));
    expect(copiedSlots.map((item) => item.slotDate)).toEqual(destinations);

    const [latest] = await CapacityDAO.getScheduleCopyHistory();
    expect(latest.sourceWeekStart).toBe(source);
    expect(latest.weeks).toEqual(
      destinations.map((start) => ({ start, status: "copied" })),
    );
  });

  // [REQUIREMENT] MH-09: A destination week containing a confirmed booking cannot be replaced.
  it("rolls back selected weeks when the last one is booked", async () => {
    const sourceWeekStart = "2094-02-01";
    const destinations = ["2094-03-01", "2094-03-08"];

    const makeSlot = async (slotDate) => {
      const slot = await createMealSlot({
        slotDate,
        name: "Dinner",
        startTime: "18:00",
        endTime: "19:00",
      });
      createdSlotIds.push(slot.id);
      return slot;
    };

    await makeSlot(sourceWeekStart);
    await makeSlot(destinations[0]);
    const booked = await makeSlot(destinations[1]);

    const booking = await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size)
       SELECT id, ?, ?, 2 FROM users WHERE email = ?`,
      [booked.slotDate, booked.id, hikerEmail],
    );

    try {
      const slotsBefore = await CapacityDAO.getMealSlots();
      const historyBefore = await CapacityDAO.getScheduleCopyHistory();

      const result = await employeeAgent.post(path).send({
        sourceWeekStart,
        destinations,
      });

      expect(result.status).toBe(409);
      expect(result.body.error.code).toBe("WEEKLY_SCHEDULE_CONFLICT");
      expect(await CapacityDAO.getMealSlots()).toEqual(slotsBefore);
      expect(await CapacityDAO.getScheduleCopyHistory()).toEqual(historyBefore);
    } finally {
      await runAsync("DELETE FROM bookings WHERE id = ?", [booking.lastID]);
    }
  });
});

describe("MH-12 staff occupancy API", () => {
  // No other suite uses 2091, so the date holds only the slots created here.
  const occupancyDate = "2091-07-15";
  const nextDate = "2091-07-16";

  /** @type {number[]} */
  const bookingIds = [];

  let breakfast;
  let lunch;
  let snack;
  let dinner;
  let nextDayLunch;
  let largeTableId;
  let smallTableId;
  let inactiveTableId;

  /**
   * Inserts a booking with explicit allocations as [tableId, seats] pairs.
   *
   * @param {{ id: number, slotDate: string }} slot
   * @param {Array<[number, number]>} allocations
   * @param {"confirmed" | "cancelled"} [status]
   * @returns {Promise<number>}
   */
  async function addBooking(slot, allocations, status = "confirmed") {
    const partySize = allocations.reduce((total, [, seats]) => total + seats, 0);

    const booking = await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
       SELECT id, ?, ?, ?, ? FROM users WHERE email = ?`,
      [slot.slotDate, slot.id, partySize, status, hikerEmail],
    );

    bookingIds.push(booking.lastID);

    for (const [allocatedTableId, seats] of allocations) {
      await runAsync(
        `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
         VALUES (?, ?, ?)`,
        [booking.lastID, allocatedTableId, seats],
      );
    }

    return booking.lastID;
  }

  // Read the staff capacity endpoint with an optional query string.
  function readCapacity(agent, query) {
    return agent.get(`/api/capacity${query}`);
  }

  beforeAll(async () => {
    const makeSlot = async (slotDate, name, startTime, endTime, isActive) => {
      const slot = await createMealSlot({
        slotDate,
        name: `${name} ${uniqueSuffix}`,
        startTime,
        endTime,
        isActive,
      });

      createdSlotIds.push(slot.id);
      return slot;
    };

    const makeTable = async (name, seatCount, isActive) => {
      const table = await createDiningTable({
        name: `${name} ${uniqueSuffix}`,
        seatCount,
        isActive,
      });

      createdTableIds.push(table.id);
      return table.id;
    };

    breakfast = await makeSlot(occupancyDate, "Breakfast", "07:00", "08:00", false);
    lunch = await makeSlot(occupancyDate, "Lunch", "12:00", "13:00", true);
    snack = await makeSlot(occupancyDate, "Snack", "16:00", "17:00", true);
    dinner = await makeSlot(occupancyDate, "Dinner", "19:00", "20:00", true);
    nextDayLunch = await makeSlot(nextDate, "Lunch", "12:00", "13:00", true);

    largeTableId = await makeTable("Occupancy large", 6, true);
    smallTableId = await makeTable("Occupancy small", 2, true);
    inactiveTableId = await makeTable("Occupancy inactive", 4, false);

    // Lunch: 8 configured seats; the inactive table is listed but adds none.
    await setMealSlotTables(lunch.id, [largeTableId, smallTableId, inactiveTableId]);
    await setMealSlotTables(dinner.id, [smallTableId]);
    await setMealSlotTables(breakfast.id, [largeTableId]);
    await setMealSlotTables(nextDayLunch.id, [largeTableId, smallTableId]);
    // The snack slot stays unconfigured.

    // Lunch: 4 + (2 + 1) booked seats; the cancelled booking is ignored.
    await addBooking(lunch, [[largeTableId, 4]]);
    await addBooking(lunch, [[largeTableId, 2], [smallTableId, 1]]);
    await addBooking(lunch, [[smallTableId, 1]], "cancelled");

    // Dinner is fully booked.
    await addBooking(dinner, [[smallTableId, 2]]);

    // Bookings on another day must not leak into the selected date.
    await addBooking(nextDayLunch, [[largeTableId, 6]]);
  });

  afterAll(async () => {
    // Allocations are removed with their bookings; slots and tables are
    // removed by the file-level cleanup.
    for (const id of bookingIds) {
      await runAsync("DELETE FROM bookings WHERE id = ?", [id]);
    }
  });

  it("checks the role before validating the date", async () => {
    const anonymous = await readCapacity(request(app), "?date=not-a-date");
    expect(anonymous.status).toBe(401);

    const hiker = await readCapacity(hikerAgent, "?date=not-a-date");
    expect(hiker.status).toBe(403);
  });

  it.each([
    ["employee", () => employeeAgent],
    ["warden", () => wardenAgent],
  ])("lets the %s role read occupancy for a date", async (_role, getAgent) => {
    const response = await readCapacity(getAgent(), `?date=${occupancyDate}`);

    expect(response.status).toBe(200);
    expect(response.body.occupancy.map((slot) => slot.slotId)).toContain(
      lunch.id,
    );
  });

  it.each([
    "",
    "not-a-date",
    "2091-7-15",
    "15-07-2091",
    "2091-07-15T00:00:00Z",
    "2091-02-29",
    "2091-13-01",
    "2091-07-32",
    "0000-01-01",
  ])("rejects the invalid date %j", async (date) => {
    const response = await employeeAgent
      .get("/api/capacity")
      .query({ date });

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: "INVALID_INPUT",
      message: "Choose a valid date in YYYY-MM-DD format.",
    });
  });

  it("rejects a repeated date parameter", async () => {
    const response = await readCapacity(
      employeeAgent,
      `?date=${occupancyDate}&date=${nextDate}`,
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  // [REQUIREMENT] MH-12: Staff see the booked and remaining capacity of every time slot.
  it("returns booked and remaining seats for every slot on the date", async () => {
    const response = await readCapacity(employeeAgent, `?date=${occupancyDate}`);

    expect(response.status).toBe(200);

    // Slots are ordered by start time and include inactive and unconfigured ones.
    expect(response.body.occupancy).toMatchObject([
      {
        bookingDate: occupancyDate,
        slotId: breakfast.id,
        totalConfiguredSeats: 6,
        totalBookedSeats: 0,
        totalRemainingSeats: 6,
      },
      {
        bookingDate: occupancyDate,
        slotId: lunch.id,
        slotName: lunch.name,
        totalConfiguredSeats: 8,
        totalBookedSeats: 7,
        totalRemainingSeats: 1,
      },
      {
        bookingDate: occupancyDate,
        slotId: snack.id,
        tables: [],
        totalConfiguredSeats: 0,
        totalBookedSeats: 0,
        totalRemainingSeats: 0,
      },
      {
        bookingDate: occupancyDate,
        slotId: dinner.id,
        totalConfiguredSeats: 2,
        totalBookedSeats: 2,
        totalRemainingSeats: 0,
      },
    ]);

    // Per-table details explain the lunch totals.
    const lunchTables = response.body.occupancy[1].tables;

    expect(lunchTables).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: largeTableId,
          configuredSeats: 6,
          bookedSeats: 6,
          remainingSeats: 0,
        }),
        expect.objectContaining({
          id: smallTableId,
          configuredSeats: 2,
          bookedSeats: 1,
          remainingSeats: 1,
        }),
        expect.objectContaining({
          id: inactiveTableId,
          isActive: false,
          configuredSeats: 0,
          bookedSeats: 0,
          remainingSeats: 0,
        }),
      ]),
    );
    expect(lunchTables).toHaveLength(3);

    // The configuration is still returned in full.
    expect(response.body.mealSlots.map((slot) => slot.id)).toContain(
      nextDayLunch.id,
    );
    expect(response.body.diningTables.map((table) => table.id)).toContain(
      inactiveTableId,
    );
  });

  it("scopes occupancy to the requested date", async () => {
    const response = await readCapacity(employeeAgent, `?date=${nextDate}`);

    expect(response.status).toBe(200);
    expect(response.body.occupancy).toMatchObject([
      {
        bookingDate: nextDate,
        slotId: nextDayLunch.id,
        totalConfiguredSeats: 8,
        totalBookedSeats: 6,
        totalRemainingSeats: 2,
      },
    ]);
  });

  it("reflects a new booking and its cancellation", async () => {
    const path = `?date=${occupancyDate}`;
    const lunchTotals = async () => {
      const response = await readCapacity(employeeAgent, path);
      return response.body.occupancy.find((slot) => slot.slotId === lunch.id);
    };

    const bookingId = await addBooking(lunch, [[smallTableId, 1]]);

    expect(await lunchTotals()).toMatchObject({
      totalBookedSeats: 8,
      totalRemainingSeats: 0,
    });

    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [
      bookingId,
    ]);

    expect(await lunchTotals()).toMatchObject({
      totalBookedSeats: 7,
      totalRemainingSeats: 1,
    });
  });

  it("returns an empty occupancy list for a date without slots", async () => {
    const response = await readCapacity(employeeAgent, "?date=2091-07-20");

    expect(response.status).toBe(200);
    expect(response.body.occupancy).toEqual([]);
  });

  it("keeps the original response when the date is omitted", async () => {
    const response = await readCapacity(employeeAgent, "");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      mealSlots: expect.any(Array),
      diningTables: expect.any(Array),
    });
  });

  it("returns a generic 500 response when the occupancy read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    vi.spyOn(CapacityDAO, "getMealSlotOccupancyByDate").mockRejectedValueOnce(
      new Error("Private occupancy detail"),
    );

    const response = await readCapacity(employeeAgent, `?date=${occupancyDate}`);

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    });
    expect(response.text).not.toContain("Private occupancy detail");
  });
});
