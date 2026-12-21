import { useId } from "react";
import { Modal } from "react-bootstrap";

import SuccessCheck from "../common/SuccessCheck.jsx";
import MealSlotSummary from "./MealSlotSummary.jsx";

/**
 * @param {{
 *   title: string,
 *   slot?: import("../../models/models.js").MealSlotDTO,
 *   onClose: () => void,
 *   message?: string,
 *   unchanged?: boolean,
 *   fullWidthAction?: boolean,
 *   status: "confirmed" | "cancelled",
 *   rows: { label: string, count: number, linkLabel?: string, outcome?: "failed" | "skipped", ids?: number[] }[],
 * }} props
 */
export default function StaffNotificationResultModal({
  title, slot, onClose, message, unchanged, status, rows,
  fullWidthAction = false,
}) {
  const titleId = useId();
  const hasNotificationResults = rows.some(({ count }) => count > 0);

  return (
    <Modal show centered scrollable aria-labelledby={titleId} onHide={onClose}>
      <Modal.Header className={`justify-content-center text-center p-4${unchanged ? " border-bottom-0" : ""}`}>
        <div><SuccessCheck /><h2 id={titleId} className="h4 mt-3 mb-0">{title}</h2></div>
      </Modal.Header>
      <Modal.Body className="p-3">
        {slot && <MealSlotSummary slot={slot} />}
        {message && <p className={unchanged ? "mb-0" : undefined}>{message}</p>}
        {!unchanged && !hasNotificationResults && (
          <section className="staff-reservation-summary mb-0" aria-label="Notification results">
            <h3 className="h6">Notification results</h3>
            <p className="text-body-secondary mb-0">No notifications were sent.</p>
          </section>
        )}
        {!unchanged && hasNotificationResults && (
          <section className="staff-reservation-summary mh-staff-modal-summary mb-0" aria-label="Notification results">
            <h3 className="h6">Notification results</h3>
            <dl className="mb-0">
              {rows.map(({ label, count, ids, linkLabel, outcome }) => (
                <div key={label} className="d-flex justify-content-between gap-3 py-1">
                  <dt className="fw-normal">
                    {label}
                    {slot && ids?.length && linkLabel && outcome ? (
                      <a
                        className="d-block link-primary small"
                        href={`/staff/reservations?${new URLSearchParams({
                          bookingDate: slot.slotDate,
                          slotId: String(slot.id),
                          status,
                        })}#notification-bookings=${ids.join(",")}&notification-outcome=${outcome}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {linkLabel} ({ids.length})
                      </a>
                    ) : null}
                  </dt>
                  <dd className="mb-0">{count}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </Modal.Body>
      <Modal.Footer>
        <button
          type="button"
          className={`cap-primary mh-staff-modal-action${fullWidthAction ? " w-100" : ""}`}
          onClick={onClose}
        >
          Done
        </button>
      </Modal.Footer>
    </Modal>
  );
}
