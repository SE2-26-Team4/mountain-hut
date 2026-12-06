import { describe, expect, it } from "vitest";

import { formatCount } from "../../src/utils/format-count.js";
import {
  formatMealSlot,
  formatMealTime,
} from "../../src/utils/format-meal-slot.js";

describe("meal service labels", () => {
  it.each([
    [0, "0 seats"],
    [1, "1 seat"],
    [4, "4 seats"],
  ])("formats %i seats", (count, expected) => {
    expect(formatCount(count, "seat")).toBe(expected);
  });

  it("formats the service name and both times", () => {
    expect(formatMealSlot({
      slotName: "Dinner",
      slotStartTime: "19:00",
      slotEndTime: "20:00",
    })).toBe("Dinner, 19:00 - 20:00");
  });

  it("preserves an unrecognised time", () => {
    expect(formatMealTime("unknown")).toBe("unknown");
  });

  it.each([
    { slotName: "" },
    { slotStartTime: "" },
    { slotEndTime: "" },
  ])("returns null when a service field is missing (%j)", (missingField) => {
    expect(formatMealSlot({
      slotName: "Lunch",
      slotStartTime: "12:00",
      slotEndTime: "13:00",
      ...missingField,
    })).toBeNull();
  });
});
