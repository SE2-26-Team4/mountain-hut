import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  getAsync,
  initializeDatabase,
  runAsync,
} from "../../db.js";
import {
  createWaitingListRequest,
  listActiveWaitingListHolds,
  listWaitingListRequests,
  withdrawWaitingListRequest,
} from "../../dao/waiting-list-dao.js";
import {
  getWaitingListRequests,
  joinWaitingList,
  withdrawFromWaitingList,
} from "../../services/waiting-list-service.js";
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
