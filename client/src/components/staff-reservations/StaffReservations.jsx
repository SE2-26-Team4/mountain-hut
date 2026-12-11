import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";

/**
 * @param {{
 *   onSessionExpired?: () => void,
 *   initialDate?: string,
 *   initialSlotId?: string,
 *   initialStatus?: string,
 * }} props
 */
export default function StaffReservations({
  onSessionExpired,
  initialDate,
  initialSlotId,
  initialStatus,
}) {
  const { filters, results, applySavedReservation } = useStaffReservations({
    onSessionExpired,
    initialDate,
    initialSlotId,
    initialStatus,
  });
  const [detailsId, setDetailsId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editId, setEditId] = useState(/** @type {number | null} */ (null));
  const [saveCount, setSaveCount] = useState(0);

  return (
    <>
      {saveCount > 0 && (
        <AutoDismissAlert key={saveCount} variant="success" role="status">
          Reservation updated successfully.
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
