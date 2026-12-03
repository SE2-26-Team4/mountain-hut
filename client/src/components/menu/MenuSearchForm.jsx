import { Button, Form } from "react-bootstrap";

import MenuExclusionFilters from "./MenuExclusionFilters.jsx";

/**
 * @typedef {{
 *   mode: "date" | "text",
 *   date: string,
 *   meal: string,
 *   query: string,
 *  excludedAllergens: string[],
 *   excludedIngredients: string,
 * }} MenuSearchFilters
 */

/**
 * @param {{
 *   filters: MenuSearchFilters,
 *   mealNames: string[],
 *   onChange: (filters: MenuSearchFilters) => void,
 *   onSearch: () => void,
 * }} props
 */
export default function MenuSearchForm({
  filters,
  mealNames,
  onChange,
  onSearch,
}) {
  const byDate = filters.mode === "date";

  return (
    <section className="mh-menu-search" aria-labelledby="menu-search-title">
      <h1 id="menu-search-title" className="h2 mb-3">
        Find a menu
      </h1>

      <div
        className="mh-menu-search-modes mb-3"
        role="group"
        aria-label="Search menus by"
      >
        <button
          type="button"
          className="mh-menu-search-mode"
          aria-pressed={byDate}
          onClick={() => onChange({ ...filters, mode: "date" })}
        >
          By date
        </button>
        <button
          type="button"
          className="mh-menu-search-mode"
          aria-pressed={!byDate}
          onClick={() => onChange({ ...filters, mode: "text" })}
        >
          By dish
        </button>
      </div>

      <Form
        className="row g-2 align-items-end"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        {byDate ? (
          <>
            <Form.Group
              className="col-12 col-md-4"
              controlId="menu-search-date"
            >
              <Form.Label>Date</Form.Label>
              <Form.Control
                type="date"
                required
                value={filters.date}
                onChange={(event) =>
                  onChange({ ...filters, date: event.target.value })
                }
              />
            </Form.Group>
            <Form.Group className="col-12 col-md" controlId="menu-search-meal">
              <Form.Label>Meal service</Form.Label>
              <Form.Select
                value={filters.meal}
                onChange={(event) =>
                  onChange({ ...filters, meal: event.target.value })
                }
              >
                <option value="">All meal times</option>
                {mealNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
          </>
        ) : (
          <Form.Group className="col-12 col-md" controlId="menu-search-query">
            <Form.Label>Dish name</Form.Label>
            <Form.Control
              type="search"
              required
              placeholder="e.g. Polenta"
              value={filters.query}
              onChange={(event) =>
                onChange({ ...filters, query: event.target.value })
              }
            />
          </Form.Group>
        )}

        <div className="col-12 col-md-auto d-grid">
          <Button type="submit" className="mh-menu-search-submit rounded-pill">
            Show menus{" "}
            <span className="ms-2" aria-hidden="true">
              →
            </span>
          </Button>
        </div>
        <MenuExclusionFilters
          allergens={filters.excludedAllergens}
          ingredients={filters.excludedIngredients}
          onAllergensChange={(excludedAllergens) =>
            onChange({ ...filters, excludedAllergens })
          }
          onIngredientsChange={(excludedIngredients) =>
            onChange({ ...filters, excludedIngredients })
          }
        />
      </Form>
    </section>
  );
}
