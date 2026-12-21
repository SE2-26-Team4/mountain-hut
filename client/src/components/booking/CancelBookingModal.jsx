import { Button, Modal, Spinner } from "react-bootstrap";

import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatCount } from "../../utils/format-count.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import CancellationMark from "../common/CancellationMark.jsx";
import ModalActionError from "../common/ModalActionError.jsx";

/**
 * @typedef {import('../../models/models.js').BookingDTO} BookingDTO
 */

// [REQUIREMENT] MH-08: Hikers can cancel their own bookings.
// [REQUIREMENT] MH-15: Wardens can cancel a reservation.
/**
 * Prompts hikers and wardens to confirm a reservation cancellation
 * (MH-08, MH-15).
 *
 * @param {Object} props
 * @param {boolean} props.show
 * @param {Pick<BookingDTO, "id" | "bookingDate" | "slotName" | "slotStartTime" | "slotEndTime" | "partySize"> | null} props.booking
 * @param {string} [props.hikerName]
 * @param {string | null} [props.hikerEmail]
 * @param {import("react").ReactNode} [props.children]
 * @param {import("react").ReactNode} [props.confirmationFields]
 * @param {boolean} props.isCancelling
 * @param {string} props.errorMessage
 * @param {() => void} [props.onConfirm]
 * @param {() => void} props.onHide
 * @param {() => void} [props.onExited]
 */
export default function CancelBookingModal({
  show,
  booking,
  hikerName,
  hikerEmail,
  children,
  confirmationFields,
  isCancelling,
  errorMessage,
  onConfirm,
  onHide,
  onExited,
}) {
  const isStaff = hikerName !== undefined;
  const bookingLabel = isStaff ? "reservation" : "booking";
  const email = hikerEmail?.trim();
  const staffEmailMessage = email
    ? `The system will attempt to send a cancellation email to ${email}.`
    : "No cancellation email will be sent because the hiker has no email address.";

  const handleHide = () => {
    if (!isCancelling) onHide();
  };

  return (
    <Modal
      show={show}
      onHide={handleHide}
      onExited={onExited}
      backdrop={isCancelling ? "static" : true}
      keyboard={!isCancelling}
      centered
      scrollable
      className={isStaff ? "staff-reservation-cancel-modal" : undefined}
      contentClassName="mh-reservation-modal"
      aria-labelledby="cancel-booking-title"
    >
      <Modal.Header
        closeButton={!isCancelling}
        className="mh-reservation-header mh-reservation-header-centered position-relative z-3 border-bottom pb-3"
      >
        <div className="flex-grow-1 text-center">
          <CancellationMark />

          <Modal.Title
            id="cancel-booking-title"
            className="mh-reservation-title mt-3"
          >
            {booking ? `Cancel ${bookingLabel} #${booking.id}?` : `Cancel ${bookingLabel}?`}
          </Modal.Title>
        </div>
        <ModalActionError message={errorMessage} />
      </Modal.Header>

      <Modal.Body>
        {booking && (
          <>
            {isStaff ? (
              <dl className="mh-reservation-summary mb-3">
                {[
                  ["Hiker", hikerName],
                  ["Reservation number", `#${booking.id}`],
                  ["Date", formatBookingDate(booking.bookingDate)],
                  ["Meal slot", formatMealSlot(booking) ?? "Meal details unavailable"],
                  ["Party size", formatCount(booking.partySize, "guest")],
                ].map(([label, value]) => (
                  <div key={label} className="mh-reservation-detail">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                {children}
              </dl>
            ) : (
              <dl className="mb-3">
                <dt className="fw-semibold">Date</dt>
                <dd>{formatBookingDate(booking.bookingDate)}</dd>

                {/* A hiker can book lunch and dinner on the same date. */}
                <dt className="fw-semibold">Meal slot</dt>
                <dd>{formatMealSlot(booking) ?? "Meal details unavailable"}</dd>

                <dt className="fw-semibold">Party size</dt>
                <dd className="mb-0">
                  {formatCount(booking.partySize, "guest")}
                </dd>
              </dl>
            )}

            {confirmationFields}

            <p className="text-secondary mb-0">
              {isStaff
                ? `The seats will be released. ${staffEmailMessage}`
                : "Your seats will be released for other guests and you will receive a cancellation email."}
              {" "}This action cannot be undone.
            </p>
            {isStaff && (
              <p className="text-secondary mt-2 mb-0">
                If the freed seats fit a party on the waiting list, the system will
                create a table offer and attempt to notify the hiker by email.
              </p>
            )}
          </>
        )}
      </Modal.Body>

      <Modal.Footer
        className={`justify-content-end${isStaff ? "" : " mh-hiker-cancel-footer"}`}
      >
        <Button
          type="button"
          variant="outline-secondary"
          className={isStaff ? "cap-outline mh-staff-modal-action" : undefined}
          onClick={handleHide}
          disabled={isCancelling}
        >
          Keep {bookingLabel}
        </Button>
        <Button
          type="button"
          variant="danger"
          className={isStaff ? "cap-primary mh-staff-modal-action mh-staff-modal-danger" : undefined}
          onClick={onConfirm}
          disabled={isCancelling || !booking || !onConfirm}
        >
          {isCancelling && (
            <Spinner
              as="span"
              animation="border"
              size="sm"
              className="me-2"
              aria-hidden="true"
            />
          )}
          {isCancelling ? "Cancelling…" : `Cancel ${bookingLabel}`}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
