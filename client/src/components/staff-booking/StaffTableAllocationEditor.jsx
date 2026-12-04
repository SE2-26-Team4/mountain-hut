import { useId } from "react";
import { Alert, Button, Form } from "react-bootstrap";

import { suggestTableAllocations } from "../../utils/staff-table-allocation.js";

/** @typedef {import("../../utils/staff-table-allocation.js").TableAllocation} Allocation */

/**
 * @param {{
 *   tables: import("../../utils/staff-table-allocation.js").AllocationTable[],
 *   savedAllocations: Allocation[],
 *   allocations: Allocation[],
 *   partySize: number,
 *   onChange: (allocations: Allocation[]) => void,
 *   disabled?: boolean,
 * }} props
 */
export default function StaffTableAllocationEditor({
  tables,
  savedAllocations,
  allocations,
  partySize,
  onChange,
  disabled = false,
}) {
  const id = useId();
  const assignedSeats = new Map(
    allocations.map(({ tableId, seatsReserved }) => [tableId, seatsReserved]),
  );
  const tableLimits = new Map(
    tables.map(({ id, availableSeats }) => [id, availableSeats]),
  );
  const totalAssigned = allocations.reduce(
    (total, entry) => total + entry.seatsReserved,
    0,
  );
  const validPartySize = Number.isSafeInteger(partySize) && partySize > 0;
  const hasInvalidAssignment = allocations.some(
    ({ tableId, seatsReserved }) =>
      !Number.isSafeInteger(seatsReserved) ||
      seatsReserved < 1 ||
      !tableLimits.has(tableId) ||
      seatsReserved > (tableLimits.get(tableId) ?? 0),
  );
  const complete =
    validPartySize && !hasInvalidAssignment && totalAssigned === partySize;

  /** @param {number} tableId @param {string} value */
  function changeSeats(tableId, value) {
    const seatsReserved = Number(value);
    const next = allocations.filter((entry) => entry.tableId !== tableId);

    if (seatsReserved !== 0) {
      next.push({ tableId, seatsReserved });
    }
    onChange(next);
  }

  return (
    <section className="staff-table-allocation" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Table allocation</h3>

      {validPartySize && (
        <Alert variant={complete ? "success" : "warning"} role="status">
          {totalAssigned} of {partySize} guests assigned
          {hasInvalidAssignment &&
            ". Check the seat counts for the selected tables."}
        </Alert>
      )}

      {tables.length === 0 ? (
        <p>No eligible tables are available for this meal service.</p>
      ) : (
        <>
          <ul className="staff-table-allocation-list">
            {tables.map((table) => {
              const seats = assignedSeats.get(table.id) ?? 0;
              const invalid =
                !Number.isSafeInteger(seats) ||
                seats < 0 ||
                seats > table.availableSeats;
              const inputId = `${id}-table-${table.id}`;

              return (
                <li className="staff-table-allocation-row" key={table.id}>
                  <span className="staff-table-allocation-name">
                    {table.name}
                  </span>
                  <span>{table.availableSeats} available for this booking</span>
                  <Form.Group controlId={inputId}>
                    <Form.Label>Guests assigned</Form.Label>
                    <Form.Control
                      aria-label={`Guests assigned to ${table.name}`}
                      aria-describedby={
                        invalid ? `${inputId}-error` : undefined
                      }
                      type="number"
                      min={0}
                      max={table.availableSeats}
                      step={1}
                      value={seats === 0 ? "" : seats}
                      placeholder="0"
                      inputMode="numeric"
                      disabled={disabled}
                      isInvalid={invalid}
                      onChange={(event) =>
                        changeSeats(table.id, event.target.value)
                      }
                    />
                    {invalid && (
                      <Form.Control.Feedback
                        type="invalid"
                        id={`${inputId}-error`}
                      >
                        Enter a whole number from 0 to {table.availableSeats}.
                      </Form.Control.Feedback>
                    )}
                  </Form.Group>
                </li>
              );
            })}
          </ul>

          <Button
            type="button"
            variant="outline-secondary"
            disabled={disabled || !validPartySize}
            onClick={() =>
              onChange(
                suggestTableAllocations(tables, savedAllocations, partySize),
              )
            }
          >
            Suggest allocation
          </Button>
        </>
      )}
    </section>
  );
}
