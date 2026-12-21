import {
  escapeHtml,
  formatBookingDate,
} from "./booking-confirmation-content.js";

/**
 * Data types used to prepare the email sent when a menu changes.
 *
 * @typedef {Awaited<ReturnType<
 *   typeof import('../dao/booking-dao.js').listStaffReservations
 * >>[number]} StaffReservation
 */

/**
 * Reservation and menu needed to build the email.
 *
 * @typedef {Object} MenuUpdateEmailInput
 * @property {Pick<StaffReservation,
 *   'id' | 'slotId' | 'bookingDate' | 'slotName' | 'slotStartTime' |
 *   'slotEndTime' | 'hikerName' | 'hikerEmail' | 'partySize'
 * >} reservation
 * @property {{ content: string, detailsJson?: string }} menu
 * @property {"published" | "updated"} [menuEvent]
 */

/**
 * Prepared email content passed to the sending service.
 *
 * @typedef {Object} MenuUpdateEmail
 * @property {string} to
 * @property {string} subject
 * @property {string} html
 * @property {string} text
 */

/* MENU FORMATTING */

// The menu editor offers bold, italic, item lists and sub-items (MH-10).
const LIST_ITEM = /^(\s*)[-*+]\s+(\S.*)?$/;
const HEADING_MARKER = /^#{1,6}\s+/;
const ESCAPED_CHARACTER = /\\([!-/:-@[-`{-~])/g;
const PROTECTED_CHARACTER = /[-]/g;

/**
 * Moves characters escaped with a backslash, such as "\*", to the Unicode
 * Private Use Area, so the emphasis rules leave them alone.
 *
 * @param {string} text
 * @returns {string}
 */
function protectEscapes(text) {
  return text.replace(ESCAPED_CHARACTER, (_, character) =>
    String.fromCodePoint(0xe000 + character.codePointAt(0)),
  );
}

/**
 * Restores the characters hidden by protectEscapes.
 *
 * @param {string} text
 * @param {(character: string) => string} [format]
 * @returns {string}
 */
function restoreEscapes(text, format = (character) => character) {
  return text.replace(PROTECTED_CHARACTER, (character) =>
    format(
      String.fromCodePoint(
        /** @type {number} */ (character.codePointAt(0)) - 0xe000,
      ),
    ),
  );
}

/**
 * Applies a formatter to **bold** and *italic* runs (underscores also work).
 *
 * @param {string} text
 * @param {{ bold: (value: string) => string, italic: (value: string) => string }} format
 * @returns {string}
 */
function formatEmphasis(text, { bold, italic }) {
  return text
    .replace(/\*\*(\S(?:.*?\S)?)\*\*|__(\S(?:.*?\S)?)__/g, (_, star, line) =>
      bold(star ?? line),
    )
    .replace(
      /\*(\S(?:.*?\S)?)\*|(?<![\p{L}\p{N}])_(\S(?:.*?\S)?)_(?![\p{L}\p{N}])/gu,
      (_, star, line) => italic(star ?? line),
    );
}

/**
 * Splits the menu into lines, recognising list items and their nesting.
 * A null entry marks a blank line between paragraphs.
 *
 * @param {string} content
 * @returns {Array<{ depth: number, isItem: boolean, text: string } | null>}
 */
function parseMenuLines(content) {
  return content.split(/\r\n|\r|\n/).map((line) => {
    if (!line.trim()) {
      return null;
    }

    const item = LIST_ITEM.exec(line);

    if (item) {
      const indent = item[1].replaceAll("\t", "  ").length;

      return {
        depth: Math.floor(indent / 2),
        isItem: true,
        text: (item[2] ?? "").trim(),
      };
    }

    return {
      depth: 0,
      isItem: false,
      text: line.trim().replace(HEADING_MARKER, ""),
    };
  });
}

/**
 * Formats the menu for the plain-text body, removing the formatting marks.
 *
 * @param {string} content
 * @returns {string}
 */
function formatMenuText(content) {
  return parseMenuLines(content)
    .map((line) => {
      if (line === null) {
        return "";
      }

      const text = restoreEscapes(
        formatEmphasis(protectEscapes(line.text), {
          bold: (value) => value,
          italic: (value) => value,
        }),
      );

      return line.isItem ? `${"  ".repeat(line.depth)}- ${text}` : text;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Formats the menu as escaped HTML paragraphs, indenting list items.
 *
 * @param {string} content
 * @returns {string}
 */
function formatMenuHtml(content) {
  /** @type {string[]} */
  const paragraphs = [];
  let followsBlankLine = false;

  for (const line of parseMenuLines(content)) {
    if (line === null) {
      followsBlankLine = paragraphs.length > 0;
      continue;
    }

    const html = restoreEscapes(
      formatEmphasis(escapeHtml(protectEscapes(line.text)), {
        bold: (value) => `<strong>${value}</strong>`,
        italic: (value) => `<em>${value}</em>`,
      }),
      escapeHtml,
    );

    const marginTop = followsBlankLine ? 12 : 0;
    const marginLeft = line.isItem ? 18 * line.depth : 0;
    const bullet = line.isItem ? "&bull;&nbsp;" : "";

    paragraphs.push(
      `<p style="margin:${marginTop}px 0 4px ${marginLeft}px;">${bullet}${html}</p>`,
    );
    followsBlankLine = false;
  }

  return paragraphs.join("\n");
}

/* VALIDATION */

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Rejects missing data before building the email.
 *
 * @param {MenuUpdateEmailInput} input
 */
function validateInput({ reservation, menu }) {
  if (
    !isNonEmptyString(reservation?.hikerEmail) ||
    !isNonEmptyString(reservation.hikerName)
  ) {
    throw new Error("Hiker name and email are required.");
  }

  if (
    !Number.isSafeInteger(reservation.id) ||
    reservation.id <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(reservation.bookingDate) ||
    !Number.isSafeInteger(reservation.partySize) ||
    reservation.partySize <= 0
  ) {
    throw new Error("Booking ID, date and party size are required.");
  }

  if (
    !isNonEmptyString(reservation.slotName) ||
    !isNonEmptyString(reservation.slotStartTime) ||
    !isNonEmptyString(reservation.slotEndTime)
  ) {
    throw new Error("Meal service name and times are required.");
  }

  if (!isNonEmptyString(menu?.content)) {
    throw new Error("The updated menu is required.");
  }
}

/* BUILD */

/**
 * Prepares the email that tells the holder of a confirmed reservation that
 * the menu of their meal slot has changed. The sender is configured by the
 * email service.
 *
 * @param {MenuUpdateEmailInput} input
 * @returns {MenuUpdateEmail}
 */
export function buildMenuUpdateEmail(input) {
  validateInput(input);

  const { reservation, menu, menuEvent = "updated" } = input;
  const published = menuEvent === "published";
  const title = published
    ? "The menu for your reservation is now available"
    : "The menu for your reservation has changed";
  const menuHeading = published ? "Menu" : "Updated menu";
  const menuLabel = published ? "View menu" : "View updated menu";
  const clientOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";

  const menuUrl = new URL("/menu", clientOrigin);
  menuUrl.searchParams.set("slotId", String(reservation.slotId));

  const reservationUrl = new URL("/my-bookings", clientOrigin);
  reservationUrl.searchParams.set("bookingId", String(reservation.id));
  const recipient = /** @type {string} */ (reservation.hikerEmail).trim();
  const hikerName = reservation.hikerName.trim();
  const reference = `#${reservation.id}`;
  const date = formatBookingDate(reservation.bookingDate);
  const slotName = reservation.slotName.trim();
  const service = `${slotName}, ${reservation.slotStartTime}-${reservation.slotEndTime}`;

  /** @type {[string, string | number][]} */
  const details = [
    ["Booking reference", reference],
    ["Date", date],
    ["Meal service", service],
    ["Party size", reservation.partySize],
  ];

  if (menu.detailsJson !== undefined) {
    const menuDetails = JSON.parse(menu.detailsJson);
    if (menuDetails?.type !== "Set menu" && menuDetails?.type !== "À la carte") {
      throw new Error("The updated menu type is invalid.");
    }
    details.push(["Menu type", menuDetails.type]);
  }

  const greeting = `Hello ${hikerName},`;
  // [REQUIREMENT] MH-14: The email gives the updated menu, so the hiker can
  // re-plan the trip.
  const intro =
    "Please review the menu and its allergen information. If anyone in your party has a food allergy or intolerance, please contact the hut before your visit so we can discuss suitable options.";
  const closing = `Please quote booking reference ${reference} if you need to contact the hut.`;

  const text = [
    greeting,
    "",
    title,
    "",
    intro,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
    "",
    `${menuHeading}:`,
    formatMenuText(menu.content),
    "",
    `${menuLabel}: ${menuUrl.toString()}`,
    `View reservation: ${reservationUrl.toString()}`,
    "",
    closing,
    "",
    "See you soon,",
    "The Mountain Hut team",
  ].join("\n");

  const detailRows = details
    .map(
      ([label, value]) => `
      <tr>
        <th style="padding:14px 18px;text-align:left;vertical-align:top;width:40%;font-size:14px;font-weight:400;color:#596873;border-bottom:1px solid #e3e3de;">
          ${escapeHtml(label)}
        </th>
        <td style="padding:14px 18px;text-align:left;vertical-align:top;font-size:14px;font-weight:500;border-bottom:1px solid #e3e3de;overflow-wrap:anywhere;">
          ${escapeHtml(value)}
        </td>
      </tr>
    `,
    )
    .join("");

  const statusIcon = published ? "booking-success-check" : "menu-update-warning";
  const statusIconHtml = `
              <table role="presentation" align="center" cellpadding="0" cellspacing="0"
                style="margin:0 auto 16px;">
                <tr>
                  <td align="center" valign="middle">
                    <img src="cid:${statusIcon}" width="60" height="60"
                      alt="" style="display:block;width:60px;height:60px;border:0;">
                  </td>
                </tr>
              </table>
`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f7f8fa;color:#172c38;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">
    ${escapeHtml(title)} · Booking ${escapeHtml(reference)}
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
    bgcolor="#f7f8fa" style="width:100%;background-color:#f7f8fa;">
    <tr>
      <td align="center" bgcolor="#f7f8fa"
        style="padding:32px 12px;background-color:#f7f8fa;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0"
          style="width:100%;max-width:600px;border-spacing:0;">

          <tr>
            <td align="center" bgcolor="#ffffff"
              style="padding:28px 28px 12px;border-radius:20px 20px 0 0;background:#ffffff;">
              <p style="margin:0 0 20px;color:#172c38;font-size:12px;font-weight:400;letter-spacing:3px;">
                MOUNTAIN HUT
              </p>
${statusIconHtml}
              <h1 style="margin:0;color:#172c38;font-size:28px;line-height:1.25;font-weight:600;">
                ${escapeHtml(title)}
              </h1>
            </td>
          </tr>

          <tr>
            <td bgcolor="#ffffff"
              style="background:#ffffff;padding:28px;border-radius:0 0 20px 20px;font-size:15px;line-height:1.65;">
              <p style="margin:0 0 12px;">
                ${escapeHtml(greeting)}
              </p>
              <p style="margin:0 0 24px;color:#596873;">
                ${escapeHtml(intro)}
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                style="table-layout:fixed;background:#ffffff;border:1px solid #dce2e7;border-radius:12px;border-spacing:0;">
                ${detailRows}
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                style="margin-top:16px;table-layout:fixed;background:#ffffff;border:1px solid #dce2e7;border-radius:12px;border-spacing:0;">
                <tr>
                  <td style="padding:14px 18px;text-align:left;vertical-align:top;font-size:14px;line-height:1.6;color:#172c38;overflow-wrap:anywhere;word-wrap:break-word;">
                    <div style="margin-bottom:8px;color:#596873;">${escapeHtml(menuHeading)}</div>
                    ${formatMenuHtml(menu.content)}
                  </td>
                </tr>
              </table>

              <table role="presentation" align="center" cellpadding="0" cellspacing="0"
                style="margin-top:24px;">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(menuUrl.toString())}"
                      style="display:inline-block;padding:10px 22px;background:#c6531b;border-radius:999px;color:#ffffff;font-weight:400;text-decoration:none;font-size:15px;line-height:20px;text-align:center;vertical-align:middle;">
                      ${escapeHtml(menuLabel)}
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-top:12px;">
                    <a href="${escapeHtml(reservationUrl.toString())}" style="color:#c6531b;">
                      View reservation
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0;color:#596873;font-size:14px;">
                ${escapeHtml(closing)}
              </p>
              <p style="margin:0;">
                See you soon,<br>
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
</html>`;

  return {
    to: recipient,
    subject: `Menu ${published ? "available" : "updated"} for booking ${reference} - ${slotName}, ${date}`,
    html,
    text,
  };
}
