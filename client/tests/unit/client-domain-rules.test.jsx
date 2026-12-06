import { describe, expect, it } from "vitest";

import {
  bookingRequestsTooLong,
  dietaryRequirementsIncomplete,
  FOOD_ALLERGY_REQUEST,
  readBookingRequests,
  toBookingRequestFields,
} from "../../src/utils/booking-requirements.js";
import { getBookingStatus } from "../../src/utils/booking-status.js";
import { readEmergencyContact } from "../../src/utils/emergency-contact.js";
import { createMenu, formatPublicMenu } from "../../src/utils/menu-draft.js";
import {
  addCalendarDays,
  addCalendarMonths,
  formatScheduleRange,
  isCalendarDate,
  startOfWeek,
  weekBandEdges,
} from "../../src/utils/weekly-schedule.js";

const vegetarian = { description: "Vegetarian", hasAllergies: false };
const allergy = { description: "Peanuts", hasAllergies: true };

describe("booking request compatibility", () => {
  it.each([
    ["", "", "no", [], ""],
    ["Window table", "", "no", [], "Window table"],
    ["Special requests:\nWindow table", "", "no", [], "Window table"],
    ["Window table", "[]", "no", [], "Window table"],
    [
      "Window table",
      JSON.stringify([allergy]),
      "yes",
      [allergy],
      "Window table",
    ],
    [
      "",
      "[invalid JSON",
      "yes",
      [{ description: "[invalid JSON", hasAllergies: false }],
      "",
    ],
    [
      "",
      '[{"description":"Peanuts"}]',
      "yes",
      [{ description: '[{"description":"Peanuts"}]', hasAllergies: false }],
      "",
    ],
    ["Dietary requirements:\nVegetarian", "", "yes", [vegetarian], ""],
    [
      "Dietary requirements:\nVegetarian\n\nSpecial requests:\nWindow table",
      "",
      "yes",
      [vegetarian],
      "Window table",
    ],
    [`${FOOD_ALLERGY_REQUEST}\n  Peanuts`, "", "yes", [allergy], ""],
  ])(
    "reads saved requests (%j, %j)",
    (
      savedSpecial,
      savedDietary,
      dietaryAnswer,
      dietaryRequirements,
      special,
    ) => {
      expect(readBookingRequests(savedSpecial, savedDietary)).toEqual({
        dietaryAnswer,
        dietaryRequirements,
        special,
      });
    },
  );

  it("trims descriptions and drops blank entries without losing allergy flags", () => {
    expect(
      toBookingRequestFields({
        dietaryAnswer: "yes",
        dietaryRequirements: [
          { description: "  Peanuts  ", hasAllergies: true },
          { description: "   ", hasAllergies: false },
        ],
        special: "  Window table  ",
      }),
    ).toEqual({
      dietaryRequirements: JSON.stringify([allergy]),
      specialRequests: "Window table",
    });
  });

  it.each([
    [null, [], 2, true],
    ["no", [], 2, false],
    ["yes", [], 2, true],
    ["yes", [allergy, vegetarian], 1, true],
    ["yes", [vegetarian, { description: " ", hasAllergies: true }], 2, true],
    ["yes", [allergy], 1, false],
  ])(
    "validates the dietary answer %s for %j and a party of %i",
    (dietaryAnswer, dietaryRequirements, partySize, expected) => {
      expect(
        dietaryRequirementsIncomplete(
          { dietaryAnswer, dietaryRequirements, special: "" },
          partySize,
        ),
      ).toBe(expected);
    },
  );

  it.each([
    ["no", 1000, 0, false],
    ["no", 1001, 0, true],
    ["yes", 0, 1000, false],
    ["yes", 0, 1001, true],
  ])(
    "checks lengths for answer %s with %i special and %i dietary characters",
    (dietaryAnswer, specialLength, dietaryLength, expected) => {
      expect(
        bookingRequestsTooLong({
          dietaryAnswer,
          dietaryRequirements: [
            { description: "a".repeat(dietaryLength), hasAllergies: false },
          ],
          special: "b".repeat(specialLength),
        }),
      ).toBe(expected);
    },
  );
});

describe("emergency contact fields", () => {
  it.each([
    ["", "", "", {}],
    [
      "",
      "+393331234567",
      "+393331234567",
      { contactName: "Enter the contact's name." },
    ],
    [
      " Anna ",
      "",
      "Anna",
      { contactPhone: "Enter the contact's phone number." },
    ],
    [" Anna ", " +39 (333) 123-4567 ", "Anna, +39 (333) 123-4567", {}],
    [
      "Anna",
      "123",
      "Anna, 123",
      { contactPhone: "Enter 6 to 15 digits, optionally starting with +." },
    ],
    [
      "Anna",
      "1".repeat(31),
      `Anna, ${"1".repeat(31)}`,
      { contactPhone: "Enter 6 to 15 digits, optionally starting with +." },
    ],
    [
      "a".repeat(501),
      "+393331234567",
      `${"a".repeat(501)}, +393331234567`,
      { contactName: "Use 500 characters or fewer for the emergency contact." },
    ],
  ])(
    "normalizes the contact and reports errors for %j / %j",
    (contactName, contactPhone, text, errors) => {
      expect(readEmergencyContact({ contactName, contactPhone })).toEqual({
        text,
        errors,
      });
    },
  );
});

describe("booking status in the hut time zone", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const bookingDate = "2026-12-04";

  it.each([
    ["cancelled", bookingDate, "14:00", "Cancelled"],
    ["confirmed", "2026-12-03", undefined, "Past"],
    ["confirmed", bookingDate, "13:00", "Past"],
    ["confirmed", bookingDate, "13:01", "Upcoming"],
    ["confirmed", bookingDate, undefined, "Upcoming"],
    ["confirmed", "2026-12-05", "10:00", "Upcoming"],
  ])(
    "classifies %s on %s ending at %s",
    (status, date, slotEndTime, expected) => {
      expect(
        getBookingStatus({ status, bookingDate: date, slotEndTime }, now),
      ).toBe(expected);
    },
  );
});

describe("calendar calculations", () => {
  it.each([
    ["2028-02-29", true],
    ["2027-02-29", false],
    ["2028-13-01", false],
    ["2028-2-01", false],
  ])("validates %s", (date, expected) => {
    expect(isCalendarDate(date)).toBe(expected);
  });

  it("uses Monday as the start of the week and clamps month changes", () => {
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    expect(startOfWeek("2026-12-07")).toBe("2026-12-07");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addCalendarMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addCalendarMonths("2027-03-31", -1)).toBe("2027-02-28");
    expect(formatScheduleRange("2026-12-01", "2026-12-07")).toContain(
      "Dec 2026",
    );
  });

  it.each([
    ["2026-06-30", "2026-06-30", 1, false, "left"],
    ["2026-07-06", "2026-06-30", 0, false, "left right"],
    ["2026-07-05", "2026-07-02", 6, false, "right"],
    ["2026-07-01", "2026-06-30", 2, true, "left"],
    ["2026-06-30", "2026-06-28", 1, true, "right"],
    ["2026-07-01", "2026-06-30", 2, false, ""],
  ])(
    "rounds edges for %s in the week starting %s",
    (day, start, column, clip, sides) => {
      const expected = sides
        .split(" ")
        .filter(Boolean)
        .map((side) => `copy-calendar__day--${side}`)
        .join(" ");

      expect(weekBandEdges(day, start, column, clip)).toBe(expected);
    },
  );
});

it("formats dish text without treating Markdown entered in a dish name as markup", () => {
  const menu = createMenu();
  menu.notes = "  Seasonal menu ";
  menu.dishes = [
    {
      ...menu.dishes[0],
      name: "  Soup *special*  ",
      ingredients: " Barley   and Milk ",
      allergens: ["Milk"],
    },
    { ...menu.dishes[0], name: "Bread" },
  ];

  expect(formatPublicMenu(menu)).toBe(
    "Seasonal menu\n\n- **Soup \\*special\\*** — barley and milk (Allergens: milk)\n- **Bread**",
  );
});
