import {
  escapeHtml,
  formatBookingDate,
} from "./booking-confirmation-content.js";

/**
 * @typedef {Object} WaitingListOfferEmailInput
 * @property {string} hikerName
 * @property {string} hikerEmail
 * @property {string} bookingDate
 * @property {string} slotName
 * @property {string} slotStartTime
 * @property {number} partySize
 * @property {string | null} offerDeadline
 */

/**
 * Builds an email telling a hiker that seats are being held for their party.
 *
 * @param {WaitingListOfferEmailInput} input
 * @returns {{ to: string, subject: string, html: string, text: string }}
 */
export function buildWaitingListOfferEmail(input) {
  if (
    !input ||
    typeof input.hikerName !== "string" ||
    !input.hikerName.trim() ||
    typeof input.hikerEmail !== "string" ||
    !input.hikerEmail.trim() ||
    typeof input.bookingDate !== "string" ||
    typeof input.slotName !== "string" ||
    !input.slotName.trim() ||
    typeof input.slotStartTime !== "string" ||
    !Number.isSafeInteger(input.partySize) ||
    input.partySize <= 0 ||
    typeof input.offerDeadline !== "string" ||
    !Number.isFinite(Date.parse(input.offerDeadline))
  ) {
    throw new Error("Complete waiting-list offer details are required.");
  }

  const myBookingsUrl = new URL(
    "/my-bookings",
    process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  ).toString();
  const date = formatBookingDate(input.bookingDate);
  const deadline = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Rome",
  }).format(new Date(input.offerDeadline));
  const service = `${input.slotName.trim()} at ${input.slotStartTime}`;
  const subject = `Seats available for ${service} - ${date}`;
  const greeting = `Hello ${input.hikerName.trim()},`;
  const offerDetails =
    `We can offer places for your party of ${input.partySize} on ${date} ` +
    `for ${service}. Accept this offer by ${deadline} (hut local time).`;

  return {
    to: input.hikerEmail.trim(),
    subject,
    text: `${greeting}\n\n${offerDetails}\n\nAccept your offer in My Bookings: ${myBookingsUrl}`,
    html: `<p>${escapeHtml(greeting)}</p>
      <p>${escapeHtml(offerDetails)}</p>
      <p><a href="${escapeHtml(myBookingsUrl)}">Accept your offer in My Bookings</a></p>`,
  };
}
