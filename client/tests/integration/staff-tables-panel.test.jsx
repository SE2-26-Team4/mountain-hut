import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import StaffTablesPanel from "../../src/components/capacity/StaffTablesPanel.jsx";

afterEach(cleanup);

it("filters tables and explains why editing is unavailable", async () => {
  const onAdd = vi.fn();

  render(
    <StaffTablesPanel
      tables={[
        { id: 1, name: "Window table", seatCount: 2, isActive: true },
        { id: 2, name: "Terrace table", seatCount: 4, isActive: false },
      ]}
      onAdd={onAdd}
    />,
  );

  expect(screen.getByText("4 seats · Inactive")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add table" }));
  expect(onAdd).toHaveBeenCalledTimes(1);

  const search = screen.getByRole("textbox", { name: "Search tables" });
  fireEvent.change(search, { target: { value: "window" } });

  expect(screen.getByText("Window table")).toBeTruthy();
  expect(screen.queryByText("Terrace table")).toBeNull();

  const edit = screen.getByRole("button", { name: "Edit Window table" });
  expect(edit.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(edit);

  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe("Editing tables will be available soon.");
  expect(edit.getAttribute("aria-describedby")).toBe(tooltip.id);

  fireEvent.change(search, { target: { value: "does not exist" } });
  expect(screen.getByText("No tables found.")).toBeTruthy();
});
