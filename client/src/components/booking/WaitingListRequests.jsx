import { useEffect, useRef, useState } from "react";
import AutoDismissAlert from "../common/AutoDismissAlert.jsx";
import BookingConfirmationModal from "./BookingConfirmationModal.jsx";
import WaitingListCard from "./WaitingListCard.jsx";

// [REQUIREMENT] MH-16: Hikers can withdraw their own waiting-list requests.
/**
 * Displays waiting-list requests and offers, tracks offer deadlines,
 * and handles acceptance or withdrawal (MH-16).
 *
 * @param {{
 *   data: ReturnType<typeof import("../../hooks/useMyBookings.js").default>,
 *   showRequests: boolean,
 *   dateFilter: string,
 *   sortOrder: string,
 *   bookingCount: number,
 *   children: import("react").ReactNode,
 * }} props
 */
export default function WaitingListRequests({
  data,
  showRequests,
  dateFilter,
  sortOrder,
  bookingCount,
  children,
}) {
  const {
    waitingList,
    waitingListError,
    reloadWaitingList,
    updateWaitingList,
  } = data;
  const activeRequest = useRef(false);
  const [now, setNow] = useState(Date.now);
  const refreshedDeadlines = useRef(new Set());

  useEffect(() => {
    if (!waitingList.some((entry) => entry.status === "offered" && entry.offer))
      return;

    function updateClock() {
      const currentTime = Date.now();
      setNow(currentTime);
      let refresh = false;

      for (const entry of waitingList) {
        if (entry.status !== "offered" || !entry.offer) continue;
        const deadline = entry.offer.acceptanceDeadline;
        const key = `${entry.id}:${deadline}`;
        if (
          Date.parse(deadline) <= currentTime &&
          !refreshedDeadlines.current.has(key)
        ) {
          refreshedDeadlines.current.add(key);
          refresh = true;
        }
      }

      if (refresh) reloadWaitingList();
    }

    updateClock();
    const interval = window.setInterval(updateClock, 1000);
    document.addEventListener("visibilitychange", updateClock);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", updateClock);
    };
  }, [waitingList, reloadWaitingList]);
  const [pending, setPending] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [confirmation, setConfirmation] = useState(
    /** @type {import("./BookingConfirmationModal.jsx").BookingConfirmation | null} */ (
      null
    ),
  );
  const [actionError, setActionError] = useState("");

  /**
   * @param {import("../../models/models.js").WaitingListRequestDTO} entry
   * @param {"accept" | "withdraw"} action
   * @param {number} currentTime
   */
  async function submit(entry, action, currentTime) {
    if (activeRequest.current) return;
    if (
      entry.status === "offered" &&
      entry.offer &&
      Date.parse(entry.offer.acceptanceDeadline) <= currentTime
    ) {
      setNow(currentTime);
      reloadWaitingList();
      return;
    }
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
          dietaryRequirements:
            booking.dietaryRequirements ?? entry.dietaryRequirements,
          specialRequests: booking.specialRequests ?? entry.specialRequests,
          emailSent,
        });
      }
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not update your waiting list.",
      );
    } finally {
      activeRequest.current = false;
      setPending(false);
    }
  }

  const visibleEntries = waitingList.map((entry) =>
    entry.status === "offered" &&
    entry.offer &&
    Date.parse(entry.offer.acceptanceDeadline) <= now
      ? { ...entry, status: /** @type {const} */ ("expired"), offer: null }
      : entry,
  );
  const offers = visibleEntries.filter(
    (entry) => entry.status === "offered" && entry.offer,
  );
  const useThreeOfferColumns = offers.length >= 3 && offers.length % 3 === 0;
  const requests = visibleEntries.filter(
    (entry) =>
      (entry.status === "waiting" ||
        entry.status === "expired" ||
        entry.status === "cancelled") &&
      (!dateFilter || entry.bookingDate === dateFilter),
  );
  if (sortOrder !== "default") {
    const direction = sortOrder === "newest" ? -1 : 1;
    requests.sort(
      (a, b) =>
        direction *
        (a.bookingDate.localeCompare(b.bookingDate) ||
          a.slotStartTime.localeCompare(b.slotStartTime)),
    );
  }

  /** @param {import("../../models/models.js").WaitingListRequestDTO} entry */
  function renderCard(
    entry,
    countdown = /** @type {import("react").ReactNode} */ (null),
  ) {
    return (
      <WaitingListCard
        entry={entry}
        pending={pending}
        countdown={countdown}
        onAccept={() => void submit(entry, "accept", Date.now())}
        onWithdraw={() => void submit(entry, "withdraw", Date.now())}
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
      {actionError && (
        <p role="alert" className="text-danger">
          {actionError}
        </p>
      )}
      {waitingListError && (
        <div role="alert" className="mb-3 text-danger">
          <p>{waitingListError}</p>
          <button
            type="button"
            className="btn btn-outline-danger"
            onClick={reloadWaitingList}
          >
            Retry waiting list
          </button>
        </div>
      )}
      {offers.length > 0 && (
        <section className="mb-5" aria-labelledby="waiting-list-offer-title">
          <div
            className={
              offers.length > 1
                ? "mh-waiting-list-offer mh-waiting-list-offer-multiple mx-auto" +
                  (useThreeOfferColumns ? " mh-waiting-list-offer-three" : "")
                : "mh-waiting-list-offer mx-auto"
            }
          >
            <h2 id="waiting-list-offer-title" className="h3 text-center">
              {offers.length === 1
                ? "You have a table offer"
                : "You have table offers"}
            </h2>
            {offers.length === 1 && (
              <OfferCountdown
                deadline={offers[0].offer?.acceptanceDeadline}
                now={now}
              />
            )}
            <div className="row g-3">
              {offers.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    useThreeOfferColumns
                      ? "col-12 col-xl-4 d-flex"
                      : offers.length > 1
                        ? "col-12 col-lg-6 d-flex"
                        : "col-12 d-flex"
                  }
                >
                  {renderCard(
                    entry,
                    offers.length > 1 && (
                      <OfferCountdown
                        deadline={entry.offer?.acceptanceDeadline}
                        now={now}
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      {children}
      {showRequests && requests.length > 0 && (
        <section className="mb-4" aria-labelledby="waiting-list-title">
          <h2 id="waiting-list-title" className="h4">
            Waiting list
          </h2>
          <div className="row g-3">
            {requests.map((entry) => (
              <div
                key={entry.id}
                className={
                  bookingCount + requests.length < 3
                    ? "col-12 mh-booking-ticket-column d-flex flex-column"
                    : "col-12 col-xl-4 mh-booking-column d-flex flex-column"
                }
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

/** @param {{ deadline?: string, now: number }} props */
function OfferCountdown({ deadline, now }) {
  if (!deadline) return null;

  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = String(seconds % 60).padStart(2, "0");

  return (
    <p className="d-flex justify-content-center align-items-center gap-2 mb-3">
      <span>This offer expires in:</span>
      <span
        className="badge rounded-pill mh-waiting-list-countdown text-nowrap"
        role="timer"
      >
        <i className="bi bi-clock me-1" aria-hidden="true" />
        {hours}h {minutes}m {remainder}s
      </span>
    </p>
  );
}
