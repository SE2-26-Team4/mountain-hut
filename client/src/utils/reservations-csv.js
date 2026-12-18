import { formatMealSlot } from "./format-meal-slot.js";

/** @param {string | number | null | undefined} value */
function csvCell(value) {
  const text = String(value ?? "");
  // Keep spreadsheet formulas from executing when user-provided cells are opened.
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

/**
 * @param {import("../models/models.js").StaffReservationDTO[]} reservations
 * @param {string} bookingDate
 */
export function exportReservationsCsv(reservations, bookingDate) {
  const rows = [
    ["Reference", "Hiker", "Date", "Meal service", "Guests", "Status", "Email", "Phone"],
    ...reservations.map((booking) => [
      `#${booking.id}`, booking.hikerName, booking.bookingDate,
      formatMealSlot(booking) || booking.slotName, booking.partySize, booking.status,
      booking.hikerEmail, booking.hikerPhone,
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `reservations-${bookingDate}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
