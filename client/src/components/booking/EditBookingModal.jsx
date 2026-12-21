import { useEffect, useState } from "react";
import { Form, Modal } from "react-bootstrap";

import BookingAPI from "../../API/booking-api.js";
import {
  bookingRequestsTooLong,
  dietaryRequirementsIncomplete,
  readBookingRequests,
  toBookingRequestFields,
} from "../../utils/booking-requirements.js";
import Alert from "../common/AutoDismissAlert.jsx";
import ModalActionError from "../common/ModalActionError.jsx";
import BookingRequestFields from "./BookingRequestFields.jsx";

// [REQUIREMENT] MH-06: Hikers can change the date, time, party size, or requirements of their booking.
/**
 * Lets hikers change the date, meal slot, party size, or requirements of a
 * booking (MH-06).
 *
 * @param {{
 *   booking: import("../../models/models.js").BookingDTO,
 *   onClose: () => void,
 *   onSaved: (reservation: import("./BookingConfirmationModal.jsx").BookingConfirmation) => void,
 * }} props
 */
export default function EditBookingModal({ booking, onClose, onSaved }) {
  const [bookingDate, setBookingDate] = useState(booking.bookingDate);
  const [slotId, setSlotId] = useState(String(booking.slotId));
  const [partySize, setPartySize] = useState(String(booking.partySize));
  const [requests, setRequests] = useState(() =>
    readBookingRequests(booking.specialRequests, booking.dietaryRequirements),
  );
  const [mealSlots, setMealSlots] = useState(
    /** @type {import("../../models/models.js").MealSlotDTO[]} */ ([]),
  );
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [slotError, setSlotError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [openedAt] = useState(() => Date.now());

  const mealSlotHelp = slotId ? "" : "Choose an available meal slot.";
  const requestsLengthError = bookingRequestsTooLong(requests)
    ? "Shorten the dietary requirements or special requests."
    : "";
  const dietaryError = dietaryRequirementsIncomplete(
    requests,
    Number(partySize),
  )
    ? "Complete the dietary requirements before saving."
    : "";
  const saveBlockedReason = mealSlotHelp || requestsLengthError || dietaryError;

  const cannotSave = saving || Boolean(saveBlockedReason);

  useEffect(() => {
    let active = true;

    BookingAPI.getMealSlots()
      .then((slots) => {
        if (active) setMealSlots(slots);
      })
      .catch(() => {
        if (active) setSlotError("Could not load alternative meal slots.");
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const availableSlots = mealSlots.filter(
    (slot) =>
      slot.slotDate === bookingDate &&
      (slot.id === booking.slotId ||
        !slot.bookingClosesAt ||
        Date.parse(slot.bookingClosesAt) >= openedAt),
  );

  const showOriginalSlot =
    bookingDate === booking.bookingDate &&
    !availableSlots.some((slot) => slot.id === booking.slotId);

  function getDateHint() {
    if (loadingSlots || slotError) return "";
    if (!bookingDate) return "Enter a valid booking date.";

    if (!showOriginalSlot && availableSlots.length === 0) {
      return "No meal slots are available on this date. Choose another date.";
    }

    if (!slotId) return "Select a meal slot to save your changes.";
    return "";
  }

  const dateHint = getDateHint();

  const dateNeedsCorrection =
    !loadingSlots &&
    !slotError &&
    (!bookingDate || (!showOriginalSlot && availableSlots.length === 0));

  /** @param {import("react").SubmitEvent<HTMLFormElement>} event */
  async function handleSubmit(event) {
    event.preventDefault();
    if (cannotSave) return;

    setSaving(true);
    setSaveError("");

    try {
      const selectedSlot = availableSlots.find(
        (slot) => String(slot.id) === slotId,
      );

      const { booking: savedBooking, emailSent } =
        await BookingAPI.updateBooking(booking.id, {
          bookingDate,
          slotId: Number(slotId),
          partySize: Number(partySize),
          ...toBookingRequestFields(requests),
        });

      const keptOriginalSlot = savedBooking.slotId === booking.slotId;

      onSaved({
        id: savedBooking.id,
        bookingDate: savedBooking.bookingDate,
        mealName:
          savedBooking.slotName ??
          selectedSlot?.name ??
          (keptOriginalSlot ? booking.slotName : undefined) ??
          "Meal service",
        startTime:
          savedBooking.slotStartTime ??
          selectedSlot?.startTime ??
          (keptOriginalSlot ? booking.slotStartTime : undefined) ??
          "",
        endTime:
          savedBooking.slotEndTime ??
          selectedSlot?.endTime ??
          (keptOriginalSlot ? booking.slotEndTime : undefined) ??
          "",
        partySize: savedBooking.partySize,
        dietaryRequirements: savedBooking.dietaryRequirements,
        specialRequests: savedBooking.specialRequests,
        emailSent,
      });
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save your changes.",
      );
      setSaving(false);
    }
  }

  return (
    <Modal
      show
      scrollable
      onHide={saving ? undefined : onClose}
      backdrop={saving ? "static" : true}
      keyboard={!saving}
      aria-labelledby="edit-booking-title"
    >
      <Form
        onSubmit={handleSubmit}
        className="d-flex flex-column overflow-hidden"
      >
        <Modal.Header closeButton={!saving} className="position-relative z-3">
          <Modal.Title id="edit-booking-title">
            Edit booking #{booking.id}
          </Modal.Title>
          <ModalActionError message={saveError} />
        </Modal.Header>

        <Modal.Body>
          {slotError && <Alert variant="warning">{slotError}</Alert>}

          <fieldset disabled={saving}>
            <Form.Group controlId="edit-booking-date" className="mb-3">
              <Form.Label>Date</Form.Label>
              <Form.Control
                type="date"
                value={bookingDate}
                aria-describedby={
                  dateHint ? "edit-booking-date-hint" : undefined
                }
                required
                disabled={loadingSlots || Boolean(slotError)}
                onChange={(event) => {
                  const date = event.target.value;
                  setBookingDate(date);
                  setSlotId(
                    date === booking.bookingDate ? String(booking.slotId) : "",
                  );
                }}
              />
              <Form.Text
                id="edit-booking-date-hint"
                className={
                  dateNeedsCorrection ? "d-block text-danger" : "d-block"
                }
                aria-live="polite"
              >
                {dateHint}
              </Form.Text>
            </Form.Group>

            <Form.Group controlId="edit-booking-slot" className="mb-3">
              <Form.Label>Meal slot</Form.Label>
              <Form.Select
                value={slotId}
                onChange={(event) => setSlotId(event.target.value)}
                required
              >
                <option value="" disabled>
                  {availableSlots.length
                    ? "Select a meal slot"
                    : "No meal slots available"}
                </option>

                {showOriginalSlot && (
                  <option value={booking.slotId}>Current meal slot</option>
                )}

                {availableSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name} ({slot.startTime}–{slot.endTime})
                  </option>
                ))}
              </Form.Select>
              {mealSlotHelp && (
                <p
                  id="edit-booking-save-help"
                  className="small text-danger mt-1 mb-0"
                  role="status"
                >
                  {mealSlotHelp}
                </p>
              )}
            </Form.Group>

            <Form.Group controlId="edit-booking-party" className="mb-3">
              <Form.Label>Party size</Form.Label>
              <Form.Control
                type="number"
                min={1}
                step={1}
                value={partySize}
                onChange={(event) => setPartySize(event.target.value)}
                required
              />
            </Form.Group>

            <BookingRequestFields
              requests={requests}
              onChange={setRequests}
              partySize={Number(partySize)}
              disabled={saving}
              dietaryError={
                mealSlotHelp || requestsLengthError ? "" : dietaryError
              }
              dietaryErrorId="edit-booking-save-help"
            />
            {!mealSlotHelp && requestsLengthError && (
              <p
                id="edit-booking-save-help"
                className="small text-danger mt-2 mb-0"
                role="status"
              >
                {requestsLengthError}
              </p>
            )}
          </fieldset>
        </Modal.Body>

        <Modal.Footer className="justify-content-end">
          <button
            type="button"
            className="cap-outline"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cap-primary booking-edit-save"
            disabled={cannotSave}
            aria-describedby={
              saveBlockedReason ? "edit-booking-save-help" : undefined
            }
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
