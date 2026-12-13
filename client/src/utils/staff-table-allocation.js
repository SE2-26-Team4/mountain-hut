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
 * Only active tables assigned to the slot can take guests, and seats held for
 * pending waiting-list offers are not free, as on the server.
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
            table.bookedSeats -
            (table.heldSeats ?? 0) +
            (savedSeats.get(table.id) ?? 0),
        ),
      ),
    }));
}

/**
 * @param {AllocationTable[]} tables
 * @param {number} partySize
 * @returns {AllocationTable[] | null}
 */
function optimalTables(tables, partySize) {
  const candidates = [...tables]
    .filter((table) => table.availableSeats > 0)
    .sort(
      (first, second) =>
        second.availableSeats - first.availableSeats || first.id - second.id,
    );
  let seats = 0;
  let count = 0;
  for (const table of candidates) {
    seats += table.availableSeats;
    count += 1;
    if (seats >= partySize) break;
  }
  if (seats < partySize) return null;

  /** @type {Map<number, AllocationTable[]>[]} */
  const combinations = Array.from({ length: count }, () => new Map());
  combinations[0].set(0, []);
  /** @type {AllocationTable[] | null} */
  let best = null;
  let bestCapacity = Infinity;

  for (const table of candidates) {
    for (let size = count - 1; size >= 0; size -= 1) {
      for (const [capacity, selected] of combinations[size]) {
        const nextCapacity = capacity + table.availableSeats;
        const next = [...selected, table];
        if (size + 1 === count) {
          if (nextCapacity >= partySize && nextCapacity < bestCapacity) {
            best = next;
            bestCapacity = nextCapacity;
          }
        } else if (
          nextCapacity < partySize &&
          !combinations[size + 1].has(nextCapacity)
        ) {
          combinations[size + 1].set(nextCapacity, next);
        }
      }
    }
  }
  return best;
}

/**
 * @param {AllocationTable[]} tables
 * @param {TableAllocation[]} allocations
 * @param {number} partySize
 * @returns {boolean}
 */
export function followsTableAllocationRules(tables, allocations, partySize) {
  const optimal = optimalTables(tables, partySize);
  if (!optimal) return false;
  const availableByTable = new Map(
    tables.map(({ id, availableSeats }) => [id, availableSeats]),
  );
  const partiallyFilled = allocations.filter(
    ({ tableId, seatsReserved }) =>
      seatsReserved < (availableByTable.get(tableId) ?? 0),
  ).length;
  const selectedCapacity = allocations.reduce(
    (sum, { tableId }) => sum + (availableByTable.get(tableId) ?? 0),
    0,
  );
  const optimalCapacity = optimal.reduce(
    (sum, table) => sum + table.availableSeats,
    0,
  );
  return (
    allocations.length === optimal.length &&
    selectedCapacity === optimalCapacity &&
    partiallyFilled <= 1
  );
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
  const optimal = optimalTables(tables, partySize);
  if (!optimal) throw new Error("Unable to find an available table combination.");
  for (const table of optimal) {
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
