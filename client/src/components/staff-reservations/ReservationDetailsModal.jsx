import { useEffect, useEffectEvent, useState } from "react";
import { Alert, Modal } from "react-bootstrap";

import { isAccessDenied } from "../../API/api-request.js";
import BookingAPI from "../../API/booking-api.js";
import { readBookingRequests } from "../../utils/booking-requirements.js";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import StatusBadge from "../common/StatusBadge.jsx";

/**
 * @param {{
 *   bookingId: number,
 *   onClose: () => void,
 *   onSessionExpired?: () => void,
 * }} props
 */
export default function ReservationDetailsModal({
  bookingId,
  onClose,
  onSessionExpired,
}) {
  const [details, setDetails] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (
      null
    ),
  );
  const [error, setError] = useState("");
  const endSession = useEffectEvent(() => onSessionExpired?.());

  useEffect(() => {
    let active = true;
    BookingAPI.getStaffReservation(bookingId)
      .then((booking) => {
        if (active) setDetails(booking);
      })
      .catch((loadError) => {
        if (!active) return;

        if (isAccessDenied(loadError)) {
          endSession();
          return;
        }

        setError("Could not load reservation details.");
      });
    return () => {
      active = false;
    };
  }, [bookingId]);

  const isCancelled = details?.status === "cancelled";
  const requests = readBookingRequests(
    details?.specialRequests ?? "",
    details?.dietaryRequirements ?? "",
  );

  return (
    <Modal
      show
      centered
      scrollable
      onHide={onClose}
      className="staff-reservation-details-modal"
      aria-labelledby="reservation-details-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="reservation-details-title">
          Reservation details
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <Alert variant="danger">{error}</Alert>}
        {!details && !error && (
          <p role="status">Loading reservation details…</p>
        )}

        {details && (
          <>
            <div className="staff-reservation-summary">
              <div className="staff-reservation-summary-heading">
                <div className="staff-reservation-summary-value">
                  {details.hikerName}
                </div>

                <span className="cap-slot-status staff-reservation-status">
                  <StatusBadge variant={isCancelled ? "danger" : "success"}>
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
              </div>

              <dl className="staff-reservation-summary-facts">
                <div>
                  <dt className="staff-reservation-summary-label">Date</dt>
                  <dd>{formatBookingDate(details.bookingDate)}</dd>
                </div>
                <div>
                  <dt className="staff-reservation-summary-label">
                    Meal service
                  </dt>
                  <dd>{formatMealSlot(details)}</dd>
                </div>
              </dl>
            </div>

            <dl className="staff-reservation-detail-fields staff-reservation-guest-count">
              <div>
                <dt>Guests</dt>
                <dd>{details.partySize}</dd>
              </div>
            </dl>

            <details className="staff-edit-reservation-allocation staff-reservation-allocation-disclosure">
              <summary
                id="reservation-table-history"
                className="link-primary small"
              >
                {isCancelled ? "Previous table allocation" : "Assigned tables"}
              </summary>

              {details.allocations.length === 0 ? (
                <p className="mb-0">No table allocation recorded.</p>
              ) : (
                <div className="table-responsive cap-occupancy-table-frame staff-reservation-allocation-frame">
                  <table
                    className="table cap-occupancy-table align-middle mb-0"
                    aria-labelledby="reservation-table-history"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Table</th>
                        <th scope="col" className="text-center">
                          {isCancelled
                            ? "Seats previously assigned"
                            : "Seats assigned"}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {details.allocations.map(
                        ({ tableId, tableName, seatsReserved }) => (
                          <tr key={tableId}>
                            <th scope="row">{tableName}</th>
                            <td className="text-center">{seatsReserved}</td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </details>

            <dl className="staff-reservation-detail-fields mb-0">
              <div>
                <dt>Dietary requirements</dt>
                <dd>
                  {requests.dietaryRequirements.length === 0 ? (
                    "None recorded"
                  ) : (
                    <ul className="mb-0 ps-3">
                      {requests.dietaryRequirements.map(
                        (requirement, index) => (
                          <li key={index}>
                            {requirement.hasAllergies && (
                              <strong>Food allergy: </strong>
                            )}
                            {requirement.description ||
                              "No description recorded"}
                          </li>
                        ),
                      )}
                    </ul>
                  )}
                </dd>
              </div>
              <div>
                <dt>Special requests</dt>
                <dd>{requests.special || "None recorded"}</dd>
              </div>
            </dl>
          </>
        )}
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-outline" onClick={onClose}>
          Close
        </button>
      </Modal.Footer>
    </Modal>
  );
}
