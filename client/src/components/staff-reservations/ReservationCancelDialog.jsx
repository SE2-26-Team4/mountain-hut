import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Form } from "react-bootstrap";

import BookingAPI, { BookingApiError } from "../../API/booking-api.js";
import { isAccessDenied } from "../../API/api-request.js";
import CancelBookingModal from "../booking/CancelBookingModal.jsx";

/**
 * @param {{
 *   reservation: import("../../models/models.js").StaffReservationDTO,
 *   onClose: () => void,
 *   onCancelled: (result: import("../../models/models.js").StaffCancellationResultDTO) => void,
 *   onSessionExpired?: () => void,
 * }} props
 */
export default function ReservationCancelDialog({
  reservation,
  onClose,
  onCancelled,
  onSessionExpired,
}) {
  const [details, setDetails] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (
      null
    ),
  );
  const [loadError, setLoadError] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellationPending = useRef(false);
  const reasonGroupId = useId();
  const [requestedBy, setRequestedBy] = useState(
    /** @type {import("../../models/models.js").StaffCancellationRequestDTO["requestedBy"] | null} */ (
      null
    ),
  );
  const endSession = useEffectEvent(() => onSessionExpired?.());
  const bookingId = reservation.id;

  useEffect(() => {
    let active = true;

    async function loadDetails() {
      try {
        const booking = await BookingAPI.getStaffReservation(bookingId);
        if (active) setDetails(booking);
      } catch (error) {
        if (!active) return;

        if (isAccessDenied(error)) {
          endSession();
          return;
        }

        setLoadError("Could not check the reservation requests.");
      }
    }

    void loadDetails();
    return () => {
      active = false;
    };
  }, [bookingId]);

  // [REQUIREMENT] MH-15: Wardens can cancel a reservation.
  async function confirmCancellation() {
    if (cancellationPending.current || !requestedBy) return;

    cancellationPending.current = true;
    setIsCancelling(true);
    setCancelError("");

    try {
      const result = await BookingAPI.cancelStaffBooking(bookingId, {
        requestedBy,
      });
      onCancelled(result);
    } catch (error) {
      if (isAccessDenied(error)) {
        onSessionExpired?.();
        return;
      }

      setCancelError(
        error instanceof BookingApiError
          ? error.message
          : "Could not cancel the reservation. Please try again.",
      );
    } finally {
      cancellationPending.current = false;
      setIsCancelling(false);
    }
  }

  return (
    <CancelBookingModal
      show
      booking={reservation}
      hikerName={reservation.hikerName}
      hikerEmail={reservation.hikerEmail}
      isCancelling={isCancelling}
      errorMessage={cancelError}
      onConfirm={requestedBy ? confirmCancellation : undefined}
      confirmationFields={
        <fieldset className="mb-3" disabled={isCancelling}>
          <legend className="h6 mb-2">Who requested the cancellation?</legend>
          <p className="small text-secondary mb-2">
            {reservation.hikerEmail?.trim()
              ? "Choose who requested the cancellation so the appropriate email can be sent to the hiker."
              : "Choose who requested the cancellation."}
          </p>
          <Form.Check
            type="radio"
            id={`${reasonGroupId}-hiker`}
            name={reasonGroupId}
            label="Requested by the hiker"
            checked={requestedBy === "hiker"}
            onChange={() => setRequestedBy("hiker")}
          />
          <Form.Check
            type="radio"
            id={`${reasonGroupId}-hut`}
            name={reasonGroupId}
            label="Cancelled by Mountain Hut"
            checked={requestedBy === "mountain_hut"}
            onChange={() => setRequestedBy("mountain_hut")}
          />
        </fieldset>
      }
      onHide={onClose}
    >
      {!details && (
        <div className="mh-reservation-detail">
          <dt>Requests</dt>
          <dd role={loadError ? "alert" : "status"}>
            {loadError || "Loading…"}
          </dd>
        </div>
      )}
      {details?.dietaryRequirements?.trim() && (
        <div className="mh-reservation-detail">
          <dt>Dietary requirements</dt>
          <dd>Provided</dd>
        </div>
      )}
      {details?.specialRequests?.trim() && (
        <div className="mh-reservation-detail">
          <dt>Special requests</dt>
          <dd>Provided</dd>
        </div>
      )}
    </CancelBookingModal>
  );
}
