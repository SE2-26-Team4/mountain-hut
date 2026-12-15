import { getDiningTables, getMealSlots } from "../dao/capacity-dao.js";
import { buildBookingConfirmationEmail } from "./booking-confirmation-content.js";
import { sendBookingConfirmationEmail } from "./booking-confirmation-service.js";
import { getMenuForSlot } from "./menu-service.js";

/** @param {string} [saved] */
function dietaryRequirementsForEmail(saved = "") {
  if (!saved) return [];

  try {
    const entries = JSON.parse(saved);
    if (
      Array.isArray(entries) &&
      entries.every(
        (entry) =>
          typeof entry?.description === "string" &&
          typeof entry?.hasAllergies === "boolean",
      )
    ) {
      return entries.map(({ description, hasAllergies }, index) => ({
        description,
        hasAllergies,
        label: `Dietary requirement · Guest ${index + 1}`,
      }));
    }
  } catch {
    // Fall back to the stored text if the list cannot be parsed.
  }

  return [{ hasAllergies: false, description: `Dietary requirements:\n${saved}` }];
}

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
