import { Link } from "react-router-dom";
import { API_URL } from "../../API/api-request.js";
import MenuDetails from "./MenuDetails.jsx";
import MenuMarkdown from "./MenuMarkdown.jsx";

import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";

/**
 * @param {{
 *   slot: import("../../API/menu-api.js").PublicMealSlotWithMenuDTO,
 *   canBook: boolean,
 * }} props
 */
export default function MealMenuCard({ slot, canBook }) {
  const titleId = `meal-menu-${slot.id}`;

  const menu = slot.menuDetails && {
    ...slot.menuDetails,
    dishes: slot.menuDetails.dishes.map((dish) => ({
      ...dish,
      photoUrl: dish.photoUrl?.startsWith("/meal-slots/")
        ? `${API_URL}${dish.photoUrl}`
        : dish.photoUrl,
    })),
  };

  return (
    <article className="mh-meal-menu-card" aria-labelledby={titleId}>
      <header className="mh-meal-menu-card-header">
        <h3 id={titleId} className="h5 mb-0">
          {slot.name}
        </h3>
        <p className="small mb-0">
          <time dateTime={slot.slotDate}>
            {formatBookingDate(slot.slotDate)}
          </time>
          {" · "}
          {formatMealTimeRange(slot.startTime, slot.endTime)}
        </p>
      </header>

      <div className="mh-meal-menu-card-body">
        {menu ? (
          <MenuDetails menu={menu} />
        ) : slot.menuContent?.trim() ? (
          <MenuMarkdown content={slot.menuContent} />
        ) : (
          <p className="text-secondary mb-0">
            A menu has not been published for this meal service yet.
          </p>
        )}
        {canBook && (
          <div className="mt-4 text-end">
            <Link
              className="mh-meal-menu-action"
              to={`/?${new URLSearchParams({
                bookingDate: slot.slotDate,
                bookingSlot: String(slot.id),
              })}#reserve`}
            >
              Go to booking <span aria-hidden="true">→</span>
            </Link>
          </div>
        )}
      </div>
    </article>
  );
}
