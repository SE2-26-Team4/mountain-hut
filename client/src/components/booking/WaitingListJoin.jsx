import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import BookingRequestFields from "./BookingRequestFields.jsx";

// [REQUIREMENT] MH-16: Hikers can join the waiting list when a meal slot is full.
/**
 * Lets hikers join the waiting list and opens the new request in My Bookings
 * (MH-16).
 *
 * @param {{
 *   booking: ReturnType<typeof import("../../hooks/useBookingLogic.js").default>,
 *   onClose: () => void,
 * }} props
 */
export default function WaitingListJoin({ booking, onClose }) {
  const navigate = useNavigate();
  const { requests, requestsInvalid } = booking;
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const submitting = useRef(false);

  async function join() {
    if (submitting.current || requestsInvalid) return;

    submitting.current = true;
    setPending(true);
    setErrorMessage("");

    try {
      const entry = await booking.joinWaitingList();
      void navigate(`/my-bookings?waitingListId=${entry.id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not join the waiting list.",
      );
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <div className="px-3 px-md-4 py-3">
      {errorMessage && (
        <p role="alert" className="text-danger">
          {errorMessage}
        </p>
      )}
      <BookingRequestFields
        requests={requests}
        onChange={booking.setRequests}
        partySize={booking.requestedPartySize}
        disabled={pending}
      />
      <div className="d-flex flex-wrap gap-2 mt-3">
        <button
          type="button"
          className="btn btn-outline-secondary mh-waiting-list-action"
          disabled={pending}
          onClick={onClose}
        >
          Close
        </button>
        <button
          type="button"
          className="mh-primary-button mh-waiting-list-action"
          disabled={requestsInvalid || pending}
          onClick={join}
        >
          {pending ? "Joining…" : "Join waiting list"}
        </button>
      </div>
    </div>
  );
}
