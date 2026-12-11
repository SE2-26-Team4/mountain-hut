import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";
import StaffBookingConfirmationModal from "../staff-booking/StaffBookingConfirmationModal.jsx";

const emailFeedback = {
  accepted: "The email provider accepted the notification.",
  skipped: "No email address is available for this reservation.",
  failed: "The notification email could not be sent.",
};

/**
 * @param {{ onSessionExpired?: () => void }} props - onSessionExpired runs
 *   when the server no longer accepts the staff session.
 */
export default function StaffReservations({ onSessionExpired }) {
  const { filters, results, applySavedReservation } = useStaffReservations({
    onSessionExpired,
  });
  const [detailsId, setDetailsId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editId, setEditId] = useState(/** @type {number | null} */ (null));
  const [confirmation, setConfirmation] = useState(
    /** @type {(
     *   import("../booking/BookingConfirmationModal.jsx").BookingConfirmation &
     *   {
     *     hikerName?: string,
     *     emailOutcome: import("../../models/models.js").ReservationEditEmailOutcome
     *   }
     * ) | null} */ (null),
  );
  return (
    <>
      <ReservationFilters {...filters} />
      <ReservationResults
        {...results}
        onViewDetails={setDetailsId}
        onEdit={setEditId}
      />

      {detailsId !== null && (
        <ReservationDetailsModal
          key={detailsId}
          bookingId={detailsId}
          onClose={() => setDetailsId(null)}
          onSessionExpired={onSessionExpired}
        />
      )}

      {editId !== null && (
        <ReservationEditDialog
          key={editId}
          bookingId={editId}
          onClose={() => setEditId(null)}
          onSessionExpired={onSessionExpired}
          onSaved={(booking, emailOutcome, emailRecipient) => {
            const row = results.reservations.find(
              ({ id }) => id === booking.id,
            );

            applySavedReservation(booking);
            setEditId(null);
            setConfirmation({
              id: booking.id,
              hikerName: row?.hikerName,
              bookingDate: booking.bookingDate,
              mealName: row?.slotName ?? booking.slotName ?? "Meal service",
              startTime: row?.slotStartTime ?? booking.slotStartTime ?? "",
              endTime: row?.slotEndTime ?? booking.slotEndTime ?? "",
              partySize: booking.partySize,
              dietaryRequirements: booking.dietaryRequirements,
              specialRequests: booking.specialRequests,
              emailSent: emailOutcome === "accepted",
              emailRecipient,
              emailOutcome,
            });
          }}
        />
      )}
      {confirmation && (
        <StaffBookingConfirmationModal
          reservation={confirmation}
          updated
          emailMessage={emailFeedback[confirmation.emailOutcome]}
          emailFailed={confirmation.emailOutcome === "failed"}
          onClose={() => setConfirmation(null)}
        />
      )}
    </>
  );
}
