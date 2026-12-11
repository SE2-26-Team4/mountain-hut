import { Alert, Table } from "react-bootstrap";

import { formatMealSlot } from "../../utils/format-meal-slot.js";
import StatusBadge from "../common/StatusBadge.jsx";
import { isBeforeMealSlotStart } from "../../utils/meal-slot-menu.js";

/** @param {ReturnType<typeof import("../../hooks/useStaffReservations.js").default>["results"] & {
 *   onViewDetails: (id: number) => void,
 *   onEdit: (id: number) => void,
 * }} props */
export default function ReservationResults({
  bookingDate,
  isLoading,
  error,
  reservations,
  onViewDetails,
  onEdit,
}) {
  return (
    <section
      className="staff-reservation-results"
      aria-label="Reservation results"
    >
      {!bookingDate && <p role="status">Choose a date to view reservations.</p>}
      {isLoading && <p role="status">Loading reservations…</p>}
      {error && <Alert variant="danger">{error}</Alert>}
      {bookingDate && !isLoading && !error && (
        <>
          <p
            className={
              reservations.length === 0
                ? "staff-search-feedback"
                : "staff-search-feedback staff-reservation-count"
            }
            role="status"
          >
            {reservations.length === 0
              ? "No reservations match the selected filters. Try changing a filter."
              : `${reservations.length} ${reservations.length === 1 ? "reservation" : "reservations"}`}
          </p>
          {reservations.length > 0 && (
            <div className="staff-reservation-table-frame">
              <Table
                className="staff-reservations-table"
                aria-label="Reservations"
              >
                <thead className="staff-reservation-table-heading">
                  <tr>
                    <th scope="col">Hiker</th>
                    <th scope="col">Meal service</th>
                    <th scope="col">Guests</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {reservations.map((booking) => {
                    const isCancelled = booking.status === "cancelled";
                    const phone = booking.hikerPhone?.trim();
                    const dialNumber = phone?.replace(/[^\d+]/g, "");

                    const canEdit =
                      !isCancelled &&
                      isBeforeMealSlotStart({
                        slotDate: booking.bookingDate,
                        startTime: booking.slotStartTime,
                      });

                    return (
                      <tr key={booking.id}>
                        <th scope="row">
                          {booking.hikerName}
                          {booking.hikerEmail && (
                            <small className="staff-reservation-hiker-email">
                              {booking.hikerEmail}
                            </small>
                          )}
                          {phone && dialNumber && /^\+?\d+$/.test(dialNumber) && (
                            <small className="staff-reservation-hiker-email">
                              <a href={`tel:${dialNumber}`}>{phone}</a>
                            </small>
                          )}
                        </th>
                        <td className="staff-reservation-meal-cell">
                          <span
                            className="staff-reservation-mobile-label"
                            aria-hidden="true"
                          >
                            Meal service
                          </span>
                          <span>{formatMealSlot(booking)}</span>
                        </td>
                        <td className="staff-reservation-guests-cell">
                          <span
                            className="staff-reservation-mobile-label"
                            aria-hidden="true"
                          >
                            Guests
                          </span>
                          <span>{booking.partySize}</span>
                        </td>
                        <td className="staff-reservation-status-cell">
                          <span className="cap-slot-status staff-reservation-status">
                            <StatusBadge
                              variant={isCancelled ? "danger" : "success"}
                            >
                              <i
                                className={
                                  isCancelled
                                    ? "bi bi-x-circle-fill"
                                    : "bi bi-check-circle-fill"
                                }
                                aria-hidden="true"
                              />
                              {isCancelled ? "Cancelled" : "Confirmed"}
                            </StatusBadge>
                          </span>
                        </td>
                        <td className="staff-reservation-action-cell">
                          <button
                            type="button"
                            className="cap-outline staff-reservation-details-button"
                            aria-label={
                              canEdit
                                ? `Edit reservation for ${booking.hikerName}, reservation ${booking.id}`
                                : `View details for ${booking.hikerName}, reservation ${booking.id}`
                            }
                            onClick={() =>
                              canEdit
                                ? onEdit(booking.id)
                                : onViewDetails(booking.id)
                            }
                          >
                            {canEdit ? "Edit" : "View details"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
