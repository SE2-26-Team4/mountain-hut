const hutClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * @param {Pick<import("../models/models.js").MealSlotDTO, "slotDate" | "startTime">} slot
 * @param {Date} [now]
 */
export function isBeforeMealSlotStart(slot, now = new Date()) {
  const parts = Object.fromEntries(
    hutClock.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const currentTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;

  return `${slot.slotDate}T${slot.startTime}` > currentTime;
}

/**
 * @param {Pick<import("../models/models.js").MealSlotDTO, "slotDate" | "startTime"> &
 *   Partial<Pick<import("../models/models.js").MealSlotDTO, "isActive">>} slot
 * @param {Date} [now]
 */
export function canEditMenu(slot, now) {
  return slot.isActive !== false && isBeforeMealSlotStart(slot, now);
}
