import { useState } from "react";

import useStaffReservations from "../../hooks/useStaffReservations.js";
import ReservationDetailsModal from "./ReservationDetailsModal.jsx";
import ReservationFilters from "./ReservationFilters.jsx";
import ReservationResults from "./ReservationResults.jsx";

export default function StaffReservations() {
  const { filters, results } = useStaffReservations();
  const [bookingId, setBookingId] = useState(/** @type {number | null} */ (null));

  return (
    <>
      <ReservationFilters {...filters} />
      <ReservationResults {...results} onViewDetails={setBookingId} />
      {bookingId !== null && (
        <ReservationDetailsModal
          key={bookingId}
          bookingId={bookingId}
          onClose={() => setBookingId(null)}
        />
      )}
    </>
  );
}
