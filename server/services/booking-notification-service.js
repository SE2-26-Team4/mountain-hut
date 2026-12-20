import { getDiningTables, getMealSlots } from "../dao/capacity-dao.js";
import { getBookingById } from "../dao/booking-dao.js";
import {
  buildBookingConfirmationEmail,
  dietaryRequirementsForEmail,
} from "./booking-confirmation-content.js";
import { sendBookingConfirmationEmail } from "./booking-confirmation-service.js";
import { getMenuForSlot } from "./menu-service.js";
import { withSlotNotificationLock } from "./slot-notification-lock.js";

/**
 * Sends a confirmation for an already saved or cancelled booking.
 * Delivery failures are logged and do not undo the database change.
 *
 * @param {{ full_name: string, email: string | null }} hiker
 * @param {import('../models/models.js').BookingDTO} booking
 * @param {{ isEdit?: boolean, isCancellation?: boolean, cancellationRequestedBy?: "hiker" | "mountain_hut" }} [options]
 * @returns {Promise<boolean>}
 */
export async function sendBookingConfirmation(
  hiker,
  booking,
  { isEdit = false, isCancellation = false, cancellationRequestedBy } = {},
) {
  const recipient = hiker.email;
  if (!recipient) return false;
  const recipientHiker = { ...hiker, email: recipient };

  if (!isCancellation) {
    return withSlotNotificationLock(booking.slotId, async () => {
      try {
        const current = await getBookingById(booking.id);
        if (!current || current.status !== "confirmed" || current.slotId !== booking.slotId) {
          console.error(`Booking ${booking.id} changed before its confirmation email could be sent.`);
          return false;
        }
      } catch (error) {
        console.error(`Could not verify booking ${booking.id} before sending its confirmation email:`, error);
        return false;
      }
      return sendConfirmation(recipientHiker, booking, { isEdit, isCancellation, cancellationRequestedBy });
    });
  }

  return sendConfirmation(recipientHiker, booking, { isEdit, isCancellation, cancellationRequestedBy });
}

/**
 * @param {{ full_name: string, email: string }} hiker
 * @param {import('../models/models.js').BookingDTO} booking
 * @param {{ isEdit: boolean, isCancellation: boolean, cancellationRequestedBy?: "hiker" | "mountain_hut" }} options
 * @returns {Promise<boolean>}
 */
async function sendConfirmation(hiker, booking, { isEdit, isCancellation, cancellationRequestedBy }) {
  const recipient = hiker.email;

  try {
    const [mealSlots, tables] = await Promise.all([getMealSlots(), getDiningTables()]);
    const mealSlot = mealSlots.find((slot) => slot.id === booking.slotId);
    if (!mealSlot) throw new Error(`Meal slot ${booking.slotId} not found.`);

    const allocatedTableIds = new Set(
      booking.allocations.map((allocation) => allocation.tableId),
    );
    const menu = !isEdit && !isCancellation
      ? await getMenuForSlot(booking.slotId).catch((error) => {
          console.error(`Could not load the menu for meal slot ${booking.slotId}:`, error);
          return null;
        })
      : null;
    const email = buildBookingConfirmationEmail({
      isEdit,
      isCancellation,
      cancellationRequestedBy,
      hasPublishedMenu: menu !== null,
      hiker: { full_name: hiker.full_name, email: recipient },
      booking,
      mealSlot,
      tables: tables.filter((table) => allocatedTableIds.has(table.id)),
      requirements: [
        ...dietaryRequirementsForEmail(booking.dietaryRequirements),
        ...(booking.specialRequests
          ? [{ hasAllergies: false, label: "Special requests", description: booking.specialRequests }]
          : []),
      ],
    });

    await sendBookingConfirmationEmail(email);
    return true;
  } catch (emailError) {
    console.error("Booking saved, but confirmation email could not be sent:", emailError);
    return false;
  }
}
