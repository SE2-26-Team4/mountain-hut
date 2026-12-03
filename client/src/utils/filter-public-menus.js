/** @typedef {import("../API/menu-api.js").PublicMealSlotWithMenuDTO} MealSlot */
/** @typedef {import("../components/menu/MenuSearchForm.jsx").MenuSearchFilters} MenuSearchFilters */

/** @param {string} value */
function normalizeSearchText(value) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * @param {MealSlot[]} slots
 * @param {MenuSearchFilters} filters
 */
export function filterPublicMenus(slots, filters) {
  const query = normalizeSearchText(filters.query);
  const excludedTerms = [
    ...filters.excludedAllergens,
    ...filters.excludedIngredients.split(","),
  ]
    .map(normalizeSearchText)
    .filter(Boolean);

  return slots
    .filter((slot) => {
      const dishes = slot.menuDetails?.dishes ?? [];

      if (filters.mode === "date") {
        if (slot.slotDate !== filters.date) return false;
        if (filters.meal && slot.name !== filters.meal) return false;
      } else if (
        !query ||
        !dishes.some((dish) => normalizeSearchText(dish.name).includes(query))
      ) {
        return false;
      }

      if (excludedTerms.length === 0) return true;
      if (dishes.length === 0) return false;

      return dishes.every((dish) => {
        if (!normalizeSearchText(dish.ingredients)) return false;

        const listedFields = [
          dish.name,
          dish.ingredients,
          ...dish.allergens,
        ].map((value) => ` ${normalizeSearchText(value)} `);

        return excludedTerms.every(
          (term) => !listedFields.some((value) => value.includes(` ${term} `)),
        );
      });
    })
    .sort(
      (first, second) =>
        first.slotDate.localeCompare(second.slotDate) ||
        first.startTime.localeCompare(second.startTime),
    );
}
