import { useId, useState } from "react";
import { Alert, Form, Modal } from "react-bootstrap";

import {
  bookingRequestsTooLong,
  dietaryRequirementsIncomplete,
  readBookingRequests,
  toBookingRequestFields,
} from "../../utils/booking-requirements.js";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealSlot } from "../../utils/format-meal-slot.js";
import {
  followsTableAllocationRules,
  suggestTableAllocations,
} from "../../utils/staff-table-allocation.js";
import BookingRequestFields from "../booking/BookingRequestFields.jsx";
import StatusBadge from "../common/StatusBadge.jsx";
import StaffTableAllocationEditor from "./StaffTableAllocationEditor.jsx";

/**
 * @param {{
 *   booking: import("../../models/models.js").StaffReservationDetailsDTO,
 *   tables: import("../../utils/staff-table-allocation.js").AllocationTable[],
 *   onClose: () => void,
 *   onSubmit: (details: import("../../models/models.js").UpdateStaffBookingDetailsDTO) => void,
 *   saving?: boolean,
 *   saveError?: string,
 * }} props
 */
export default function StaffEditBookingModal({
  booking,
  tables,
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
  // The allocation last set in the table editor, initially the saved one.
  // A new party size adapts it, so guests moved by staff keep their tables.
  const [arrangedAllocations, setArrangedAllocations] = useState(() =>
    booking.allocations.map(({ tableId, seatsReserved }) => ({
      tableId,
      seatsReserved,
    })),
  );
  const [allocations, setAllocations] = useState(arrangedAllocations);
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

  const seatLimits = new Map(
    tables.map(({ id, availableSeats }) => [id, availableSeats]),
  );
  const totalAssigned = allocations.reduce(
    (total, { seatsReserved }) => total + seatsReserved,
    0,
  );
  const invalidAllocation = allocations.some(
    ({ tableId, seatsReserved }) =>
      !Number.isSafeInteger(seatsReserved) ||
      seatsReserved < 1 ||
      seatsReserved > (seatLimits.get(tableId) ?? 0),
  );
  const unchangedAssignment =
    guestCount === booking.partySize &&
    allocations.length === booking.allocations.length &&
    booking.allocations.every((saved) =>
      allocations.some(
        (allocation) =>
          allocation.tableId === saved.tableId &&
          allocation.seatsReserved === saved.seatsReserved,
      ),
    );
  const { dietaryRequirements } = toBookingRequestFields(editableRequests);
  const savedDietaryRequirements = toBookingRequestFields(
    readBookingRequests(
      booking.specialRequests ?? "",
      booking.dietaryRequirements ?? "",
    ),
  ).dietaryRequirements;
  const hasChanges =
    !unchangedAssignment || dietaryRequirements !== savedDietaryRequirements;

  const allocationRuleError =
    validGuestCount &&
    !invalidAllocation &&
    totalAssigned === guestCount &&
    !unchangedAssignment &&
    !followsTableAllocationRules(tables, allocations, guestCount);

  const guestError = validGuestCount
    ? ""
    : "Enter a whole number of guests greater than zero.";
  const dietaryError = bookingRequestsTooLong(editableRequests)
    ? "Shorten the dietary requirement descriptions."
    : dietaryRequirementsIncomplete(editableRequests, guestCount)
      ? "Complete the dietary requirements before saving."
      : "";
  const allocationError =
    invalidAllocation || totalAssigned !== guestCount
      ? "View table allocation and assign all guests without exceeding table capacity."
      : allocationRuleError
        ? "Use the fewest tables and smallest available capacity, and fill all but one assigned table."
        : "";
  const saveBlockedReason = guestError || dietaryError || allocationError;

  /** @param {import("../../utils/staff-table-allocation.js").TableAllocation[]} next */
  function arrangeTables(next) {
    setArrangedAllocations(next);
    setAllocations(next);
  }

  /** @type {NonNullable<import("react").ComponentProps<typeof Form>["onSubmit"]>} */
  function handleSubmit(event) {
    event.preventDefault();
    if (saving || saveBlockedReason || !hasChanges) return;

    onSubmit({ partySize: guestCount, dietaryRequirements, allocations });
  }

  return (
    <Modal
      show
      centered
      scrollable
      size="lg"
      onHide={saving ? undefined : onClose}
      aria-labelledby={titleId}
    >
      <Modal.Header closeButton={!saving}>
        <Modal.Title id={titleId}>Edit reservation</Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {saveError && <Alert variant="danger">{saveError}</Alert>}

        <div className="staff-reservation-summary">
          <div className="staff-reservation-summary-heading">
            <div className="staff-reservation-summary-value">
              {booking.hikerName}
            </div>
            <span className="cap-slot-status staff-reservation-status">
              <StatusBadge variant="success">
                <i className="bi bi-check-circle-fill" aria-hidden="true" />
                Confirmed
              </StatusBadge>
            </span>
          </div>

          <dl className="staff-reservation-summary-facts">
            <div>
              <dt className="staff-reservation-summary-label">Date</dt>
              <dd>{formatBookingDate(booking.bookingDate)}</dd>
            </div>
            {mealService && (
              <div>
                <dt className="staff-reservation-summary-label">
                  Meal service
                </dt>
                <dd>{mealService}</dd>
              </div>
            )}
          </dl>
        </div>

        <Form id={formId} onSubmit={handleSubmit}>
          <div>
            <h3 className="staff-edit-reservation-section-title">
              Reservation details
            </h3>
            <Form.Group controlId={`${id}-guests`} className="mb-3">
              <Form.Label>Guests</Form.Label>
              <Form.Control
                type="number"
                min={1}
                step={1}
                required
                value={partySize}
                disabled={saving}
                onChange={(event) => {
                  const value = event.target.value;
                  setPartySize(value);
                  setAllocations(
                    suggestTableAllocations(
                      tables,
                      arrangedAllocations,
                      Number(value),
                    ),
                  );
                }}
              />
              {(guestError || allocationError) && (
                <Form.Control.Feedback
                  id={saveHelpId}
                  type="invalid"
                  className="d-block"
                  role="status"
                >
                  {guestError || allocationError}
                </Form.Control.Feedback>
              )}
            </Form.Group>

            <details className="staff-edit-reservation-allocation">
              <summary>
                Table allocation
                {validGuestCount &&
                  ` · ${totalAssigned} of ${guestCount} guests assigned`}
              </summary>

              <StaffTableAllocationEditor
                tables={tables}
                baseAllocations={arrangedAllocations}
                allocations={allocations}
                partySize={validGuestCount ? guestCount : 0}
                allocationRuleError={allocationRuleError}
                onChange={arrangeTables}
                disabled={saving}
              />
            </details>

            <BookingRequestFields
              staff
              requests={requests}
              onChange={setRequests}
              partySize={validGuestCount ? guestCount : 0}
              specialRequestsReadOnly
              disabled={saving}
              dietaryError={guestError ? "" : dietaryError}
              dietaryErrorId={saveHelpId}
            />
          </div>
        </Form>
      </Modal.Body>

      <Modal.Footer>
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
          form={formId}
          className="cap-primary booking-edit-save"
          disabled={saving || Boolean(saveBlockedReason) || !hasChanges}
          aria-describedby={saveBlockedReason ? saveHelpId : undefined}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}
