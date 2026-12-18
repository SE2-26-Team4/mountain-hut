import { useEffect, useId, useState } from "react";
import { Alert, Button, Modal, Table } from "react-bootstrap";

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
      <Modal.Header closeButton>
        <div className="flex-grow-1 text-center">
          <CancellationMark />
          <Modal.Title id={titleId} className="mt-3">Close meal slot?</Modal.Title>
        </div>
      </Modal.Header>

      <Modal.Body>
        <dl className="mh-reservation-summary mb-3">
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
              <Table responsive className="align-middle mb-0">
                <caption className="visually-hidden">Confirmed reservations affected by closure</caption>
                <thead>
                  <tr>
                    <th scope="col">Reservation</th>
                    <th scope="col">Hiker</th>
                    <th scope="col">Guests</th>
                    <th scope="col">Contact</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((booking) => {
                    const phone = "hikerPhone" in booking && typeof booking.hikerPhone === "string"
                      ? booking.hikerPhone.trim()
                      : "";
                    const dialNumber = phone.replace(/[^\d+]/g, "");

                    return (
                      <tr key={booking.id}>
                        <th scope="row">#{booking.id}</th>
                        <td>{booking.hikerName}</td>
                        <td>{booking.partySize}</td>
                        <td>
                          {booking.hikerEmail && <div>{booking.hikerEmail}</div>}
                          {phone && (
                            <div>
                              {/^\+?\d+$/.test(dialNumber)
                                ? <a href={`tel:${dialNumber}`}>{phone}</a>
                                : phone}
                            </div>
                          )}
                          {!booking.hikerEmail && !phone && "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </>
          )}
        </section>

        <p className="small text-body-secondary mb-0">
          Demo only. Confirming simulates the closure on this page.
        </p>
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-outline" onClick={onHide}>Keep slot open</button>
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
