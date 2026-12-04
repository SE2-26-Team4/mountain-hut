import { Col, Form, Row } from "react-bootstrap";

import ExistingHikerPicker from "../staff-booking/ExistingHikerPicker.jsx";

/** @param {ReturnType<typeof import("../../hooks/useStaffReservations.js").default>["filters"]} props */
export default function ReservationFilters({
  bookingDate,
  slotId,
  services,
  isLoading,
  onDateChange,
  onServiceChange,
  status,
  onStatusChange,
  hikerPicker,
}) {
  return (
    <section aria-label="Reservation filters">
      <Row className="staff-reservation-filters">
        <Form.Group
          as={Col}
          xs={12}
          sm={6}
          lg={3}
          controlId="reservations-date"
        >
          <Form.Label>Date</Form.Label>
          <Form.Control
            type="date"
            value={bookingDate}
            onChange={(event) => onDateChange(event.target.value)}
          />
        </Form.Group>

        <Form.Group
          as={Col}
          xs={12}
          sm={6}
          lg={3}
          controlId="reservations-service"
        >
          <Form.Label>Meal service</Form.Label>
          <Form.Select
            value={slotId}
            onChange={(event) => onServiceChange(event.target.value)}
            disabled={!bookingDate || isLoading || services.size === 0}
          >
            <option value="">All meal services</option>
            {[...services].map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Form.Select>
        </Form.Group>

        <Form.Group
          as={Col}
          xs={12}
          sm={6}
          lg={3}
          controlId="reservations-status"
        >
          <Form.Label>Status</Form.Label>
          <Form.Select
            value={status}
            onChange={(event) => onStatusChange(event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
          </Form.Select>
        </Form.Group>

      </Row>

      <ExistingHikerPicker optional {...hikerPicker} />
    </section>
  );
}
