import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import MealMenuCard from "../../src/components/menu/MealMenuCard.jsx";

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

afterEach(cleanup);

describe("public meal card", () => {
  it("displays structured dishes, notes and the booking link for the exact slot", () => {
    render(
      <MemoryRouter>
        <MealMenuCard slot={lunch} canBook />
      </MemoryRouter>,
    );

    const card = within(screen.getByRole("article", { name: "Lunch" }));
    expect(card.getByText("Set menu")).toBeTruthy();
    expect(card.getByText("warm").tagName).toBe("STRONG");
    expect(
      card.getByText(/Ingredients: cornmeal, butter and beef/i),
    ).toBeTruthy();
    expect(card.getByText(/Allergens: milk/i)).toBeTruthy();
    expect(card.getByAltText("").getAttribute("src")).toBe(
      "/demo-menu-images/polenta-porcini-mushrooms.jpg",
    );

    const bookingLink = card.getByRole("link", { name: /go to booking/i });
    expect(bookingLink.getAttribute("href")).toBe(
      `/?bookingDate=${date}&bookingSlot=1#reserve`,
    );
  });

  it("renders legacy formatted text and distinguishes a missing menu", () => {
    const { rerender } = render(
      <MealMenuCard
        slot={{ ...lunch, menuDetails: null, menuContent: "**Soup**" }}
        canBook={false}
      />,
    );

    expect(screen.getByText("Soup").tagName).toBe("STRONG");
    expect(screen.queryByRole("link", { name: /go to booking/i })).toBeNull();

    rerender(
      <MealMenuCard
        slot={{ ...lunch, menuDetails: null, menuContent: null }}
        canBook={false}
      />,
    );

    expect(screen.getByText(/a menu has not been published/i)).toBeTruthy();
  });
});
