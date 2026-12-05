import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import ExistingHikerPicker from "../../src/components/staff-booking/ExistingHikerPicker.jsx";

afterEach(cleanup);

const hiker = {
  id: 11,
  fullName: "Anna Rossi",
  isTemporary: true,
  notes: "Arriving with the hiking club",
  emergencyContact: "Mario Rossi, +39000000000",
};

function showPicker(overrides = {}) {
  const props = {
    selectedHiker: null,
    searchResults: [],
    hikerSearch: "Anna",
    isSearching: false,
    searchMessage: "",
    onSearch: vi.fn().mockResolvedValue(undefined),
    onQueryChange: vi.fn(),
    onSelect: vi.fn(),
    ...overrides,
  };

  render(<ExistingHikerPicker {...props} />);

  return props;
}

it("starts a search with Enter and forwards changes to the query", () => {
  const { onSearch, onQueryChange } = showPicker();
  const input = screen.getByRole("searchbox");

  fireEvent.change(input, { target: { value: "Rossi" } });
  expect(onQueryChange).toHaveBeenCalledExactlyOnceWith("Rossi");

  fireEvent.keyDown(input, { key: "Escape" });
  expect(onSearch).not.toHaveBeenCalled();

  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(onSearch).toHaveBeenCalledTimes(1);
});

it("clears an optional hiker filter without hiding the search field", () => {
  const { onSelect } = showPicker({ optional: true, selectedHiker: hiker });

  expect(
    screen.getByRole("searchbox", { name: "Search hikers (optional)" }),
  ).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Remove hiker filter: Anna Rossi" }),
  );

  expect(onSelect).toHaveBeenCalledExactlyOnceWith(null);
});

it("shows the details of a temporary hiker and lets staff change the selection", () => {
  const { onSelect } = showPicker({ selectedHiker: hiker });

  expect(screen.getByText("Temporary")).toBeTruthy();
  expect(screen.getByText("No email or phone")).toBeTruthy();
  fireEvent.click(screen.getByText("Hiker details"));
  expect(screen.getByText(hiker.notes)).toBeTruthy();
  expect(screen.getByText(hiker.emergencyContact)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Change hiker" }));

  expect(onSelect).toHaveBeenCalledExactlyOnceWith(null);
});
