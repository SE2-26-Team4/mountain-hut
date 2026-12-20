import { API_URL, ApiError, createRequest } from "./api-request.js";

/**
 * @typedef {Omit<
 *   import("../models/models.js").MenuEditorDetailsDTO["dishes"][number],
 *   "imageId"
 * > & { photoUrl: string | null }} PublicMenuDish
 *
 * @typedef {Omit<
 *   import("../models/models.js").MenuEditorDetailsDTO,
 *   "dishes"
 * > & { dishes: PublicMenuDish[] }} PublicMenuDetails
 */

/**
 * @typedef {import('../models/models.js').MealSlotDTO & {
 *   bookingClosesAt: string,
 *   menuContent: string | null,
 *   menuDetails?: PublicMenuDetails | null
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
 * Loads the menu and the reservation impact for a staff meal slot.
 *
 * @param {number} slotId
 * @returns {Promise<import("../models/models.js").StaffMenuResponseDTO>}
 */
async function getMealSlotMenu(slotId) {
  return request(`/capacity/meal-slots/${slotId}/menu`);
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
 * @returns {Promise<import("../models/models.js").StaffMenuSaveResultDTO>}
 */
async function saveMealSlotMenu(slotId, content, details) {
  /** @type {SaveMealSlotMenuRequestDTO & { details?: import("../models/models.js").MenuEditorDetailsDTO }} */
  const payload = details === undefined ? { content } : { content, details };

  return request(`/capacity/meal-slots/${slotId}/menu`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

/** @param {number} slotId */
async function deleteMealSlotMenu(slotId) {
  await request(`/capacity/meal-slots/${slotId}/menu`, {
    method: "DELETE",
  });
}

/**
 * @param {AbortSignal} signal
 * @returns {Promise<Array<{ id: string, name: string, src: string, inLibrary?: boolean }>>}
 */
export async function getDemoMenuImages(signal) {
  try {
    const response = await fetch(`${API_URL}/demo/menu-images`, { signal });
    if (!response.ok) return [];

    const { images } = await response.json();
    return images;
  } catch {
    return [];
  }
}

/** @typedef {{ id: string, name: string }} MenuImageRecord */

/** @param {string} imageId */
function getMenuImageUrl(imageId) {
  return `${API_URL}/capacity/menu-images/${encodeURIComponent(imageId)}`;
}

/** @param {MenuImageRecord} image */
function toLibraryImage(image) {
  return { ...image, src: getMenuImageUrl(image.id) };
}

/** @param {AbortSignal} [signal] */
async function getMenuImages(signal) {
  /** @type {{ images: MenuImageRecord[] }} */
  const { images } = await request("/capacity/menu-images", { signal });

  return images.map(toLibraryImage);
}

/** @param {File} file */
async function uploadMenuImage(file) {
  /** @type {{ image: MenuImageRecord }} */
  const { image } = await request("/capacity/menu-images", {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      "X-Image-Name": encodeURIComponent(file.name),
    },
    body: file,
  });

  return toLibraryImage(image);
}

/** @param {string} imageId */
async function removeMenuImage(imageId) {
  try {
    await request(`/capacity/menu-images/${encodeURIComponent(imageId)}`, {
      method: "DELETE",
    });
  } catch (error) {
    if (
      error instanceof MenuApiError &&
      error.status === 404 &&
      error.code === "IMAGE_NOT_FOUND"
    ) {
      return;
    }

    throw error;
  }
}

const MenuAPI = {
  getMealSlotsWithMenus,
  getMealSlotMenu,
  getPreviousMealSlotMenus,
  saveMealSlotMenu,
  deleteMealSlotMenu,
  getMenuImages,
  getMenuImageUrl,
  uploadMenuImage,
  removeMenuImage,
};

export { MenuApiError };
export default MenuAPI;
