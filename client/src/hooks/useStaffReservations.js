import { useEffect, useEffectEvent, useState } from "react";

import { isAccessDenied } from "../API/api-request.js";
import BookingAPI from "../API/booking-api.js";
import { formatMealSlot } from "../utils/format-meal-slot.js";

/** @typedef {import("../models/models.js").HikerDTO} Hiker */
/** @typedef {import("../models/models.js").StaffReservationDTO} Reservation */

function todayAtTheHut() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const value = (/** @type {Intl.DateTimeFormatPartTypes} */ type) =>
    parts.find((part) => part.type === type)?.value;

  return `${value("year")}-${value("month")}-${value("day")}`;
}

/**
 * @param {{
 *   onSessionExpired?: () => void,
 *   initialDate?: string,
 *   initialSlotId?: string,
 *   initialStatus?: string,
 *   notificationIds?: ReadonlySet<number>,
 * }} [options]
 */
export default function useStaffReservations({
  onSessionExpired,
  initialDate,
  initialSlotId = "",
  initialStatus = "",
  notificationIds,
} = {}) {
  const [bookingDate, setBookingDate] = useState(
    () => initialDate ?? todayAtTheHut(),
  );
  const [slotId, setSlotId] = useState(initialSlotId);
  const [status, setStatus] = useState(initialStatus);
  const [emailFilter, setEmailFilter] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("");
  const [sortBy, setSortBy] = useState("meal-time");
  const [reservations, setReservations] = useState(
    /** @type {Reservation[]} */ ([]),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedHiker, setSelectedHiker] = useState(
    /** @type {Hiker | null} */ (null),
  );
  const [hikerSearch, setHikerSearch] = useState("");
  const [searchResults, setSearchResults] = useState(
    /** @type {Hiker[]} */ ([]),
  );
  const [isSearching, setIsSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");

  // Read the latest callback without reloading the list when it changes.
  const endSession = useEffectEvent(() => onSessionExpired?.());

  useEffect(() => {
    if (!bookingDate) return;
    let active = true;

    BookingAPI.listStaffReservations({ bookingDate })
      .then((bookings) => {
        if (active) setReservations(bookings);
      })
      .catch((error) => {
        if (!active) return;

        // A signed-out or non-staff session cannot load reservations, so
        // ask staff to sign in again instead of showing a load error.
        if (isAccessDenied(error)) {
          endSession();
          return;
        }

        setError("Could not load reservations for this date.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookingDate]);

  /** @param {string} nextDate */
  function changeDate(nextDate) {
    if (nextDate === bookingDate) return;
    setBookingDate(nextDate);
    setSlotId("");
    setReservations([]);
    setError("");
    setIsLoading(Boolean(nextDate));
  }

  /** @param {string} query */
  function changeHikerQuery(query) {
    setHikerSearch(query);
    setSearchResults([]);
    setSearchMessage("");
  }

  async function searchHikers() {
    const query = hikerSearch.trim();
    if (query.length < 2 || isSearching) return;

    changeHikerQuery(hikerSearch);
    setIsSearching(true);
    try {
      const hikers = await BookingAPI.searchHikers(query);
      setSearchResults(hikers);
      if (hikers.length === 0)
        setSearchMessage(
          "No hikers found. Try a different name, email or phone number.",
        );
    } catch (error) {
      if (isAccessDenied(error)) {
        onSessionExpired?.();
        return;
      }

      setSearchMessage("Could not search hikers. Please try again.");
    } finally {
      setIsSearching(false);
    }
  }

  /** @param {import("../models/models.js").BookingDTO} savedBooking */
  function applySavedReservation(savedBooking) {
    setReservations((current) =>
      current.map((booking) =>
        booking.id === savedBooking.id
          ? {
              ...booking,
              partySize: savedBooking.partySize,
              status: savedBooking.status,
            }
          : booking,
      ),
    );
  }

  const services = new Map(
    reservations.map((booking) => [
      booking.slotId,
      formatMealSlot(booking) || booking.slotName,
    ]),
  );
  const matchingReservations = reservations.filter(
    (booking) =>
      (!slotId || String(booking.slotId) === slotId) &&
      (!selectedHiker || booking.hikerId === selectedHiker.id) &&
      (!status || booking.status === status) &&
      (!notificationIds || notificationIds.has(booking.id)) &&
      (!emailFilter || Boolean(booking.hikerEmail?.trim()) === (emailFilter === "available")) &&
      (!phoneFilter || Boolean(booking.hikerPhone?.trim()) === (phoneFilter === "available")),
  );

  if (sortBy === "hiker") {
    matchingReservations.sort((first, second) =>
      first.hikerName.localeCompare(second.hikerName),
    );
  } else if (sortBy === "status") {
    matchingReservations.sort(
      (first, second) =>
        Number(second.status === "confirmed") -
        Number(first.status === "confirmed"),
    );
  }

  return {
    filters: {
      bookingDate,
      slotId,
      services,
      isLoading,
      onDateChange: changeDate,
      onServiceChange: setSlotId,
      status,
      sortBy,
      onStatusChange: setStatus,
      onSortChange: setSortBy,
      emailFilter,
      phoneFilter,
      onEmailChange: setEmailFilter,
      onPhoneChange: setPhoneFilter,
      hikerPicker: {
        selectedHiker,
        searchResults,
        hikerSearch,
        isSearching,
        searchMessage,
        onSearch: searchHikers,
        onQueryChange: changeHikerQuery,
        onSelect: (/** @type {Hiker | null} */ hiker) => {
          setSelectedHiker(hiker);
          changeHikerQuery("");
        },
      },
    },
    applySavedReservation,
    results: {
      bookingDate,
      isLoading,
      error,
      reservations: matchingReservations,
    },
  };
}
