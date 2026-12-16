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

const emailMocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

// Offers and booking confirmations are recorded instead of being sent.
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

import app from "../../app.js";
import { getAsync, initializeDatabase, runAsync } from "../../db.js";
import { hashPassword } from "../../services/password.js";

const password = "WaitingListApi123!";
const suffix = randomUUID();
const bookingDate = "2096-09-15";
const slotName = `Waiting list API slot ${suffix}`;

/**
 * @typedef {{
 *   id: number,
 *   email: string,
 *   agent: import('supertest').Agent
 * }} TestAccount
 */

/** @type {Record<'mary' | 'piter' | 'guest' | 'firstLogin', TestAccount>} */
const hikers = /** @type {any} */ ({});

/** @type {Record<'employee' | 'warden', TestAccount>} */
const staff = /** @type {any} */ ({});

// A four-seat slot that a confirmed booking of the guest fills completely.
let slotId;
let tableId;
let blockingBookingId;

/**
 * Registers an account and signs it in with its own cookie jar.
 *
 * @param {'hiker' | 'employee' | 'warden'} role
 * @param {string} name
 * @param {{ mustChangePassword?: boolean }} [options]
 * @returns {Promise<TestAccount>}
 */
async function createAccount(role, name, { mustChangePassword = false } = {}) {
  const email = `waiting-api-${name}-${suffix}@example.com`;
  const { lastID: id } = await runAsync(
    `INSERT INTO users (full_name, email, password_hash, role, must_change_password)
     VALUES (?, ?, ?, ?, ?)`,
    [
      `Waiting API ${name}`,
      email,
      await hashPassword(password),
      role,
      mustChangePassword ? 1 : 0,
    ],
  );

  const agent = request.agent(app);
  const login = await agent
    .post(role === "hiker" ? "/api/sessions" : "/api/staff/sessions")
    .send({ email, password });
  expect(login.status).toBe(201);

  return { id, email, agent };
}

/** @param {TestAccount} hiker */
const join = (hiker, details = {}) =>
  hiker.agent
    .post("/api/waiting-list-requests")
    .send({ bookingDate, slotId, partySize: 2, ...details });

/** @param {TestAccount} hiker */
const listRequests = (hiker) => hiker.agent.get("/api/waiting-list-requests");

/**
 * @param {TestAccount} hiker
 * @param {number | string} id
 */
const withdraw = (hiker, id) =>
  hiker.agent.delete(`/api/waiting-list-requests/${id}`);

/**
 * @param {TestAccount} hiker
 * @param {number | string} id
 */
const accept = (hiker, id) =>
  hiker.agent.post(`/api/waiting-list-requests/${id}/acceptance`);

/**
 * The guest cancels the booking through the API, which offers the four free
 * seats to the waiting list.
 */
async function freeSeats() {
  const response = await hikers.guest.agent.delete(
    `/api/bookings/${blockingBookingId}`,
  );
  expect(response.status).toBe(200);
}

/** @param {number} id */
const statusOf = async (id) =>
  (
    await getAsync("SELECT status FROM waiting_list_requests WHERE id = ?", [
      id,
    ])
  ).status;

const countRequests = async () =>
  (
    await getAsync(
      "SELECT COUNT(*) AS count FROM waiting_list_requests WHERE slot_id = ?",
      [slotId],
    )
  ).count;

const countHolds = async () =>
  (
    await getAsync(
      `SELECT COUNT(*) AS count
       FROM waiting_list_table_allocations AS a
       JOIN waiting_list_requests AS r ON r.id = a.request_id
       WHERE r.slot_id = ?`,
      [slotId],
    )
  ).count;

/** @param {TestAccount} hiker */
const confirmedBookingsOf = async (hiker) =>
  (await hiker.agent.get("/api/bookings")).body.bookings.filter(
    (/** @type {{ slotId: number, status: string }} */ booking) =>
      booking.slotId === slotId && booking.status === "confirmed",
  );

/** @param {string} recipient */
const emailsTo = (recipient) =>
  emailMocks.send.mock.calls.filter(([email]) => email.to === recipient);

beforeAll(async () => {
  await initializeDatabase();

  hikers.mary = await createAccount("hiker", "mary");
  hikers.piter = await createAccount("hiker", "piter");
  hikers.guest = await createAccount("hiker", "guest");
  hikers.firstLogin = await createAccount("hiker", "first-login", {
    mustChangePassword: true,
  });
  staff.employee = await createAccount("employee", "employee");
  staff.warden = await createAccount("warden", "warden");
});

beforeEach(async () => {
  emailMocks.send.mockReset().mockResolvedValue({ id: "waiting-list-api-email" });

  slotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '12:00', '14:00')`,
      [bookingDate, slotName],
    )
  ).lastID;
  tableId = (
    await runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES (?, 4)",
      [`Waiting list API table ${randomUUID()}`],
    )
  ).lastID;
  await runAsync("INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)", [
    slotId,
    tableId,
  ]);

  blockingBookingId = (
    await runAsync(
      `INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status)
       VALUES (?, ?, ?, 4, 'confirmed')`,
      [hikers.guest.id, bookingDate, slotId],
    )
  ).lastID;
  await runAsync(
    `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
     VALUES (?, ?, 4)`,
    [blockingBookingId, tableId],
  );
});

afterEach(async () => {
  await runAsync(
    `DELETE FROM waiting_list_table_allocations
     WHERE request_id IN (SELECT id FROM waiting_list_requests WHERE slot_id = ?)`,
    [slotId],
  );
  await runAsync("DELETE FROM waiting_list_requests WHERE slot_id = ?", [
    slotId,
  ]);
  await runAsync(
    `DELETE FROM booking_table_allocations
     WHERE booking_id IN (SELECT id FROM bookings WHERE slot_id = ?)`,
    [slotId],
  );
  await runAsync("DELETE FROM bookings WHERE slot_id = ?", [slotId]);
  await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slotId]);
  await runAsync("DELETE FROM meal_slots WHERE id = ?", [slotId]);
  await runAsync("DELETE FROM dining_tables WHERE id = ?", [tableId]);
});

afterAll(async () => {
  for (const { id } of [...Object.values(hikers), ...Object.values(staff)]) {
    await runAsync("DELETE FROM users WHERE id = ?", [id]);
  }
});

describe("waiting-list API access", () => {
  let requestId;

  beforeEach(async () => {
    requestId = (await join(hikers.mary)).body.request.id;
  });

  /** @type {{ action: string, call: (agent: any) => any }[]} */
  const endpoints = [
    {
      action: "join",
      call: (agent) =>
        agent
          .post("/api/waiting-list-requests")
          .send({ bookingDate, slotId, partySize: 2 }),
    },
    {
      action: "list",
      call: (agent) => agent.get("/api/waiting-list-requests"),
    },
    {
      action: "withdraw",
      call: (agent) => agent.delete(`/api/waiting-list-requests/${requestId}`),
    },
    {
      action: "accept",
      call: (agent) =>
        agent.post(`/api/waiting-list-requests/${requestId}/acceptance`),
    },
  ];

  describe.each([
    {
      caller: "a visitor who is not signed in",
      agent: () => request(app),
      status: 401,
      code: "UNAUTHENTICATED",
    },
    {
      caller: "an employee",
      agent: () => staff.employee.agent,
      status: 403,
      code: "FORBIDDEN",
    },
    {
      caller: "a warden",
      agent: () => staff.warden.agent,
      status: 403,
      code: "FORBIDDEN",
    },
    {
      caller: "a hiker who must still change the initial password",
      agent: () => hikers.firstLogin.agent,
      status: 403,
      code: "PASSWORD_CHANGE_REQUIRED",
    },
  ])("for $caller", ({ agent, status, code }) => {
    // [REQUIREMENT] MH-16: Only hikers join, see, withdraw and accept their waiting-list requests.
    it.each(endpoints)("refuses to $action", async ({ call }) => {
      const response = await call(agent());

      expect(response.status).toBe(status);
      expect(response.body.error.code).toBe(code);

      // The hiker's request is neither duplicated nor changed.
      expect(await countRequests()).toBe(1);
      expect(await statusOf(requestId)).toBe("waiting");
    });
  });
});

describe("joining a waiting list", () => {
  // [REQUIREMENT] MH-16: Hikers join a full meal slot with the reservation details; no seats are held yet.
  it("saves the request of a full slot without holding seats", async () => {
    const response = await join(hikers.mary, {
      partySize: 3,
      dietaryRequirements: "  Vegetarian  ",
      specialRequests: "High chair",
    });

    expect(response.status).toBe(201);
    // Contact details and the queue position are not part of the response.
    expect(response.body).toEqual({
      request: {
        id: expect.any(Number),
        bookingDate,
        slotId,
        slotName,
        slotStartTime: "12:00",
        slotEndTime: "14:00",
        partySize: 3,
        dietaryRequirements: "Vegetarian",
        specialRequests: "High chair",
        status: "waiting",
        offer: null,
      },
    });
    expect(await statusOf(response.body.request.id)).toBe("waiting");
    expect(await countHolds()).toBe(0);
    expect(emailMocks.send).not.toHaveBeenCalled();
  });

  it("rejects a second active request of the hiker for the same meal", async () => {
    expect((await join(hikers.mary)).status).toBe(201);

    const duplicate = await join(hikers.mary, { partySize: 1 });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_WAITING_LIST_REQUEST");
    expect(await countRequests()).toBe(1);
  });

  it("rejects a hiker who already has a booking for the meal", async () => {
    const response = await join(hikers.guest);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("DUPLICATE_BOOKING");
    expect(await countRequests()).toBe(0);
  });

  it("rejects the request while the party still fits in the slot", async () => {
    await runAsync("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [
      blockingBookingId,
    ]);

    const response = await join(hikers.mary);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("WAITING_LIST_NOT_NEEDED");
    expect(await countRequests()).toBe(0);
  });

  it.each([
    {
      problem: "missing details",
      details: {
        bookingDate: undefined,
        slotId: undefined,
        partySize: undefined,
      },
      code: "INVALID_BOOKING",
    },
    {
      problem: "a past date",
      details: { bookingDate: "2000-01-01" },
      code: "INVALID_BOOKING",
    },
    {
      problem: "an impossible date",
      details: { bookingDate: "2096-02-30" },
      code: "INVALID_BOOKING",
    },
    {
      problem: "a slot ID as text",
      details: { slotId: "1" },
      code: "INVALID_BOOKING",
    },
    {
      problem: "an unknown slot",
      details: { slotId: Number.MAX_SAFE_INTEGER },
      code: "INVALID_BOOKING",
    },
    {
      problem: "an empty party",
      details: { partySize: 0 },
      code: "INVALID_PARTY_SIZE",
    },
    {
      problem: "a party size as text",
      details: { partySize: "2" },
      code: "INVALID_PARTY_SIZE",
    },
    {
      problem: "special requests that are not text",
      details: { specialRequests: 42 },
      code: "INVALID_BOOKING",
    },
  ])("rejects $problem", async ({ details, code }) => {
    const response = await join(hikers.mary, details);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe(code);
    expect(await countRequests()).toBe(0);
  });

  it("rejects a request without a body", async () => {
    const response = await hikers.mary.agent.post("/api/waiting-list-requests");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_BOOKING");
    expect(await countRequests()).toBe(0);
  });
});

describe("listing waiting-list requests", () => {
  it("returns only the requests of the signed-in hiker", async () => {
    const mary = (await join(hikers.mary, { partySize: 2 })).body.request;
    const piter = (await join(hikers.piter, { partySize: 3 })).body.request;

    const maryList = await listRequests(hikers.mary);
    expect(maryList.status).toBe(200);
    expect(maryList.body).toEqual({ requests: [mary] });

    expect((await listRequests(hikers.piter)).body).toEqual({
      requests: [piter],
    });
    expect((await listRequests(hikers.guest)).body).toEqual({ requests: [] });
  });
});

describe("withdrawing from a waiting list", () => {
  // [REQUIREMENT] MH-16: Hikers can withdraw their own waiting-list reservations.
  it("withdraws the hiker's own request only", async () => {
    const { id } = (await join(hikers.mary)).body.request;

    // Another hiker cannot tell whether the request exists.
    const foreign = await withdraw(hikers.piter, id);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe("WAITING_LIST_REQUEST_NOT_FOUND");
    expect(await statusOf(id)).toBe("waiting");

    const response = await withdraw(hikers.mary, id);
    expect(response.status).toBe(200);
    expect(response.body.request).toMatchObject({
      id,
      status: "cancelled",
      offer: null,
    });

    const again = await withdraw(hikers.mary, id);
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe("WAITING_LIST_REQUEST_NOT_FOUND");
  });

  it("releases the seats of a withdrawn offer for the next request", async () => {
    const mary = (await join(hikers.mary, { partySize: 4 })).body.request;
    const piter = (await join(hikers.piter, { partySize: 4 })).body.request;
    await freeSeats();

    // Mary asked first, so the four seats are held for her.
    const [offered] = (await listRequests(hikers.mary)).body.requests;
    expect(offered).toMatchObject({
      id: mary.id,
      status: "offered",
      offer: {
        acceptanceDeadline: expect.any(String),
        allocations: [
          { tableId, tableName: expect.any(String), seatsReserved: 4 },
        ],
      },
    });

    const response = await withdraw(hikers.mary, mary.id);
    expect(response.status).toBe(200);
    expect(response.body.request).toMatchObject({
      status: "cancelled",
      offer: null,
    });

    expect((await listRequests(hikers.piter)).body.requests).toMatchObject([
      {
        id: piter.id,
        status: "offered",
        offer: { allocations: [{ seatsReserved: 4 }] },
      },
    ]);
    expect(emailsTo(hikers.piter.email)).toHaveLength(1);
  });
});

describe("accepting a waiting-list offer", () => {
  it("returns the confirmed booking that replaces the offer", async () => {
    const { id } = (
      await join(hikers.mary, {
        partySize: 3,
        dietaryRequirements: "Vegan",
        specialRequests: "Near the window",
      })
    ).body.request;
    const offeredAfter = Date.now();
    await freeSeats();

    // [REQUIREMENT] MH-16: Hikers have 6 hours to accept an offer, but no later than the beginning of the slot.
    const [{ offer }] = (await listRequests(hikers.mary)).body.requests;
    const deadline = Date.parse(offer.acceptanceDeadline);
    expect(deadline).toBeGreaterThan(offeredAfter);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 6 * 60 * 60 * 1000);
    expect(emailsTo(hikers.mary.email)).toHaveLength(1);

    // Another hiker cannot accept the offer.
    const foreign = await accept(hikers.piter, id);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe("WAITING_LIST_REQUEST_NOT_FOUND");

    const response = await accept(hikers.mary, id);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      booking: {
        id: expect.any(Number),
        hikerId: hikers.mary.id,
        bookingDate,
        slotId,
        partySize: 3,
        dietaryRequirements: "Vegan",
        specialRequests: "Near the window",
        status: "confirmed",
        allocations: [{ tableId, seatsReserved: 3 }],
      },
      emailSent: true,
    });

    // [REQUIREMENT] MH-03: The new booking is confirmed by email.
    expect(emailsTo(hikers.mary.email)).toHaveLength(2);

    // The booking is listed with the others and the offer is closed.
    expect(await confirmedBookingsOf(hikers.mary)).toMatchObject([
      { id: response.body.booking.id },
    ]);
    expect((await listRequests(hikers.mary)).body.requests).toMatchObject([
      { id, status: "accepted", offer: null },
    ]);
    expect(await countHolds()).toBe(0);

    const again = await accept(hikers.mary, id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("WAITING_LIST_OFFER_NOT_PENDING");
    expect(await confirmedBookingsOf(hikers.mary)).toHaveLength(1);
  });

  // [REQUIREMENT] MH-16: Without an acceptance within the deadline, the offer cannot be accepted.
  it("refuses an offer whose deadline has passed", async () => {
    const { id } = (await join(hikers.mary)).body.request;
    await freeSeats();

    // The deadline has passed, but the offer has not been processed yet.
    await runAsync(
      "UPDATE waiting_list_requests SET offer_deadline = ? WHERE id = ?",
      [new Date(Date.now() - 1000).toISOString(), id],
    );

    const list = await listRequests(hikers.mary);
    expect(list.status).toBe(200);
    expect(list.body.requests).toMatchObject([
      { id, status: "expired", offer: null },
    ]);
    expect(await statusOf(id)).toBe("offered");

    const response = await accept(hikers.mary, id);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("WAITING_LIST_OFFER_EXPIRED");
    expect(await confirmedBookingsOf(hikers.mary)).toEqual([]);
  });

  it("refuses a request that has no offer", async () => {
    await join(hikers.mary, { partySize: 4 });
    const { id } = (await join(hikers.piter, { partySize: 2 })).body.request;
    await freeSeats();

    // Mary's larger party takes all the free seats.
    expect(await statusOf(id)).toBe("waiting");

    const response = await accept(hikers.piter, id);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("WAITING_LIST_OFFER_NOT_PENDING");
    expect(await confirmedBookingsOf(hikers.piter)).toEqual([]);
  });

  it("keeps the booking when the confirmation email cannot be sent", async () => {
    const { id } = (await join(hikers.mary)).body.request;
    await freeSeats();
    emailMocks.send.mockRejectedValue(new Error("email provider unavailable"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await accept(hikers.mary, id);

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        booking: { status: "confirmed", partySize: 2 },
        emailSent: false,
      });
      expect(await confirmedBookingsOf(hikers.mary)).toHaveLength(1);
    } finally {
      errorLog.mockRestore();
    }
  });
});

describe("waiting-list request IDs", () => {
  it.each(["abc", "0", "01", "-1", "1.5", "9007199254740993"])(
    "rejects %s when withdrawing or accepting",
    async (id) => {
      for (const send of [withdraw, accept]) {
        const response = await send(hikers.mary, id);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("INVALID_BOOKING");
      }
    },
  );
});
