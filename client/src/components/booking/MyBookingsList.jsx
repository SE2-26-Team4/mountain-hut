import { useEffect, useState } from "react";
import { Button, Form, Spinner } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";

import MenuAPI from "../../API/menu-api.js";
import { MyBookingsApiError } from "../../API/my-bookings-api.js";
import useMyBookings from "../../hooks/useMyBookings.js";
import { getBookingStatus } from "../../utils/booking-status.js";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import Alert from "../common/AutoDismissAlert.jsx";
import BookingCard from "./BookingCard.jsx";
import BookingConfirmationModal from "./BookingConfirmationModal.jsx";
import CancelBookingModal from "./CancelBookingModal.jsx";
import EditBookingModal from "./EditBookingModal.jsx";
import WaitingListRequests from "./WaitingListRequests.jsx";

const BOOKINGS_PER_BATCH = 6;

/**
 * @typedef {import("../../models/models.js").BookingDTO} BookingDTO
 * @typedef {import("./BookingConfirmationModal.jsx").BookingConfirmation} BookingConfirmation
 * @typedef {{ booking: BookingDTO, status: ReturnType<typeof getBookingStatus> }} BookingWithStatus
 */

/**
 * Displays the hiker's bookings and, when enabled, waiting-list requests.
 *
 * @param {Object} props
 * @param {number} props.hikerId
 * @param {boolean} [props.showWaitingList]
 */
export default function MyBookingsList({ hikerId, showWaitingList = false }) {
  const [searchParams] = useSearchParams();
  const linkedBookingId = searchParams.get("bookingId");
  const includeWaitingList = showWaitingList && linkedBookingId === null;
  const data = useMyBookings(hikerId, includeWaitingList);
  const waitingListId = includeWaitingList ? searchParams.get("waitingListId") : null;

  if (waitingListId !== null) {
    const requests = data.waitingList.filter((entry) =>
      String(entry.id) === waitingListId && entry.status !== "accepted",
    );

    return (
      <>
        <p><Link to="/my-bookings">View all bookings</Link></p>
        <WaitingListRequests
          data={{ ...data, waitingList: requests }}
          bookingCount={0}
          showRequests
          dateFilter=""
          sortOrder="default"
        >
          {!data.waitingListLoaded ? (
            <p role="status">Loading your waiting list request…</p>
          ) : !data.waitingListError && requests.length === 0 ? (
            <p role="status">This waiting list request is unavailable.</p>
          ) : null}
        </WaitingListRequests>
      </>
    );
  }

  return (
    <ReservationList
      hikerId={hikerId}
      linkedBookingId={linkedBookingId}
      includeWaitingList={includeWaitingList}
      data={data}
    />
  );
}

/**
 * @param {{
 *   hikerId: number,
 *   linkedBookingId: string | null,
 *   includeWaitingList: boolean,
 *   data: ReturnType<typeof useMyBookings>,
 * }} props
 */
function ReservationList({ hikerId, linkedBookingId, includeWaitingList, data }) {
  const { bookings, isLoading, errorMessage, retry, cancelBooking } = data;
  const [menuSlotIds, setMenuSlotIds] = useState(
    () => new Set(/** @type {number[]} */ ([])),
  );

  useEffect(() => {
    let active = true;

    MenuAPI.getMealSlotsWithMenus()
      .then((slots) => {
        if (active) {
          setMenuSlotIds(
            new Set(
              slots
                .filter((slot) => slot.menuDetails || slot.menuContent?.trim())
                .map((slot) => slot.id),
            ),
          );
        }
      })
      .catch(() => {
        if (active) setMenuSlotIds(new Set());
      });

    return () => {
      active = false;
    };
  }, []);

  // Keep the booking details visible while the cancel modal fades out.
  const [bookingToCancel, setBookingToCancel] = useState(
    /** @type {BookingDTO | null} */ (null),
  );
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [editing, setEditing] = useState(
    /** @type {BookingDTO | null} */ (null),
  );
  const [updatedReservation, setUpdatedReservation] = useState(
    /** @type {BookingConfirmation | null} */ (null),
  );
  const [cancellationFeedback, setCancellationFeedback] = useState(
    /** @type {{ variant: "success" | "warning", message: string } | null} */ (
      null
    ),
  );
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFilter, setDateFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("default");

  // [REQUIREMENT] MH-08: Hikers can cancel their own bookings.
  /** @param {BookingDTO} booking */
  const openCancelModal = (booking) => {
    setCancellationFeedback(null);
    setBookingToCancel(booking);
    setCancelError("");
    setShowCancelModal(true);
  };

  const closeCancelModal = () => {
    setShowCancelModal(false);
  };

  /** @param {BookingDTO} booking */
  const openEditModal = (booking) => {
    setCancellationFeedback(null);
    setEditing(booking);
  };

  const confirmCancellation = async () => {
    if (!bookingToCancel) return;

    setIsCancelling(true);
    setCancelError("");

    try {
      const { booking: cancelled, emailSent } = await cancelBooking(
        bookingToCancel.id,
      );

      // Name the meal too: a hiker can book lunch and dinner on one date.
      const mealSlot = formatMealSlot({ ...bookingToCancel, ...cancelled });
      const bookingLabel = `Booking #${cancelled.id} (${formatBookingDate(
        cancelled.bookingDate,
      )}${mealSlot ? `, ${mealSlot}` : ""})`;

      setShowCancelModal(false);
      setCancellationFeedback({
        variant: "success",
        message: emailSent
          ? `${bookingLabel} has been cancelled. A cancellation email has been sent to your email address.`
          : `${bookingLabel} has been cancelled, but the cancellation email could not be sent.`,
      });
    } catch (error) {
      // Retrying cannot help when the booking is no longer cancellable
      // (already cancelled, missing, or its meal has ended): close the
      // dialog and explain why while the list shows the real status.
      if (
        error instanceof MyBookingsApiError &&
        (error.status === 404 || error.status === 409)
      ) {
        setShowCancelModal(false);
        setCancellationFeedback({ variant: "warning", message: error.message });
        return;
      }

      setCancelError(
        error instanceof Error
          ? error.message
          : "Could not cancel your booking.",
      );
    } finally {
      setIsCancelling(false);
    }
  };

  /** @param {BookingConfirmation} reservation */
  const handleBookingSaved = (reservation) => {
    setEditing(null);
    setUpdatedReservation(reservation);
  };

  const closeUpdateConfirmation = () => {
    setUpdatedReservation(null);
    retry();
  };

  if (isLoading) {
    return (
      <div className="d-flex align-items-center gap-3" role="status">
        <Spinner animation="border" aria-hidden="true" />
        <span>Loading your bookings…</span>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <Alert variant="danger" timeout={0}>
        <p>{errorMessage}</p>

        <Button variant="outline-danger" onClick={retry}>
          Try again
        </Button>
      </Alert>
    );
  }

  if (bookings.length === 0 && !includeWaitingList) {
    return (
      <div>
        {linkedBookingId !== null ? (
          <>
            <p>This reservation is unavailable.</p>
            <Link to="/my-bookings">View all bookings</Link>
          </>
        ) : (
          <>
            <p>You have no bookings yet.</p>
            <Link to="/#reserve">Reserve a table</Link>
          </>
        )}
      </div>
    );
  }

  const now = new Date();
  const matchingBookings = bookings
    .map((booking) => ({ booking, status: getBookingStatus(booking, now) }))
    .filter(({ booking, status }) => {
      if (linkedBookingId !== null) {
        return String(booking.id) === linkedBookingId;
      }

      return (
        (statusFilter === "All" || status === statusFilter) &&
        (!dateFilter || booking.bookingDate === dateFilter)
      );
    });

  /** @param {BookingWithStatus} a @param {BookingWithStatus} b */
  const compareMealDate = (a, b) =>
    a.booking.bookingDate.localeCompare(b.booking.bookingDate) ||
    (a.booking.slotStartTime ?? "").localeCompare(
      b.booking.slotStartTime ?? "",
    );

  const upcoming = matchingBookings
    .filter(({ status }) => status === "Upcoming")
    .sort((a, b) =>
      sortOrder === "newest" ? compareMealDate(b, a) : compareMealDate(a, b),
    );

  const other = matchingBookings
    .filter(({ status }) => status !== "Upcoming")
    .sort((a, b) =>
      sortOrder === "oldest" ? compareMealDate(a, b) : compareMealDate(b, a),
    );

  // Changing a filter or the sort order resets each group's visible count.
  const waitingRequestCount = includeWaitingList &&
    (statusFilter === "All" || statusFilter === "Waiting list")
    ? data.waitingList.filter((entry) =>
        (entry.status === "waiting" || entry.status === "expired" || entry.status === "cancelled") &&
        (!dateFilter || entry.bookingDate === dateFilter),
      ).length
    : 0;
  const useTicketLayout = matchingBookings.length + waitingRequestCount < 3;
  const hasOnlyOffers =
    includeWaitingList &&
    bookings.length === 0 &&
    data.waitingList.length > 0 &&
    data.waitingList.every((entry) => entry.status === "offered" && entry.offer);

  const filterKey = `${hikerId}:${statusFilter}:${dateFilter}:${sortOrder}`;

  const filters = linkedBookingId === null ? (
    <div className="d-flex flex-wrap gap-3 mb-4">
      <Form.Group controlId="booking-status-filter">
        <Form.Label>Status</Form.Label>
        <Form.Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option>All</option>
          {includeWaitingList && <option>Waiting list</option>}
          <option>Upcoming</option>
          <option>Past</option>
          <option>Cancelled</option>
        </Form.Select>
      </Form.Group>

      <Form.Group controlId="booking-date-filter">
        <Form.Label>Date</Form.Label>
        <Form.Control
          type="date"
          value={dateFilter}
          onChange={(event) => setDateFilter(event.target.value)}
        />
      </Form.Group>

      <Form.Group controlId="booking-sort-order">
        <Form.Label>Sort by</Form.Label>
        <Form.Select
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
        >
          <option value="default">Default</option>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </Form.Select>
      </Form.Group>
    </div>
  ) : null;

  return (
    <>
      {cancellationFeedback && (
        <Alert variant={cancellationFeedback.variant} role="status">
          {cancellationFeedback.message}
        </Alert>
      )}

      {linkedBookingId !== null && (
        <p>
          <Link to="/my-bookings">View all bookings</Link>
        </p>
      )}

      {includeWaitingList ? (
        <WaitingListRequests
          data={data}
          bookingCount={matchingBookings.length}
          showRequests={statusFilter === "All" || statusFilter === "Waiting list"}
          dateFilter={dateFilter}
          sortOrder={sortOrder}
        >
          {filters}
        </WaitingListRequests>
      ) : filters}

      {matchingBookings.length === 0 && waitingRequestCount === 0 && (
        linkedBookingId === null && bookings.length === 0 &&
        data.waitingList.length === 0 ? (
          <div>
            <p role="status">You have no bookings yet.</p>
            <Link to="/#reserve">Reserve a table</Link>
          </div>
        ) : (
          <p role="status">
            {linkedBookingId !== null
              ? "This reservation is unavailable."
              : hasOnlyOffers
                ? "No bookings or waiting list requests to display."
                : includeWaitingList
                  ? "No bookings or waiting list requests match these filters."
                  : "No bookings match these filters."}
          </p>
        )
      )}

      <BookingGroup
        key={`upcoming:${filterKey}`}
        title={linkedBookingId !== null ? "Reservation details" : "Upcoming bookings"}
        bookings={upcoming}
        useTicketLayout={useTicketLayout}
        onCancel={openCancelModal}
        onEdit={openEditModal}
        menuSlotIds={menuSlotIds}
      />

      <BookingGroup
        key={`other:${filterKey}`}
        title={linkedBookingId !== null ? "Reservation details" : "Past and cancelled bookings"}
        bookings={other}
        useTicketLayout={useTicketLayout}
        menuSlotIds={menuSlotIds}
      />

      {editing && (
        <EditBookingModal
          booking={editing}
          onClose={() => setEditing(null)}
          onSaved={handleBookingSaved}
        />
      )}

      <BookingConfirmationModal
        reservation={updatedReservation}
        updated
        onClose={closeUpdateConfirmation}
      />

      <CancelBookingModal
        show={showCancelModal}
        booking={bookingToCancel}
        isCancelling={isCancelling}
        errorMessage={cancelError}
        onConfirm={confirmCancellation}
        onHide={closeCancelModal}
        onExited={() => setBookingToCancel(null)}
      />
    </>
  );
}

/**
 * @param {Object} props
 * @param {string} props.title
 * @param {BookingWithStatus[]} props.bookings
 * @param {boolean} props.useTicketLayout
 * @param {(booking: BookingDTO) => void} [props.onCancel]
 * @param {(booking: BookingDTO) => void} [props.onEdit]
 * @param {Set<number>} props.menuSlotIds
 */
function BookingGroup({ title, bookings, useTicketLayout, onCancel, onEdit, menuSlotIds }) {
  const [visibleCount, setVisibleCount] = useState(BOOKINGS_PER_BATCH);

  if (bookings.length === 0) return null;

  const visibleBookings = bookings.slice(0, visibleCount);
  const hasMoreBookings = visibleBookings.length < bookings.length;

  return (
    <section className="mb-5" aria-label={title}>
      <h2 className="h4 mb-3">{title}</h2>

      <div className="row g-3">
        {visibleBookings.map(({ booking, status }) => (
          <div
            className={
              useTicketLayout
                ? "col-12 mh-booking-ticket-column"
                : "col-12 col-xl-4 mh-booking-column"
            }
            key={booking.id}
          >
            <BookingCard
              booking={booking}
              status={status}
              onCancel={onCancel}
              onEdit={onEdit}
              hasMenu={menuSlotIds.has(booking.slotId)}
            />
          </div>
        ))}
      </div>

      {bookings.length > BOOKINGS_PER_BATCH && (
        <div className="d-flex flex-column align-items-center gap-2 mt-4">
          <p className="small text-body-secondary mb-0" role="status">
            Showing {visibleBookings.length} of {bookings.length} bookings
          </p>

          {hasMoreBookings && (
            <Button
              type="button"
              variant="outline-secondary"
              onClick={() =>
                setVisibleCount((count) => count + BOOKINGS_PER_BATCH)
              }
            >
              Show more bookings
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
