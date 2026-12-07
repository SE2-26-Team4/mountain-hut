import { useId, useState } from "react";
import { Alert, Button, Form, Overlay, Tooltip } from "react-bootstrap";

import { suggestTableAllocations } from "../../utils/staff-table-allocation.js";

/** @typedef {import("../../utils/staff-table-allocation.js").TableAllocation} Allocation */

/**
 * `baseAllocations` are the seats the suggestion keeps before filling or
 * trimming: the saved allocation, or the last one arranged by staff.
 *
 * @param {{
 *   tables: import("../../utils/staff-table-allocation.js").AllocationTable[],
 *   baseAllocations: Allocation[],
 *   allocations: Allocation[],
 *   partySize: number,
 *   allocationRuleError?: boolean,
 *   onChange: (allocations: Allocation[]) => void,
 *   disabled?: boolean,
 * }} props
 */
export default function StaffTableAllocationEditor({
  tables,
  baseAllocations,
  allocations,
  partySize,
  allocationRuleError = false,
  onChange,
  disabled = false,
}) {
  const id = useId();
  const [suggestButton, setSuggestButton] = useState(
    /** @type {HTMLButtonElement | null} */ (null),
  );
  const [showSuggestionNotice, setShowSuggestionNotice] = useState(false);
  const suggestionNoticeId = `${id}-suggestion-notice`;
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
    validPartySize &&
    !hasInvalidAssignment &&
    !allocationRuleError &&
    totalAssigned === partySize;
  const suggestedAllocations = suggestTableAllocations(
    tables,
    baseAllocations,
    partySize,
  );
  const suggestionAlreadyApplied =
    allocations.length === suggestedAllocations.length &&
    suggestedAllocations.every(
      ({ tableId, seatsReserved }) =>
        assignedSeats.get(tableId) === seatsReserved,
    );
  const showNotice =
    showSuggestionNotice &&
    suggestionAlreadyApplied &&
    validPartySize &&
    !disabled;

  /** @param {number} tableId @param {string} value */
  function changeSeats(tableId, value) {
    const seatsReserved = Number(value);
    const next = allocations.filter((entry) => entry.tableId !== tableId);

    if (seatsReserved !== 0) {
      next.push({ tableId, seatsReserved });
    }
    setShowSuggestionNotice(false);
    onChange(next);
  }

  return (
    <section className="staff-table-allocation" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="staff-edit-reservation-section-title">
        Table allocation
      </h3>

      {validPartySize && (
        <Alert
          className="staff-table-allocation-status"
          variant={complete ? "success" : "warning"}
          role="status"
        >
          {totalAssigned} of {partySize} guests assigned
          {hasInvalidAssignment &&
            ". Check the seat counts for the selected tables."}
          {allocationRuleError &&
            ". Use the fewest tables and smallest available capacity, and fill all but one assigned table."}
        </Alert>
      )}

      {tables.length === 0 ? (
        <p>No eligible tables are available for this meal service.</p>
      ) : (
        <>
          <div className="cap-occupancy-table-frame staff-table-allocation-frame">
            <div className="staff-table-allocation-columns" aria-hidden="true">
              <span>Table</span>
              <span>Max seats for this booking</span>
              <span>Guests assigned</span>
            </div>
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
                    <span>
                      <span className="staff-table-allocation-mobile-label">
                        Max seats for this booking:{" "}
                      </span>
                      {table.availableSeats}
                    </span>
                    <Form.Group controlId={inputId}>
                      <Form.Label className="staff-table-allocation-mobile-label">
                        Guests assigned
                      </Form.Label>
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
          </div>

          <Button
            className="staff-table-allocation-suggest"
            ref={setSuggestButton}
            type="button"
            variant="outline-secondary"
            disabled={disabled || !validPartySize}
            aria-disabled={suggestionAlreadyApplied || undefined}
            aria-describedby={showNotice ? suggestionNoticeId : undefined}
            onBlur={() => setShowSuggestionNotice(false)}
            onClick={() => {
              if (suggestionAlreadyApplied) {
                setShowSuggestionNotice(true);
                return;
              }

              setShowSuggestionNotice(false);
              onChange(suggestedAllocations);
            }}
          >
            Suggest allocation
          </Button>

          <Overlay
            target={suggestButton}
            show={showNotice}
            placement="top"
            rootClose
            onHide={() => setShowSuggestionNotice(false)}
          >
            <Tooltip id={suggestionNoticeId}>
              The suggested allocation is already applied.
            </Tooltip>
          </Overlay>
        </>
      )}
    </section>
  );
}
