import {
  escapeHtml,
  dietaryRequirementsForEmail,
  renderPartyRequirementsTable,
  formatBookingDate,
  renderBookingDetailRows,
} from "./booking-confirmation-content.js";

/**
 * @typedef {Object} WaitingListOfferEmailInput
 * @property {number} requestId
 * @property {string} hikerName
 * @property {string} hikerEmail
 * @property {string} bookingDate
 * @property {string} slotName
 * @property {string} slotStartTime
 * @property {string} slotEndTime
 * @property {{ tableName: string, seatsReserved: number }[]} allocations
 * @property {number} partySize
 * @property {string} [dietaryRequirements]
 * @property {string} [specialRequests]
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
    typeof input.slotEndTime !== "string" ||
    !Number.isSafeInteger(input.partySize) ||
    input.partySize <= 0 ||
    typeof input.offerDeadline !== "string" ||
    !Number.isFinite(Date.parse(input.offerDeadline))
  ) {
    throw new Error("Complete waiting-list offer details are required.");
  }

  const offerUrl = new URL(
    "/my-bookings",
    process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  );
  offerUrl.searchParams.set("waitingListId", String(input.requestId));
  const myBookingsUrl = offerUrl.toString();
  const date = formatBookingDate(input.bookingDate);
  const deadline = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Rome",
  }).format(new Date(input.offerDeadline));
  const service = `${input.slotName.trim()}, ${input.slotStartTime}-${input.slotEndTime}`;
  const subject = `Seats available for ${service} - ${date}`;
  const greeting = `Hello ${input.hikerName.trim()},`;
  const offerDetails =
    `We can offer places for your party of ${input.partySize} on ${date} ` +
    `for ${service}. Accept this offer by ${deadline} (hut local time).`;

  const allocation = input.allocations
    .map(({ tableName, seatsReserved }) =>
      `${tableName}: ${seatsReserved} ${seatsReserved === 1 ? "seat" : "seats"}`,
    )
    .join(", ");
  /** @type {[string, string][]} */
  const details = [
    ["Name", input.hikerName.trim()],
    ["Date", date],
    ["Meal service", service],
    ["Party size", String(input.partySize)],
  ];
  if (allocation) details.push(["Table allocation", allocation]);
  details.push(["Accept by", `${deadline} (hut local time)`]);

  const detailRows = renderBookingDetailRows(details);
  const requirements = [
    ...dietaryRequirementsForEmail(input.dietaryRequirements),
    ...(input.specialRequests?.trim()
      ? [{ label: "Special requests", description: input.specialRequests, hasAllergies: false }]
      : []),
  ];
  const requirementsHtml = renderPartyRequirementsTable(requirements);
  const requirementsText = requirements.length
    ? "\n\nParty requirements:\n" + requirements.map(({ label, description, hasAllergies }) =>
        `- ${label ? `${label}: ` : ""}${hasAllergies ? "[FOOD ALLERGY] " : ""}${description.trim()}`,
      ).join("\n")
    : "";
  const textDetails = details.map(([label, value]) => `${label}: ${value}`).join("\n");

  return {
    to: input.hikerEmail.trim(),
    subject,
    text: `${greeting}\n\n${offerDetails}\n\n${textDetails}${requirementsText}\n\nView offer in My Bookings: ${myBookingsUrl}`,
    html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>You have a table offer</title>
</head>
<body style="margin:0;padding:0;background:#f7f8fa;color:#172c38;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f7f8fa" style="width:100%;background-color:#f7f8fa;">
    <tr>
      <td align="center" bgcolor="#f7f8fa" style="padding:32px 12px;background-color:#f7f8fa;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0"
          style="width:100%;max-width:600px;border-spacing:0;">
          <tr>
            <td align="center" bgcolor="#ffffff"
              style="padding:28px 28px 12px;border-radius:20px 20px 0 0;background:#ffffff;">
              <p style="margin:0 0 20px;color:#172c38;font-size:12px;font-weight:400;letter-spacing:3px;">MOUNTAIN HUT</p>
              <img src="cid:waiting-list-offer-clock" width="60" height="60" alt=""
                style="display:block;width:60px;height:60px;margin:0 auto 16px;border:0;">
              <h1 style="margin:0;color:#172c38;font-size:28px;line-height:1.25;font-weight:600;">
                You have a table offer
              </h1>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="background:#ffffff;padding:28px;border-radius:0 0 20px 20px;font-size:15px;line-height:1.65;">
              <p style="margin:0 0 12px;">${escapeHtml(greeting)}</p>
              <p style="margin:0 0 24px;color:#596873;">
                Seats are being held for your group. Accept the offer to confirm your booking.
              </p>
              <p style="margin:0 0 24px;color:#596873;">
                This offer expires on <strong>${escapeHtml(deadline)} (hut local time)</strong>.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                style="table-layout:fixed;background:#ffffff;border:1px solid #dce2e7;border-radius:12px;border-spacing:0;">
                ${detailRows}
              </table>
              ${requirementsHtml}
              <table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                <tr>
                  <td align="center" bgcolor="#c6531b" style="background-color:#c6531b;border-radius:999px;">
                    <a href="${escapeHtml(myBookingsUrl)}"
                      style="display:inline-block;padding:10px 22px;border-radius:999px;color:#ffffff;font-weight:400;text-decoration:none;font-size:15px;line-height:20px;text-align:center;vertical-align:middle;">
                      View offer
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0;">
                Kind regards,<br>
                <strong>The Mountain Hut team</strong>
              </p>

              <img src="cid:mountain-hut-logo"
                width="84" height="49" alt="Mountain Hut"
                style="display:block;width:84px;height:49px;margin:14px auto 0;border:0;">
            </td>
          </tr>
        </table>

        <p style="margin:18px 0 0;color:#6b7479;font-size:12px;">
          Good food, higher horizons.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`,
  };
}
