const dishes = [
  {
    id: "demo-barley-soup",
    name: "Barley and Vegetable Soup",
    ingredients: "pearl barley, carrots, potatoes and celery",
    allergens: ["Cereals containing gluten", "Celery"],
    file: "barley-vegetable-soup.jpg",
  },
  {
    id: "demo-polenta",
    name: "Polenta with Porcini Mushrooms",
    ingredients: "cornmeal, porcini mushrooms and parsley",
    allergens: [],
    file: "polenta-porcini-mushrooms.jpg",
  },
  {
    id: "demo-tagliatelle",
    name: "Tagliatelle with Beef Ragù",
    ingredients: "fresh egg pasta, beef ragù and parmesan",
    allergens: ["Cereals containing gluten", "Eggs", "Milk"],
    file: "tagliatelle-ragu.jpg",
  },
  {
    id: "demo-beef-stew",
    name: "Beef Stew with Potatoes",
    ingredients: "beef, potatoes, onions and parsley",
    allergens: [],
    file: "beef-stew-potatoes.jpg",
  },
  {
    id: "demo-chocolate-pudding",
    name: "Chocolate Pudding",
    ingredients: "milk, cocoa, sugar and cornstarch",
    allergens: ["Milk"],
    file: "chocolate-pudding.jpg",
  },
];

export const demoMenuImages = dishes.map(({ id, name, file }) => ({
  id,
  name,
  src: `/demo-menu-images/${file}`,
}));

const dishesByMeal = {
  lunch: [dishes[0], dishes[1]],
  dinner: [dishes[2], dishes[3], dishes[4]],
};

/**
 * @param {import("../db.js").TransactionQueries} queries
 * @param {number} slotId
 * @param {"lunch" | "dinner"} meal
 */
export async function insertDemoMenu(queries, slotId, meal) {
  const menuDishes = dishesByMeal[meal].map(
    ({ id, name, ingredients, allergens }) => ({
      id,
      name,
      ingredients,
      allergens,
      imageId: id,
    }),
  );

  const content = menuDishes
    .map(({ name, ingredients, allergens }) => {
      const allergenText = allergens.length
        ? ` (Allergens: ${allergens.join(", ")})`
        : "";

      return `- **${name}** — ${ingredients}${allergenText}`;
    })
    .join("\n");

  await queries.runAsync(
    "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
    [slotId, content],
  );
  await queries.runAsync(
    "INSERT INTO meal_slot_menu_details (slot_id, details_json) VALUES (?, ?)",
    [
      slotId,
      JSON.stringify({ type: "Set menu", notes: "", dishes: menuDishes }),
    ],
  );
}
