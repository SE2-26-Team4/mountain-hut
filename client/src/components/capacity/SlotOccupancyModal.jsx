import { Button, Modal, Table } from "react-bootstrap";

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
    >
      <Modal.Header closeButton>
        <Modal.Title id="slot-occupancy-title">Table occupancy</Modal.Title>
      </Modal.Header>

      <Modal.Body>
        <div className="bg-body-tertiary rounded p-3 mb-3">
          <div className="text-secondary small">Selected time slot</div>
          <strong>
            {slot.name} · {formatBookingDate(occupancy.bookingDate)} ·{" "}
            {formatMealTimeRange(slot.startTime, slot.endTime)}
          </strong>
        </div>

        <p className="small text-body-secondary mb-3">
          {occupancy.totalConfiguredSeats} total · {occupancy.totalBookedSeats}{" "}
          booked · {occupancy.totalRemainingSeats} remaining
        </p>

        <div className="table-responsive cap-occupancy-table-frame">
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
        <Button type="button" variant="outline-secondary" onClick={onHide}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
