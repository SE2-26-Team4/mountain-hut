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
        setMenu(result);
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

  /** @param {string} content */
  async function saveMenu(content) {
    setSaveError("");
    setIsSaving(true);

    try {
      // [REQUIREMENT] MH-10: Staff can save a menu for a specific meal slot.
      return await MenuAPI.saveMealSlotMenu(slotId, content);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "The menu could not be saved.",
      );
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  return {
    menu,
    previousMenus,
    isLoadingMenu,
    isLoadingPreviousMenus,
    isSaving,
    loadError,
    previousMenusError,
    saveError,
    saveMenu,
  };
}
