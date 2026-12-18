import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";

/**
 * @param {{
 *   slot: Pick<import("../../models/models.js").MealSlotDTO, "name" | "slotDate" | "startTime" | "endTime">
 * }} props
 */
export default function MealSlotSummary({ slot }) {
  return (
    <dl className="staff-reservation-summary staff-reservation-summary-facts mt-0 text-start">
      <div>
        <dt className="staff-reservation-summary-label">Date</dt>
        <dd>{formatBookingDate(slot.slotDate)}</dd>
      </div>
      <div>
        <dt className="staff-reservation-summary-label">Meal service</dt>
        <dd>{slot.name}, {formatMealTimeRange(slot.startTime, slot.endTime)}</dd>
      </div>
    </dl>
  );
}
