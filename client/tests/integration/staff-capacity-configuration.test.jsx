import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import CapacityAPI from "../../src/API/capacity-api.js";
import CapacityFormModal from "../../src/components/capacity/CapacityFormModal.jsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("loads staff capacity with menu presence and assigned table IDs", async () => {
  const mealSlot = { id: 42, name: "Lunch", hasMenu: true };
  const diningTable = { id: 7, name: "Table 7", seatCount: 4 };
  const fetchMock = vi.fn(async (url) => {
    if (url === "/api/capacity?includeMenu=true") {
      return Response.json({
        mealSlots: [mealSlot],
        diningTables: [diningTable],
      });
    }
    if (url === "/api/capacity/meal-slots/42") {
      return Response.json({ capacity: { tables: [diningTable] } });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(CapacityAPI.getConfiguration()).resolves.toEqual({
    mealSlots: [{ ...mealSlot, tableIds: [7] }],
    diningTables: [diningTable],
  });
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/capacity?includeMenu=true",
    expect.objectContaining({ credentials: "include" }),
  );
});

it("keeps a table form open and shows a save error", () => {
  const onSubmit = vi.fn((event) => event.preventDefault());

  render(
    <CapacityFormModal
      kind="table"
      show
      editing={false}
      saving={false}
      error="Table name already exists."
      form={{ name: "Table 7", seatCount: "4", isActive: true }}
      onChange={vi.fn()}
      onHide={vi.fn()}
      onSubmit={onSubmit}
    />,
  );

  expect(screen.getByText("Table name already exists.")).toBeTruthy();
  const save = screen.getByRole("button", { name: "Save table" });
  expect(save.disabled).toBe(false);
  fireEvent.submit(save.closest("form"));
  expect(onSubmit).toHaveBeenCalledOnce();
});

it("shows an existing time slot as an overview without submitting changes", () => {
  const onSubmit = vi.fn();

  render(
    <CapacityFormModal
      kind="slot"
      show
      editing
      saving={false}
      error=""
      form={{
        slotDate: "2092-12-02",
        name: "Lunch",
        startTime: "12:00",
        endTime: "13:00",
        isActive: true,
      }}
      onChange={vi.fn()}
      onHide={vi.fn()}
      onSubmit={onSubmit}
    />,
  );

  expect(screen.getByText("View time slot")).toBeTruthy();
  const name = screen.getByDisplayValue("Lunch");
  expect(name.disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /save/i })).toBeNull();

  fireEvent.submit(name.closest("form"));
  expect(onSubmit).not.toHaveBeenCalled();
});
