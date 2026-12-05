import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";

/**
 * Tells staff whether the hiker was emailed about the saved change.
 *
 * @param {import("../../API/booking-api.js").StaffChangeEmailDTO} email
 * @returns {{ variant: "success" | "warning", message: string }}
 */
function describeChangeEmail({ emailSent, emailRecipient }) {
  if (emailSent) {
    return {
      variant: "success",
      message: `The hiker was notified at ${emailRecipient}.`,
    };
  }

  if (emailRecipient === null) {
    return {
      variant: "success",
      message: "The hiker has no email address, so no notification was sent.",
    };
  }

  return {
    variant: "warning",
    message:
      "The notification email could not be sent. Please inform the hiker of the change.",
  };
}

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
  const [saveCount, setSaveCount] = useState(0);
  const [saveNotice, setSaveNotice] = useState(
    /** @type {ReturnType<typeof describeChangeEmail> | null} */ (null),
  );

  return (
    <>
      {saveNotice && (
        <AutoDismissAlert
          key={saveCount}
          variant={saveNotice.variant}
          role="status"
        >
          Reservation updated successfully.
          <span className="d-block">{saveNotice.message}</span>
        </AutoDismissAlert>
      )}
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
          onSaved={(booking, email) => {
            applySavedReservation(booking);
            setEditId(null);
            setSaveCount((count) => count + 1);
            // [REQUIREMENT] MH-13: Any modification should be notified by email.
            setSaveNotice(describeChangeEmail(email));
          }}
        />
      )}
    </>
  );
}
