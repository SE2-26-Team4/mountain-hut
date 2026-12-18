import { useEffect, useId, useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";
import { Link } from "react-router-dom";

import BookingAPI from "../../API/booking-api.js";
import { formatCount } from "../../utils/format-count.js";

import CancellationMark from "../common/CancellationMark.jsx";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";

/**
 * @param {{
 *   slot: import("../../API/capacity-api.js").ConfiguredMealSlot,
 *   onHide: () => void,
 *   onConfirm: () => void,
 * }} props
 */
export default function CloseMealSlotModal({ slot, onHide, onConfirm }) {
  const titleId = useId();
  const [preview, setPreview] = useState(
    /** @type {import("../../models/models.js").StaffReservationDTO[] | null} */ (null),
  );
  const [previewError, setPreviewError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { id: slotId, slotDate: bookingDate } = slot;
  const reservationFilters = new URLSearchParams({
    bookingDate,
    slotId: String(slotId),
    status: "confirmed",
  });
  const withEmail = preview?.filter((booking) => booking.hikerEmail?.trim()).length ?? 0;

  useEffect(() => {
    let active = true;

    async function loadPreview() {
      try {
        const bookings = await BookingAPI.listStaffReservations({ bookingDate, slotId });
        if (active) {
          setPreview(bookings.filter((booking) => booking.status === "confirmed"));
        }
      } catch {
        if (active) setPreviewError(true);
      }
    }

    void loadPreview();
    return () => { active = false; };
  }, [bookingDate, slotId, attempt]);

  return (
    <Modal show centered scrollable onHide={onHide} aria-labelledby={titleId}>
      <Modal.Header className="justify-content-center text-center p-4">
        <div>
          <CancellationMark />
          <h2 id={titleId} className="h4 mt-3 mb-0">Close meal slot?</h2>
        </div>
      </Modal.Header>

      <Modal.Body className="text-center p-4">
        <p>Closing this slot cancels its confirmed reservations and prevents new bookings.</p>
        <section className="mb-3" aria-labelledby={`${titleId}-preview`}>
          <h3 id={`${titleId}-preview`} className="h6">Affected reservations</h3>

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
          {preview?.length === 0 && <p>No confirmed reservations will be cancelled.</p>}
          {preview && preview.length > 0 && (
            <>
              <p>{formatCount(preview.length, "confirmed reservation")} will be cancelled.</p>
              <p className="text-body-secondary">
                {withEmail > 0
                  ? `${formatCount(withEmail, "reservation")} with an email address can be notified.`
                  : "None of these reservations has an email address."}
              </p>
              <p className="mb-2">
                <Link
                  className="link-primary"
                  to={`/staff/reservations?${reservationFilters.toString()}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Click here to open all confirmed reservations for this meal slot in a new tab"
                >
                  Click here
                </Link>{" "}
                to open all confirmed reservations for this meal slot in a new tab.
              </p>
            </>
          )}
        </section>

        <dl className="mh-reservation-summary mb-3 text-start">
          <div className="mh-reservation-detail">
            <dt>Meal service</dt><dd>{slot.name}</dd>
          </div>
          <div className="mh-reservation-detail">
            <dt>Date</dt><dd>{formatBookingDate(slot.slotDate)}</dd>
          </div>
          <div className="mh-reservation-detail">
            <dt>Time</dt><dd>{formatMealTimeRange(slot.startTime, slot.endTime)}</dd>
          </div>
        </dl>

        <p className="small text-body-secondary mb-0">
          Demo only. Confirming simulates the closure on this page.
        </p>
      </Modal.Body>

      <Modal.Footer>
        <Button type="button" variant="outline-secondary" onClick={onHide}>
          Keep slot open
        </Button>
        <Button
          type="button"
          variant="danger"
          disabled={preview === null || previewError}
          onClick={onConfirm}
        >
          Close slot
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
