import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import MenuAPI from "../API/menu-api.js";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import SiteHeader from "../components/layout/SiteHeader.jsx";
import MealMenuCard from "../components/menu/MealMenuCard.jsx";
import MenuSearchForm from "../components/menu/MenuSearchForm.jsx";
import { useAuth } from "../contexts/auth-context.js";
import { formatBookingDate } from "../utils/format-booking-date.js";

/** @typedef {import("../API/menu-api.js").PublicMealSlotWithMenuDTO} MealSlot */
/** @typedef {import("../components/menu/MenuSearchForm.jsx").MenuSearchFilters} MenuSearchFilters */

const hutDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** @param {string} value */
function normalizeSearchText(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export default function MenuPage() {
  const { user, isLoading: isSessionLoading, handleLogout } = useAuth();
  const navigate = useNavigate();
  const resultsHeadingRef = useRef(
    /** @type {HTMLHeadingElement | null} */ (null),
  );
  const searchHeadingRef = useRef(/** @type {HTMLDivElement | null} */ (null));

  const [slots, setSlots] = useState(/** @type {MealSlot[]} */ ([]));
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [filters, setFilters] = useState(
    /** @returns {MenuSearchFilters} */
    () => ({
      mode: "date",
      date: hutDateFormatter.format(new Date()),
      meal: "",
      query: "",
    }),
  );
  const [submittedFilters, setSubmittedFilters] = useState(
    /** @type {MenuSearchFilters | null} */ (null),
  );
  const [searchedAt, setSearchedAt] = useState(0);

  useEffect(() => {
    let active = true;

    // [REQUIREMENT] MH-11: Users can view meal times and menus without signing in.
    MenuAPI.getMealSlotsWithMenus()
      .then((mealSlots) => {
        if (active) setSlots(mealSlots);
      })
      .catch(() => {
        if (active) setHasError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!submittedFilters || !resultsHeadingRef.current) return;

    resultsHeadingRef.current.focus({ preventScroll: true });
    resultsHeadingRef.current.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  }, [submittedFilters]);

  const mealNames = [
    ...new Set(
      slots
        .filter((slot) => slot.slotDate === filters.date)
        .map((slot) => slot.name),
    ),
  ].sort((first, second) => first.localeCompare(second));

  const results = submittedFilters
    ? slots
        .filter((slot) => {
          if (submittedFilters.mode === "date") {
            return (
              slot.slotDate === submittedFilters.date &&
              (!submittedFilters.meal || slot.name === submittedFilters.meal)
            );
          }

          const query = normalizeSearchText(submittedFilters.query);
          return (
            normalizeSearchText(slot.name).includes(query) ||
            normalizeSearchText(slot.menuContent ?? "").includes(query)
          );
        })
        .sort(
          (first, second) =>
            first.slotDate.localeCompare(second.slotDate) ||
            first.startTime.localeCompare(second.startTime),
        )
    : [];

  /** @param {MenuSearchFilters} nextFilters */
  function updateFilters(nextFilters) {
    setFilters({
      ...nextFilters,
      meal: nextFilters.date === filters.date ? nextFilters.meal : "",
    });
  }

  function showMenus() {
    if (filters.mode === "text" && !filters.query.trim()) return;

    setSearchedAt(Date.now());
    setSubmittedFilters({ ...filters });
  }

  function returnToSearch() {
    searchHeadingRef.current?.focus({ preventScroll: true });
    searchHeadingRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  }

  if (isSessionLoading) {
    return <main role="status">Loading Mountain Hut…</main>;
  }

  return (
    <div className="mh-app-shell d-flex flex-column">
      <SiteHeader
        user={user}
        onSignIn={() => navigate("/?signIn=1")}
        onSignUp={() => navigate("/?signUp=1")}
        onSignOut={handleLogout}
      />

      <main className="mh-menu-page flex-grow-1 py-4 py-md-5">
        <div className="container mh-menu-page-inner">
          <div
            ref={searchHeadingRef}
            className="mh-menu-scroll-target"
            tabIndex={-1}
          >
            <MenuSearchForm
              filters={filters}
              mealNames={mealNames}
              onChange={updateFilters}
              onSearch={showMenus}
            />
          </div>

          {submittedFilters && (
            <section
              className="mt-4 mt-md-5"
              aria-labelledby="menu-results-title"
            >
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                <div>
                  <h2
                    id="menu-results-title"
                    ref={resultsHeadingRef}
                    tabIndex={-1}
                    className="mh-menu-scroll-target h3 mb-1"
                  >
                    {isLoading || hasError
                      ? "Search results"
                      : `${results.length} ${results.length === 1 ? "meal service" : "meal services"}`}
                  </h2>
                  <p className="small text-secondary mb-0">
                    {submittedFilters.mode === "date"
                      ? formatBookingDate(submittedFilters.date)
                      : submittedFilters.query.trim()}
                  </p>
                </div>

                <button
                  type="button"
                  className="mh-menu-edit-search"
                  onClick={returnToSearch}
                >
                  <span aria-hidden="true">↑</span> Edit search
                </button>
              </div>

              {isLoading && <p role="status">Loading meal services…</p>}
              {hasError && <p role="alert">Could not load meal services.</p>}

              <div className="d-grid gap-3">
                {results.map((slot) => (
                  <MealMenuCard
                    key={slot.id}
                    slot={slot}
                    canBook={Date.parse(slot.bookingClosesAt) > searchedAt}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
