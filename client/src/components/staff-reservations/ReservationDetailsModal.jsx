import { useEffect, useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";

import BookingAPI from "../../API/booking-api.js";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";

/** @param {{ bookingId: number, onClose: () => void }} props */
export default function ReservationDetailsModal({ bookingId, onClose }) {
  const [details, setDetails] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (null),
  );
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    BookingAPI.getStaffReservation(bookingId)
      .then((booking) => {
        if (active) setDetails(booking);
      })
      .catch(() => {
        if (active) setError("Could not load reservation details.");
      });
    return () => { active = false; };
  }, [bookingId]);

  return (
    <Modal show centered scrollable onHide={onClose} aria-labelledby="reservation-details-title">
      <Modal.Header closeButton>
        <Modal.Title id="reservation-details-title">Reservation details</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <Alert variant="danger">{error}</Alert>}
        {!details && !error && <p role="status">Loading reservation details…</p>}
        {details && (
          <>
            <div className="staff-reservation-summary">
              <small className="staff-reservation-summary-label">Selected reservation</small>
              <div className="staff-reservation-summary-value">
                {details.hikerName} · {formatBookingDate(details.bookingDate)}
                {" · "}{formatMealSlot(details)}
              </div>
            </div>
            <dl className="staff-reservation-details">
              <dt>Guests</dt>
              <dd>{details.partySize}</dd>
              <dt>Status</dt>
              <dd>{details.status === "cancelled" ? "Cancelled" : "Confirmed"}</dd>
              <dt>Dietary requirements</dt>
              <dd>{details.dietaryRequirements || "None recorded"}</dd>
              <dt>Special requests</dt>
              <dd>{details.specialRequests || "None recorded"}</dd>
              <dt>Assigned tables</dt>
              <dd>
                {details.allocations.length === 0 ? "No assigned tables" : (
                  <ul className="staff-reservation-table-list">
                    {details.allocations.map((table) => (
                      <li key={table.tableId}>
                        {table.tableName} · {table.seatsReserved} reserved
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </dl>
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onClose}>Close</Button>
      </Modal.Footer>
    </Modal>
  );
}
