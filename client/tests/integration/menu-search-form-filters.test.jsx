import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuSearchForm from "../../src/components/menu/MenuSearchForm.jsx";

afterEach(cleanup);

it("preserves date and exclusion filters while switching between search modes", () => {
  const onSearch = vi.fn();

  function Search() {
    const [filters, setFilters] = useState({
      mode: "date",
      date: "2092-12-02",
      meal: "",
      query: "",
      excludedAllergens: [],
      excludedIngredients: "",
    });

    return (
      <MenuSearchForm
        filters={filters}
        onChange={setFilters}
        onSearch={() => onSearch(filters)}
        mealNames={["Lunch", "Dinner"]}
      />
    );
  }

  render(<Search />);

  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: "2092-12-03" },
  });
  fireEvent.change(screen.getByLabelText("Meal service"), {
    target: { value: "Dinner" },
  });
  fireEvent.click(screen.getByText(/click here to exclude allergens/i));
  fireEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
  fireEvent.change(
    screen.getByLabelText("Other dishes or ingredients to exclude"),
    {
      target: { value: "kiwi" },
    },
  );

  fireEvent.click(screen.getByRole("button", { name: "By dish" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Dish name" }), {
    target: { value: "polenta" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Show menus" }));

  expect(onSearch).toHaveBeenCalledExactlyOnceWith({
    mode: "text",
    date: "2092-12-03",
    meal: "Dinner",
    query: "polenta",
    excludedAllergens: ["Milk"],
    excludedIngredients: "kiwi",
  });

  fireEvent.click(screen.getByRole("button", { name: "By date" }));

  expect(screen.getByLabelText("Date").value).toBe("2092-12-03");
  expect(screen.getByLabelText("Meal service").value).toBe("Dinner");
  expect(screen.getByRole("checkbox", { name: "Milk" }).checked).toBe(true);
});
