import { useRef, useState } from "react";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";
import BookingConfirmationModal from "./BookingConfirmationModal.jsx";
import WaitingListCard from "./WaitingListCard.jsx";

/**
 * @param {{
 *   data: ReturnType<typeof import("../../hooks/useMyBookings.js").default>,
 *   showRequests: boolean,
 *   dateFilter: string,
 *   sortOrder: string,
 *   children: import("react").ReactNode,
 * }} props
 */
export default function WaitingListRequests({ data, showRequests, dateFilter, sortOrder, children }) {
  const { waitingList, waitingListError, reloadWaitingList, updateWaitingList } = data;
  const activeRequest = useRef(false);
  const [pending, setPending] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [confirmation, setConfirmation] = useState(
    /** @type {import("./BookingConfirmationModal.jsx").BookingConfirmation | null} */ (null),
  );
  const [actionError, setActionError] = useState("");

  /**
   * @param {import("../../models/models.js").WaitingListRequestDTO} entry
   * @param {"accept" | "withdraw"} action
   */
  async function submit(entry, action) {
    if (activeRequest.current) return;
    activeRequest.current = true;
    setPending(true);
    setWithdrawn(false);
    setActionError("");

    try {
      const result = await updateWaitingList(entry.id, action);
      if (result === null) {
        setWithdrawn(true);
      } else {
        const { booking, emailSent } = result;
        setConfirmation({
          id: booking.id,
          bookingDate: booking.bookingDate,
          mealName: booking.slotName ?? entry.slotName,
          startTime: booking.slotStartTime ?? entry.slotStartTime,
          endTime: booking.slotEndTime ?? entry.slotEndTime,
          partySize: booking.partySize,
          dietaryRequirements: booking.dietaryRequirements ?? entry.dietaryRequirements,
          specialRequests: booking.specialRequests ?? entry.specialRequests,
          emailSent,
        });
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update your waiting list.");
    } finally {
      activeRequest.current = false;
      setPending(false);
    }
  }

  const offers = waitingList.filter((entry) => entry.status === "offered" && entry.offer);
  const requests = waitingList.filter((entry) =>
    (entry.status === "waiting" || entry.status === "expired" || entry.status === "cancelled") &&
    (!dateFilter || entry.bookingDate === dateFilter),
  );
  if (sortOrder !== "default") {
    const direction = sortOrder === "newest" ? -1 : 1;
    requests.sort((a, b) => direction * (
      a.bookingDate.localeCompare(b.bookingDate) ||
      a.slotStartTime.localeCompare(b.slotStartTime)
    ));
  }

  /** @param {import("../../models/models.js").WaitingListRequestDTO} entry */
  function renderCard(entry) {
    return (
      <WaitingListCard
        entry={entry}
        pending={pending}
        onAccept={() => void submit(entry, "accept")}
        onWithdraw={() => void submit(entry, "withdraw")}
      />
    );
  }

  return (
    <>
      <BookingConfirmationModal
        reservation={confirmation}
        onClose={() => setConfirmation(null)}
      />
      {withdrawn && (
        <AutoDismissAlert variant="success" role="status">
          Waiting list request withdrawn.
        </AutoDismissAlert>
      )}
      {actionError && <p role="alert" className="text-danger">{actionError}</p>}
      {waitingListError && (
        <div role="alert" className="mb-3 text-danger">
          <p>{waitingListError}</p>
          <button type="button" className="btn btn-outline-danger" onClick={reloadWaitingList}>
            Retry waiting list
          </button>
        </div>
      )}
      {offers.length > 0 && (
        <section className="mb-5" aria-labelledby="waiting-list-offer-title">
          <div className={offers.length > 1
            ? "mh-waiting-list-offer mh-waiting-list-offer-multiple mx-auto"
            : "mh-waiting-list-offer mx-auto"}>
            <h2 id="waiting-list-offer-title" className="h3 text-center">
              {offers.length === 1 ? "You have a table offer" : "You have table offers"}
            </h2>
            <div className="row g-3">
              {offers.map((entry) => (
                <div key={entry.id} className={offers.length > 1 ? "col-12 col-lg-6" : "col-12"}>
                  {renderCard(entry)}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      {children}
      {showRequests && requests.length > 0 && (
        <section className="mb-4" aria-labelledby="waiting-list-title">
          <h2 id="waiting-list-title" className="h4">Waiting list</h2>
          <div className="row g-3">
            {requests.map((entry) => (
              <div
                key={entry.id}
                className={requests.length < 3
                  ? "col-12 mh-booking-ticket-column d-flex flex-column"
                  : "col-12 col-xl-4 mh-booking-column d-flex flex-column"}
              >
                {renderCard(entry)}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
