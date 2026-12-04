import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import StaffTimeSlotsPanel from "../../src/components/capacity/StaffTimeSlotsPanel.jsx";

const table = { id: 7, name: "Table A", seatCount: 6, isActive: true };
const lunch = {
  id: 42,
  name: "Lunch",
  slotDate: "2092-12-02",
  startTime: "12:00",
  endTime: "13:00",
  isActive: true,
  tableIds: [table.id],
};
const dinner = {
  ...lunch,
  id: 43,
  name: "Dinner",
  startTime: "19:00",
  endTime: "20:00",
};
const unassigned = { ...lunch, id: 44, name: "Tea", tableIds: [] };
const inactive = { ...lunch, id: 45, name: "Brunch", isActive: false };

function occupancy(slot, booked, total = 6) {
  return {
    slotId: slot.id,
    slotName: slot.name,
    bookingDate: slot.slotDate,
    totalConfiguredSeats: total,
    totalBookedSeats: booked,
    totalRemainingSeats: total - booked,
    tables: total
      ? [
          {
            ...table,
            configuredSeats: total,
            bookedSeats: booked,
            remainingSeats: total - booked,
          },
        ]
      : [],
  };
}

function renderSlots(props = {}) {
  return render(
    <StaffTimeSlotsPanel
      slots={[lunch, dinner, unassigned, inactive]}
      tables={[table]}
      onAdd={vi.fn()}
      onCopyWeek={vi.fn()}
      onAssign={vi.fn()}
      onOpenMenu={vi.fn()}
      hasMenu={() => false}
      {...props}
    />,
  );
}

afterEach(cleanup);

it("distinguishes partial, full, unassigned and inactive occupancy and preserves filters", () => {
  renderSlots({
    occupancyBySlotId: new Map([
      [lunch.id, occupancy(lunch, 2)],
      [dinner.id, occupancy(dinner, 6)],
      [unassigned.id, occupancy(unassigned, 0, 0)],
      [inactive.id, occupancy(inactive, 6)],
    ]),
  });

  expect(screen.getByText("4 seats remaining")).toBeTruthy();
  expect(screen.getByText("2 booked · 6 total")).toBeTruthy();
  expect(screen.getByText("Fully booked")).toBeTruthy();
  expect(screen.getByText("Inactive")).toBeTruthy();
  expect(screen.getByText("Not assigned")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Status"), {
    target: { value: "unassigned" },
  });
  expect(screen.getByText("Not assigned")).toBeTruthy();
  expect(screen.queryByText("Fully booked")).toBeNull();

  fireEvent.change(screen.getByLabelText("Status"), {
    target: { value: "assigned" },
  });
  fireEvent.change(screen.getByLabelText("Meal"), {
    target: { value: "Dinner" },
  });
  expect(screen.getByText("Fully booked")).toBeTruthy();
  expect(screen.queryByText("4 seats remaining")).toBeNull();
});

it("marks a slot fully booked only when it has configured seats to fill", () => {
  renderSlots({
    slots: [lunch],
    occupancyBySlotId: new Map([[lunch.id, occupancy(lunch, 0, 0)]]),
  });

  expect(screen.getByText("0 seats remaining")).toBeTruthy();
  expect(screen.getByText("Assigned")).toBeTruthy();
  expect(screen.queryByText("Fully booked")).toBeNull();
});

it("opens the selected slot's table breakdown", async () => {
  renderSlots({
    slots: [lunch],
    occupancyBySlotId: new Map([[lunch.id, occupancy(lunch, 2)]]),
  });

  fireEvent.click(screen.getByRole("button", { name: "View table occupancy" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Table occupancy" }),
  );
  const row = within(dialog.getByRole("row", { name: /table a/i }));

  expect(row.getByRole("rowheader").textContent).toBe("Table A");
  expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "6",
    "2",
    "4",
  ]);

  fireEvent.click(dialog.getByText("Close", { selector: "button" }));

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Table occupancy" }),
    ).toBeNull();
  });
});

it.each(["slot", "occupancy"])(
  "does not reopen the table breakdown after %s disappears and returns",
  async (missing) => {
    const props = {
      slots: [lunch],
      occupancyBySlotId: new Map([[lunch.id, occupancy(lunch, 2)]]),
    };
    const { rerender } = renderSlots(props);
    fireEvent.click(
      screen.getByRole("button", { name: "View table occupancy" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Table occupancy" }),
    ).toBeTruthy();

    const panelProps = {
      tables: [table],
      onAdd: vi.fn(),
      onCopyWeek: vi.fn(),
      onAssign: vi.fn(),
      onOpenMenu: vi.fn(),
      hasMenu: () => false,
    };
    rerender(
      <StaffTimeSlotsPanel
        {...panelProps}
        slots={missing === "slot" ? [] : [lunch]}
        occupancyBySlotId={new Map()}
      />,
    );
    rerender(<StaffTimeSlotsPanel {...panelProps} {...props} />);

    expect(
      screen.queryByRole("dialog", { name: "Table occupancy" }),
    ).toBeNull();
  },
);

it("updates the selected table breakdown after occupancy reloads", async () => {
  const panelProps = {
    slots: [lunch],
    tables: [table],
    onAdd: vi.fn(),
    onCopyWeek: vi.fn(),
    onAssign: vi.fn(),
    onOpenMenu: vi.fn(),
    hasMenu: () => false,
  };
  const { rerender } = render(
    <StaffTimeSlotsPanel
      {...panelProps}
      occupancyBySlotId={new Map([[lunch.id, occupancy(lunch, 2)]])}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "View table occupancy" }));
  expect(
    await screen.findByRole("dialog", { name: "Table occupancy" }),
  ).toBeTruthy();

  rerender(<StaffTimeSlotsPanel {...panelProps} isLoadingOccupancy />);
  expect(screen.queryByRole("dialog", { name: "Table occupancy" })).toBeNull();
  expect(screen.getByText("Loading…")).toBeTruthy();

  rerender(
    <StaffTimeSlotsPanel
      {...panelProps}
      occupancyBySlotId={new Map([[lunch.id, occupancy(lunch, 4)]])}
    />,
  );
  const dialog = within(
    await screen.findByRole("dialog", { name: "Table occupancy" }),
  );
  const row = within(dialog.getByRole("row", { name: /table a/i }));
  expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "6",
    "4",
    "2",
  ]);
});

it("keeps the table breakdown closed after a failed reload and later recovery", async () => {
  const panelProps = {
    slots: [lunch],
    tables: [table],
    onAdd: vi.fn(),
    onCopyWeek: vi.fn(),
    onAssign: vi.fn(),
    onOpenMenu: vi.fn(),
    hasMenu: () => false,
  };
  const currentOccupancy = new Map([[lunch.id, occupancy(lunch, 2)]]);
  const { rerender } = render(
    <StaffTimeSlotsPanel
      {...panelProps}
      occupancyBySlotId={currentOccupancy}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "View table occupancy" }));
  expect(
    await screen.findByRole("dialog", { name: "Table occupancy" }),
  ).toBeTruthy();

  rerender(<StaffTimeSlotsPanel {...panelProps} isLoadingOccupancy />);
  expect(screen.getByText("Loading…")).toBeTruthy();
  rerender(
    <StaffTimeSlotsPanel {...panelProps} occupancyBySlotId={new Map()} />,
  );
  expect(screen.getByText("Occupancy unavailable")).toBeTruthy();
  rerender(
    <StaffTimeSlotsPanel
      {...panelProps}
      occupancyBySlotId={currentOccupancy}
    />,
  );

  expect(screen.getByText("4 seats remaining")).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "Table occupancy" })).toBeNull();
});

it.each([
  [true, "Loading…"],
  [false, "Occupancy unavailable"],
])(
  "distinguishes pending or missing data from zero seats (%s)",
  (loading, label) => {
    renderSlots({ slots: [lunch], isLoadingOccupancy: loading });

    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("0 seats remaining")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "View table occupancy" }),
    ).toBeNull();
  },
);

it.each([
  ["Edit tables", "Modifying assigned tables will be available soon (MH-19)."],
  ["Edit slot", "Editing time slots will be available soon (MH-19)."],
])("explains the unavailable %s action", async (label, message) => {
  const onAssign = vi.fn();
  renderSlots({ slots: [lunch], onAssign });

  const action = screen.getByRole("button", { name: label });
  expect(action.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(action);

  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe(message);
  expect(action.getAttribute("aria-describedby")).toBe(tooltip.id);
  expect(onAssign).not.toHaveBeenCalled();
});
