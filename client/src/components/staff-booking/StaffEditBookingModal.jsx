import { useId, useState } from "react";
import { Alert, Button, Form, Modal } from "react-bootstrap";

import BookingRequestFields from "../booking/BookingRequestFields.jsx";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import {
  bookingRequestsTooLong,
  dietaryRequirementsIncomplete,
  readBookingRequests,
  toBookingRequestFields,
} from "../../utils/booking-requirements.js";

/**
 * @param {{
 *   booking: import("../../models/models.js").StaffReservationDetailsDTO,
 *   onClose: () => void,
 *   onSubmit: (details: { partySize: number, dietaryRequirements: string }) => void,
 *   saving?: boolean,
 *   saveError?: string,
 * }} props
 */
export default function StaffEditBookingModal({
  booking,
  onClose,
  onSubmit,
  saving = false,
  saveError = "",
}) {
  const id = useId();
  const formId = `${id}-form`;
  const titleId = `${id}-title`;
  const saveHelpId = `${id}-save-help`;

  const [partySize, setPartySize] = useState(String(booking.partySize));
  const [requests, setRequests] = useState(() =>
    readBookingRequests(
      booking.specialRequests ?? "",
      booking.dietaryRequirements ?? "",
    ),
  );

  const guestCount = Number(partySize);
  const validGuestCount = Number.isSafeInteger(guestCount) && guestCount >= 1;
  const mealService = formatMealSlot(booking);

  // The staff update payload contains dietary requirements, not special requests.
  const editableRequests = { ...requests, special: "" };

  let saveBlockedReason = "";
  if (!validGuestCount) {
    saveBlockedReason = "Enter a whole number of guests greater than zero.";
  } else if (bookingRequestsTooLong(editableRequests)) {
    saveBlockedReason = "Shorten the dietary requirement descriptions.";
  } else if (dietaryRequirementsIncomplete(editableRequests, guestCount)) {
    saveBlockedReason = "Complete the dietary requirements before saving.";
  }

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function handleSubmit(event) {
    event.preventDefault();
    if (saving || saveBlockedReason) return;

    const { dietaryRequirements } = toBookingRequestFields(editableRequests);
    onSubmit({ partySize: guestCount, dietaryRequirements });
  }

  return (
    <Modal
      show
      centered
      scrollable
      onHide={saving ? undefined : onClose}
      aria-labelledby={titleId}
    >
      <Modal.Header closeButton={!saving}>
        <Modal.Title id={titleId}>Edit reservation</Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {saveError && <Alert variant="danger">{saveError}</Alert>}

        <div className="staff-reservation-summary">
          <div className="staff-reservation-summary-value">
            {booking.hikerName}
          </div>
          <div className="staff-reservation-summary-label">
            {formatBookingDate(booking.bookingDate)}
            {mealService && ` · ${mealService}`}
          </div>
        </div>

        <Form id={formId} onSubmit={handleSubmit}>
          <Form.Group controlId={`${id}-guests`} className="mb-3">
            <Form.Label>Guests</Form.Label>
            <Form.Control
              type="number"
              min={1}
              step={1}
              required
              value={partySize}
              disabled={saving}
              onChange={(event) => setPartySize(event.target.value)}
            />
          </Form.Group>

          <BookingRequestFields
            staff
            requests={requests}
            onChange={setRequests}
            partySize={validGuestCount ? guestCount : 0}
            specialRequestsReadOnly
            disabled={saving}
          />
        </Form>
      </Modal.Body>

      <Modal.Footer>
        {saveBlockedReason && (
          <div
            id={saveHelpId}
            className="w-100 small text-secondary"
            role="status"
          >
            {saveBlockedReason}
          </div>
        )}

        <Button
          type="button"
          variant="outline-secondary"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          disabled={saving || Boolean(saveBlockedReason)}
          aria-describedby={saveBlockedReason ? saveHelpId : undefined}
        >
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
