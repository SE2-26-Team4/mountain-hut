import { Form } from "react-bootstrap";

import { allergenOptions } from "../../utils/menu-draft.js";

/**
 * @param {{
 *   allergens: string[],
 *   ingredients: string,
 *   onAllergensChange: (allergens: string[]) => void,
 *   onIngredientsChange: (ingredients: string) => void,
 * }} props
 */
export default function MenuExclusionFilters({
  allergens,
  ingredients,
  onAllergensChange,
  onIngredientsChange,
}) {
  return (
    <details className="col-12 mt-3">
      <summary className="mh-menu-exclusion-summary">
        Click here to exclude allergens or ingredients (optional)
      </summary>

      <fieldset className="mt-3">
        <legend className="h6">Exclude listed allergens</legend>
        <div className="d-flex flex-column gap-2">
          {allergenOptions.map((allergen, index) => (
            <Form.Check
              key={allergen}
              id={`menu-exclusion-allergen-${index}`}
              label={allergen}
              checked={allergens.includes(allergen)}
              onChange={(event) =>
                onAllergensChange(
                  event.currentTarget.checked
                    ? [...allergens, allergen]
                    : allergens.filter((selected) => selected !== allergen),
                )
              }
            />
          ))}
        </div>
      </fieldset>

      <Form.Group className="mt-3" controlId="menu-exclusion-ingredients">
        <Form.Label>Other dishes or ingredients to exclude</Form.Label>
        <Form.Control
          value={ingredients}
          placeholder="e.g. kiwi, butter"
          aria-describedby="menu-exclusion-help"
          onChange={(event) => onIngredientsChange(event.currentTarget.value)}
        />
        <Form.Text id="menu-exclusion-help">
          Separate dish names or ingredients with commas.
        </Form.Text>
      </Form.Group>

      <p className="small text-secondary mt-2 mb-0">
        Filters use the ingredients and allergens listed by the hut. For
        allergies, confirm with staff before ordering.
      </p>
    </details>
  );
}
