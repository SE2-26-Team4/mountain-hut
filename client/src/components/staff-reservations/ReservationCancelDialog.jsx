import { useEffect, useEffectEvent, useState } from "react";

import BookingAPI from "../../API/booking-api.js";
import { isAccessDenied } from "../../API/api-request.js";
import CancelBookingModal from "../booking/CancelBookingModal.jsx";

/**
 * @param {{
 *   reservation: import("../../models/models.js").StaffReservationDTO,
 *   onClose: () => void,
 *   onSessionExpired?: () => void,
 * }} props
 */
export default function ReservationCancelDialog({ reservation, onClose, onSessionExpired }) {
  const [details, setDetails] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (null),
  );
  const [loadError, setLoadError] = useState("");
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

  return (
    <CancelBookingModal
      show
      booking={reservation}
      hikerName={reservation.hikerName}
      isCancelling={false}
      errorMessage=""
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
