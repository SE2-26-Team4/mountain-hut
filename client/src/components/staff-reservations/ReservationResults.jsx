import { Alert, Table } from "react-bootstrap";

import { getBookingStatus } from "../../utils/booking-status.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import { isBeforeMealSlotStart } from "../../utils/meal-slot-menu.js";
import { exportReservationsCsv } from "../../utils/reservations-csv.js";
import StatusBadge from "../common/StatusBadge.jsx";

/** @param {ReturnType<typeof import("../../hooks/useStaffReservations.js").default>["results"] & {
 *   onViewDetails: (id: number) => void,
 *   onEdit: (id: number) => void,
 *   onCancel?: (booking: import("../../models/models.js").StaffReservationDTO) => void,
 * }} props */
export default function ReservationResults({
  bookingDate,
  isLoading,
  error,
  reservations,
  onViewDetails,
  onEdit,
  onCancel,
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
          <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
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
              <button
                type="button"
                className="cap-outline"
                onClick={() => exportReservationsCsv(reservations, bookingDate)}
              >
                Export filtered CSV
              </button>
            )}
          </div>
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
                          {phone &&
                            dialNumber &&
                            /^\+?\d+$/.test(dialNumber) && (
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
                          <div className="staff-reservation-actions">
                            <button
                              type="button"
                              className="cap-outline staff-reservation-details-button"
                              aria-label={`View details for ${booking.hikerName}, reservation ${booking.id}`}
                              onClick={() => onViewDetails(booking.id)}
                            >
                              <span className="staff-reservation-action-label">
                                View details
                              </span>
                              <i
                                className="bi bi-eye staff-reservation-action-icon"
                                aria-hidden="true"
                              />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                className="cap-outline staff-reservation-details-button"
                                aria-label={`Edit reservation for ${booking.hikerName}, reservation ${booking.id}`}
                                onClick={() => onEdit(booking.id)}
                              >
                                <span className="staff-reservation-action-label">
                                  Edit
                                </span>
                                <i
                                  className="bi bi-pencil staff-reservation-action-icon"
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                            {onCancel &&
                              booking.status === "confirmed" &&
                              getBookingStatus(booking) === "Upcoming" && (
                                <button
                                  type="button"
                                  className="mh-cancel-booking-button"
                                  aria-label={`Cancel reservation for ${booking.hikerName}, reservation ${booking.id}`}
                                  onClick={() => onCancel(booking)}
                                >
                                  <i
                                    className="bi bi-trash"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                          </div>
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
