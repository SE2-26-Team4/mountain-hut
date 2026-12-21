import { useState } from "react";

import { isAccessDenied } from "../../API/api-request.js";
import BookingAPI from "../../API/booking-api.js";
import useStaffReservations from "../../hooks/useStaffReservations.js";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";
import StaffBookingConfirmationModal from "../staff-booking/StaffBookingConfirmationModal.jsx";
import ReservationCancelDialog from "./ReservationCancelDialog.jsx";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";

const emailFeedback = {
  accepted: "The email provider accepted the notification.",
  skipped: "No email address is available for this reservation.",
  failed: "The notification email could not be sent.",
};

const cancellationEmailFeedback = {
  accepted: "The email provider accepted the cancellation notification.",
  failed: "The cancellation email could not be sent.",
  skipped: "No email address is available for this reservation.",
};

/**
 * @param {{
 *   isWarden?: boolean,
 *   onSessionExpired?: () => void,
 *   initialDate?: string,
 *   initialSlotId?: string,
 *   initialStatus?: string,
 *   lockSlotFilters?: boolean,
 *   notificationIds?: ReadonlySet<number>,
 * }} props
 */
export default function StaffReservations({
  isWarden = false,
  onSessionExpired,
  initialDate,
  initialSlotId,
  initialStatus,
  lockSlotFilters = false,
  notificationIds,
}) {
  const { filters, results, applySavedReservation } = useStaffReservations({
    onSessionExpired,
    initialDate,
    initialSlotId,
    initialStatus,
    notificationIds,
  });
  const [detailsId, setDetailsId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editId, setEditId] = useState(/** @type {number | null} */ (null));
  const [cancellationResult, setCancellationResult] = useState(
    /** @type {import("../../models/models.js").StaffCancellationResultDTO | null} */ (
      null
    ),
  );
  const [reservationToCancel, setReservationToCancel] = useState(
    /** @type {import("../../models/models.js").StaffReservationDTO | null} */ (
      null
    ),
  );

  const [confirmation, setConfirmation] = useState(
    /** @type {(
     *   import("../booking/BookingConfirmationModal.jsx").BookingConfirmation &
     *   {
     *     hikerName?: string,
     *     emailOutcome: import("../../models/models.js").ReservationEditEmailOutcome
     *   }
     * ) | null} */ (null),
  );
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [resendError, setResendError] = useState("");

  async function resendEmail() {
    if (!confirmation || isResendingEmail) return;

    setIsResendingEmail(true);
    setResendError("");

    try {
      const result = await BookingAPI.resendReservationUpdateEmail(
        confirmation.id,
      );

      setConfirmation((current) =>
        current?.id === confirmation.id ? { ...current, ...result } : current,
      );
    } catch (error) {
      if (isAccessDenied(error)) {
        onSessionExpired?.();
        return;
      }

      setResendError("Could not retry the email. Please try again.");
    } finally {
      setIsResendingEmail(false);
    }
  }

  return (
    <>
      {cancellationResult && (
        <AutoDismissAlert
          key={`cancelled:${cancellationResult.booking.id}`}
          variant={
            cancellationResult.emailOutcome === "failed" ? "warning" : "success"
          }
          role="status"
        >
          Reservation cancelled successfully.{" "}
          {cancellationEmailFeedback[cancellationResult.emailOutcome]}
        </AutoDismissAlert>
      )}

      <ReservationFilters {...filters} lockSlotFilters={lockSlotFilters} />
      <ReservationResults
        {...results}
        onViewDetails={setDetailsId}
        onEdit={setEditId}
        onCancel={isWarden ? setReservationToCancel : undefined}
      />

      {isWarden && reservationToCancel && (
        <ReservationCancelDialog
          key={reservationToCancel.id}
          reservation={reservationToCancel}
          onSessionExpired={onSessionExpired}
          onClose={() => setReservationToCancel(null)}
          onCancelled={(result) => {
            applySavedReservation(result.booking);
            setReservationToCancel(null);
            setCancellationResult(result);
          }}
        />
      )}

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
            setResendError("");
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
          emailMessage={resendError || emailFeedback[confirmation.emailOutcome]}
          emailFailed={confirmation.emailOutcome === "failed"}
          isResendingEmail={isResendingEmail}
          onResendEmail={
            confirmation.emailOutcome === "failed" &&
            confirmation.emailRecipient
              ? resendEmail
              : undefined
          }
          onClose={() => {
            if (!isResendingEmail) setConfirmation(null);
          }}
        />
      )}
    </>
  );
}
