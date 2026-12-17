import { useState } from "react";
import { Col, Form, Overlay, Row, Tooltip } from "react-bootstrap";

import StatusBadge from "../common/StatusBadge.jsx";
import { canEditMenu } from "../../utils/meal-slot-menu.js";
import SlotOccupancyModal from "./SlotOccupancyModal.jsx";
import { formatCount } from "../../utils/format-count.js";

/**
 * @typedef {import('../../models/models.js').DiningTableDTO} DiningTableDTO
 * @typedef {import('../../API/capacity-api.js').ConfiguredMealSlot} ConfiguredMealSlot
 */

/**
 * @param {Object} props
 * @param {ConfiguredMealSlot[]} props.slots
 * @param {ReadonlySet<number>} [props.closedSlotIds]
 * @param {DiningTableDTO[]} props.tables
 * @param {Map<number, import('../../API/capacity-api.js').SlotOccupancy>} [props.occupancyBySlotId]
 * @param {boolean} [props.isLoadingOccupancy]
 * @param {() => void} props.onAdd
 * @param {() => void} props.onCopyWeek
 * @param {(slot: ConfiguredMealSlot) => void} props.onAssign
 * @param {(slot: ConfiguredMealSlot) => void} props.onOpenMenu
 * @param {(slot: ConfiguredMealSlot) => void} [props.onCloseSlot]
 * @param {(slot: ConfiguredMealSlot) => boolean} props.hasMenu
 */
export default function StaffTimeSlotsPanel({
  slots,
  closedSlotIds,
  tables,
  occupancyBySlotId,
  isLoadingOccupancy = false,
  onAdd,
  onCopyWeek,
  onAssign,
  onOpenMenu,
  onCloseSlot,
  hasMenu,
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [mealFilter, setMealFilter] = useState("");
  const [occupancySlotId, setOccupancySlotId] = useState(
    /** @type {number | null} */ (null),
  );
  const [editNoticeTarget, setEditNoticeTarget] = useState(
    /** @type {HTMLButtonElement | null} */ (null),
  );

  const mealNames = [
    ...new Set(slots.map((slot) => slot.name.trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  const selectedMeal = mealNames.includes(mealFilter) ? mealFilter : "";

  const tableById = new Map(tables.map((table) => [String(table.id), table]));

  const slotSummaries = slots.map((slot) => {
    const assigned = (slot.tableIds || [])
      .map((id) => tableById.get(String(id)))
      .filter(
        /**
         * @param {DiningTableDTO | undefined} table
         * @returns {table is DiningTableDTO}
         */
        (table) => table !== undefined && table.isActive,
      );

    return {
      slot,
      assignedCount: assigned.length,
    };
  });

  const visibleSlots = slotSummaries.filter(({ slot, assignedCount }) => {
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "assigned" ? assignedCount > 0 : assignedCount === 0);

    const matchesMeal =
      selectedMeal === "" || slot.name.trim() === selectedMeal;

    return matchesStatus && matchesMeal;
  });

  const occupancySlot = slots.find((slot) => slot.id === occupancySlotId);
  const selectedOccupancy = occupancySlot
    ? occupancyBySlotId?.get(occupancySlot.id)
    : undefined;

  if (
    occupancySlotId !== null &&
    (!occupancySlot || (!isLoadingOccupancy && !selectedOccupancy))
  ) {
    setOccupancySlotId(null);
  }

  return (
    <section className="cap-panel cap-slots">
      <div className="cap-panel-heading cap-schedule-heading">
        <div>
          <h2>Time slots</h2>
          <p>Set the available tables for each time slot.</p>
        </div>

        <div className="cap-schedule-actions">
          <button type="button" className="cap-outline" onClick={onCopyWeek}>
            <i className="bi bi-copy" aria-hidden="true" />
            Copy week
          </button>

          <button type="button" className="cap-primary" onClick={onAdd}>
            <i className="bi bi-plus-lg" aria-hidden="true" />
            Add time slot
          </button>
        </div>
      </div>

      <div className="d-flex flex-wrap align-items-end gap-3 mt-2">
        <div>
          <Form.Label htmlFor="time-slot-status">Status</Form.Label>
          <Form.Select
            id="time-slot-status"
            size="sm"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="assigned">Tables assigned</option>
            <option value="unassigned">No tables assigned</option>
          </Form.Select>
        </div>

        <div>
          <Form.Label htmlFor="time-slot-meal">Meal</Form.Label>
          <Form.Select
            id="time-slot-meal"
            size="sm"
            value={selectedMeal}
            onChange={(event) => setMealFilter(event.target.value)}
          >
            <option value="">All meals</option>
            {mealNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Form.Select>
        </div>
      </div>

      <Row className="g-0 cap-slot-head">
        <Col as="span" className="cap-slot-column-time">
          Time slot
        </Col>

        <Col as="span" className="cap-slot-column-seats">
          Occupancy
        </Col>

        <Col as="span" className="cap-slot-column-tables">
          Status
        </Col>

        <Col as="span" className="cap-slot-column-actions">
          Actions
        </Col>
      </Row>

      <div className="cap-slot-list d-flex flex-column">
        {visibleSlots.map(({ slot, assignedCount }) => {
          const hasTables = assignedCount > 0;
          const occupancy = occupancyBySlotId?.get(slot.id);
          const isFullyBooked =
            hasTables &&
            occupancy !== undefined &&
            occupancy.totalConfiguredSeats > 0 &&
            occupancy.totalRemainingSeats === 0;

          return (
            <Row
              className={`g-0 align-items-center cap-slot-row${slot.isActive ? "" : " cap-slot-row-inactive"}`}
              key={slot.id}
            >
              <Col className="cap-slot-column-time cap-slot-time d-flex align-items-center">
                <i className="bi bi-clock" aria-hidden="true" />

                <span className="d-flex flex-column">
                  <strong>
                    {slot.startTime} – {slot.endTime}
                  </strong>

                  <small>{slot.name}</small>
                </span>
              </Col>

              <Col className="cap-slot-column-seats">
                {/* [REQUIREMENT] MH-12: Staff can see booked and remaining seats for every time slot. */}
                {occupancy ? (
                  <div className="cap-slot-occupancy d-flex flex-column align-items-start gap-1">
                    <span className="cap-slot-remaining">
                      {formatCount(occupancy.totalRemainingSeats, "seat")}{" "}
                      remaining
                    </span>

                    <small className="text-body-secondary">
                      {occupancy.totalBookedSeats} booked ·{" "}
                      {occupancy.totalConfiguredSeats} total
                    </small>

                    {occupancy.tables.length > 0 && (
                      <>
                        {/* Tables no longer assigned are listed only for their confirmed guests. */}
                        <small className="text-body-secondary">
                          {formatCount(
                            occupancy.tables.filter((table) => table.isAssigned)
                              .length,
                            "table",
                          )}
                        </small>
                        <button
                          type="button"
                          className="btn btn-link link-primary p-0 cap-slot-occupancy-link"
                          aria-haspopup="dialog"
                          aria-label="View table occupancy"
                          onClick={() => setOccupancySlotId(slot.id)}
                        >
                          Table occupancy
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <small className="text-body-secondary">
                    {isLoadingOccupancy ? "Loading…" : "Occupancy unavailable"}
                  </small>
                )}
              </Col>

              <Col className="cap-slot-column-tables">
                <div className="cap-slot-status">
                  {!slot.isActive ? (
                    <StatusBadge>
                      <i className="bi bi-slash-circle-fill" aria-hidden="true" />
                      {closedSlotIds?.has(slot.id) ? "Closed" : "Inactive"}
                    </StatusBadge>
                  ) : !hasTables ? (
                    <StatusBadge variant="warning">
                      <i
                        className="bi bi-exclamation-circle-fill"
                        aria-hidden="true"
                      />
                      Not assigned
                    </StatusBadge>
                  ) : isFullyBooked ? (
                    <StatusBadge variant="warning">
                      <i
                        className="bi bi-exclamation-circle-fill"
                        aria-hidden="true"
                      />
                      Fully booked
                    </StatusBadge>
                  ) : (
                    <StatusBadge variant="success">
                      <i
                        className="bi bi-check-circle-fill"
                        aria-hidden="true"
                      />
                      Assigned
                    </StatusBadge>
                  )}
                </div>
              </Col>

              <Col className="cap-slot-column-actions cap-slot-actions">
                {!hasTables && (
                  <button
                    type="button"
                    className="cap-outline"
                    onClick={() => onAssign(slot)}
                  >
                    Assign tables
                  </button>
                )}
                {/* MH-19: Uncomment these controls when time-slot editing is implemented. */}
                {/*
                <button
                  id={`modify-time-slot-tables-${slot.id}`}
                  type="button"
                  className={`cap-outline${hasTables ? " opacity-50" : ""}`}
                  aria-disabled={hasTables ? true : undefined}
                  aria-describedby={
                    editNoticeTarget?.id ===
                    `modify-time-slot-tables-${slot.id}`
                      ? "edit-time-slot-notice"
                      : undefined
                  }
                  onClick={(event) => {
                    if (hasTables) {
                      setEditNoticeTarget(event.currentTarget);
                      return;
                    }

                    onAssign(slot);
                  }}
                >
                  {hasTables ? "Edit tables" : "Assign tables"}
                </button>
                <button
                  id={`edit-time-slot-${slot.id}`}
                  type="button"
                  className="cap-outline opacity-50"
                  aria-disabled="true"
                  aria-describedby={
                    editNoticeTarget?.id === `edit-time-slot-${slot.id}`
                      ? "edit-time-slot-notice"
                      : undefined
                  }
                  onClick={(event) => setEditNoticeTarget(event.currentTarget)}
                >
                  Edit slot
                </button>
                */}
                {slot.isActive && onCloseSlot && (
                  <button
                    type="button"
                    className="cap-outline"
                    aria-haspopup="dialog"
                    aria-label={`Close slot ${slot.name}, ${slot.startTime}–${slot.endTime}`}
                    onClick={() => onCloseSlot(slot)}
                  >
                    Close slot
                  </button>
                )}
                {(canEditMenu(slot) || hasMenu(slot)) && (
                  <button
                    id={`edit-menu-${slot.id}`}
                    type="button"
                    className="cap-outline"
                    onClick={() => onOpenMenu(slot)}
                  >
                    {canEditMenu(slot)
                      ? hasMenu(slot)
                        ? "Edit menu"
                        : "Add menu"
                      : "View menu"}
                  </button>
                )}
              </Col>
            </Row>
          );
        })}

        {visibleSlots.length === 0 && (
          <p className="cap-empty">
            {slots.length === 0
              ? "No time slots configured yet."
              : "No time slots match these filters."}
          </p>
        )}
      </div>

      <div className="cap-panel-footer cap-slots-footer">
        <span>
          {visibleSlots.length}{" "}
          {visibleSlots.length === 1 ? "time slot" : "time slots"}
        </span>
      </div>

      <Overlay
        target={editNoticeTarget}
        show={editNoticeTarget !== null && editNoticeTarget.isConnected}
        placement="top"
        rootClose
        onHide={() => setEditNoticeTarget(null)}
      >
        <Tooltip id="edit-time-slot-notice">
          {editNoticeTarget?.id.startsWith("edit-menu-")
            ? "Editing a saved menu is not available yet."
            : editNoticeTarget?.id.startsWith("modify-time-slot-tables-")
              ? "Modifying assigned tables will be available soon (MH-19)."
              : "Editing time slots will be available soon (MH-19)."}
        </Tooltip>
      </Overlay>

      {occupancySlot && selectedOccupancy && (
        <SlotOccupancyModal
          slot={occupancySlot}
          occupancy={selectedOccupancy}
          onHide={() => setOccupancySlotId(null)}
        />
      )}
    </section>
  );
}
