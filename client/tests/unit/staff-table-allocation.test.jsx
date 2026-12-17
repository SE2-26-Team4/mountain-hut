import { describe, expect, it } from "vitest";

import {
  followsTableAllocationRules,
  getAllocationTables,
  suggestTableAllocations,
} from "../../src/utils/staff-table-allocation.js";

const tableA = { id: 1, name: "Table A", availableSeats: 4 };
const tableB = { id: 2, name: "Table B", availableSeats: 2 };
const tableC = { id: 3, name: "Table C", availableSeats: 6 };

describe("getAllocationTables", () => {
  it("counts the booking's own seats and excludes inactive or unassigned tables", () => {
    const tables = [
      {
        id: 1,
        name: "Table A",
        isActive: true,
        isAssigned: true,
        configuredSeats: 4,
        bookedSeats: 3,
      },
      {
        id: 2,
        name: "Table B",
        isActive: true,
        isAssigned: true,
        configuredSeats: 2,
        bookedSeats: 1,
      },
      {
        id: 3,
        name: "Table C",
        isActive: false,
        isAssigned: true,
        configuredSeats: 6,
        bookedSeats: 0,
      },
      {
        // Still listed for its confirmed guests after removal from the slot.
        id: 4,
        name: "Table D",
        isActive: true,
        isAssigned: false,
        configuredSeats: 0,
        bookedSeats: 2,
      },
    ];

    expect(
      getAllocationTables(tables, [{ tableId: 1, seatsReserved: 2 }]),
    ).toEqual([
      { id: 1, name: "Table A", availableSeats: 3 },
      { id: 2, name: "Table B", availableSeats: 1 },
    ]);
  });

  it("excludes the seats held for pending waiting-list offers", () => {
    const table = {
      id: 1,
      name: "Table A",
      isActive: true,
      isAssigned: true,
      configuredSeats: 6,
      bookedSeats: 3,
      heldSeats: 2,
    };

    expect(
      getAllocationTables([table], [{ tableId: 1, seatsReserved: 2 }]),
    ).toEqual([{ id: 1, name: "Table A", availableSeats: 3 }]);
  });

  it("keeps availability between zero and the configured capacity", () => {
    const tables = [
      {
        id: 1,
        name: "Table A",
        isActive: true,
        isAssigned: true,
        configuredSeats: 4,
        bookedSeats: 1,
      },
      {
        id: 2,
        name: "Table B",
        isActive: true,
        isAssigned: true,
        configuredSeats: 2,
        bookedSeats: 3,
      },
    ];

    expect(
      getAllocationTables(tables, [{ tableId: 1, seatsReserved: 2 }]),
    ).toEqual([
      { id: 1, name: "Table A", availableSeats: 4 },
      { id: 2, name: "Table B", availableSeats: 0 },
    ]);
  });
});

describe("suggestTableAllocations", () => {
  it("chooses the smallest total available capacity among minimum-size combinations", () => {
    const anotherSix = { id: 4, name: "Table D", availableSeats: 6 };
    const tables = [tableA, tableC, anotherSix];
    const larger = [
      { tableId: 3, seatsReserved: 6 },
      { tableId: 4, seatsReserved: 2 },
    ];
    const equivalent = [
      { tableId: 1, seatsReserved: 4 },
      { tableId: 4, seatsReserved: 4 },
    ];

    expect(followsTableAllocationRules(tables, larger, 8)).toBe(false);
    expect(followsTableAllocationRules(tables, equivalent, 8)).toBe(true);
    expect(suggestTableAllocations(tables, larger, 8)).toEqual([
      { tableId: 1, seatsReserved: 2 },
      { tableId: 3, seatsReserved: 6 },
    ]);
  });

  it("uses free seats rather than configured capacity when choosing a table", () => {
    const occupiedLargeTable = { ...tableC, availableSeats: 3 };
    expect(
      suggestTableAllocations([tableA, occupiedLargeTable], [], 3),
    ).toEqual([{ tableId: 3, seatsReserved: 3 }]);
  });

  it.each([0, -1, 1.5, Number.NaN])(
    "rejects an invalid party size of %s",
    (size) => {
      expect(suggestTableAllocations([tableA], [], size)).toEqual([]);
    },
  );

  it("fills space at an already assigned table before opening a new table", () => {
    const saved = [{ tableId: 1, seatsReserved: 2 }];

    expect(suggestTableAllocations([tableA, tableC], saved, 4)).toEqual([
      { tableId: 1, seatsReserved: 4 },
    ]);
    expect(saved).toEqual([{ tableId: 1, seatsReserved: 2 }]);
  });

  it("reassigns saved seats when a smaller combination is available", () => {
    expect(
      suggestTableAllocations(
        [tableA, tableB, tableC],
        [{ tableId: 1, seatsReserved: 4 }],
        7,
      ),
    ).toEqual([
      { tableId: 2, seatsReserved: 1 },
      { tableId: 3, seatsReserved: 6 },
    ]);
  });

  it("moves the party to one table when preserving its seats would split it unnecessarily", () => {
    expect(
      suggestTableAllocations(
        [tableA, tableC],
        [{ tableId: 1, seatsReserved: 4 }],
        5,
      ),
    ).toEqual([{ tableId: 3, seatsReserved: 5 }]);
  });

  it("fills a table when a preserved split would leave two tables partially filled", () => {
    expect(
      suggestTableAllocations(
        [tableA, tableC],
        [
          { tableId: 1, seatsReserved: 3 },
          { tableId: 3, seatsReserved: 4 },
        ],
        7,
      ),
    ).toEqual([
      { tableId: 1, seatsReserved: 1 },
      { tableId: 3, seatsReserved: 6 },
    ]);
  });

  it("reduces the assignment when the party shrinks", () => {
    expect(
      suggestTableAllocations(
        [tableA, tableB],
        [
          { tableId: 1, seatsReserved: 4 },
          { tableId: 2, seatsReserved: 2 },
        ],
        3,
      ),
    ).toEqual([{ tableId: 1, seatsReserved: 3 }]);
  });

  it("returns a partial allocation when capacity is insufficient", () => {
    expect(
      suggestTableAllocations(
        [
          { ...tableA, availableSeats: 1 },
          tableB,
          { ...tableC, availableSeats: 0 },
        ],
        [
          { tableId: 1, seatsReserved: 4 },
          { tableId: 99, seatsReserved: 2 },
        ],
        5,
      ),
    ).toEqual([
      { tableId: 1, seatsReserved: 1 },
      { tableId: 2, seatsReserved: 2 },
    ]);
  });

  it("uses the lowest table ID to break a tie in available seats", () => {
    const sameSizeAsA = { ...tableC, availableSeats: 4 };

    expect(suggestTableAllocations([sameSizeAsA, tableA], [], 3)).toEqual([
      { tableId: 1, seatsReserved: 3 },
    ]);
  });

  it("returns an empty allocation when there are no eligible tables", () => {
    expect(suggestTableAllocations([], [], 3)).toEqual([]);
  });
});
