import { useEffect, useState } from "react";

import MenuAPI from "../API/menu-api.js";

/** @typedef {import("../models/models.js").MealSlotMenuDTO} MealSlotMenuDTO */
/** @typedef {import("../models/models.js").PreviousMealSlotMenuDTO} PreviousMealSlotMenuDTO */

/**
 * Use in a modal keyed by the selected slot ID.
 *
 * @param {number} slotId
 */
export default function useStaffMenus(slotId) {
  const [menu, setMenu] = useState(
    /** @type {MealSlotMenuDTO | null} */ (null),
  );
  const [impact, setImpact] = useState(
    /** @type {import("../models/models.js").MenuReservationImpactDTO | null} */ (
      null
    ),
  );
  const [previousMenus, setPreviousMenus] = useState(
    /** @type {PreviousMealSlotMenuDTO[]} */ ([]),
  );
  const [isLoadingMenu, setIsLoadingMenu] = useState(true);
  const [isLoadingPreviousMenus, setIsLoadingPreviousMenus] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [previousMenusError, setPreviousMenusError] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let active = true;

    MenuAPI.getMealSlotMenu(slotId).then(
      (result) => {
        if (!active) return;
        setMenu(result.menu);
        setImpact(result.impact ?? null);
        setIsLoadingMenu(false);
      },
      (error) => {
        if (!active) return;
        setLoadError(error.message);
        setIsLoadingMenu(false);
      },
    );

    MenuAPI.getPreviousMealSlotMenus(slotId).then(
      (result) => {
        if (!active) return;
        setPreviousMenus(result);
        setIsLoadingPreviousMenus(false);
      },
      (error) => {
        if (!active) return;
        setPreviousMenusError(error.message);
        setIsLoadingPreviousMenus(false);
      },
    );

    return () => {
      active = false;
    };
  }, [slotId]);

  /**
   * @param {string} content
   * @param {import("../models/models.js").MenuEditorDetailsDTO} [details]
   */
  async function saveMenu(content, details) {
    setSaveError("");
    setIsSaving(true);

    try {
      // [REQUIREMENT] MH-10: Staff can save a menu for a specific meal slot.
      return await MenuAPI.saveMealSlotMenu(slotId, content, details);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "The menu could not be saved.",
      );
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteMenu() {
    setSaveError("");
    setIsSaving(true);

    try {
      await MenuAPI.deleteMealSlotMenu(slotId);
      return true;
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "The menu could not be deleted.",
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  return {
    menu,
    impact,
    previousMenus,
    isLoadingMenu,
    isLoadingPreviousMenus,
    isSaving,
    loadError,
    previousMenusError,
    saveError,
    saveMenu,
    deleteMenu,
  };
}
