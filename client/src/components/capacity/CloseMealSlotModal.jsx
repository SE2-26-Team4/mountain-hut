import { useEffect, useEffectEvent, useId, useState } from "react";
import { Alert, Modal } from "react-bootstrap";
import { Link } from "react-router-dom";

import { isAccessDenied } from "../../API/api-request.js";
import CapacityAPI from "../../API/capacity-api.js";

import CancellationMark from "../common/CancellationMark.jsx";
import MealSlotSummary from "./MealSlotSummary.jsx";

// [REQUIREMENT] MH-18: Wardens can see which bookings are affected by a slot closure.
// [REQUIREMENT] MH-17: Wardens can close a meal slot and cancel all existing reservations.
/**
 * Previews affected reservations (MH-18) and asks the warden to confirm
 * the meal slot closure (MH-17).
 *
 * @param {{
 *   slot: import("../../API/capacity-api.js").ConfiguredMealSlot,
 *   onHide: () => void,
 *   onConfirm: () => void,
 *   isSubmitting: boolean,
 *   error: string,
 *   onSessionExpired: () => void,
 * }} props
 */
export default function CloseMealSlotModal({
  slot,
  onHide,
  onConfirm,
  isSubmitting,
  error,
  onSessionExpired,
}) {
  const titleId = useId();
  // Read the latest callback without reloading the preview when it changes.
  const endSession = useEffectEvent(() => onSessionExpired());
  const [preview, setPreview] = useState(
    /** @type {import("../../models/models.js").MealSlotClosurePreviewResponseDTO | null} */ (
      null
    ),
  );
  const [previewError, setPreviewError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { id: slotId, slotDate: bookingDate } = slot;
  const reservationFilters = new URLSearchParams({
    bookingDate: preview?.bookingDate ?? bookingDate,
    slotId: String(slotId),
    status: "confirmed",
  });
  const bookings = preview?.bookings ?? [];
  const withEmail = bookings.filter((booking) => booking.email?.trim()).length;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadPreview() {
      try {
        const result = await CapacityAPI.getMealSlotClosurePreview(
          slotId,
          signal,
        );
        if (!signal.aborted) setPreview(result);
      } catch (loadError) {
        if (signal.aborted) return;

        // Retrying cannot help once the server refuses the session.
        if (isAccessDenied(loadError)) {
          endSession();
          return;
        }

        setPreviewError(true);
      }
    }

    void loadPreview();
    return () => controller.abort();
  }, [slotId, attempt]);

  return (
    <Modal
      show
      centered
      scrollable
      onHide={isSubmitting ? undefined : onHide}
      backdrop={isSubmitting ? "static" : true}
      keyboard={!isSubmitting}
      className="staff-close-slot-modal"
      aria-labelledby={titleId}
    >
      <Modal.Header closeButton={!isSubmitting}>
        <div className="flex-grow-1 text-center">
          <CancellationMark />
          <Modal.Title id={titleId} className="mt-3">
            Close meal slot?
          </Modal.Title>
        </div>
      </Modal.Header>

      <Modal.Body>
        <MealSlotSummary slot={slot} />
        <p>Closing this slot prevents new bookings.</p>
        <section
          className="staff-reservation-summary"
          aria-labelledby={`${titleId}-preview`}
        >
          <h3 id={`${titleId}-preview`} className="h6">
            Affected reservations
          </h3>

          {previewError && (
            <Alert variant="danger">
              Could not load affected reservations.{" "}
              <button
                type="button"
                className="btn btn-link p-0"
                onClick={() => {
                  setPreviewError(false);
                  setAttempt((current) => current + 1);
                }}
              >
                Try again
              </button>
            </Alert>
          )}
          {preview === null && !previewError && (
            <p role="status">Loading affected reservations…</p>
          )}
          {preview && bookings.length === 0 && (
            <p>No confirmed reservations will be cancelled.</p>
          )}
          {bookings.length > 0 && (
            <dl className="mh-staff-modal-summary mb-0">
              <div className="d-flex justify-content-between gap-3">
                <dt className="staff-reservation-summary-label fw-normal">
                  Confirmed reservations to cancel
                </dt>
                <dd>{bookings.length}</dd>
              </div>
              <div className="d-flex justify-content-between gap-3">
                <dt className="staff-reservation-summary-label fw-normal">
                  With an email address
                </dt>
                <dd>{withEmail}</dd>
              </div>
              <div className="d-flex justify-content-between gap-3">
                <dt className="staff-reservation-summary-label fw-normal">
                  Without an email address
                </dt>
                <dd>{bookings.length - withEmail}</dd>
              </div>
            </dl>
          )}
          {bookings.length > 0 && (
            <p className="mt-2 mb-0">
              <Link
                className="link-primary small"
                to={`/staff/reservations?${reservationFilters.toString()}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View affected reservations (opens in a new tab)
              </Link>
            </p>
          )}
        </section>
        {withEmail > 0 && (
          <p className="small text-body-secondary mb-2">
            A cancellation email will be sent where possible to guests with an
            email address.
          </p>
        )}
        {error && (
          <p className="text-danger mb-0" role="alert">
            {error}
          </p>
        )}
      </Modal.Body>

      <Modal.Footer>
        <button
          type="button"
          className="cap-outline mh-staff-modal-action"
          onClick={onHide}
          disabled={isSubmitting}
        >
          Keep slot open
        </button>
        <button
          type="button"
          className="cap-primary mh-staff-modal-action mh-staff-modal-danger"
          onClick={onConfirm}
          disabled={isSubmitting || preview === null || previewError}
        >
          {isSubmitting ? "Closing slot…" : "Close slot"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}
