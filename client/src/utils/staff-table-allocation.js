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
 * @param {AllocationTable[]} tables
 * @param {TableAllocation[]} allocations
 * @param {number} partySize
 * @returns {boolean}
 */
export function followsTableAllocationRules(tables, allocations, partySize) {
  let seats = 0;
  let minimumTableCount = 0;
  for (const table of [...tables].sort(
    (first, second) => second.availableSeats - first.availableSeats,
  )) {
    if (seats >= partySize) break;
    seats += table.availableSeats;
    minimumTableCount += 1;
  }

  const availableByTable = new Map(
    tables.map(({ id, availableSeats }) => [id, availableSeats]),
  );
  const partiallyFilled = allocations.filter(
    ({ tableId, seatsReserved }) =>
      seatsReserved < (availableByTable.get(tableId) ?? 0),
  ).length;
  return allocations.length <= minimumTableCount && partiallyFilled <= 1;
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

  const result = tables.flatMap(({ id }) => {
    const seatsReserved = assigned.get(id);
    return seatsReserved === undefined ? [] : [{ tableId: id, seatsReserved }];
  });

  if (remaining > 0 || followsTableAllocationRules(tables, result, partySize)) {
    return result;
  }

  remaining = partySize;
  const fallback = new Map();
  for (const table of [...tables].sort(
    (first, second) =>
      second.availableSeats - first.availableSeats ||
      Number(baseSeats.has(second.id)) - Number(baseSeats.has(first.id)) ||
      first.id - second.id,
  )) {
    const seats = Math.min(table.availableSeats, remaining);
    if (seats > 0) {
      fallback.set(table.id, seats);
      remaining -= seats;
    }
    if (remaining === 0) break;
  }

  return tables.flatMap(({ id }) => {
    const seatsReserved = fallback.get(id);
    return seatsReserved === undefined ? [] : [{ tableId: id, seatsReserved }];
  });
}
