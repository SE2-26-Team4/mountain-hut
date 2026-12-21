import { Modal, Table } from "react-bootstrap";

import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";

/**
 * @param {{
 *   slot: import("../../API/capacity-api.js").ConfiguredMealSlot,
 *   occupancy: import("../../API/capacity-api.js").SlotOccupancy,
 *   onHide: () => void,
 * }} props
 */
export default function SlotOccupancyModal({ slot, occupancy, onHide }) {
  return (
    <Modal
      show
      centered
      scrollable
      onHide={onHide}
      aria-labelledby="slot-occupancy-title"
      dialogClassName="cap-occupancy-dialog"
    >
      <Modal.Header closeButton>
        <Modal.Title id="slot-occupancy-title">Table occupancy</Modal.Title>
      </Modal.Header>

      <Modal.Body>
        <div className="staff-reservation-summary">
          <dl className="staff-reservation-summary-facts mt-0">
            <div>
              <dt className="staff-reservation-summary-label">Date</dt>
              <dd>{formatBookingDate(occupancy.bookingDate)}</dd>
            </div>
            <div>
              <dt className="staff-reservation-summary-label">Meal service</dt>
              <dd>{slot.name}</dd>
            </div>
            <div>
              <dt className="staff-reservation-summary-label">Time slot</dt>
              <dd>{formatMealTimeRange(slot.startTime, slot.endTime)}</dd>
            </div>
          </dl>
        </div>

        <p className="small text-body-secondary mb-3">
          {occupancy.totalConfiguredSeats} total · {occupancy.totalBookedSeats}{" "}
          booked · {occupancy.totalRemainingSeats} remaining
        </p>

        <div className="cap-occupancy-table-frame">
          <Table className="cap-occupancy-table align-middle mb-0">
            <caption className="visually-hidden">Occupancy by table</caption>
            <thead>
              <tr>
                <th scope="col">Table</th>
                <th scope="col" className="text-center">
                  Total seats
                </th>
                <th scope="col" className="text-center">
                  Booked
                </th>
                <th scope="col" className="text-center">
                  Remaining
                </th>
              </tr>
            </thead>
            <tbody>
              {occupancy.tables.map((table) => (
                <tr key={table.id}>
                  <th scope="row">
                    {table.name}
                    {/* A removed table still seats its confirmed guests but offers no seats. */}
                    {!table.isAssigned && (
                      <small className="d-block text-body-secondary">
                        No longer assigned
                      </small>
                    )}
                    {!table.isActive && (
                      <small className="d-block text-body-secondary">
                        Inactive
                      </small>
                    )}
                  </th>
                  <td className="text-center">{table.configuredSeats}</td>
                  <td className="text-center">{table.bookedSeats}</td>
                  <td className="text-center">{table.remainingSeats}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <button
          type="button"
          className="cap-outline mh-staff-modal-action"
          onClick={onHide}
        >
          Close
        </button>
      </Modal.Footer>
    </Modal>
  );
}
