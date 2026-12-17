import { useNavigate } from "react-router-dom";

import { toBookingRequestFields } from "../../utils/booking-requirements.js";
import BookingRequestFields from "./BookingRequestFields.jsx";
import { readDemoEntries, saveDemoEntries } from "./waiting-list-demo-store.js";

/**
 * @param {{
 *   hikerId: number,
 *   booking: ReturnType<typeof import("../../hooks/useBookingLogic.js").default>,
 *   onClose: () => void,
 * }} props
 */
export default function WaitingListDemoJoin({ hikerId, booking, onClose }) {
  const navigate = useNavigate();
  const slot = booking.selectedMealSlot;
  const { requests, requestsInvalid } = booking;

  if (!slot) return null;

  function join() {
    if (!slot || requestsInvalid) return;

    const entries = readDemoEntries(hikerId);
    const id = `${booking.bookingDate}:${slot.id}`;

    if (!entries.some((entry) => entry.id === id && entry.status !== "expired")) {
      saveDemoEntries(hikerId, [
        ...entries.filter((entry) => entry.id !== id),
        {
          id,
          bookingDate: booking.bookingDate,
          slotId: slot.id,
          mealName: slot.name,
          startTime: slot.startTime,
          endTime: slot.endTime,
          partySize: booking.requestedPartySize,
          ...toBookingRequestFields(booking.requests),
          status: "waiting",
        },
      ]);
    }

    void navigate("/my-bookings");
  }

  return (
    <div className="px-3 px-md-4 py-3">
      <BookingRequestFields
        requests={requests}
        onChange={booking.setRequests}
        partySize={booking.requestedPartySize}
        disabled={false}
      />
      <div className="d-flex flex-wrap gap-2 mt-3">
        <button
          type="button"
          className="btn btn-outline-secondary mh-waiting-list-action"
          onClick={onClose}
        >
          Close
        </button>
        <button
          type="button"
          className="mh-primary-button mh-waiting-list-action"
          disabled={requestsInvalid}
          onClick={join}
        >
          Join waiting list
        </button>
      </div>
    </div>
  );
}
