import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationCancelDialog from "./ReservationCancelDialog.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";

const cancellationEmailFeedback = {
  accepted: "The email provider accepted the cancellation notification.",
  failed: "The cancellation email could not be sent.",
  skipped: "No email address is available for this reservation.",
};

/**
 * @param {{ isWarden?: boolean, onSessionExpired?: () => void }} props - onSessionExpired runs
 *   when the server no longer accepts the staff session.
 */
export default function StaffReservations({ isWarden = false, onSessionExpired }) {
  const { filters, results, applySavedReservation } = useStaffReservations({
    onSessionExpired,
  });
  const [detailsId, setDetailsId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editId, setEditId] = useState(/** @type {number | null} */ (null));
  const [saveCount, setSaveCount] = useState(0);
  const [cancellationResult, setCancellationResult] = useState(
    /** @type {import("../../models/models.js").StaffCancellationResultDTO | null} */ (null),
  );
  const [reservationToCancel, setReservationToCancel] = useState(
    /** @type {import("../../models/models.js").StaffReservationDTO | null} */ (null),
  );

  return (
    <>
      {saveCount > 0 && (
        <AutoDismissAlert key={saveCount} variant="success" role="status">
          Reservation updated successfully.
        </AutoDismissAlert>
      )}

      {cancellationResult && (
        <AutoDismissAlert
          key={`cancelled:${cancellationResult.booking.id}`}
          variant={cancellationResult.emailOutcome === "failed" ? "warning" : "success"}
          role="status"
        >
          Reservation cancelled successfully.{" "}
          {cancellationEmailFeedback[cancellationResult.emailOutcome]}
        </AutoDismissAlert>
      )}

      <ReservationFilters {...filters} />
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
          onSaved={(booking) => {
            applySavedReservation(booking);
            setEditId(null);
            setSaveCount((count) => count + 1);
          }}
        />
      )}
    </>
  );
}
