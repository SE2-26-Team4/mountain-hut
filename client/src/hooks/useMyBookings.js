import { useCallback, useEffect, useRef, useState } from "react";

import {
  MyBookingsApiError,
  WaitingListApiError,
  acceptWaitingListOffer,
  cancelMyBooking,
  getMyBookings,
  getWaitingListRequests,
  withdrawWaitingListRequest,
} from "../API/my-bookings-api.js";

/**
 * Booking data returned by the server.
 *
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 */

/**
 * Loads the hiker's bookings and optionally their waiting-list requests.
 * Provides actions to cancel bookings, accept offers, and withdraw requests.
 *
 * @param {number | undefined} hikerId
 * @param {boolean} [includeWaitingList]
 */
export default function useMyBookings(hikerId, includeWaitingList = false) {
  // Store the bookings returned by the latest successful request.
  const [bookings, setBookings] = useState(/** @type {BookingDTO[]} */ ([]));

  // Track loading, request errors, and reload requests.
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  // Mark reloads that run while the current list stays on screen.
  const isBackgroundReload = useRef(false);

  // Load bookings when the hiker changes or a reload is requested.
  useEffect(() => {
    // Wait until a hiker ID is available before sending a request.
    if (hikerId === undefined) return;

    // A failed background reload keeps the list on screen: it already
    // shows the latest change confirmed by the server, such as a
    // cancellation, so replacing it with an error would be misleading.
    const keepListOnError = isBackgroundReload.current;

    // Allow the request to be cancelled when the effect is cleaned up.
    const controller = new AbortController();

    getMyBookings(controller.signal)
      .then((items) => {
        // Ignore results from a cancelled request.
        if (!controller.signal.aborted) {
          setBookings(items);
        }
      })
      .catch((error) => {
        // Report request failures, but ignore cancellation errors
        // and failed background reloads.
        if (!controller.signal.aborted && !keepListOnError) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Could not load your bookings.",
          );
        }
      })
      .finally(() => {
        // Only the active request can clear the loading state.
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    // Cancel the request on unmount or before the effect runs again.
    return () => controller.abort();
  }, [hikerId, attempt]);

  const [waitingList, setWaitingList] = useState(
    /** @type {import('../models/models.js').WaitingListRequestDTO[]} */ ([]),
  );
  const [waitingListError, setWaitingListError] = useState("");
  const [waitingListAttempt, setWaitingListAttempt] = useState(0);
  const [waitingListLoaded, setWaitingListLoaded] = useState(false);
  const waitingListController = useRef(
    /** @type {AbortController | null} */ (null),
  );
  const waitingListUpdating = useRef(false);

  const reloadWaitingList = useCallback(() => {
    setWaitingListError("");
    setWaitingListAttempt((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!includeWaitingList || hikerId === undefined) return;

    let inFlight = false;
    let controller = /** @type {AbortController | null} */ (null);

    const loadWaitingList = () => {
      if (inFlight || waitingListUpdating.current) return;

      inFlight = true;
      const requestController = new AbortController();
      controller = requestController;
      waitingListController.current = requestController;

      getWaitingListRequests(requestController.signal)
        .then((requests) => {
          if (!requestController.signal.aborted) {
            setWaitingList(requests);
            setWaitingListError("");
          }
        })
        .catch((error) => {
          if (!requestController.signal.aborted) {
            setWaitingListError(
              error instanceof Error
                ? error.message
                : "Could not load your waiting list.",
            );
          }
        })
        .finally(() => {
          inFlight = false;
          if (waitingListController.current === requestController) {
            waitingListController.current = null;
          }
          if (!requestController.signal.aborted) setWaitingListLoaded(true);
        });
    };

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") loadWaitingList();
    };

    loadWaitingList();
    const interval = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [hikerId, includeWaitingList, waitingListAttempt]);

  // Reload in the background, keeping the current list on screen.
  const refresh = () => {
    isBackgroundReload.current = true;
    setAttempt((current) => current + 1);
  };

  // Clear the error and trigger another visible request through the effect.
  const retry = () => {
    isBackgroundReload.current = false;
    setErrorMessage("");
    setIsLoading(true);
    setAttempt((current) => current + 1);
  };

  /**
   * Cancels a booking, then reloads the list from the server.
   *
   * @param {number} bookingId
   * @returns {Promise<{ booking: BookingDTO, emailSent: boolean }>}
   */
  const cancelBooking = async (bookingId) => {
    try {
      const result = await cancelMyBooking(bookingId);
      const cancelled = result.booking;

      // Show the new status at once; the reload confirms it.
      // Merge the response so fields provided only by the list request,
      // such as the edit deadline, stay available.
      setBookings((current) =>
        current.map((booking) =>
          booking.id === cancelled.id ? { ...booking, ...cancelled } : booking,
        ),
      );

      refresh();

      return result;
    } catch (error) {
      // A 404 or 409 means the list is stale, for example after a
      // cancellation made in another tab or a meal service that has
      // ended, so reload it to show the real status.
      if (
        error instanceof MyBookingsApiError &&
        (error.status === 404 || error.status === 409)
      ) {
        refresh();
      }

      throw error;
    }
  };

  /**
   * @param {number} id
   * @param {"accept" | "withdraw"} action
   */
  const updateWaitingList = async (id, action) => {
    waitingListUpdating.current = true;
    waitingListController.current?.abort();
    try {
      if (action === "accept") {
        const request = waitingList.find((entry) => entry.id === id);
        const { booking, emailSent } = await acceptWaitingListOffer(id);
        setBookings((current) => [
          ...current.filter((item) => item.id !== booking.id),
          {
            ...booking,
            slotName: booking.slotName ?? request?.slotName,
            slotStartTime: booking.slotStartTime ?? request?.slotStartTime,
            slotEndTime: booking.slotEndTime ?? request?.slotEndTime,
          },
        ]);
        setWaitingList((current) => current.filter((entry) => entry.id !== id));
        refresh();
        return { booking, emailSent };
      }

      const withdrawn = await withdrawWaitingListRequest(id);
      setWaitingList((current) =>
        current.map((entry) => (entry.id === id ? withdrawn : entry)),
      );
      return null;
    } catch (error) {
      if (
        error instanceof WaitingListApiError &&
        error.code === "WAITING_LIST_OFFER_EXPIRED"
      ) {
        setWaitingList((current) =>
          current.map((item) =>
            item.id === id ? { ...item, status: "expired", offer: null } : item,
          ),
        );
      }
      throw error;
    } finally {
      waitingListUpdating.current = false;
      reloadWaitingList();
    }
  };

  // Expose bookings, request status, and actions to components.
  return {
    bookings,
    isLoading,
    errorMessage,
    retry,
    cancelBooking,
    waitingList,
    waitingListError,
    waitingListLoaded,
    reloadWaitingList,
    updateWaitingList,
  };
}
