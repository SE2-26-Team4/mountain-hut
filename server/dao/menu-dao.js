import { withTransaction } from "../db.js";
import { demoMenuImages } from "../init/demo-menus.js";
import { getMealStartTimestamp } from "../services/booking-time.js";
import { getMealSlots } from "./capacity-dao.js";

/**
 * API data types used to store the menu of each meal slot.
 *
 * @typedef {import('../models/models.js').MealSlotMenuDTO} MealSlotMenuDTO
 * @typedef {import('../models/models.js').PreviousMealSlotMenuDTO} PreviousMealSlotMenuDTO
 *
 * @typedef {import('../db.js').TransactionQueries} TransactionQueries
 */

/* ERRORS */

/**
 * Reports a meal slot that does not exist.
 * Lets the API tell a missing slot apart from a slot without a menu.
 */
export class MealSlotNotFoundError extends Error {
  /**
   * @param {number} slotId
   */
  constructor(slotId) {
    super("The meal slot was not found.");

    this.name = "MealSlotNotFoundError";
    this.code = "MEAL_SLOT_NOT_FOUND";
    this.slotId = slotId;
  }
}

export class MealSlotStartedError extends Error {
  constructor() {
    super("The meal slot has already started.");
    this.name = "MealSlotStartedError";
    this.code = "MEAL_SLOT_STARTED";
  }
}

export class MenuImageUnavailableError extends Error {
  constructor() {
    super("A selected photo is no longer available. Choose another photo.");
    this.name = "MenuImageUnavailableError";
    this.code = "MENU_IMAGE_UNAVAILABLE";
  }
}

/* HELPERS */

/**
 * @param {TransactionQueries["getAsync"]} getAsync
 * @param {number} slotId
 * @param {string} detailsJson
 */
async function assertMenuImagesAvailable(getAsync, slotId, detailsJson) {
  const demoImageIds = JSON.stringify(demoMenuImages.map(({ id }) => id));

  const missingImage = await getAsync(
    `SELECT 1
     FROM json_each(?, '$.dishes') AS draft_dish
     WHERE json_extract(draft_dish.value, '$.imageId') <> ''
              AND NOT EXISTS (
         SELECT 1
         FROM json_each(?) AS demo
         WHERE demo.value = json_extract(draft_dish.value, '$.imageId')
           AND (
             NOT EXISTS (
               SELECT 1
               FROM removed_demo_menu_images AS removed
               WHERE removed.image_id = demo.value
             )
             OR EXISTS (
               SELECT 1
               FROM meal_slot_menu_details AS saved
               JOIN json_each(saved.details_json, '$.dishes') AS saved_dish
               WHERE saved.slot_id = ?
                 AND json_extract(saved_dish.value, '$.imageId') = demo.value
             )
           )
       )
       AND NOT EXISTS (
         SELECT 1
         FROM menu_images AS image
         WHERE image.id = json_extract(draft_dish.value, '$.imageId')
           AND (
             image.in_library = 1 OR EXISTS (
               SELECT 1
               FROM meal_slot_menu_details AS saved
               JOIN json_each(saved.details_json, '$.dishes') AS saved_dish
               WHERE saved.slot_id = ?
                 AND json_extract(saved_dish.value, '$.imageId') = image.id
             )
           )
       )
     LIMIT 1`,
    [detailsJson, demoImageIds, slotId, slotId],
  );

  if (missingImage) {
    throw new MenuImageUnavailableError();
  }
}

/**
 * Rejects a slot ID that does not exist.
 * Runs inside the caller's transaction.
 *
 * @param {TransactionQueries['getAsync']} getAsync
 * @param {number} slotId
 * @returns {Promise<{ slotDate: string, startTime: string }>}
 * @throws {MealSlotNotFoundError} If the slot does not exist.
 */
async function readExistingSlot(getAsync, slotId) {
  /** @type {{ slotDate: string, startTime: string } | undefined} */
  const slot = await getAsync(
    `SELECT slot_date AS slotDate, start_time AS startTime
     FROM meal_slots
     WHERE id = ?`,
    [slotId],
  );

  if (!slot) {
    throw new MealSlotNotFoundError(slotId);
  }

  return slot;
}

/** @typedef {MealSlotMenuDTO & { detailsJson?: string }} StoredStaffMenu */

/**
 * @param {TransactionQueries["getAsync"]} getAsync
 * @param {number} slotId
 * @returns {Promise<StoredStaffMenu | null>}
 */
async function readMealSlotMenu(getAsync, slotId) {
  /** @type {(MealSlotMenuDTO & { detailsJson: string | null }) | undefined} */
  const row = await getAsync(
    `SELECT
       m.id,
       m.slot_id AS slotId,
       m.content,
       m.updated_at AS updatedAt,
       d.details_json AS detailsJson
     FROM meal_slot_menus AS m
     LEFT JOIN meal_slot_menu_details AS d ON d.slot_id = m.slot_id
     WHERE m.slot_id = ?`,
    [slotId],
  );

  if (!row) return null;

  const { detailsJson, ...menu } = row;
  return detailsJson === null ? menu : { ...menu, detailsJson };
}

/**
 * Loads menu records for a set of meal-slot IDs in one query.
 *
 * @param {number[]} slotIds
 * @param {{ includeDetails?: boolean }} [options]
 * @returns {Promise<StoredStaffMenu[]>}
 */
export async function getMenusBySlotIds(
  slotIds,
  { includeDetails = false } = {},
) {
  if (slotIds.length === 0) {
    return [];
  }

  const placeholders = slotIds.map(() => "?").join(", ");

  return withTransaction(async ({ allAsync }) => {
    /** @type {Array<MealSlotMenuDTO & { detailsJson: string | null }>} */
    const rows = await allAsync(
      `SELECT
         m.id,
         m.slot_id AS slotId,
         m.content,
         m.updated_at AS updatedAt,
         ${includeDetails ? "d.details_json" : "NULL"} AS detailsJson
       FROM meal_slot_menus AS m
       ${
         includeDetails
           ? "LEFT JOIN meal_slot_menu_details AS d ON d.slot_id = m.slot_id"
           : ""
       }
       WHERE m.slot_id IN (${placeholders})`,
      slotIds,
    );

    return rows.map(({ detailsJson, ...menu }) =>
      detailsJson === null ? menu : { ...menu, detailsJson },
    );
  });
}

/* READ */

/**
 * Returns active meal slots with their menu, retaining slots without one.
 *
 * @returns {Promise<Array<import('../models/models.js').MealSlotDTO & {
 *   menu: MealSlotMenuDTO | null
 * }>>}
 */
export async function getActiveMealSlotsWithMenus() {
  const activeSlots = (await getMealSlots()).filter((slot) => slot.isActive);
  const menus = await getMenusBySlotIds(activeSlots.map((slot) => slot.id));
  const menusBySlotId = new Map(menus.map((menu) => [menu.slotId, menu]));

  return activeSlots.map((slot) => ({
    ...slot,
    menu: menusBySlotId.get(slot.id) ?? null,
  }));
}

/**
 * Returns the menu saved for a meal slot, or null if the slot has no menu.
 *
 * @param {number} slotId
 * @returns {Promise<StoredStaffMenu | null>}
 * @throws {MealSlotNotFoundError} If the slot does not exist.
 */
export async function getMealSlotMenu(slotId) {
  return withTransaction(async ({ getAsync }) => {
    await readExistingSlot(getAsync, slotId);

    return readMealSlotMenu(getAsync, slotId);
  });
}

/**
 * Returns the menus of slots that start before the given slot,
 * most recent first. Same-day slots count when they start earlier.
 * Slot ID breaks ties, so slots sharing a date and start time
 * are always returned in the same order. Blank menus are skipped
 * because they have nothing to reuse.
 *
 * @param {number} slotId
 * @returns {Promise<Array<PreviousMealSlotMenuDTO & { detailsJson?: string }>>}
 * @throws {MealSlotNotFoundError} If the slot does not exist.
 */
export async function getPreviousMealSlotMenus(slotId) {
  return withTransaction(async ({ getAsync, allAsync }) => {
    const slot = await readExistingSlot(getAsync, slotId);

    // [REQUIREMENT] MH-10: Employees can reuse (and change) previous menus.
    // HH:mm times compare correctly as text.
    /** @type {Array<PreviousMealSlotMenuDTO & { detailsJson: string | null }>} */
    const menus = await allAsync(
      `SELECT
         m.id,
         m.slot_id AS slotId,
         m.content,
         d.details_json AS detailsJson,
         m.updated_at AS updatedAt,
         s.name AS slotName,
         s.slot_date AS slotDate,
         s.start_time AS startTime,
         s.end_time AS endTime
       FROM meal_slot_menus AS m
       JOIN meal_slots AS s ON s.id = m.slot_id
       LEFT JOIN meal_slot_menu_details AS d ON d.slot_id = m.slot_id
       WHERE (
           s.slot_date < ?
           OR (s.slot_date = ? AND s.start_time < ?)
         )
         AND trim(m.content, char(32, 9, 10, 13)) <> ''
       ORDER BY s.slot_date DESC, s.start_time DESC, s.id DESC`,
      [slot.slotDate, slot.slotDate, slot.startTime],
    );

    return menus.map(({ detailsJson, ...menu }) =>
      detailsJson === null ? menu : { ...menu, detailsJson },
    );
  });
}

/* CREATE / UPDATE */

/**
 * Creates or replaces a slot's menu.
 * Also returns the menu it replaced, read in the same transaction, so the
 * caller can tell a first save, an unchanged save and an actual change apart.
 *
 * @param {number} slotId
 * @param {string} content
 * @param {string} [detailsJson]
 * @returns {Promise<{ previousMenu: StoredStaffMenu | null, menu: StoredStaffMenu }>}
 * @throws {MealSlotNotFoundError} If the slot does not exist.
 */
export async function replaceMealSlotMenu(slotId, content, detailsJson) {
  return withTransaction(async ({ runAsync, getAsync }) => {
    const slot = await readExistingSlot(getAsync, slotId);

    // [REQUIREMENT] MH-10: Staff can change a menu only before its meal slot starts.
    if (getMealStartTimestamp(slot.slotDate, slot.startTime) <= Date.now()) {
      throw new MealSlotStartedError();
    }

    if (detailsJson !== undefined) {
      await assertMenuImagesAvailable(getAsync, slotId, detailsJson);
    }

    // Null when the slot had no menu, that is, on a first save.
    const previousMenu = await readMealSlotMenu(getAsync, slotId);

    // [REQUIREMENT] MH-10: Modifying a menu affects only the menu of that specific slot.
    await runAsync(
      `INSERT INTO meal_slot_menus (slot_id, content)
       VALUES (?, ?)
       ON CONFLICT (slot_id) DO UPDATE SET
         content = excluded.content,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      [slotId, content],
    );

    if (detailsJson !== undefined) {
      await runAsync(
        `INSERT INTO meal_slot_menu_details (slot_id, details_json)
         VALUES (?, ?)
         ON CONFLICT (slot_id) DO UPDATE SET
           details_json = excluded.details_json`,
        [slotId, detailsJson],
      );
    } else {
      await runAsync("DELETE FROM meal_slot_menu_details WHERE slot_id = ?", [
        slotId,
      ]);
    }

    const menu = /** @type {StoredStaffMenu} */ (
      await readMealSlotMenu(getAsync, slotId)
    );

    return { previousMenu, menu };
  });
}

/**
 * Creates or replaces a slot's menu and returns the saved menu.
 * For callers that do not need the menu it replaced.
 *
 * @param {number} slotId
 * @param {string} content
 * @param {string} [detailsJson]
 * @returns {Promise<StoredStaffMenu>}
 * @throws {MealSlotNotFoundError} If the slot does not exist.
 */
export async function saveMealSlotMenu(slotId, content, detailsJson) {
  const { menu } = await replaceMealSlotMenu(slotId, content, detailsJson);

  return menu;
}

/**
 * @param {number} slotId
 * @returns {Promise<void>}
 */
export async function deleteMealSlotMenu(slotId) {
  await withTransaction(async ({ getAsync, runAsync }) => {
    const slot = await readExistingSlot(getAsync, slotId);

    // [REQUIREMENT] MH-10: Staff can delete a menu only for a future meal slot.
    if (getMealStartTimestamp(slot.slotDate, slot.startTime) <= Date.now()) {
      throw new MealSlotStartedError();
    }

    await runAsync("DELETE FROM meal_slot_menus WHERE slot_id = ?", [slotId]);
  });
}
