import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuExclusionFilters from "../../src/components/menu/MenuExclusionFilters.jsx";

afterEach(cleanup);

it("adds and removes allergen exclusions and forwards the ingredient text", () => {
  const onAllergensChange = vi.fn();
  const onIngredientsChange = vi.fn();

  function Filters() {
    const [allergens, setAllergens] = useState(["Milk"]);
    const [ingredients, setIngredients] = useState("");

    return (
      <MenuExclusionFilters
        allergens={allergens}
        ingredients={ingredients}
        onAllergensChange={(next) => {
          onAllergensChange(next);
          setAllergens(next);
        }}
        onIngredientsChange={(next) => {
          onIngredientsChange(next);
          setIngredients(next);
        }}
      />
    );
  }

  render(<Filters />);
  fireEvent.click(screen.getByText(/click here to exclude allergens/i));

  const milk = screen.getByRole("checkbox", { name: "Milk" });
  const peanuts = screen.getByRole("checkbox", { name: "Peanuts" });
  expect(milk.checked).toBe(true);
  expect(peanuts.checked).toBe(false);

  fireEvent.click(peanuts);
  fireEvent.click(milk);

  expect(onAllergensChange).toHaveBeenNthCalledWith(1, ["Milk", "Peanuts"]);
  expect(onAllergensChange).toHaveBeenNthCalledWith(2, ["Peanuts"]);
  expect(milk.checked).toBe(false);
  expect(peanuts.checked).toBe(true);

  const input = screen.getByLabelText("Other dishes or ingredients to exclude");
  fireEvent.change(input, { target: { value: "kiwi, butter" } });

  expect(onIngredientsChange).toHaveBeenCalledExactlyOnceWith("kiwi, butter");
  expect(input.value).toBe("kiwi, butter");
});
