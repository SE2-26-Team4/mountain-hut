import { randomUUID } from "node:crypto";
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

vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

import {
  allAsync,
  getAsync,
  initializeDatabase,
  runAsync,
} from "../../db.js";
import {
  cancelBooking,
  createBooking,
  createStaffBooking,
  getBookingById,
  getBookingsByDateAndSlot,
  updateStaffBookingDetails,
} from "../../dao/booking-dao.js";
import {
  createDiningTable,
  createMealSlot,
  getMealSlotOccupancy,
  setMealSlotTables,
  updateMealSlot,
} from "../../dao/capacity-dao.js";
import {
  createWaitingListOffers,
  createWaitingListRequest,
  listActiveWaitingListHolds,
  listWaitingListRequests,
  listWaitingListSlots,
  withdrawWaitingListRequest,
} from "../../dao/waiting-list-dao.js";
import {
  acceptOffer,
  getWaitingListRequests,
  joinWaitingList,
  processWaitingListSlot,
  startWaitingListProcessing,
  withdrawFromWaitingList,
} from "../../services/waiting-list-service.js";
import {
  getMealSlotAvailability,
  updateBookingByStaff,
} from "../../services/booking-service.js";
import { hashPassword } from "../../services/password.js";

const suffix = randomUUID();
const bookingDate = "2098-06-17";
let hikerId;
let otherHikerId;
let slotId;
let tableId;
let bookingId;

async function removeFixtures() {
  if (slotId) {
    await runAsync(
      `DELETE FROM waiting_list_table_allocations
       WHERE request_id IN (
         SELECT id FROM waiting_list_requests WHERE slot_id = ?
       )`,
      [slotId],
    );
    await runAsync("DELETE FROM waiting_list_requests WHERE slot_id = ?", [
      slotId,
    ]);
    await runAsync(
      "DELETE FROM booking_table_allocations WHERE booking_id = ?",
      [bookingId],
    );
    await runAsync("DELETE FROM bookings WHERE slot_id = ?", [slotId]);
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slotId]);
    await runAsync("DELETE FROM meal_slots WHERE id = ?", [slotId]);
  }
  if (tableId) await runAsync("DELETE FROM dining_tables WHERE id = ?", [tableId]);
  if (hikerId) {
    await runAsync("DELETE FROM users WHERE id IN (?, ?)", [
      hikerId,
      otherHikerId,
    ]);
  }
}

beforeAll(async () => {
  await initializeDatabase();
  const passwordHash = await hashPassword("WaitingListTest123!");
  hikerId = (
    await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, ?, 'hiker')`,
      [`Waiting Hiker ${suffix}`, `waiting-${suffix}@example.com`, passwordHash],
    )
  ).lastID;
  otherHikerId = (
    await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, ?, 'hiker')`,
      [`Other Hiker ${suffix}`, `other-waiting-${suffix}@example.com`, passwordHash],
    )
  ).lastID;
  slotId = (
    await runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES (?, ?, '12:00', '14:00')`,
      [bookingDate, `Waiting List Slot ${suffix}`],
    )
  ).lastID;
  tableId = (
    await runAsync(
      `INSERT INTO dining_tables (name, seat_count)
       VALUES (?, 2)`,
      [`Waiting List Table ${suffix}`],
    )
  ).lastID;
  await runAsync("INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)", [
    slotId,
    tableId,
  ]);
  bookingId = (
    await runAsync(
      `INSERT INTO bookings
         (hiker_id, booking_date, slot_id, party_size, status)
       VALUES (?, ?, ?, 2, 'confirmed')`,
      [otherHikerId, bookingDate, slotId],
    )
  ).lastID;
  await runAsync(
    `INSERT INTO booking_table_allocations
       (booking_id, table_id, seats_reserved)
     VALUES (?, ?, 2)`,
    [bookingId, tableId],
  );
});

afterAll(removeFixtures);

describe("waiting-list persistence", () => {
  it("joins only when full, rejects duplicates, scopes listing, and releases withdrawn offers", async () => {
    const request = await joinWaitingList({
      hikerId,
      bookingDate,
      slotId,
      partySize: 2,
      dietaryRequirements: "  Vegetarian  ",
    });

    expect(request).toMatchObject({
      hikerId,
      bookingDate,
      slotId,
      partySize: 2,
      dietaryRequirements: "Vegetarian",
      requestOrder: 1,
      status: "waiting",
      offerDeadline: null,
      allocations: [],
    });
    expect(
      await getAsync(
        "SELECT COUNT(*) AS count FROM waiting_list_table_allocations WHERE request_id = ?",
        [request.id],
      ),
    ).toEqual({ count: 0 });

    await expect(
      joinWaitingList({
        hikerId,
        bookingDate,
        slotId,
        partySize: 1,
        dietaryRequirements: "",
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_WAITING_LIST_REQUEST" });

    expect(await getWaitingListRequests(hikerId)).toHaveLength(1);
    expect(await getWaitingListRequests(otherHikerId)).toEqual([]);
    expect(await listWaitingListRequests(otherHikerId)).toEqual([]);
    await expect(
      withdrawFromWaitingList(otherHikerId, request.id),
    ).rejects.toMatchObject({ code: "WAITING_LIST_REQUEST_NOT_FOUND" });

    await runAsync(
      `UPDATE waiting_list_requests
       SET status = 'offered', offer_deadline = '2099-01-01T00:00:00Z'
       WHERE id = ?`,
      [request.id],
    );
    await runAsync(
      `INSERT INTO waiting_list_table_allocations
         (request_id, table_id, seats_reserved)
       VALUES (?, ?, 2)`,
      [request.id, tableId],
    );
    expect(await listActiveWaitingListHolds(bookingDate, slotId)).toEqual([
      { tableId, seatsReserved: 2 },
    ]);

    const withdrawn = await withdrawFromWaitingList(hikerId, request.id);
    expect(withdrawn.status).toBe("cancelled");
    expect(withdrawn.offerDeadline).toBeNull();
    expect(withdrawn.allocations).toEqual([]);
    expect(await listActiveWaitingListHolds(bookingDate, slotId)).toEqual([]);
    expect(
      await getAsync(
        "SELECT COUNT(*) AS count FROM waiting_list_table_allocations WHERE request_id = ?",
        [request.id],
      ),
    ).toEqual({ count: 0 });

    const rejoined = await createWaitingListRequest({
      hikerId,
      bookingDate,
      slotId,
      partySize: 1,
      dietaryRequirements: "",
    });
    expect(rejoined.requestOrder).toBe(2);
    expect(rejoined.status).toBe("waiting");
  });

  it("rejects joining while sufficient seats remain available", async () => {
    // The request left by the previous test would otherwise take the free
    // seat before the new request is checked.
    await runAsync(
      `UPDATE waiting_list_requests SET status = 'cancelled'
       WHERE slot_id = ? AND status = 'waiting'`,
      [slotId],
    );
    await runAsync(
      `UPDATE booking_table_allocations SET seats_reserved = 1
       WHERE booking_id = ?`,
      [bookingId],
    );

    await expect(
      joinWaitingList({
        hikerId,
        bookingDate,
        slotId,
        partySize: 1,
        dietaryRequirements: "",
      }),
    ).rejects.toMatchObject({ code: "WAITING_LIST_NOT_NEEDED" });

    await runAsync(
      `UPDATE booking_table_allocations SET seats_reserved = 2
       WHERE booking_id = ?`,
      [bookingId],
    );
  });
});

describe("waiting-list offers", () => {
  const offerDate = "2097-06-17";

  // The service starts at 12:00 in Rome, which is 10:00 UTC in June.
  const offeredAt = "2097-06-10T08:00:00.000Z";
  const sixHoursLater = "2097-06-10T14:00:00.000Z";

  let slot;
  let tables;
  let hikerIds;

  /** Registers a hiker, who is removed at the end of the test. */
  async function addHiker(name) {
    const { lastID } = await runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, 'unused-test-hash', 'hiker')`,
      [name, `${name.toLowerCase()}-${randomUUID()}@example.com`],
    );
    hikerIds.push(lastID);
    return lastID;
  }

  /** Creates the tables of the slot, in ascending ID order. */
  async function assignTables(...seatCounts) {
    for (const seatCount of seatCounts) {
      tables.push(
        await createDiningTable({
          name: `Offer table ${randomUUID()}`,
          seatCount,
        }),
      );
    }
    await setMealSlotTables(
      slot.id,
      tables.map((table) => table.id),
    );
  }

  /** Books seats through the normal booking flow. */
  async function book(partySize, hiker) {
    return createBooking({
      hikerId: hiker ?? (await addHiker("Guest")),
      bookingDate: offerDate,
      slotId: slot.id,
      partySize,
      dietaryRequirements: "",
    });
  }

  /** Adds one waiting request per party, in the given order. */
  async function queue(parties) {
    const requests = {};
    for (const [name, partySize] of Object.entries(parties)) {
      requests[name] = await createWaitingListRequest({
        hikerId: await addHiker(name),
        bookingDate: offerDate,
        slotId: slot.id,
        partySize,
        dietaryRequirements: "",
      });
    }
    return requests;
  }

  const offer = () => createWaitingListOffers(offerDate, slot.id);

  const statusOf = async (request) =>
    (
      await getAsync("SELECT status FROM waiting_list_requests WHERE id = ?", [
        request.id,
      ])
    ).status;

  beforeEach(async () => {
    // Mock only Date, leaving database timers unaffected.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(offeredAt));
    emailMocks.send.mockReset().mockResolvedValue({ id: "waiting-list-email" });

    tables = [];
    hikerIds = [];
    slot = await createMealSlot({
      slotDate: offerDate,
      name: `Offer slot ${randomUUID()}`,
      startTime: "12:00",
      endTime: "14:00",
    });
  });

  afterEach(async () => {
    vi.useRealTimers();

    // Requests and their holds are deleted together with the slot.
    await runAsync(
      `DELETE FROM booking_table_allocations
       WHERE booking_id IN (SELECT id FROM bookings WHERE slot_id = ?)`,
      [slot.id],
    );
    await runAsync("DELETE FROM bookings WHERE slot_id = ?", [slot.id]);
    await runAsync("DELETE FROM slot_tables WHERE slot_id = ?", [slot.id]);
    await runAsync("DELETE FROM meal_slots WHERE id = ?", [slot.id]);
    for (const table of tables) {
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.id]);
    }
    for (const id of hikerIds) {
      await runAsync("DELETE FROM users WHERE id = ?", [id]);
    }
  });

  it("rejects a missing hiker or a slot unavailable for the requested date", async () => {
    const hiker = await addHiker("InvalidSlot");
    const input = {
      hikerId: hiker,
      bookingDate: offerDate,
      slotId: slot.id,
      partySize: 1,
      dietaryRequirements: "",
    };

    await expect(createWaitingListRequest({
      ...input, hikerId: Number.MAX_SAFE_INTEGER,
    })).rejects.toMatchObject({ code: "HIKER_NOT_FOUND" });
    await expect(createWaitingListRequest({
      ...input, bookingDate: "2097-06-18",
    })).rejects.toMatchObject({ code: "INVALID_BOOKING" });
    expect(await listWaitingListRequests(hiker)).toEqual([]);
  });

  it("rolls back when a newly inserted request cannot be read", async () => {
    await assignTables(2);
    await book(2);
    const hiker = await addHiker("InsertFailure");
    await runAsync(`CREATE TRIGGER test_missing_inserted_request
      AFTER INSERT ON waiting_list_requests
      BEGIN
        UPDATE meal_slots SET name = 'Changed by trigger' WHERE id = NEW.slot_id;
        DELETE FROM waiting_list_requests WHERE id = NEW.id;
      END`);
    try {
      await expect(createWaitingListRequest({
        hikerId: hiker,
        bookingDate: offerDate,
        slotId: slot.id,
        partySize: 1,
        dietaryRequirements: "",
      })).rejects.toThrow("Waiting-list request could not be read after insertion.");
    } finally {
      await runAsync("DROP TRIGGER test_missing_inserted_request");
    }
    expect(await listWaitingListRequests(hiker)).toEqual([]);
    expect(await getAsync("SELECT name FROM meal_slots WHERE id = ?", [slot.id]))
      .toEqual({ name: slot.name });
  });

  it("rolls back withdrawal if the updated request cannot be read", async () => {
    await assignTables(2);
    await book(2);
    const { Mary } = await queue({ Mary: 1 });
    await runAsync(`CREATE TRIGGER test_missing_withdrawn_request
      AFTER UPDATE OF status ON waiting_list_requests
      WHEN NEW.status = 'cancelled'
      BEGIN DELETE FROM waiting_list_requests WHERE id = NEW.id; END`);
    try {
      await expect(withdrawWaitingListRequest(Mary.hikerId, Mary.id))
        .rejects.toThrow("Withdrawn waiting-list request could not be read.");
    } finally {
      await runAsync("DROP TRIGGER test_missing_withdrawn_request");
    }
    expect(await getWaitingListRequests(Mary.hikerId)).toMatchObject([
      { id: Mary.id, status: "waiting" },
    ]);
  });

  // [REQUIREMENT] MH-16: With 4 new seats the system selects Mary, who asked before Piter.
  it("offers the seats to the largest party that fits and to the earliest one in a tie", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { John, Jenny, Mary, Piter } = await queue({
      John: 2,
      Jenny: 3,
      Mary: 4,
      Piter: 4,
    });

    // Joining holds no seats, and a full slot has nothing to offer.
    expect(await offer()).toEqual([]);

    await cancelBooking(booking.id);

    expect(await offer()).toEqual([
      {
        ...Mary,
        status: "offered",
        offerDeadline: sixHoursLater,
        allocations: [
          {
            tableId: tables[0].id,
            tableName: tables[0].name,
            seatsReserved: 4,
          },
        ],
      },
    ]);
    expect(await getWaitingListRequests(Mary.hikerId)).toMatchObject([
      { id: Mary.id, status: "offered", offerDeadline: sixHoursLater },
    ]);

    for (const request of [John, Jenny, Piter]) {
      expect(await statusOf(request)).toBe("waiting");
    }

    // Processing the slot again neither repeats nor replaces the offer.
    expect(await offer()).toEqual([]);

    // Once Mary leaves, the seats go to Piter.
    await withdrawWaitingListRequest(Mary.hikerId, Mary.id);
    expect(await offer()).toMatchObject([
      { id: Piter.id, status: "offered" },
    ]);
  });

  it("skips the parties that are too large for the free seats", async () => {
    await assignTables(4);
    await book(1);
    const booking = await book(3);
    const { Jenny } = await queue({ John: 2, Jenny: 3, Mary: 4 });

    await cancelBooking(booking.id);

    expect(await offer()).toMatchObject([
      { id: Jenny.id, allocations: [{ seatsReserved: 3 }] },
    ]);
  });

  it("keeps several offers pending while another party fits", async () => {
    await assignTables(4, 2);
    const booking = await book(6);
    const { John, Jenny, Mary, Piter } = await queue({
      John: 2,
      Jenny: 3,
      Mary: 4,
      Piter: 4,
    });

    await cancelBooking(booking.id);

    expect(await offer()).toMatchObject([
      {
        id: Mary.id,
        allocations: [{ tableId: tables[0].id, seatsReserved: 4 }],
      },
      {
        id: John.id,
        allocations: [{ tableId: tables[1].id, seatsReserved: 2 }],
      },
    ]);
    expect(await statusOf(Jenny)).toBe("waiting");
    expect(await statusOf(Piter)).toBe("waiting");
    expect(await listActiveWaitingListHolds(offerDate, slot.id)).toEqual([
      { tableId: tables[0].id, seatsReserved: 4 },
      { tableId: tables[1].id, seatsReserved: 2 },
    ]);
  });

  it("splits a held party across tables with the booking rules", async () => {
    await assignTables(2, 3);
    const booking = await book(5);
    const { Mary } = await queue({ Mary: 4 });

    await cancelBooking(booking.id);

    expect(await offer()).toMatchObject([
      {
        id: Mary.id,
        allocations: [
          { tableId: tables[0].id, seatsReserved: 1 },
          { tableId: tables[1].id, seatsReserved: 3 },
        ],
      },
    ]);
  });

  it("does not hold seats for a hiker who has booked the meal in the meantime", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { Jenny, Mary } = await queue({ Jenny: 2, Mary: 3 });

    await cancelBooking(booking.id);
    await book(1, Mary.hikerId);

    expect(await offer()).toMatchObject([{ id: Jenny.id }]);
    expect(await statusOf(Mary)).toBe("waiting");
  });

  it("keeps the offered seats away from other bookings and requests", async () => {
    await assignTables(6);
    const ownBooking = await book(1);
    const booking = await book(5);
    await queue({ Mary: 3 });

    await cancelBooking(booking.id);
    await offer();

    // Six seats: one booked, three held and two free.
    const availability = await getMealSlotAvailability(offerDate, slot.id);
    expect(availability).toMatchObject({
      totalAvailableSeats: 2,
      tables: [{ reservedSeats: 4, availableSeats: 2 }],
    });
    expect(await getMealSlotOccupancy(offerDate, slot.id)).toMatchObject({
      totalBookedSeats: 1,
      totalRemainingSeats: 2,
      tables: [{ bookedSeats: 1, heldSeats: 3, remainingSeats: 2 }],
    });

    await expect(book(3)).rejects.toMatchObject({ code: "NO_AVAILABILITY" });
    await expect(
      createStaffBooking({
        hiker: { existingHikerId: await addHiker("Walkin") },
        bookingDate: offerDate,
        slotId: slot.id,
        partySize: 3,
        dietaryRequirements: "",
      }),
    ).rejects.toMatchObject({ code: "NO_AVAILABILITY" });

    // A confirmed booking can only grow into the two free seats.
    await expect(
      updateStaffBookingDetails(ownBooking.id, {
        partySize: 4,
        dietaryRequirements: "",
      }),
    ).rejects.toMatchObject({ code: "NO_AVAILABILITY" });
    await expect(
      updateBookingByStaff(ownBooking.id, {
        partySize: 4,
        dietaryRequirements: "",
        allocations: [{ tableId: tables[0].id, seatsReserved: 4 }],
      }),
    ).rejects.toMatchObject({
      code: "NO_AVAILABILITY",
      message: `Table ${tables[0].name} has only 3 available seats.`,
    });

    // The held seats are subtracted once: a party of two can still book.
    const requestFor = async (partySize) =>
      joinWaitingList({
        hikerId: await addHiker("Late"),
        bookingDate: offerDate,
        slotId: slot.id,
        partySize,
      });
    await expect(requestFor(2)).rejects.toMatchObject({
      code: "WAITING_LIST_NOT_NEEDED",
    });
    await expect(requestFor(3)).resolves.toMatchObject({ status: "waiting" });
    await expect(book(2)).resolves.toMatchObject({ status: "confirmed" });
  });

  it("rechecks the free seats when saving a request", async () => {
    await assignTables(4);
    await book(3);

    // The service check can be outdated, so the DAO repeats it.
    await expect(queue({ John: 1 })).rejects.toMatchObject({
      code: "WAITING_LIST_NOT_NEEDED",
    });
    await expect(queue({ Jenny: 2 })).resolves.toMatchObject({
      Jenny: { status: "waiting" },
    });
  });

  // [REQUIREMENT] MH-01: A hiker can reserve a seat up to 2 hours before the due time.
  it("closes the waiting list two hours before the meal starts", async () => {
    await assignTables(4);
    await book(4);
    const hikerId = await addHiker("Late");
    const join = () =>
      joinWaitingList({
        hikerId,
        bookingDate: offerDate,
        slotId: slot.id,
        partySize: 2,
      });

    // The meal starts at 10:00 UTC, so the booking window closes at 08:00.
    for (const lateTime of [
      "2097-06-17T08:00:00.001Z",
      "2097-06-17T10:00:00.000Z",
    ]) {
      vi.setSystemTime(new Date(lateTime));
      await expect(join()).rejects.toMatchObject({
        code: "BOOKING_TOO_LATE",
        message: "The waiting list closes two hours before the meal service starts.",
      });
    }
    expect(await listWaitingListRequests(hikerId)).toEqual([]);

    vi.setSystemTime(new Date("2097-06-17T08:00:00.000Z"));
    await expect(join()).resolves.toMatchObject({ status: "waiting" });
  });

  // [REQUIREMENT] MH-16: Offers go to requests that match the seats available.
  it("refuses a party larger than all the active seats of the meal service", async () => {
    await assignTables(4, 2);
    tables.push(
      await createDiningTable({
        name: `Inactive offer table ${randomUUID()}`,
        seatCount: 3,
        isActive: false,
      }),
    );
    await setMealSlotTables(
      slot.id,
      tables.map((table) => table.id),
    );
    await book(6);
    const join = async (partySize) =>
      joinWaitingList({
        hikerId: await addHiker("Large"),
        bookingDate: offerDate,
        slotId: slot.id,
        partySize,
      });

    // The inactive table does not count, so the slot has six seats.
    await expect(join(7)).rejects.toMatchObject({
      code: "NO_AVAILABILITY",
      message:
        "This meal service does not have enough seats for this party, even if all of them become free.",
    });
    await expect(join(6)).resolves.toMatchObject({ status: "waiting" });
  });

  it("assigns the same seats only once to concurrent offers and bookings", async () => {
    await assignTables(4);
    const booking = await book(4);
    await queue({ Mary: 4, Piter: 4 });
    await cancelBooking(booking.id);
    const guest = await addHiker("Guest");

    const [firstOffers, secondOffers, competingBooking] =
      await Promise.allSettled([offer(), offer(), book(4, guest)]);

    expect(firstOffers.value).toHaveLength(1);
    expect(secondOffers.value).toEqual([]);
    expect(competingBooking.reason).toMatchObject({ code: "NO_AVAILABILITY" });
  });

  it("makes no offer when a concurrent booking takes the seats first", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { Mary } = await queue({ Mary: 4 });
    await cancelBooking(booking.id);
    const guest = await addHiker("Guest");

    const [competingBooking, offers] = await Promise.all([
      book(4, guest),
      offer(),
    ]);

    expect(competingBooking.status).toBe("confirmed");
    expect(offers).toEqual([]);
    expect(await statusOf(Mary)).toBe("waiting");
  });

  it("saves neither the offer nor its hold when the transaction fails", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { Mary } = await queue({ Mary: 4 });
    await cancelBooking(booking.id);

    await runAsync(`CREATE TRIGGER fail_offer_hold
      BEFORE INSERT ON waiting_list_table_allocations
      BEGIN SELECT RAISE(ABORT, 'hold not saved'); END`);
    try {
      await expect(offer()).rejects.toThrow("hold not saved");
    } finally {
      await runAsync("DROP TRIGGER fail_offer_hold");
    }

    expect(
      await allAsync(
        `SELECT r.status, r.offer_deadline, a.table_id
         FROM waiting_list_requests AS r
         LEFT JOIN waiting_list_table_allocations AS a ON a.request_id = r.id
         WHERE r.id = ?`,
        [Mary.id],
      ),
    ).toEqual([{ status: "waiting", offer_deadline: null, table_id: null }]);
  });

  it("frees the held seats exactly at the offer deadline", async () => {
    await assignTables(4);
    const booking = await book(4);
    await queue({ Mary: 4 });
    await cancelBooking(booking.id);
    await offer();

    vi.setSystemTime(Date.parse(sixHoursLater) - 1);
    await expect(book(1)).rejects.toMatchObject({ code: "NO_AVAILABILITY" });

    vi.setSystemTime(Date.parse(sixHoursLater));
    await expect(book(4)).resolves.toMatchObject({ status: "confirmed" });
  });

  it("limits the offer to the meal start and makes none afterwards", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { Mary, Piter } = await queue({ Mary: 4, Piter: 4 });
    await cancelBooking(booking.id);

    vi.setSystemTime(new Date("2097-06-17T09:59:00Z"));
    expect(await offer()).toMatchObject([
      { id: Mary.id, offerDeadline: "2097-06-17T10:00:00.000Z" },
    ]);

    // Mary's hold is over, but the service has started.
    vi.setSystemTime(new Date("2097-06-17T10:00:00Z"));
    expect(await offer()).toEqual([]);
    expect(await statusOf(Piter)).toBe("waiting");
  });

  it("makes no offer for a closed slot or for another date", async () => {
    await assignTables(4);
    const booking = await book(4);
    const { Mary } = await queue({ Mary: 4 });
    await cancelBooking(booking.id);

    expect(await createWaitingListOffers("2097-06-18", slot.id)).toEqual([]);

    await updateMealSlot(slot.id, { ...slot, isActive: false });
    expect(await offer()).toEqual([]);
    expect(await statusOf(Mary)).toBe("waiting");
  });

  /** Queues the parties on a full slot, then frees all its seats. */
  async function queueAndFreeSeats(parties) {
    const booking = await book(
      tables.reduce((total, table) => total + table.seatCount, 0),
    );
    const requests = await queue(parties);
    await cancelBooking(booking.id);
    return requests;
  }

  const confirmedBookings = () => getBookingsByDateAndSlot(offerDate, slot.id);
  const holds = () => listActiveWaitingListHolds(offerDate, slot.id);

  it("emails each newly saved offer once and does not resend it when reprocessed", async () => {
    await assignTables(4);
    const { Mary } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });

    await expect(processWaitingListSlot(offerDate, slot.id)).resolves.toMatchObject([
      { id: Mary.id, status: "offered" },
    ]);

    expect(emailMocks.send).toHaveBeenCalledOnce();
    expect(emailMocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: Mary.hikerEmail,
        subject: expect.stringContaining("Offer slot"),
        text: expect.stringContaining("party of 4"),
        html: expect.stringContaining("/my-bookings"),
      }),
    );
    const email = emailMocks.send.mock.calls[0][0];
    expect(email.text).toContain("10 Jun 2097, 16:00");

    await expect(processWaitingListSlot(offerDate, slot.id)).resolves.toEqual([]);
    expect(emailMocks.send).toHaveBeenCalledOnce();
  });

  it("records provider failure while keeping the saved offer visible", async () => {
    await assignTables(4);
    const { Mary } = await queueAndFreeSeats({ Mary: 4 });
    const providerError = new Error("email provider unavailable");
    emailMocks.send.mockRejectedValue(providerError);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await expect(processWaitingListSlot(offerDate, slot.id)).resolves.toMatchObject([
        { id: Mary.id, status: "offered" },
      ]);
      await expect(getWaitingListRequests(Mary.hikerId)).resolves.toMatchObject([
        { id: Mary.id, status: "offered", allocations: [{ seatsReserved: 4 }] },
      ]);
      expect(errorLog).toHaveBeenCalledWith(
        `Waiting-list offer ${Mary.id} was saved, but its email could not be sent:`,
        providerError,
      );

      await expect(processWaitingListSlot(offerDate, slot.id)).resolves.toEqual([]);
      expect(emailMocks.send).toHaveBeenCalledOnce();
      expect(await getWaitingListRequests(Mary.hikerId)).toMatchObject([
        { id: Mary.id, status: "offered", allocations: [{ seatsReserved: 4 }] },
      ]);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("offers and emails the next request after an offered request is withdrawn", async () => {
    await assignTables(4);
    const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
    await processWaitingListSlot(offerDate, slot.id);
    expect(emailMocks.send).toHaveBeenCalledOnce();

    await withdrawFromWaitingList(Mary.hikerId, Mary.id);

    expect(await getWaitingListRequests(Piter.hikerId)).toMatchObject([
      { id: Piter.id, status: "offered", allocations: [{ seatsReserved: 4 }] },
    ]);
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
    expect(emailMocks.send.mock.calls[1][0].to).toBe(Piter.hikerEmail);
  });

  it("offers the seats to the next request when an offer and a withdrawal run together", async () => {
    await assignTables(4);
    const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });

    // Mary withdraws while her request is processed: whichever comes first,
    // her seats must end up with Piter.
    const [withdrawn] = await Promise.all([
      withdrawFromWaitingList(Mary.hikerId, Mary.id),
      offer(),
    ]);

    expect(withdrawn).toMatchObject({ status: "cancelled", allocations: [] });
    expect(await statusOf(Piter)).toBe("offered");
    expect(await holds()).toEqual([
      { tableId: tables[0].id, seatsReserved: 4 },
    ]);
  });

  it("keeps a slot with active waiting-list requests on its date", async () => {
    await assignTables(4);
    const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
    await offer();
    const move = () =>
      updateMealSlot(slot.id, { ...slot, slotDate: "2097-06-18" });
    const conflict = {
      code: "CAPACITY_CONFLICT",
      message:
        "This meal slot has active waiting-list requests and cannot move to another date.",
    };

    // Mary's seats are no longer held, but her offer has not been processed
    // yet, and Piter is still waiting.
    vi.setSystemTime(Date.parse(sixHoursLater));
    await expect(move()).rejects.toMatchObject(conflict);

    await withdrawWaitingListRequest(Mary.hikerId, Mary.id);
    await expect(move()).rejects.toMatchObject(conflict);

    await withdrawWaitingListRequest(Piter.hikerId, Piter.id);
    await expect(move()).resolves.toMatchObject({ slotDate: "2097-06-18" });
  });

  describe("acceptance", () => {
    it("turns the held seats into a confirmed booking with the same details", async () => {
      await assignTables(2, 3);
      const full = await book(5);
      const request = await createWaitingListRequest({
        hikerId: await addHiker("Mary"),
        bookingDate: offerDate,
        slotId: slot.id,
        partySize: 4,
        dietaryRequirements: "Vegan",
        specialRequests: "Near the window",
      });
      await cancelBooking(full.id);
      const [{ allocations }] = await offer();

      const accepted = await acceptOffer(request.hikerId, request.id);

      expect(accepted).toEqual({
        id: expect.any(Number),
        hikerId: request.hikerId,
        bookingDate: offerDate,
        slotId: slot.id,
        partySize: 4,
        dietaryRequirements: "Vegan",
        specialRequests: "Near the window",
        status: "confirmed",
        allocations: allocations.map(({ tableId: id, seatsReserved }) => ({
          tableId: id,
          seatsReserved,
        })),
      });
      expect(await getBookingById(accepted.id)).toEqual(accepted);
      expect(await getWaitingListRequests(request.hikerId)).toMatchObject([
        { id: request.id, status: "accepted", allocations: [] },
      ]);

      // The seats are booked instead of held, not counted twice.
      expect(await getMealSlotOccupancy(offerDate, slot.id)).toMatchObject({
        totalBookedSeats: 4,
        totalRemainingSeats: 1,
      });
      expect(await holds()).toEqual([]);
    });

    it("creates one booking when the offer is accepted twice", async () => {
      await assignTables(4);
      const { Mary } = await queueAndFreeSeats({ Mary: 2 });
      await offer();

      const results = await Promise.allSettled([
        acceptOffer(Mary.hikerId, Mary.id),
        acceptOffer(Mary.hikerId, Mary.id),
      ]);

      expect(results.map(({ status }) => status)).toEqual([
        "fulfilled",
        "rejected",
      ]);
      expect(results[1].reason).toMatchObject({
        code: "WAITING_LIST_OFFER_NOT_PENDING",
      });
      expect(await confirmedBookings()).toHaveLength(1);
    });

    // [REQUIREMENT] MH-16: Hikers have 6 hours to accept an offer, but no later than the beginning of the slot.
    it.each([
      ["six hours after the offer", offeredAt, sixHoursLater],
      [
        "the meal start",
        "2097-06-17T09:00:00.000Z",
        "2097-06-17T10:00:00.000Z",
      ],
    ])("closes exactly at %s", async (_limit, offerTime, deadline) => {
      await assignTables(2, 2);
      const { Mary, Piter } = await queueAndFreeSeats({ Mary: 2, Piter: 2 });
      vi.setSystemTime(new Date(offerTime));
      expect(await offer()).toMatchObject([
        { id: Mary.id, offerDeadline: deadline },
        { id: Piter.id, offerDeadline: deadline },
      ]);

      vi.setSystemTime(Date.parse(deadline) - 1);
      await expect(acceptOffer(Mary.hikerId, Mary.id)).resolves.toMatchObject({
        status: "confirmed",
      });

      // The offer is refused even if it has not been processed yet.
      vi.setSystemTime(Date.parse(deadline));
      expect(await statusOf(Piter)).toBe("offered");
      await expect(acceptOffer(Piter.hikerId, Piter.id)).rejects.toMatchObject({
        code: "WAITING_LIST_OFFER_EXPIRED",
      });
      expect(await confirmedBookings()).toHaveLength(1);
    });

    it("accepts only a pending offer of the hiker", async () => {
      await assignTables(4);
      const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
      await offer();

      await expect(acceptOffer(Piter.hikerId, Mary.id)).rejects.toMatchObject({
        code: "WAITING_LIST_REQUEST_NOT_FOUND",
      });
      await expect(acceptOffer(Piter.hikerId, Piter.id)).rejects.toMatchObject({
        code: "WAITING_LIST_OFFER_NOT_PENDING",
      });
      expect(() => acceptOffer(0, Mary.id)).toThrow("A valid hiker ID");
      expect(() => acceptOffer(Mary.hikerId, "1")).toThrow(
        "A valid waiting-list request ID",
      );
      expect(await confirmedBookings()).toEqual([]);
      expect(await statusOf(Mary)).toBe("offered");
    });

    it("refuses a second booking for a hiker who booked the meal directly", async () => {
      await assignTables(4);
      const { Mary } = await queueAndFreeSeats({ Mary: 3 });
      await offer();
      const direct = await book(1, Mary.hikerId);

      await expect(acceptOffer(Mary.hikerId, Mary.id)).rejects.toMatchObject({
        code: "DUPLICATE_BOOKING",
      });

      // The offer is still valid if the hiker cancels the other booking.
      await cancelBooking(direct.id);
      await expect(acceptOffer(Mary.hikerId, Mary.id)).resolves.toMatchObject({
        partySize: 3,
      });
    });

    it("keeps the offer and its hold when the booking cannot be saved", async () => {
      await assignTables(4);
      const { Mary } = await queueAndFreeSeats({ Mary: 4 });
      await offer();

      await runAsync(`CREATE TRIGGER fail_acceptance
        BEFORE UPDATE ON waiting_list_requests
        BEGIN SELECT RAISE(ABORT, 'request not saved'); END`);
      try {
        await expect(acceptOffer(Mary.hikerId, Mary.id)).rejects.toThrow(
          "request not saved",
        );
      } finally {
        await runAsync("DROP TRIGGER fail_acceptance");
      }

      expect(await confirmedBookings()).toEqual([]);
      expect(await statusOf(Mary)).toBe("offered");
      expect(await holds()).toEqual([
        { tableId: tables[0].id, seatsReserved: 4 },
      ]);
    });
  });

  describe("expiry", () => {
    const countHolds = async () =>
      (
        await getAsync(
          `SELECT COUNT(*) AS count
           FROM waiting_list_table_allocations AS a
           JOIN waiting_list_requests AS r ON r.id = a.request_id
           WHERE r.slot_id = ?`,
          [slot.id],
        )
      ).count;

    it("removes an expired offer from the list and offers its seats to the next hiker", async () => {
      await assignTables(4);
      const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
      await processWaitingListSlot(offerDate, slot.id);

      vi.setSystemTime(Date.parse(sixHoursLater) - 1);
      expect(await processWaitingListSlot(offerDate, slot.id)).toEqual([]);
      expect(await statusOf(Mary)).toBe("offered");

      vi.setSystemTime(Date.parse(sixHoursLater));
      expect(await processWaitingListSlot(offerDate, slot.id)).toMatchObject([
        { id: Piter.id, offerDeadline: "2097-06-10T20:00:00.000Z" },
      ]);
      expect(emailMocks.send).toHaveBeenCalledTimes(2);
      expect(emailMocks.send.mock.calls[1][0].to).toBe(Piter.hikerEmail);
      expect(await getWaitingListRequests(Mary.hikerId)).toMatchObject([
        { id: Mary.id, status: "expired", allocations: [] },
      ]);
      await expect(acceptOffer(Mary.hikerId, Mary.id)).rejects.toMatchObject({
        code: "WAITING_LIST_OFFER_EXPIRED",
      });

      // Mary does not return to the list when Piter's offer expires too.
      vi.setSystemTime(new Date("2097-06-10T20:00:00.000Z"));
      expect(await processWaitingListSlot(offerDate, slot.id)).toEqual([]);
      expect(await statusOf(Mary)).toBe("expired");
      expect(await countHolds()).toBe(0);
      expect(emailMocks.send).toHaveBeenCalledTimes(2);
    });

    // [REQUIREMENT] MH-16: When the meal slot starts, all waiting requests and pending offers are cancelled.
    it("cancels waiting requests and pending offers when the meal starts", async () => {
      await assignTables(2, 2);
      const { Anna, Mary, Piter } = await queueAndFreeSeats({
        Anna: 2,
        Mary: 2,
        Piter: 2,
      });
      vi.setSystemTime(new Date("2097-06-17T09:00:00Z"));
      await offer();
      await acceptOffer(Anna.hikerId, Anna.id);

      vi.setSystemTime(new Date("2097-06-17T09:59:59.999Z"));
      await processWaitingListSlot(offerDate, slot.id);
      expect(await statusOf(Mary)).toBe("offered");
      expect(await statusOf(Piter)).toBe("waiting");

      vi.setSystemTime(new Date("2097-06-17T10:00:00Z"));
      expect(await processWaitingListSlot(offerDate, slot.id)).toEqual([]);

      for (const request of [Mary, Piter]) {
        expect(await getWaitingListRequests(request.hikerId)).toMatchObject([
          { status: "cancelled", offerDeadline: null, allocations: [] },
        ]);
      }
      expect(await countHolds()).toBe(0);

      // Accepted offers are normal bookings and are kept.
      expect(await statusOf(Anna)).toBe("accepted");
      expect(await confirmedBookings()).toMatchObject([
        { hikerId: Anna.hikerId },
      ]);
    });

    it("closes the requests of an inactive slot when the meal starts", async () => {
      await assignTables(4);
      const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
      await offer();

      // Staff deactivate the slot once Mary's seats are no longer held, before
      // her offer is processed.
      vi.setSystemTime(Date.parse(sixHoursLater));
      await updateMealSlot(slot.id, { ...slot, isActive: false });
      expect(await listWaitingListSlots()).toContainEqual({
        bookingDate: offerDate,
        slotId: slot.id,
      });

      // The offer expires, but the inactive slot makes no new offer.
      clearInterval(await startWaitingListProcessing());
      expect(await statusOf(Mary)).toBe("expired");
      expect(await statusOf(Piter)).toBe("waiting");
      expect(await countHolds()).toBe(0);

      vi.setSystemTime(new Date("2097-06-17T10:00:00Z"));
      clearInterval(await startWaitingListProcessing());
      expect(await statusOf(Piter)).toBe("cancelled");
      expect(emailMocks.send).not.toHaveBeenCalled();
    });

    it("ignores a slot that no longer exists", async () => {
      expect(
        await processWaitingListSlot(offerDate, Number.MAX_SAFE_INTEGER),
      ).toEqual([]);
    });

    it.each([
      ["an expired offer", "2097-06-11T08:00:00Z", "expired", "offered"],
      ["a started meal", "2097-06-17T12:00:00Z", "cancelled", "cancelled"],
    ])(
      "recovers %s when the server restarts",
      async (_case, restartedAt, offeredStatus, waitingStatus) => {
        await assignTables(4);
        const { Mary, Piter } = await queueAndFreeSeats({ Mary: 4, Piter: 4 });
        await offer();

        // The server was stopped while the deadline passed.
        vi.setSystemTime(new Date(restartedAt));
        clearInterval(await startWaitingListProcessing());

        expect(await statusOf(Mary)).toBe(offeredStatus);
        expect(await statusOf(Piter)).toBe(waitingStatus);
      },
    );
  });
});
