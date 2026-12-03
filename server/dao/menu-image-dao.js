import { allAsync, getAsync, withTransaction } from "../db.js";

/** @typedef {{ id: string, name: string }} MenuImageSummary */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   mimeType: string,
 *   data: Buffer,
 * }} StoredMenuImage
 */

/** @returns {Promise<MenuImageSummary[]>} */
export async function listMenuImages() {
  return allAsync(
    `SELECT id, name
     FROM menu_images
     WHERE in_library = 1
     ORDER BY name COLLATE NOCASE, id`,
  );
}

/**
 * @param {string} imageId
 * @returns {Promise<StoredMenuImage | undefined>}
 */
export async function getMenuImage(imageId) {
  return getAsync(
    `SELECT id, name, mime_type AS mimeType, image_data AS data
     FROM menu_images
     WHERE id = ?`,
    [imageId],
  );
}

/**
 * @param {StoredMenuImage} image
 * @returns {Promise<MenuImageSummary>}
 */
export async function insertMenuImage({ id, name, mimeType, data }) {
  return withTransaction(async ({ runAsync }) => {
    await runAsync(
      `INSERT INTO menu_images (id, name, mime_type, image_data)
       VALUES (?, ?, ?, ?)`,
      [id, name, mimeType, data],
    );

    return { id, name };
  });
}

/**
 * @param {string} imageId
 * @returns {Promise<boolean>}
 */
export async function removeMenuImageFromLibrary(imageId) {
  return withTransaction(async ({ runAsync }) => {
    const result = await runAsync(
      `UPDATE menu_images
       SET in_library = 0
       WHERE id = ? AND in_library = 1`,
      [imageId],
    );

    if (result.changes === 0) return false;

    // Keep the image file if a saved dish still uses it.
    await runAsync(
      `DELETE FROM menu_images
       WHERE id = ?
         AND NOT EXISTS (
           SELECT 1
           FROM meal_slot_menu_details AS details
           JOIN json_each(details.details_json, '$.dishes') AS dish
           WHERE json_extract(dish.value, '$.imageId') = ?
         )`,
      [imageId, imageId],
    );

    return true;
  });
}

export async function listRemovedDemoMenuImageIds() {
  /** @type {{ id: string }[]} */
  const rows = await allAsync(
    "SELECT image_id AS id FROM removed_demo_menu_images",
  );

  return new Set(rows.map(({ id }) => id));
}

/** @param {string} imageId */
export async function removeDemoMenuImageFromLibrary(imageId) {
  await withTransaction(async ({ runAsync }) => {
    await runAsync(
      "INSERT OR IGNORE INTO removed_demo_menu_images (image_id) VALUES (?)",
      [imageId],
    );
  });
}
