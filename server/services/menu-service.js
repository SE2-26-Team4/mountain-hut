import { isDeepStrictEqual } from "node:util";

import { listStaffReservations } from "../dao/booking-dao.js";
import {
  getMealSlotMenu,
  getPreviousMealSlotMenus,
  replaceMealSlotMenu,
  deleteMealSlotMenu,
} from "../dao/menu-dao.js";
import { sendBookingConfirmationEmail } from "./booking-confirmation-service.js";
import { buildMenuUpdateEmail } from "./menu-update-content.js";

/**
 * Data types used when a saved menu is compared and announced.
 *
 * @typedef {import('../dao/menu-dao.js').StoredStaffMenu} StoredStaffMenu
 * @typedef {import('./menu-update-content.js').StaffReservation} StaffReservation
 *
 * @typedef {Object} MenuEmailOutcomes
 * @property {number} accepted - Emails accepted by the provider.
 * @property {number} failed - Emails that could not be sent.
 * @property {number} missingAddresses - Reservations without an email address.
 */

/**
 * @typedef {Object} MenuNotificationRecipient
 * @property {number} bookingId
 * @property {string} hikerName
 * @property {string | null} hikerPhone
 * @property {"accepted" | "failed" | "skipped"} outcome
 */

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
 * When an existing menu actually changes, emails the holders of the slot's
 * confirmed reservations; a first save or an unchanged save sends nothing.
 *
 * menuChanged tells staff whether the save modified an existing menu, so a
 * first or unchanged save is not mistaken for a slot without reservations.
 *
 * @param {unknown} targetSlotId
 * @param {unknown} content
 * @param {unknown} [details]
 * @returns {Promise<{
 *   menu: StoredStaffMenu,
 *   menuChanged: boolean,
 *   menuEvent: "published" | "updated" | "unchanged",
 *   emailOutcomes: MenuEmailOutcomes,
 *   notificationRecipients: MenuNotificationRecipient[],
 * }>}
 */
export async function saveMenuForSlot(targetSlotId, content, details) {
  validateSlotId(targetSlotId, "Target");

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new MenuServiceError("INVALID_MENU", "Menu text must not be empty.");
  }

  if (details !== undefined && !isValidMenuDetails(details)) {
    throw new MenuServiceError("INVALID_MENU", "Menu details are invalid.");
  }

  // Look up the reservations first: if this fails, nothing has been saved
  // and staff can simply retry, rather than leaving hikers uninformed.
  const reservations = await listConfirmedReservations(targetSlotId);

  const { previousMenu, menu } = await replaceMealSlotMenu(
    targetSlotId,
    content,
    details === undefined ? undefined : JSON.stringify(details),
  );

  const menuChanged = isMenuChange(previousMenu, menu);
  const menuEvent =
    previousMenu === null ? "published" : menuChanged ? "updated" : "unchanged";

  /** @type {MenuNotificationRecipient[]} */
  const notificationRecipients = [];

  const emailOutcomes =
    menuEvent === "unchanged"
      ? { accepted: 0, failed: 0, missingAddresses: 0 }
      : await notifyMenuUpdate(
          reservations,
          menu,
          menuEvent,
          notificationRecipients,
        );

  return {
    menu,
    menuChanged,
    menuEvent,
    emailOutcomes,
    notificationRecipients,
  };
}

/**
 * Tells an actual change to an existing menu apart from a first save or a
 * save that leaves both the text and the editor details as they were.
 * Details are compared as values, so the order of their keys does not matter.
 *
 * @param {StoredStaffMenu | null} previousMenu
 * @param {StoredStaffMenu} menu
 */
function isMenuChange(previousMenu, menu) {
  if (previousMenu === null) {
    return false;
  }

  return (
    previousMenu.content !== menu.content ||
    !isDeepStrictEqual(
      parseDetails(previousMenu.detailsJson),
      parseDetails(menu.detailsJson),
    )
  );
}

/** @param {string | undefined} detailsJson */
function parseDetails(detailsJson) {
  return detailsJson === undefined ? null : JSON.parse(detailsJson);
}

/**
 * Lists the reservations affected by a change to the slot's menu.
 * Cancelled reservations are left out.
 *
 * @param {number} slotId
 * @returns {Promise<StaffReservation[]>}
 */
async function listConfirmedReservations(slotId) {
  const reservations = await listStaffReservations({ slotId });

  return reservations.filter(({ status }) => status === "confirmed");
}

/** @param {StaffReservation} reservation */
function hasEmailAddress({ hikerEmail }) {
  return typeof hikerEmail === "string" && hikerEmail.trim().length > 0;
}

/**
 * Emails the updated menu to each reservation that has an address.
 * A failed email is logged and counted, and never undoes the saved menu.
 *
 * @param {StaffReservation[]} reservations
 * @param {StoredStaffMenu} menu
 * @param {"published" | "updated"} menuEvent
 * @param {MenuNotificationRecipient[]} notificationRecipients
 * @returns {Promise<MenuEmailOutcomes>}
 */
async function notifyMenuUpdate(
  reservations,
  menu,
  menuEvent,
  notificationRecipients,
) {
  const outcomes = { accepted: 0, failed: 0, missingAddresses: 0 };

  for (const reservation of reservations) {
    const recipient = {
      bookingId: reservation.id,
      hikerName: reservation.hikerName,
      hikerPhone: reservation.hikerPhone ?? null,
    };

    if (!hasEmailAddress(reservation)) {
      outcomes.missingAddresses++;
      notificationRecipients.push({ ...recipient, outcome: "skipped" });
      continue;
    }

    try {
      await sendBookingConfirmationEmail(
        buildMenuUpdateEmail({ reservation, menu, menuEvent }),
      );
      outcomes.accepted++;
      notificationRecipients.push({ ...recipient, outcome: "accepted" });
    } catch (error) {
      console.error(
        `Menu saved, but the update email for booking #${reservation.id} could not be sent:`,
        error,
      );
      outcomes.failed++;
      notificationRecipients.push({ ...recipient, outcome: "failed" });
    }
  }

  return outcomes;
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

/**
 * Counts the confirmed reservations a change to the slot's menu would
 * affect, and how many of them can be told by email.
 *
 * @param {unknown} slotId
 */
export async function getMenuReservationImpact(slotId) {
  validateSlotId(slotId, "Target");

  const reservations = await listConfirmedReservations(slotId);

  return {
    confirmedReservations: reservations.length,
    reservationsWithEmail: reservations.filter(hasEmailAddress).length,
  };
}
