import { useId } from "react";
import { Button, Modal } from "react-bootstrap";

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
        <p className="small text-body-secondary mb-0">
          Demo only. Confirming simulates the closure on this page.
        </p>
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-outline" onClick={onHide}>Keep slot open</button>
        <Button type="button" variant="danger" onClick={onConfirm}>Close slot</Button>
      </Modal.Footer>
    </Modal>
  );
}
