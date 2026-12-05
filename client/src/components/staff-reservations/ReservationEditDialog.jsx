import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";

import { isAccessDenied } from "../../API/api-request.js";
import BookingAPI, { BookingApiError } from "../../API/booking-api.js";
import StaffEditBookingModal from "../staff-booking/StaffEditBookingModal.jsx";
import { isBeforeMealSlotStart } from "../../utils/meal-slot-menu.js";
import CapacityAPI from "../../API/capacity-api.js";
import { getAllocationTables } from "../../utils/staff-table-allocation.js";

/**
 * @param {{
 *   bookingId: number,
 *   onClose: () => void,
 *   onSaved: (
 *     booking: import("../../models/models.js").BookingDTO,
 *     email: import("../../API/booking-api.js").StaffChangeEmailDTO,
 *   ) => void,
 *   onSessionExpired?: () => void,
 * }} props
 */
export default function ReservationEditDialog({
  bookingId,
  onClose,
  onSaved,
  onSessionExpired,
}) {
  const [booking, setBooking] = useState(
    /** @type {import("../../models/models.js").StaffReservationDetailsDTO | null} */ (
      null
    ),
  );
  const [tables, setTables] = useState(
    /** @type {import("../../utils/staff-table-allocation.js").AllocationTable[]} */ ([]),
  );
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const endSession = useEffectEvent(() => onSessionExpired?.());

  useEffect(() => {
    let active = true;

    BookingAPI.getStaffReservation(bookingId)
      .then(async (details) => {
        if (!active) return;

        if (details.status !== "confirmed") {
          setLoadError("This reservation can no longer be edited.");
          return;
        }

        if (
          !isBeforeMealSlotStart({
            slotDate: details.bookingDate,
            startTime: details.slotStartTime,
          })
        ) {
          setLoadError("Staff changes close when the meal service starts.");
          return;
        }

        const occupancy = await CapacityAPI.getOccupancy(details.bookingDate);
        if (!active) return;

        const slot = occupancy.find(({ slotId }) => slotId === details.slotId);
        if (!slot) {
          setLoadError("Could not load tables for this meal service.");
          return;
        }

        setTables(getAllocationTables(slot.tables, details.allocations));

        setBooking(details);
      })
      .catch((error) => {
        if (!active) return;

        // Reading the reservation or its tables needs a staff session.
        if (isAccessDenied(error)) {
          endSession();
          return;
        }

        setLoadError("Could not load the reservation.");
      });

    return () => {
      active = false;
    };
  }, [bookingId]);

  /** @param {import("../../models/models.js").UpdateStaffBookingDetailsDTO} details */
  async function saveReservation(details) {
    if (savingRef.current) return;

    savingRef.current = true;
    setSaving(true);
    setSaveError("");

    try {
      const {
        booking: updatedBooking,
        emailSent,
        emailRecipient,
      } = await BookingAPI.updateStaffBooking(bookingId, details);
      onSaved(updatedBooking, { emailSent, emailRecipient });
    } catch (error) {
      // Staff sign in again instead of retrying a save the server refuses.
      if (isAccessDenied(error)) {
        onSessionExpired?.();
        return;
      }

      setSaveError(
        error instanceof BookingApiError
          ? error.message
          : "Could not save the reservation. Please try again.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (booking) {
    return (
      <StaffEditBookingModal
        booking={booking}
        tables={tables}
        onClose={onClose}
        onSubmit={saveReservation}
        saving={saving}
        saveError={saveError}
      />
    );
  }

  return (
    <Modal
      show
      centered
      onHide={onClose}
      aria-labelledby="staff-edit-load-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="staff-edit-load-title">Edit reservation</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {loadError ? (
          <Alert variant="danger" className="mb-0">
            {loadError}
          </Alert>
        ) : (
          <p role="status" className="mb-0">
            Loading reservation…
          </p>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
