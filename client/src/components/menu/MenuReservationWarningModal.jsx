import { useId } from "react";
import { Modal } from "react-bootstrap";
import { Link } from "react-router-dom";

import MealSlotSummary from "../capacity/MealSlotSummary.jsx";
import WarningMark from "../common/WarningMark.jsx";

/**
 * @param {{
 *   impact: import("../../models/models.js").MenuReservationImpactDTO,
 *   hasMenu: boolean,
 *   slot: import("../../models/models.js").MealSlotDTO,
 *   onClose: () => void,
 *   onContinue: () => void,
 * }} props
 */
export default function MenuReservationWarningModal({
  impact,
  hasMenu,
  slot,
  onClose,
  onContinue,
}) {
  const titleId = useId();
  const { confirmedReservations, reservationsWithEmail } = impact;
  const missingAddresses = confirmedReservations - reservationsWithEmail;
  const reservationFilters = new URLSearchParams({
    bookingDate: slot.slotDate,
    slotId: String(slot.id),
    status: "confirmed",
  });

  return (
    <Modal show centered scrollable aria-labelledby={titleId} onHide={onClose}>
      <Modal.Header className="justify-content-center text-center p-4">
        <div>
          <WarningMark triangle />

          <h2 id={titleId} className="h4 mt-3 mb-0">
            {hasMenu
              ? "Edit menu for a booked meal slot?"
              : "Add menu to a booked meal slot?"}
          </h2>
        </div>
      </Modal.Header>

      <Modal.Body>
        <MealSlotSummary slot={slot} />
        <section className="staff-reservation-summary mh-staff-modal-summary text-start">
          <h3 className="h6">Affected reservations</h3>
          <dl className="mb-0">
            <div className="d-flex justify-content-between gap-3">
              <dt className="staff-reservation-summary-label fw-normal">
                Confirmed reservations
              </dt>
              <dd>{confirmedReservations}</dd>
            </div>
            <div className="d-flex justify-content-between gap-3">
              <dt className="staff-reservation-summary-label fw-normal">
                With an email address
              </dt>
              <dd>{reservationsWithEmail}</dd>
            </div>
            <div className="d-flex justify-content-between gap-3">
              <dt className="staff-reservation-summary-label fw-normal">
                Without an email address
              </dt>
              <dd>{missingAddresses}</dd>
            </div>
          </dl>
          <p className="small mt-2 mb-0">
            <Link
              className="link-primary"
              to={`/staff/reservations?${reservationFilters.toString()}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              View affected reservations (opens in a new tab)
            </Link>
          </p>
        </section>

        <p className="small text-body-secondary mb-2">
          {reservationsWithEmail === 0
            ? "None of these reservations has an email address."
            : hasMenu
              ? "If you save changes, a menu update email will be sent to the reservation holders with an email address."
              : "When you publish this menu, a menu confirmation email will be sent to the reservation holders with an email address."}
        </p>

        <p className="small text-body-secondary mb-2">
          Remember to review dietary requirements on confirmed reservations
          before adding or changing ingredients or allergens.
        </p>
      </Modal.Body>

      <Modal.Footer>
        <button
          type="button"
          className="cap-outline mh-staff-modal-action"
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="cap-primary mh-staff-modal-action"
          onClick={onContinue}
        >
          {hasMenu ? "Continue to edit" : "Continue to add menu"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}
