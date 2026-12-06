import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import AssignTablesModal from "../../src/components/capacity/AssignTablesModal.jsx";
import StaffBookingForm from "../../src/components/staff-booking/StaffBookingForm.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function change(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

const slot = {
  id: 21,
  slotDate: "2099-12-05",
  name: "Lunch",
  startTime: "12:00",
  endTime: "13:00",
  tableIds: [],
};

const tables = [
  { id: 1, name: "Table A", seatCount: 2 },
  { id: 2, name: "Table B", seatCount: 4 },
];
const unavailable = "Assigned to an overlapping meal slot";

function assignmentProps(overrides = {}) {
  return {
    show: true,
    slot,
    tables,
    selectedIds: [],
    capacity: 0,
    onHide: vi.fn(),
    onToggle: vi.fn(),
    onToggleAll: vi.fn(),
    isSuggestedConfiguration: false,
    previousConfigurationSlot: null,
    canOfferReuse: true,
    reuseMatch: "same-time",
    onReuseMatchChange: vi.fn(),
    onReuseConfiguration: vi.fn(),
    onUndoReuse: vi.fn(),
    reuseOrder: "newest",
    onReuseOrderChange: vi.fn(),
    reusableTableCount: 1,
    onSave: vi.fn(),
    allowAssignLater: false,
    saving: false,
    error: "",
    getUnavailableReason: (table) => (table.id === 2 ? unavailable : ""),
    ...overrides,
  };
}

describe("table assignment edge cases", () => {
  it("filters tables, exposes unavailable choices and toggles only eligible rows", () => {
    const props = assignmentProps();
    const { rerender } = render(<AssignTablesModal {...props} />);

    expect(
      screen.queryByRole("checkbox", { name: "Select Table B" }),
    ).toBeNull();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Show unavailable tables" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Table B" }).disabled,
    ).toBe(true);

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Select all visible available tables",
      }),
    );
    expect(props.onToggleAll).toHaveBeenLastCalledWith([1], true);

    rerender(<AssignTablesModal {...props} selectedIds={[1]} capacity={2} />);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Deselect all visible tables" }),
    );
    expect(props.onToggleAll).toHaveBeenLastCalledWith([1], false);

    click("Remove Table A");
    expect(props.onToggle).toHaveBeenCalledExactlyOnceWith(1);

    change("Search assignment tables", "unknown");
    expect(screen.getByText("No tables found.")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", {
        name: "Select all visible available tables",
      }).disabled,
    ).toBe(true);
  });

  it("explains skipped tables and allows undoing an applied configuration", () => {
    const props = assignmentProps({
      previousConfigurationSlot: { ...slot, id: 20, tableIds: [1, 2, 99] },
    });
    const { rerender } = render(<AssignTablesModal {...props} />);

    expect(screen.getByText(/1 of 3 tables available/)).toBeTruthy();
    fireEvent.click(screen.getByText("Show 2 skipped tables"));

    const skipped = within(
      screen.getByRole("list", { name: "Skipped tables" }),
    );
    expect(skipped.getByText(`Table B · ${unavailable}`)).toBeTruthy();
    expect(
      skipped.getByText(/Table #99.*no longer in the configuration/),
    ).toBeTruthy();

    change("Match previous slot", "any-slot");
    change("Configuration order", "oldest");
    expect(props.onReuseMatchChange).toHaveBeenCalledExactlyOnceWith(
      "any-slot",
    );
    expect(props.onReuseOrderChange).toHaveBeenCalledExactlyOnceWith("oldest");
    click("Reuse configuration");
    expect(props.onReuseConfiguration).toHaveBeenCalledOnce();

    rerender(
      <AssignTablesModal
        {...props}
        isSuggestedConfiguration
        selectedIds={[1]}
      />,
    );
    expect(screen.getByLabelText("Match previous slot").disabled).toBe(true);
    expect(screen.getByLabelText("Configuration order").disabled).toBe(true);
    click("Undo reuse");
    expect(props.onUndoReuse).toHaveBeenCalledOnce();
  });

  it("offers to assign later and blocks actions while saving", () => {
    const props = assignmentProps({ allowAssignLater: true });
    const { rerender } = render(<AssignTablesModal {...props} />);

    expect(
      screen.getByRole("button", { name: "Reuse configuration" }).disabled,
    ).toBe(true);

    click("Assign tables");
    click("Assign later");
    expect(props.onSave).toHaveBeenCalledOnce();
    expect(props.onHide).toHaveBeenCalledOnce();

    rerender(<AssignTablesModal {...props} saving selectedIds={[1]} />);
    expect(screen.getByRole("button", { name: "Assign later" }).disabled).toBe(
      true,
    );
    expect(
      screen.getByRole("button", { name: "Remove Table A" }).disabled,
    ).toBe(true);
    expect(
      screen.getByRole("checkbox", { name: "Select Table A" }).disabled,
    ).toBe(true);
  });
});

describe("staff booking recovery paths", () => {
  it("looks up the existing hiker when the temporary hiker email is already registered", async () => {
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
    vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
      totalAvailableSeats: 4,
      tables: [{ availableSeats: 4 }],
    });
    vi.spyOn(BookingAPI, "createStaffBooking").mockRejectedValue(
      new BookingApiError(
        "Email already registered.",
        409,
        "EMAIL_ALREADY_REGISTERED",
      ),
    );

    const email = "anna@example.com";
    const search = vi.spyOn(BookingAPI, "searchHikers").mockResolvedValue([
      {
        id: 11,
        fullName: "Anna Rossi",
        email,
        phone: null,
        isTemporary: false,
      },
    ]);

    render(<StaffBookingForm onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Temporary/ }));
    change("First name", "Anna");
    change("Last name (optional)", "Rossi");
    change("Email (optional)", email);
    change("Date", slot.slotDate);

    await screen.findByRole("option", { name: /Lunch/ });
    change("Meal slot", String(slot.id));
    await screen.findByText("4 seats available.");
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    click("Confirm booking");

    expect(await screen.findByText("Email already registered.")).toBeTruthy();
    expect(BookingAPI.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({ confirmationEmail: email }),
    );

    click("Find this hiker");
    fireEvent.click(await screen.findByRole("button", { name: /Anna Rossi/ }));
    expect(search).toHaveBeenCalledExactlyOnceWith(email);
    expect(screen.getByRole("radio", { name: /Existing/ }).checked).toBe(true);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm booking" }).disabled,
      ).toBe(false);
    });
  });

  it("distinguishes no search results from a failed search", async () => {
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
    vi.spyOn(BookingAPI, "searchHikers")
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("Search is temporarily unavailable."));
    render(<StaffBookingForm onCancel={vi.fn()} />);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Anna" },
    });
    click("Search");
    expect(
      await screen.findByText("No hikers found. Try a different search."),
    ).toBeTruthy();

    click("Search");
    expect(
      await screen.findByText("Search is temporarily unavailable."),
    ).toBeTruthy();
    expect(
      screen.queryByText("No hikers found. Try a different search."),
    ).toBeNull();
  });
});
