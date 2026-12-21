import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";
import StatusBadge from "../common/StatusBadge.jsx";

const statuses = /** @type {const} */ ({
  waiting: {
    label: "Waiting list",
    variant: "warning",
    icon: "bi-hourglass-split",
  },
  offered: {
    label: "Offer available",
    variant: "success",
    icon: "bi-check-circle",
  },
  expired: {
    label: "Offer expired",
    variant: "secondary",
    icon: "bi-clock-history",
  },
  accepted: {
    label: "Accepted",
    variant: "success",
    icon: "bi-calendar-check",
  },
  cancelled: {
    label: "Request closed",
    variant: "secondary",
    icon: "bi-x-circle",
  },
});

const offerDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome",
  dateStyle: "medium",
  timeStyle: "short",
});

/**
 *  Shows a waiting-list request, its status, and any available offer actions
 * (MH-16).
 *
 * @param {{
 *   entry: import("../../models/models.js").WaitingListRequestDTO,
 *   pending: boolean,
 *   countdown?: import("react").ReactNode,
 *   onAccept: () => void,
 *   onWithdraw: () => void,
 * }} props
 */
export default function WaitingListCard({
  entry,
  pending,
  countdown,
  onAccept,
  onWithdraw,
}) {
  const status = statuses[entry.status];
  const canWithdraw = entry.status === "waiting" || entry.status === "offered";

  return (
    <article className="card flex-grow-1 w-100">
      <div
        className={
          countdown
            ? "card-body d-flex flex-column pt-3"
            : "card-body d-flex flex-column"
        }
      >
        {countdown}

        <div className="d-flex justify-content-between align-items-start gap-2">
          <h3 className="h5">{entry.slotName}</h3>
          <div className="mh-booking-status mh-waiting-list-status">
            <StatusBadge variant={status.variant}>
              <i className={`bi ${status.icon}`} aria-hidden="true" />
              {status.label}
            </StatusBadge>
          </div>
        </div>

        <dl className="mb-0">
          <dt>Date</dt>
          <dd>{formatBookingDate(entry.bookingDate)}</dd>

          <dt>Meal slot</dt>
          <dd>
            <span className="d-block">{entry.slotName}</span>
            <span className="d-block small fw-normal">
              {formatMealTimeRange(entry.slotStartTime, entry.slotEndTime)}
            </span>
          </dd>

          <dt>Party size</dt>
          <dd>{entry.partySize}</dd>

          {entry.dietaryRequirements && (
            <>
              <dt>Dietary requirements</dt>
              <dd>Received</dd>
            </>
          )}
          {entry.specialRequests && (
            <>
              <dt>Special requests</dt>
              <dd>Received</dd>
            </>
          )}
          {entry.status === "offered" && entry.offer && (
            <>
              <dt>Accept by</dt>
              <dd>
                {offerDate.format(new Date(entry.offer.acceptanceDeadline))}{" "}
                (hut local time)
              </dd>
            </>
          )}
        </dl>

        {canWithdraw && (
          <div className="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-auto pt-4">
            <button
              type="button"
              className="btn btn-outline-secondary mh-waiting-list-action"
              disabled={pending}
              onClick={onWithdraw}
            >
              Withdraw
            </button>
            {entry.status === "offered" && (
              <button
                type="button"
                className="mh-primary-button mh-waiting-list-action"
                disabled={pending}
                onClick={onAccept}
              >
                Accept offer
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
