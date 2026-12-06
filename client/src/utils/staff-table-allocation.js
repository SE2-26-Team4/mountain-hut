/**
 * @typedef {{
 *   id: number,
 *   name: string,
 *   availableSeats: number,
 * }} AllocationTable
 *
 * @typedef {Pick<
 *   import("../models/models.js").BookingTableAllocationDTO,
 *   "tableId" | "seatsReserved"
 * >} TableAllocation
 */

/**
 * Calculates the seats this booking can use, including its own current seats.
 * Only active tables assigned to the slot can take guests, as on the server.
 *
 * @param {import("../models/models.js").TableOccupancyDTO[]} tables
 * @param {TableAllocation[]} savedAllocations
 * @returns {AllocationTable[]}
 */
export function getAllocationTables(tables, savedAllocations) {
  const savedSeats = new Map(
    savedAllocations.map(({ tableId, seatsReserved }) => [
      tableId,
      seatsReserved,
    ]),
  );

  return tables
    .filter((table) => table.isAssigned && table.isActive)
    .map((table) => ({
      id: table.id,
      name: table.name,
      availableSeats: Math.max(
        0,
        Math.min(
          table.configuredSeats,
          table.configuredSeats -
            table.bookedSeats +
            (savedSeats.get(table.id) ?? 0),
        ),
      ),
    }));
}

/**
 * Preserves existing assignments before filling spare seats. If the total
 * capacity is insufficient, returns a partial allocation.
 *
 * @param {AllocationTable[]} tables
 * @param {TableAllocation[]} baseAllocations - Saved or staff-arranged seats to keep.
 * @param {number} partySize
 * @returns {TableAllocation[]}
 */
export function suggestTableAllocations(tables, baseAllocations, partySize) {
  if (!Number.isSafeInteger(partySize) || partySize < 1) return [];

  const assigned = new Map();
  const baseSeats = new Map(
    baseAllocations.map(({ tableId, seatsReserved }) => [
      tableId,
      seatsReserved,
    ]),
  );
  let remaining = partySize;

  for (const table of tables) {
    const seats = Math.min(
      baseSeats.get(table.id) ?? 0,
      table.availableSeats,
      remaining,
    );

    if (seats > 0) {
      assigned.set(table.id, seats);
      remaining -= seats;
    }
  }

  const fillOrder = [...tables].sort((first, second) => {
    const firstAssigned = assigned.get(first.id) ?? 0;
    const secondAssigned = assigned.get(second.id) ?? 0;
    const firstSpare = first.availableSeats - firstAssigned;
    const secondSpare = second.availableSeats - secondAssigned;

    return (
      Number(secondAssigned > 0) - Number(firstAssigned > 0) ||
      secondSpare - firstSpare ||
      first.id - second.id
    );
  });

  for (const table of fillOrder) {
    if (remaining === 0) break;

    const current = assigned.get(table.id) ?? 0;
    const extra = Math.min(table.availableSeats - current, remaining);
    if (extra > 0) {
      assigned.set(table.id, current + extra);
      remaining -= extra;
    }
  }

  return tables.flatMap(({ id }) => {
    const seatsReserved = assigned.get(id);
    return seatsReserved === undefined ? [] : [{ tableId: id, seatsReserved }];
  });
}
