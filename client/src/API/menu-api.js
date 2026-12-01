import { ApiError, createRequest } from "./api-request.js";

/**
 * @typedef {import('../models/models.js').MealSlotDTO & {
 *   bookingClosesAt: string,
 *   menuContent: string | null
 * }} PublicMealSlotWithMenuDTO
 * @typedef {import('../models/models.js').MealSlotMenuDTO} MealSlotMenuDTO
 * @typedef {import('../models/models.js').PreviousMealSlotMenuDTO} PreviousMealSlotMenuDTO
 * @typedef {import('../models/models.js').SaveMealSlotMenuRequestDTO} SaveMealSlotMenuRequestDTO
 */

class MenuApiError extends ApiError {
  name = "MenuApiError";
}

const request = createRequest(
  MenuApiError,
  "The menu request could not be completed.",
);

/**
 * Loads active public meal slots with their menu content when available.
 *
 * @returns {Promise<PublicMealSlotWithMenuDTO[]>}
 */
async function getMealSlotsWithMenus() {
  /** @type {{ mealSlots: PublicMealSlotWithMenuDTO[] }} */
  const data = await request("/meal-slots?includeMenu=true");

  return data.mealSlots;
}

/**
 * Loads a meal slot's menu. Staff only; null means the slot has no menu.
 *
 * @param {number} slotId
 * @returns {Promise<MealSlotMenuDTO | null>}
 */
async function getMealSlotMenu(slotId) {
  /** @type {{ menu: MealSlotMenuDTO | null }} */
  const data = await request(`/capacity/meal-slots/${slotId}/menu`);

  return data.menu;
}

/**
 * Loads menus for earlier meal slots, most recent first. Staff only.
 *
 * @param {number} slotId
 * @returns {Promise<PreviousMealSlotMenuDTO[]>}
 */
async function getPreviousMealSlotMenus(slotId) {
  /** @type {{ menus: PreviousMealSlotMenuDTO[] }} */
  const data = await request(`/capacity/meal-slots/${slotId}/previous-menus`);

  return data.menus;
}

/**
 * Creates or replaces the menu of a meal slot. Staff only.
 * Rejects with a MenuApiError carrying the server's status and error code:
 * 400 (INVALID_MENU) for blank text or an invalid slot ID,
 * 404 (MEAL_SLOT_NOT_FOUND) for a missing slot.
 *
 * @param {number} slotId
 * @param {string} content
 * @param {import("../models/models.js").MenuEditorDetailsDTO} [details]
 * @returns {Promise<MealSlotMenuDTO>}
 */
async function saveMealSlotMenu(slotId, content, details) {
  /** @type {SaveMealSlotMenuRequestDTO & { details?: import("../models/models.js").MenuEditorDetailsDTO }} */
  const payload = details === undefined ? { content } : { content, details };

  /** @type {{ menu: MealSlotMenuDTO }} */
  const data = await request(`/capacity/meal-slots/${slotId}/menu`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

  return data.menu;
}

/** @param {number} slotId */
async function deleteMealSlotMenu(slotId) {
  await request(`/capacity/meal-slots/${slotId}/menu`, {
    method: "DELETE",
  });
}

const MenuAPI = {
  getMealSlotsWithMenus,
  getMealSlotMenu,
  getPreviousMealSlotMenus,
  saveMealSlotMenu,
  deleteMealSlotMenu,
};

export { MenuApiError };
export default MenuAPI;
