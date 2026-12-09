import { withTransaction } from "../db.js";
import {
  getMealSlotMenu,
  getPreviousMealSlotMenus,
  saveMealSlotMenu,
  deleteMealSlotMenu,
} from "../dao/menu-dao.js";

export class MenuServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = "MenuServiceError";
    this.code = code;
  }
}

/**
 * Returns a slot's menu, or null when the slot has no menu.
 *
 * @param {unknown} slotId
 * @throws {import('../dao/menu-dao.js').MealSlotNotFoundError}
 * @throws {MenuServiceError}
 */
export async function getMenuForSlot(slotId) {
  validateSlotId(slotId, "Target");

  return getMealSlotMenu(slotId);
}

/**
 * Returns menus from slots that start before the target slot.
 *
 * @param {unknown} slotId
 * @throws {import('../dao/menu-dao.js').MealSlotNotFoundError}
 * @throws {MenuServiceError}
 */
export async function getPreviousMenusForSlot(slotId) {
  validateSlotId(slotId, "Target");

  return getPreviousMealSlotMenus(slotId);
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {asserts value is number}
 */
function validateSlotId(value, label) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new MenuServiceError(
      "INVALID_MENU",
      `${label} slot ID must be a positive safe integer.`,
    );
  }
}

/**
 * Returns previous menu text for editing without saving it to the target slot.
 * The source must have a reusable menu and start before the target.
 *
 * @param {unknown} sourceSlotId
 * @param {unknown} targetSlotId
 * @returns {Promise<string>}
 * @throws {import('../dao/menu-dao.js').MealSlotNotFoundError}
 * @throws {MenuServiceError}
 */
export async function getMenuReuseDraft(sourceSlotId, targetSlotId) {
  validateSlotId(sourceSlotId, "Source");
  validateSlotId(targetSlotId, "Target");

  // Check source existence separately: an existing slot may have no menu.
  await getMealSlotMenu(sourceSlotId);
  const previousMenus = await getPreviousMealSlotMenus(targetSlotId);
  const sourceMenu = previousMenus.find((menu) => menu.slotId === sourceSlotId);

  if (!sourceMenu || !sourceMenu.content.trim()) {
    throw new MenuServiceError(
      "MENU_NOT_REUSABLE",
      "The source slot must have a nonempty menu and start before the target slot.",
    );
  }

  return sourceMenu.content;
}

/**
 * Saves the public menu text and the optional staff editor details.
 *
 * @param {unknown} targetSlotId
 * @param {unknown} content
 * @param {unknown} [details]
 */
export async function saveMenuForSlot(targetSlotId, content, details) {
  validateSlotId(targetSlotId, "Target");

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new MenuServiceError("INVALID_MENU", "Menu text must not be empty.");
  }

  if (details === undefined) {
    return saveMealSlotMenu(targetSlotId, content);
  }

  if (!isValidMenuDetails(details)) {
    throw new MenuServiceError("INVALID_MENU", "Menu details are invalid.");
  }

  return saveMealSlotMenu(targetSlotId, content, JSON.stringify(details));
}

/** @param {unknown} value */
function isValidMenuDetails(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const details = /** @type {Record<string, unknown>} */ (value);

  return (
    (details.type === "Set menu" || details.type === "À la carte") &&
    typeof details.notes === "string" &&
    Array.isArray(details.dishes) &&
    details.dishes.every(isValidMenuDish)
  );
}

/** @param {unknown} value */
function isValidMenuDish(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const dish = /** @type {Record<string, unknown>} */ (value);

  return (
    typeof dish.id === "string" &&
    typeof dish.name === "string" &&
    dish.name.trim().length > 0 &&
    typeof dish.ingredients === "string" &&
    typeof dish.imageId === "string" &&
    Array.isArray(dish.allergens) &&
    dish.allergens.every((allergen) => typeof allergen === "string")
  );
}

/** @param {unknown} slotId */
export async function deleteMenuForSlot(slotId) {
  validateSlotId(slotId, "Target");
  await deleteMealSlotMenu(slotId);
}

/** Returns one contact per confirmed reservation in the target slot.
 * @param {unknown} slotId
 * @returns {Promise<Array<{email: string | null, slotDate: string, slotName: string, startTime: string}>>}
 */
export async function getMenuReservationContacts(slotId) {
  validateSlotId(slotId, "Target");
  return withTransaction(({ allAsync }) => allAsync(
    `SELECT u.email, s.slot_date AS slotDate, s.name AS slotName,
            s.start_time AS startTime
     FROM bookings b JOIN users u ON u.id = b.hiker_id
     JOIN meal_slots s ON s.id = b.slot_id
     WHERE b.slot_id = ? AND b.status = 'confirmed'
     ORDER BY b.id`,
    [slotId],
  ));
}

/** @param {unknown} slotId */
export async function getMenuReservationImpact(slotId) {
  const contacts = await getMenuReservationContacts(slotId);
  return {
    confirmedReservations: contacts.length,
    reservationsWithEmail: contacts.filter(({ email }) => email?.trim()).length,
  };
}
