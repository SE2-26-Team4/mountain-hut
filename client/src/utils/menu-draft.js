/** @typedef {import("../models/models.js").MenuEditorDetailsDTO} StaffMenu */
/** @typedef {{ id: string, name: string, src: string, inLibrary?: boolean }} MenuImage */

export const allergenOptions = [
  "Cereals containing gluten",
  "Crustaceans",
  "Eggs",
  "Fish",
  "Peanuts",
  "Soybeans",
  "Milk",
  "Tree nuts",
  "Celery",
  "Mustard",
  "Sesame",
  "Sulphites",
  "Lupin",
  "Molluscs",
];

export function createDish() {
  return {
    id: crypto.randomUUID(),
    name: "",
    ingredients: "",
    allergens: /** @type {string[]} */ ([]),
    imageId: "",
  };
}

/** @returns {StaffMenu} */
export function createMenu() {
  return { type: "Set menu", notes: "", dishes: [createDish()] };
}

/** @param {string} value */
function formatMenuLine(value) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\[\]`*_<>]/g, "\\$&");
}

/** @param {StaffMenu} menu */
export function formatPublicMenu(menu) {
  const dishes = menu.dishes.map((dish) => {
    const name = formatMenuLine(dish.name);
    const ingredients = formatMenuLine(dish.ingredients).toLowerCase();
    const allergens = dish.allergens
      .map(formatMenuLine)
      .join(", ")
      .toLowerCase();
    const description = ingredients ? ` — ${ingredients}` : "";
    const allergenList = allergens ? ` (Allergens: ${allergens})` : "";

    return `- **${name}**${description}${allergenList}`;
  });

  return [menu.notes.trim(), dishes.join("\n")].filter(Boolean).join("\n\n");
}
