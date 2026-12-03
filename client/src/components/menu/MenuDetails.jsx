import MenuMarkdown from "./MenuMarkdown.jsx";

/**
 * @param {{
 *   menu: import("../../API/menu-api.js").PublicMenuDetails,
 * }} props
 */
export default function MenuDetails({ menu }) {
  return (
    <div>
      <span className="mh-menu-type-badge">{menu.type}</span>

      {menu.type === "Set menu" && (
        <p className="small text-secondary mt-2 mb-0">
          All listed courses are included.
        </p>
      )}

      {menu.notes.trim() && (
        <div className="mt-3">
          <MenuMarkdown content={menu.notes} />
        </div>
      )}

      {menu.dishes.length > 0 && (
        <ul className="mh-menu-dish-list list-unstyled mt-2 mb-0">
          {menu.dishes.map((dish) => (
            <li key={dish.id} className="mh-menu-dish">
              <div>
                <strong>{dish.name}</strong>
                {dish.ingredients && (
                  <div className="small text-secondary">
                    Ingredients: {dish.ingredients.toLowerCase()}
                  </div>
                )}
                {dish.allergens.length > 0 && (
                  <div className="small mh-staff-menu-allergen">
                    Allergens: {dish.allergens.join(", ").toLowerCase()}
                  </div>
                )}
              </div>

              {dish.photoUrl && (
                <img
                  className="mh-menu-dish-photo"
                  src={dish.photoUrl}
                  alt=""
                  loading="lazy"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
