import { useMemo, useState } from "react";
import { Overlay, Tooltip } from "react-bootstrap";

/**
 * @typedef {import('../../models/models.js').DiningTableDTO} DiningTableDTO
 */

/**
 * @param {Object} props
 * @param {DiningTableDTO[]} props.tables
 * @param {() => void} props.onAdd
 */
export default function StaffTablesPanel({ tables, onAdd }) {
  const [query, setQuery] = useState("");
  const [editNoticeTarget, setEditNoticeTarget] = useState(
    /** @type {HTMLButtonElement | null} */ (null),
  );

  const filtered = useMemo(
    () =>
      tables.filter((table) =>
        table.name.toLowerCase().includes(query.toLowerCase()),
      ),
    [tables, query],
  );

  return (
    <section className="cap-panel cap-tables">
      <div className="cap-panel-heading cap-tables-heading">
        <div>
          <h2>Tables</h2>

          <p>Manage tables and seats.</p>
        </div>

        <button type="button" className="cap-primary" onClick={onAdd}>
          <i className="bi bi-plus-lg" aria-hidden="true" />
          Add table
        </button>
      </div>

      <div className="cap-search">
        <i className="bi bi-search" aria-hidden="true" />

        <input
          placeholder="Search tables..."
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          aria-label="Search tables"
        />
      </div>

      <div className="cap-table-list d-flex flex-column">
        {filtered.map((table) => (
          <div
            className="cap-table-item d-flex align-items-center"
            key={table.id}
          >
            <span className="cap-table-symbol">
              <i className="bi bi-people" aria-hidden="true" />
            </span>

            <span className="cap-table-copy d-flex flex-column">
              <strong>{table.name}</strong>

              <small>
                {table.seatCount} seats
                {!table.isActive ? " · Inactive" : ""}
              </small>
            </span>

            <button
              id={`edit-dining-table-${table.id}`}
              type="button"
              className="cap-icon-button opacity-50"
              aria-label={`Edit ${table.name}`}
              aria-disabled="true"
              aria-describedby={
                editNoticeTarget?.id === `edit-dining-table-${table.id}`
                  ? "edit-dining-table-notice"
                  : undefined
              }
              onClick={(event) => setEditNoticeTarget(event.currentTarget)}
            >
              <i className="bi bi-pencil" aria-hidden="true" />
            </button>
          </div>
        ))}

        {filtered.length === 0 && <p className="cap-empty">No tables found.</p>}
      </div>

      <div className="cap-panel-footer cap-tables-footer">
        <span>{filtered.length} tables</span>
      </div>
      <Overlay
        target={editNoticeTarget}
        show={editNoticeTarget !== null && editNoticeTarget.isConnected}
        placement="top"
        rootClose
        onHide={() => setEditNoticeTarget(null)}
      >
        <Tooltip id="edit-dining-table-notice">
          Editing tables will be available soon.
        </Tooltip>
      </Overlay>
    </section>
  );
}
