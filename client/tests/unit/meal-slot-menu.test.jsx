import { expect, it } from "vitest";

import { canEditMenu } from "../../src/utils/meal-slot-menu.js";

it("uses the hut's local time to stop editing at the slot start", () => {
  const summerSlot = { slotDate: "2026-07-12", startTime: "12:00" };
  expect(canEditMenu(summerSlot, new Date("2026-07-12T09:59:59Z"))).toBe(true);
  expect(canEditMenu(summerSlot, new Date("2026-07-12T10:00:00Z"))).toBe(false);
});
