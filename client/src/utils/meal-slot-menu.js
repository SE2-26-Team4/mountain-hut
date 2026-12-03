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
export function canEditMenu(slot, now = new Date()) {
  const parts = Object.fromEntries(
    hutClock.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const currentTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;

  // [REQUIREMENT] MH-10: Staff can edit a menu only before its meal slot starts.
  return `${slot.slotDate}T${slot.startTime}` > currentTime;
}
