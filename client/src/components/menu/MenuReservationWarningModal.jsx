import { useId } from "react";
import { Modal } from "react-bootstrap";
import { Link } from "react-router-dom";

import WarningMark from "../common/WarningMark.jsx";
import { formatCount } from "../../utils/format-count.js";

/**
 * @param {{
 *   impact: import("../../models/models.js").MenuReservationImpactDTO,
 *   hasMenu: boolean,
 *   bookingDate: string,
 *   slotId: number,
 *   onClose: () => void,
 *   onContinue: () => void,
 * }} props
 */
export default function MenuReservationWarningModal({
  impact,
  hasMenu,
  bookingDate,
  slotId,
  onClose,
  onContinue,
}) {
  const titleId = useId();
  const { confirmedReservations, reservationsWithEmail } = impact;
  const missingAddresses = confirmedReservations - reservationsWithEmail;
  const reservationFilters = new URLSearchParams({
    bookingDate,
    slotId: String(slotId),
    status: "confirmed",
  });

  return (
    <Modal show centered scrollable aria-labelledby={titleId} onHide={onClose}>
      <Modal.Body className="text-center p-4">
        <WarningMark />

        <h2 id={titleId} className="h4 mt-3">
          {hasMenu
            ? "Edit menu for a booked meal slot?"
            : "Add menu to a booked meal slot?"}
        </h2>

        <p className="fw-semibold mb-2">
          {formatCount(confirmedReservations, "confirmed reservation")}
        </p>

        <p className="text-body-secondary mb-2">
          {reservationsWithEmail} with an email address · {missingAddresses}{" "}
          without
        </p>

        <p className="mb-2">
          {reservationsWithEmail === 0
            ? "None of these reservations has an email address."
            : hasMenu
              ? "If you save changes, a menu update email will be sent to the reservation holders with an email address."
              : "When you publish this menu, a menu confirmation email will be sent to the reservation holders with an email address."}
        </p>

        <p className="mb-2">
          To review contact details and dietary requirements,{" "}
          <Link
            to={`/staff/reservations?${reservationFilters.toString()}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            open all confirmed reservations for this meal slot in a new tab
          </Link>
          .
        </p>

        <p className="text-body-secondary mb-0">
          Review any dietary requirements on the confirmed reservations when
          adding or changing ingredients or allergens.
        </p>
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="cap-primary" onClick={onContinue}>
          {hasMenu ? "Continue to edit" : "Continue to add menu"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}
