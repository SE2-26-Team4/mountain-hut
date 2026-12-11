import { useEffect, useEffectEvent, useRef, useState } from "react";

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
export default function ReservationCancelDialog({ reservation, onClose, onCancelled, onSessionExpired }) {
  const [details, setDetails] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (null),
  );
  const [loadError, setLoadError] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellationPending = useRef(false);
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

  async function confirmCancellation() {
    if (cancellationPending.current) return;

    cancellationPending.current = true;
    setIsCancelling(true);
    setCancelError("");

    try {
      const result = await BookingAPI.cancelStaffBooking(bookingId);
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
      isCancelling={isCancelling}
      errorMessage={cancelError}
      onConfirm={confirmCancellation}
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
