import { describe, expect, it } from "vitest";

import { filterPublicMenus } from "../../src/utils/filter-public-menus.js";

const date = "2092-12-02";

const lunch = {
  id: 1,
  name: "Lunch",
  slotDate: date,
  startTime: "12:00",
  endTime: "13:00",
  menuContent: "Polenta",
  menuDetails: {
    type: "Set menu",
    notes: "Served **warm**.",
    dishes: [
      {
        id: "polenta",
        name: "Polenta and Beef Ragù",
        ingredients: "Cornmeal, butter and beef",
        allergens: ["Milk"],
        photoUrl: "/demo-menu-images/polenta-porcini-mushrooms.jpg",
      },
    ],
  },
};

const dinner = {
  ...lunch,
  id: 2,
  name: "Dinner",
  startTime: "19:00",
  endTime: "20:00",
  menuContent: "Roasted eggplant",
  menuDetails: {
    type: "À la carte",
    notes: "",
    dishes: [
      {
        id: "eggplant",
        name: "Roasted eggplant",
        ingredients: "Eggplant and olive oil",
        allergens: [],
        photoUrl: null,
      },
    ],
  },
};

const filters = {
  mode: "date",
  date,
  meal: "",
  query: "",
  excludedAllergens: [],
  excludedIngredients: "",
};

describe("public menu search", () => {
  it("finds services for the chosen day in time order and supports a meal filter", () => {
    const otherDate = { ...lunch, id: 3, slotDate: "2092-12-03" };
    const slots = [dinner, otherDate, lunch];

    expect(filterPublicMenus(slots, filters)).toEqual([lunch, dinner]);
    expect(filterPublicMenus(slots, { ...filters, meal: "Dinner" })).toEqual([
      dinner,
    ]);
  });

  it("matches dish names regardless of case or accents", () => {
    const byDish = { ...filters, mode: "text" };

    expect(
      filterPublicMenus([lunch, dinner], { ...byDish, query: "RAGU" }),
    ).toEqual([lunch]);
    expect(
      filterPublicMenus([lunch, dinner], { ...byDish, query: "Lunch" }),
    ).toEqual([]);
  });

  it.each([
    { excludedAllergens: ["Milk"] },
    { excludedIngredients: "Kiwi, BUTTER" },
    { excludedIngredients: "polenta" },
  ])(
    "excludes a menu by its listed allergen, ingredient or dish name (%j)",
    (exclusion) => {
      expect(
        filterPublicMenus([lunch, dinner], { ...filters, ...exclusion }),
      ).toEqual([dinner]);
    },
  );

  it("matches exclusions as whole words and skips menus with insufficient data", () => {
    const legacy = { ...lunch, id: 3, menuDetails: null };
    const incomplete = {
      ...lunch,
      id: 4,
      menuDetails: {
        ...lunch.menuDetails,
        dishes: [{ ...lunch.menuDetails.dishes[0], ingredients: "" }],
      },
    };

    expect(filterPublicMenus([legacy], filters)).toEqual([legacy]);
    expect(
      filterPublicMenus([legacy, incomplete, dinner], {
        ...filters,
        excludedIngredients: "egg",
      }),
    ).toEqual([dinner]);
  });
});
