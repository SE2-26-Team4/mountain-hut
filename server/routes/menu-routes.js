import { randomUUID } from "node:crypto";
import express from "express";

import {
  MealSlotNotFoundError,
  MealSlotStartedError,
  MenuImageUnavailableError,
} from "../dao/menu-dao.js";
import {
  getMenuImage,
  insertMenuImage,
  listMenuImages,
  removeMenuImageFromLibrary,
  removeDemoMenuImageFromLibrary,
} from "../dao/menu-image-dao.js";
import { demoMenuImages } from "../init/demo-menus.js";
import { requireStaff } from "../middleware/require-role.js";
import {
  getMenuForSlot,
  getMenuReservationContacts,
  getMenuReservationImpact,
  getPreviousMenusForSlot,
  MenuServiceError,
  saveMenuForSlot,
  deleteMenuForSlot,
} from "../services/menu-service.js";

/**
 * Data types used by the menu endpoints.
 *
 * @typedef {import('../models/models.js').SaveMealSlotMenuRequestDTO} SaveMealSlotMenuRequestDTO
 */

// Group menu endpoints and their error handler in a dedicated router.
const router = express.Router();

/* HELPERS */

/**
 * Converts a route parameter made only of digits to a number.
 * Anything else becomes NaN, which the menu service rejects as an ID.
 *
 * @param {unknown} value
 * @returns {number}
 */
function toSlotId(value) {
  const text = String(value);

  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/* WRAPPER */

/**
 * Forwards rejected promises to Express error-handling middleware.
 *
 * @param {(
 *   req: import('express').Request,
 *   res: import('express').Response,
 *   next: import('express').NextFunction
 * ) => Promise<unknown>} handler
 * @returns {import('express').RequestHandler}
 */
function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/**
 * @template {{ detailsJson?: string }} T
 * @param {T} storedMenu
 */
function toStaffMenu(storedMenu) {
  const { detailsJson, ...menu } = storedMenu;

  return detailsJson === undefined
    ? menu
    : { ...menu, details: JSON.parse(detailsJson) };
}

import { sendBookingConfirmationEmail } from "../services/booking-confirmation-service.js";

/** @param {string} value */
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/* READ */

router.get(
  "/capacity/meal-slots/:slotId/menu",
  requireStaff,
  asyncRoute(async (req, res) => {
    const slotId = toSlotId(req.params.slotId);
    const menu = await getMenuForSlot(slotId);
    const impact = await getMenuReservationImpact(slotId);

    return res.json({ menu: menu === null ? null : toStaffMenu(menu), impact });
  }),
);

router.get(
  "/capacity/meal-slots/:slotId/previous-menus",
  requireStaff,
  asyncRoute(async (req, res) => {
    const menus = await getPreviousMenusForSlot(toSlotId(req.params.slotId));

    return res.json({ menus: menus.map(toStaffMenu) });
  }),
);

/* UPDATE */

// [REQUIREMENT] MH-10: Employees specify the menu of a defined slot.
// Creates the slot's menu or replaces it; only staff can do either.
router.put(
  "/capacity/meal-slots/:slotId/menu",
  requireStaff,
  asyncRoute(async (req, res) => {
    /** @type {(Partial<SaveMealSlotMenuRequestDTO> & { details?: unknown }) | undefined} */
    const body = req.body;

    const menu = await saveMenuForSlot(
      toSlotId(req.params.slotId),
      body?.content,
      body?.details,
    );

    const contacts = await getMenuReservationContacts(menu.slotId);
    const emailOutcomes = { accepted: 0, failed: 0, missingAddresses: 0 };
    for (const contact of contacts) {
      const to = contact.email?.trim();
      if (!to) {
        emailOutcomes.missingAddresses++;
        continue;
      }
      const text = `The menu for ${contact.slotName} on ${contact.slotDate} at ${contact.startTime} has been updated.\n\n${menu.content}`;
      try {
        await sendBookingConfirmationEmail({
          to,
          subject: "Mountain Hut – Menu updated",
          text,
          html: `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`,
        });
        emailOutcomes.accepted++;
      } catch (error) {
        console.error("Menu saved, but notification email could not be sent:", error);
        emailOutcomes.failed++;
      }
    }
    return res.json({ menu: toStaffMenu(menu), emailOutcomes });
  }),
);

/* DELETE */

router.delete(
  "/capacity/meal-slots/:slotId/menu",
  requireStaff,
  asyncRoute(async (req, res) => {
    await deleteMenuForSlot(toSlotId(req.params.slotId));

    return res.status(204).end();
  }),
);

/* IMAGE LIBRARY */

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageBytes = 500 * 1024;

/**
 * @param {Buffer} data
 * @param {string} mimeType
 */
function matchesImageHeader(data, mimeType) {
  switch (mimeType) {
    case "image/jpeg":
      return data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    case "image/png":
      return data
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/webp":
      return (
        data.toString("ascii", 0, 4) === "RIFF" &&
        data.toString("ascii", 8, 12) === "WEBP"
      );
  }
}

router.get(
  "/capacity/menu-images",
  requireStaff,
  asyncRoute(async (_req, res) => {
    return res.json({ images: await listMenuImages() });
  }),
);

router.get(
  "/capacity/menu-images/:imageId",
  requireStaff,
  asyncRoute(async (req, res) => {
    const imageId = String(req.params.imageId);

    const image = await getMenuImage(imageId);

    if (!image) {
      return res.status(404).json({
        error: { code: "IMAGE_NOT_FOUND", message: "Image not found." },
      });
    }

    res.set("Cache-Control", "private, no-store");
    return res.type(image.mimeType).send(image.data);
  }),
);

router.post(
  "/capacity/menu-images",
  requireStaff,
  express.raw({ type: imageTypes, limit: maxImageBytes }),
  asyncRoute(async (req, res) => {
    let name = "";

    try {
      name = decodeURIComponent(req.get("X-Image-Name") ?? "").trim();
    } catch {
      throw new MenuServiceError("INVALID_IMAGE", "The image name is invalid.");
    }

    if (!name || name.length > 255) {
      throw new MenuServiceError(
        "INVALID_IMAGE",
        "Choose an image with a file name up to 255 characters.",
      );
    }

    const mimeType =
      req.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
    const data = req.body;

    if (!Buffer.isBuffer(data) || !matchesImageHeader(data, mimeType)) {
      throw new MenuServiceError(
        "INVALID_IMAGE",
        "Choose a JPG, PNG or WebP image up to 500 KB.",
      );
    }

    const image = await insertMenuImage({
      id: randomUUID(),
      name,
      mimeType,
      data,
    });

    return res.status(201).json({ image });
  }),
);

router.delete(
  "/capacity/menu-images/:imageId",
  requireStaff,
  asyncRoute(async (req, res) => {
    const imageId = String(req.params.imageId);

    if (
      process.env.SEED_DEMO_DATA === "true" &&
      demoMenuImages.some(({ id }) => id === imageId)
    ) {
      await removeDemoMenuImageFromLibrary(imageId);
      return res.status(204).end();
    }

    const removed = await removeMenuImageFromLibrary(imageId);

    if (!removed) {
      return res.status(404).json({
        error: {
          code: "IMAGE_NOT_FOUND",
          message: "Image not found in the library.",
        },
      });
    }

    return res.status(204).end();
  }),
);

/* ERROR-HANDLING MIDDLEWARE */

/** @type {import('express').ErrorRequestHandler} */
const handleMenuError = (error, _req, res, _next) => {
  if (error?.type === "entity.too.large") {
    return res.status(413).json({
      error: {
        code: "IMAGE_TOO_LARGE",
        message: "Choose an image up to 500 KB.",
      },
    });
  }

  // Report invalid slot IDs and menu text with the service's code.
  if (error instanceof MenuServiceError) {
    return res.status(400).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (
    error instanceof MealSlotStartedError ||
    error instanceof MenuImageUnavailableError
  ) {
    return res.status(409).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  // Distinguish a missing slot from a slot without a menu.
  if (error instanceof MealSlotNotFoundError) {
    return res.status(404).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  // Log unexpected failures while returning a generic message to the client.
  console.error("Menu API error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
};

// Register the error handler after all menu routes.
router.use(handleMenuError);

export default router;
