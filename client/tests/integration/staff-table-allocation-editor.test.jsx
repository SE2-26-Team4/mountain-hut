import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import StaffTableAllocationEditor from "../../src/components/staff-booking/StaffTableAllocationEditor.jsx";

const tables = [
  { id: 1, name: "Table A", availableSeats: 4 },
  { id: 2, name: "Table B", availableSeats: 2 },
  { id: 3, name: "Table C", availableSeats: 0 },
];

const baseAllocations = [{ tableId: 1, seatsReserved: 2 }];

afterEach(cleanup);

function renderEditor(overrides = {}) {
  const onChange = vi.fn();

  function Fixture() {
    const [allocations, setAllocations] = useState(
      overrides.allocations ?? baseAllocations,
    );

    return (
      <StaffTableAllocationEditor
        tables={tables}
        baseAllocations={baseAllocations}
        partySize={2}
        {...overrides}
        allocations={allocations}
        onChange={(next) => {
          onChange(next);
          setAllocations(next);
        }}
      />
    );
  }

  render(<Fixture />);
  return onChange;
}

function guestsAt(tableName) {
  return screen.getByRole("spinbutton", {
    name: `Guests assigned to ${tableName}`,
  });
}

function setGuestsAt(tableName, value) {
  fireEvent.change(guestsAt(tableName), { target: { value } });
}

it("prefills the assigned seats and shows available capacity", () => {
  renderEditor();

  expect(
    screen.getByRole("heading", { name: "Table allocation" }),
  ).toBeTruthy();
  const tableARow = within(guestsAt("Table A").closest("li"));

  expect(tableARow.getByText("Max seats for this booking:")).toBeTruthy();
  expect(tableARow.getByText("4")).toBeTruthy();
  expect(screen.getByText("4")).toBeTruthy();
  expect(guestsAt("Table A").value).toBe("2");
  expect(guestsAt("Table B").value).toBe("");
  expect(guestsAt("Table B").placeholder).toBe("0");
  expect(guestsAt("Table C").max).toBe("0");
  expect(screen.getByRole("status").classList.contains("alert-success")).toBe(
    true,
  );
});

it("redistributes guests and removes a table when its count is cleared", () => {
  const onChange = renderEditor();

  setGuestsAt("Table A", "");
  expect(onChange).toHaveBeenLastCalledWith([]);
  expect(screen.getByRole("status").textContent).toContain(
    "0 of 2 guests assigned",
  );

  setGuestsAt("Table B", "2");
  expect(onChange).toHaveBeenLastCalledWith([{ tableId: 2, seatsReserved: 2 }]);
  expect(screen.getByRole("status").textContent).toContain(
    "2 of 2 guests assigned",
  );
  expect(screen.getByRole("status").classList.contains("alert-success")).toBe(
    true,
  );
});

it.each(["5", "-1", "1.5"])("flags an invalid assignment of %s", (value) => {
  renderEditor();

  setGuestsAt("Table A", value);

  expect(guestsAt("Table A").getAttribute("aria-describedby")).toBeTruthy();
  expect(screen.getByText("Enter a whole number from 0 to 4.")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain(
    "Check the seat counts for the selected tables.",
  );
});

it("flags a saved assignment whose table is no longer eligible", () => {
  renderEditor({ allocations: [{ tableId: 99, seatsReserved: 2 }] });

  expect(screen.getByRole("status").textContent).toContain(
    "Check the seat counts for the selected tables.",
  );
});

it("shows a warning when the total exceeds the party size", () => {
  renderEditor();

  setGuestsAt("Table B", "1");

  const status = screen.getByRole("status");
  expect(status.textContent).toContain("3 of 2 guests assigned");
  expect(status.classList.contains("alert-warning")).toBe(true);
});

it("suggests the best available partial allocation when there are too few seats", () => {
  const onChange = renderEditor({ partySize: 7 });

  fireEvent.click(screen.getByRole("button", { name: "Suggest allocation" }));

  expect(onChange).toHaveBeenLastCalledWith([
    { tableId: 1, seatsReserved: 4 },
    { tableId: 2, seatsReserved: 2 },
  ]);
  expect(screen.getByRole("status").textContent).toContain(
    "6 of 7 guests assigned",
  );
  expect(screen.getByRole("status").classList.contains("alert-warning")).toBe(
    true,
  );
});

it("shows an empty state when there are no eligible tables", () => {
  renderEditor({ tables: [], allocations: [] });

  expect(
    screen.getByText("No eligible tables are available for this meal service."),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Suggest allocation" }),
  ).toBeNull();
});

it("disables the suggestion when the party size is invalid", () => {
  const onChange = renderEditor({ partySize: 0 });
  const button = screen.getByRole("button", { name: "Suggest allocation" });

  expect(screen.queryByRole("status")).toBeNull();
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(onChange).not.toHaveBeenCalled();
});

describe("when the suggestion matches the staff's arrangement", () => {
  async function showAppliedNotice() {
    const onChange = renderEditor({
      baseAllocations: [{ tableId: 2, seatsReserved: 2 }],
      allocations: [{ tableId: 2, seatsReserved: 2 }],
    });
    const button = screen.getByRole("button", { name: "Suggest allocation" });
    expect(button.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(button);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toBe(
      "The suggested allocation is already applied.",
    );
    expect(button.getAttribute("aria-describedby")).toBe(tooltip.id);
    await waitFor(() => expect(tooltip.classList.contains("show")).toBe(true));

    return { button, tooltip, onChange };
  }

  it("keeps the arrangement and hides the notice when the button loses focus", async () => {
    const { button, tooltip, onChange } = await showAppliedNotice();

    fireEvent.blur(button);

    await waitFor(() => expect(tooltip.classList.contains("show")).toBe(false));
    expect(button.getAttribute("aria-describedby")).toBeFalsy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hides the notice when staff press Escape", async () => {
    const { tooltip, onChange } = await showAppliedNotice();

    fireEvent.keyUp(document, { key: "Escape", code: "Escape", keyCode: 27 });

    await waitFor(() => expect(tooltip.classList.contains("show")).toBe(false));
    expect(onChange).not.toHaveBeenCalled();
  });
});

it("locks the seat controls and suggestion when the editor is disabled", () => {
  const onChange = renderEditor({ disabled: true });
  const button = screen.getByRole("button", { name: "Suggest allocation" });

  expect(button.disabled).toBe(true);
  expect(
    screen.getAllByRole("spinbutton").every((input) => input.disabled),
  ).toBe(true);
  fireEvent.click(button);
  expect(onChange).not.toHaveBeenCalled();
});
