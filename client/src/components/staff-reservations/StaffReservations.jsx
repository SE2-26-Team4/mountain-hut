import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationEditDialog from "./ReservationEditDialog.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";

export default function StaffReservations() {
  const { filters, results, applySavedReservation } = useStaffReservations();
  const [detailsId, setDetailsId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editId, setEditId] = useState(/** @type {number | null} */ (null));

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
        />
      )}

      {editId !== null && (
        <ReservationEditDialog
          key={editId}
          bookingId={editId}
          onClose={() => setEditId(null)}
          onSaved={(booking) => {
            applySavedReservation(booking);
            setEditId(null);
          }}
        />
      )}
    </>
  );
}
