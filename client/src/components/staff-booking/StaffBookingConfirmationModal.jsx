import { useId } from "react";
import { Modal } from "react-bootstrap";

import SuccessCheck from "../common/SuccessCheck.jsx";
import { formatBookingDate } from "../../utils/format-booking-date.js";

/**
 * @param {{
 *   reservation: (
 *     import("../booking/BookingConfirmationModal.jsx").BookingConfirmation &
 *     { hikerName?: string }
 *   ) | null,
 *   onClose: () => void,
 *   updated?: boolean,
 *   emailMessage?: string,
 *   emailFailed?: boolean,
 *   onResendEmail?: () => void,
 *   isResendingEmail?: boolean,
 * }} props
 */
export default function StaffBookingConfirmationModal({
  reservation,
  onClose,
  updated = false,
  emailMessage,
  emailFailed = false,
  onResendEmail,
  isResendingEmail = false,
}) {
  const titleId = useId();

  if (!reservation) return null;

  const confirmationMessage = reservation.emailSent
    ? reservation.emailRecipient
      ? `The confirmation email was sent successfully to ${reservation.emailRecipient}.`
      : "The confirmation email was sent successfully."
    : reservation.emailRecipient
      ? "The confirmation email could not be sent."
      : "No email address is available for this reservation.";

  const showEmailError =
    emailFailed ||
    (!updated && !reservation.emailSent && Boolean(reservation.emailRecipient));

  const details = [
    ["Reservation number", `#${reservation.id}`],
    ["Date", formatBookingDate(reservation.bookingDate)],
    ["Meal service", reservation.mealName],
    [
      "Time",
      reservation.startTime && reservation.endTime
        ? `${reservation.startTime} – ${reservation.endTime}`
        : "—",
    ],
    ["Guests", reservation.partySize],
  ];

  if (reservation.dietaryRequirements?.trim()) {
    details.push(["Dietary requirements", "Received"]);
  }

  if (reservation.specialRequests?.trim()) {
    details.push(["Special requests", "Received"]);
  }

  return (
    <Modal
      show
      centered
      scrollable
      aria-labelledby={titleId}
      onHide={() => {
        if (!isResendingEmail) onClose();
      }}
    >
      <Modal.Body className="text-center p-4">
        <SuccessCheck />

        <h2 id={titleId} className="h4 mt-3">
          {updated ? "Reservation updated" : "Reservation created"}
        </h2>

        {reservation.hikerName && (
          <p className="fw-semibold mb-2">{reservation.hikerName}</p>
        )}

        {reservation.emailRecipient && (updated || !reservation.emailSent) && (
          <p className="text-body-secondary mb-2">
            {reservation.emailRecipient}
          </p>
        )}

        <p
          className={
            showEmailError ? "text-danger mb-2" : "text-body-secondary mb-2"
          }
          role="status"
        >
          {isResendingEmail
            ? "Sending email…"
            : (emailMessage ?? confirmationMessage)}
        </p>

        {onResendEmail && (
          <button
            type="button"
            className="cap-outline"
            onClick={onResendEmail}
            disabled={isResendingEmail}
          >
            {isResendingEmail ? "Sending…" : "Try sending again"}
          </button>
        )}

        <dl className="mh-reservation-summary text-start mt-3 mb-0">
          {details.map(([label, value]) => (
            <div key={label} className="mh-reservation-detail">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Modal.Body>

      <Modal.Footer>
        <button
          type="button"
          className="cap-primary w-100 d-flex align-items-center justify-content-center"
          onClick={onClose}
          disabled={isResendingEmail}
        >
          Done
        </button>
      </Modal.Footer>
    </Modal>
  );
}
