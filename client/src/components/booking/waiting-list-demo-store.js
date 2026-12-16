/**
 * @typedef {{
 *   id: string,
 *   bookingDate: string,
 *   slotId: number,
 *   mealName: string,
 *   startTime: string,
 *   endTime: string,
 *   partySize: number,
 *   dietaryRequirements: string,
 *   specialRequests: string,
 *   status: "waiting" | "offered" | "expired" | "confirmed",
 *   offerExpiresAt?: number,
 * }} DemoWaitingEntry
 */

/** @param {number} hikerId */
export function readDemoEntries(hikerId) {
  /** @type {DemoWaitingEntry[]} */
  const entries = JSON.parse(sessionStorage.getItem(`mh-waitlist-demo:${hikerId}`) ?? "[]");
  return entries;
}

/** @param {number} hikerId @param {DemoWaitingEntry[]} entries */
export function saveDemoEntries(hikerId, entries) {
  sessionStorage.setItem(`mh-waitlist-demo:${hikerId}`, JSON.stringify(entries));
}
