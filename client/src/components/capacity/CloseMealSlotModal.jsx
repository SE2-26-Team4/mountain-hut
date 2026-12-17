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
 *   isSubmitting: boolean,
 *   error: string,
 * }} props
 */
export default function CloseMealSlotModal({ slot, onHide, onConfirm, isSubmitting, error }) {
  const titleId = useId();

  return (
    <Modal
      show
      centered
      scrollable
      onHide={isSubmitting ? undefined : onHide}
      backdrop={isSubmitting ? "static" : true}
      keyboard={!isSubmitting}
      aria-labelledby={titleId}
    >
      <Modal.Header closeButton={!isSubmitting}>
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
        {error && <p className="text-danger mb-0" role="alert">{error}</p>}
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-outline" onClick={onHide} disabled={isSubmitting}>
          Keep slot open
        </button>
        <Button type="button" variant="danger" onClick={onConfirm} disabled={isSubmitting}>
          {isSubmitting ? "Closing slot…" : "Close slot"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
