import { useEffect, useEffectEvent, useRef } from "react";

import useBookingLogic from "../../hooks/useBookingLogic.js";
import Alert from "../common/AutoDismissAlert.jsx";
import BookingAvailability from "./BookingAvailability.jsx";
import BookingConfirmationModal from "./BookingConfirmationModal.jsx";
import BookingSearch from "./BookingSearch.jsx";
import WaitingListDemoJoin from "./WaitingListDemoJoin.jsx";

/**
 * @typedef {import("../../API/session-api.js").SessionUser} SessionUser
 * @typedef {import("../../models/models.js").MealSlotAvailabilityDTO} MealSlotAvailabilityDTO
 */

/**
 * @param {Object} props
 * @param {SessionUser | null} props.user
 * @param {() => void} [props.onRequireLogin]
 * @param {{ date: string, slotId: string }} [props.initialSelection]
 */

export default function BookingForm({
  user,
  onRequireLogin,
  initialSelection,
}) {
  const booking = useBookingLogic({ user, onRequireLogin, initialSelection });
  const bookingFormRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const initialSearchStarted = useRef(false);

  const runInitialSearch = useEffectEvent(() => {
    if (
      !initialSelection ||
      initialSearchStarted.current ||
      booking.bookingDate !== initialSelection.date ||
      booking.selectedMealSlotId !== initialSelection.slotId
    ) {
      return;
    }

    initialSearchStarted.current = true;

    if (!booking.errorMessage) {
      void booking.handleSearch();
    }
  });

  const hasInitialSelection = Boolean(initialSelection);

  useEffect(() => {
    if (!hasInitialSelection) return;

    bookingFormRef.current?.scrollIntoView({
      behavior: "instant",
      block: "start",
    });
  }, [hasInitialSelection]);

  useEffect(() => {
    if (!booking.isLoadingSlots) runInitialSearch();
  }, [booking.isLoadingSlots]);

  const availabilityRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const previousAvailabilityRef = useRef(
    /** @type {MealSlotAvailabilityDTO | null} */ (null),
  );

  useEffect(() => {
    const hasNewResult =
      booking.availability !== null &&
      booking.availability !== previousAvailabilityRef.current;

    previousAvailabilityRef.current = booking.availability;

    if (!hasNewResult || !availabilityRef.current) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    availabilityRef.current.scrollIntoView({
      behavior: prefersReducedMotion ? "instant" : "smooth",
      block: "start",
    });
  }, [booking.availability]);

  return (
    <div ref={bookingFormRef} className="mh-booking">
      {booking.errorMessage && (
        <Alert className="mh-booking-alert" variant="danger" role="alert">
          {booking.errorMessage}
        </Alert>
      )}

      <BookingSearch booking={booking} />

      <div ref={availabilityRef} className="mh-booking-availability-anchor">
        <BookingAvailability
          booking={booking}
          isAuthenticated={Boolean(user)}
          waitingListAction={
            user?.role === "hiker" &&
            booking.selectedMealSlot &&
            !booking.alreadyBooked &&
            !booking.isBookingWindowClosed &&
            !booking.canAccommodateParty
              ? (
                  <WaitingListDemoJoin
                    hikerId={user.id}
                    booking={booking}
                    onClose={() => {
                      booking.dismissAvailability();
                      const searchButton = bookingFormRef.current?.querySelector(
                        "button.mh-booking-search-button",
                      );
                      if (searchButton instanceof HTMLButtonElement) {
                        searchButton.focus();
                      }
                    }}
                  />
                )
              : undefined
          }
        />
      </div>

      <BookingConfirmationModal
        reservation={booking.confirmedReservation}
        onClose={booking.closeReservationConfirmation}
      />
    </div>
  );
}
