/**
 * Creates a lunch with sample bookings for the staff reservations list.
 *
 * @param {import("../db.js").TransactionQueries} queries
 * @param {string} date
 * @param {string} createdAt
 * @param {number} smallTableId
 * @param {number} largeTableId
 */
export async function createStaffReservationsDemo(
  queries,
  date,
  createdAt,
  smallTableId,
  largeTableId,
) {
  const slot = await queries.runAsync(
    `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
     VALUES (?, 'Lunch', '12:00', '13:00')`,
    [date],
  );

  await queries.runAsync(
    `INSERT INTO slot_tables (slot_id, table_id)
     VALUES (?, ?), (?, ?)`,
    [slot.lastID, smallTableId, slot.lastID, largeTableId],
  );

  const names = [
    "Anna Rossi",
    "Anna Bianchi",
    "Anna Conti",
    "Anna Riva",
    "Anna Costa",
    "Anna Moretti",
    "Anna Villa",
    "Anna Gallo",
    "Anna Ricci",
    "Anna Sala",
    "Sofia Greco",
    "Matteo Fontana",
  ];

  for (const [index, name] of names.entries()) {
    const status = [0, 2, 4, 7].includes(index) ? "confirmed" : "cancelled";
    const tableId = index === 0 ? smallTableId : largeTableId;

    const email =
      name === "Anna Rossi"
        ? null
        : `${name.toLowerCase().replaceAll(" ", ".")}@example.com`;
    const phone = index % 3 === 0 ? `+390000000${40 + index}` : null;
    const dietaryRequirements =
      name === "Anna Conti"
        ? JSON.stringify([{ description: "Peanuts", hasAllergies: true }])
        : "";

    const hiker = await queries.runAsync(
      `INSERT INTO users (full_name, email, phone, role, is_temporary)
       VALUES (?, ?, ?, 'hiker', 1)`,
      [`${name} (Demo)`, email, phone],
    );

    const booking = await queries.runAsync(
      `INSERT INTO bookings
         (hiker_id, booking_date, slot_id, party_size, status, created_at,
          dietary_requirements)
       VALUES (?, ?, ?, 1, ?, ?, ?)`,
      [hiker.lastID, date, slot.lastID, status, createdAt, dietaryRequirements],
    );

    await queries.runAsync(
      `INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
       VALUES (?, ?, 1)`,
      [booking.lastID, tableId],
    );
  }
}
