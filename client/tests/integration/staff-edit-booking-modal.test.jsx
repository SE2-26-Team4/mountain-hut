import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import StaffEditBookingModal from "../../src/components/staff-booking/StaffEditBookingModal.jsx";

const requirements = [
  { description: "Peanut allergy", hasAllergies: true },
  { description: "Vegetarian meal", hasAllergies: false },
];

const reservation = {
  id: 101,
  hikerId: 11,
  hikerName: "Anna Rossi",
  hikerEmail: "anna@example.com",
  isTemporaryHiker: false,
  bookingDate: "2026-12-05",
  slotId: 21,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  status: "confirmed",
  dietaryRequirements: JSON.stringify(requirements),
  specialRequests: "We may arrive 20 minutes late.",
  allocations: [{ tableId: 7, tableName: "Table A", seatsReserved: 2 }],
};

const allergyLabel = "This requirement involves a food allergy";

afterEach(cleanup);

function renderEditor({ booking = {}, ...props } = {}) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();

  render(
    <StaffEditBookingModal
      booking={{ ...reservation, ...booking }}
      tables={[{ id: 7, name: "Table A", availableSeats: 4 }]}
      onClose={onClose}
      onSubmit={onSubmit}
      {...props}
    />,
  );

  const dialog = within(
    screen.getByRole("dialog", { name: "Edit reservation" }),
  );
  return { dialog, onClose, onSubmit };
}

function changeGuests(dialog, value) {
  fireEvent.change(dialog.getByRole("spinbutton", { name: "Guests" }), {
    target: { value },
  });
}

function saveButton(dialog) {
  return dialog.getByRole("button", { name: "Save changes" });
}

describe("staff reservation edit form", () => {
  it("prefills the reservation, individual allergy flags and read-only notes", () => {
    const { dialog } = renderEditor();

    expect(dialog.getByText("Anna Rossi")).toBeTruthy();
    expect(dialog.getByText("Confirmed")).toBeTruthy();
    expect(dialog.getByText("5 December 2026")).toBeTruthy();
    expect(dialog.getByText(/Lunch, 12:00/)).toBeTruthy();
    expect(dialog.getByRole("spinbutton", { name: "Guests" }).value).toBe("2");
    expect(dialog.getByRole("radio", { name: "Yes" }).checked).toBe(true);
    expect(
      dialog.getAllByLabelText("Description").map((field) => field.value),
    ).toEqual(["Peanut allergy", "Vegetarian meal"]);
    expect(
      dialog
        .getAllByRole("checkbox", { name: allergyLabel })
        .map((field) => field.checked),
    ).toEqual([true, false]);

    const notes = dialog.getByRole("textbox", {
      name: "Special requests (optional)",
    });
    expect(notes.value).toBe("We may arrive 20 minutes late.");
    expect(notes.readOnly).toBe(true);
    expect(saveButton(dialog).disabled).toBe(true);
  });

  it("disables saving again when the original description is restored", () => {
    const { dialog, onSubmit } = renderEditor();
    const description = dialog.getAllByLabelText("Description")[0];

    fireEvent.change(description, { target: { value: "Updated allergy" } });
    expect(saveButton(dialog).disabled).toBe(false);

    fireEvent.change(description, { target: { value: "Peanut allergy" } });
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.submit(description.closest("form"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps a legacy dietary description editable", () => {
    const { dialog } = renderEditor({
      booking: {
        dietaryRequirements: "Vegetarian meal",
        specialRequests: null,
      },
    });

    expect(dialog.getByRole("radio", { name: "Yes" }).checked).toBe(true);
    expect(dialog.getByLabelText("Description").value).toBe("Vegetarian meal");
    expect(dialog.getByRole("checkbox", { name: allergyLabel }).checked).toBe(
      false,
    );
  });

  it("starts with No selected when the booking has no requirements", () => {
    const { dialog, onSubmit } = renderEditor({
      booking: { dietaryRequirements: null, specialRequests: null },
    });

    expect(dialog.getByRole("radio", { name: "No" }).checked).toBe(true);
    expect(dialog.queryByLabelText("Description")).toBeNull();

    fireEvent.click(saveButton(dialog));

    expect(saveButton(dialog).disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("adds a first allergy and requires a description before saving", () => {
    const { dialog, onSubmit } = renderEditor({
      booking: { dietaryRequirements: null },
    });

    fireEvent.click(dialog.getByRole("radio", { name: "Yes" }));
    fireEvent.click(dialog.getByRole("checkbox", { name: allergyLabel }));

    expect(
      dialog.getByText(
        "Describe the food allergy before confirming the booking.",
      ),
    ).toBeTruthy();
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(dialog.getByLabelText("Description"), {
      target: { value: "Peanut allergy" },
    });

    expect(saveButton(dialog).disabled).toBe(false);
    fireEvent.click(saveButton(dialog));

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      partySize: 2,
      allocations: [{ tableId: 7, seatsReserved: 2 }],
      dietaryRequirements: JSON.stringify([
        { description: "Peanut allergy", hasAllergies: true },
      ]),
    });
  });

  it("submits a larger party and the edited descriptions and allergy flags", () => {
    const { dialog, onSubmit } = renderEditor();

    changeGuests(dialog, "3");
    fireEvent.change(dialog.getAllByLabelText("Description")[0], {
      target: { value: "  Tree nut allergy  " },
    });
    fireEvent.click(dialog.getAllByRole("checkbox", { name: allergyLabel })[1]);
    fireEvent.click(
      dialog.getByRole("button", { name: "Add dietary requirement" }),
    );
    fireEvent.change(dialog.getAllByLabelText("Description")[2], {
      target: { value: "Vegan meal" },
    });

    fireEvent.click(saveButton(dialog));

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      partySize: 3,
      allocations: [{ tableId: 7, seatsReserved: 3 }],
      dietaryRequirements: JSON.stringify([
        { description: "Tree nut allergy", hasAllergies: true },
        { description: "Vegetarian meal", hasAllergies: true },
        { description: "Vegan meal", hasAllergies: false },
      ]),
    });
  });

  it("clears saved dietary requirements when staff select No", () => {
    const { dialog, onSubmit } = renderEditor();

    fireEvent.click(dialog.getByRole("radio", { name: "No" }));
    expect(dialog.queryByLabelText("Description")).toBeNull();
    fireEvent.click(saveButton(dialog));

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      partySize: 2,
      allocations: [{ tableId: 7, seatsReserved: 2 }],
      dietaryRequirements: "",
    });
  });

  it.each(["", "0", "1.5"])("blocks saving with guest count %j", (value) => {
    const { dialog, onSubmit } = renderEditor();

    changeGuests(dialog, value);

    expect(
      dialog.getByText("Enter a whole number of guests greater than zero."),
    ).toBeTruthy();
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps dietary entries when the party shrinks and requires explicit removal", () => {
    const { dialog, onSubmit } = renderEditor();

    changeGuests(dialog, "1");

    expect(dialog.getAllByLabelText("Description")).toHaveLength(2);
    expect(
      dialog.getByText(
        "Remove the extra entries to match the number of guests.",
      ),
    ).toBeTruthy();
    const addRequirement = dialog.getByRole("button", {
      name: "Add dietary requirement",
    });
    expect(addRequirement.getAttribute("aria-disabled")).toBe("true");
    expect(saveButton(dialog).disabled).toBe(true);

    fireEvent.click(
      dialog.getByRole("button", { name: "Remove dietary requirement 2" }),
    );
    fireEvent.click(saveButton(dialog));

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      partySize: 1,
      allocations: [{ tableId: 7, seatsReserved: 1 }],
      dietaryRequirements: JSON.stringify([requirements[0]]),
    });
  });

  it("requires a description for a checked allergy even if another entry is valid", () => {
    const { dialog, onSubmit } = renderEditor();

    fireEvent.change(dialog.getAllByLabelText("Description")[0], {
      target: { value: "" },
    });

    expect(saveButton(dialog).disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("blocks saving an overlong dietary description already stored in the booking", () => {
    const { dialog, onSubmit } = renderEditor({
      booking: {
        dietaryRequirements: JSON.stringify([
          { description: "a".repeat(1001), hasAllergies: false },
          { description: "Vegetarian meal", hasAllergies: false },
        ]),
      },
    });

    expect(
      dialog.getByText("Shorten the dietary requirement descriptions."),
    ).toBeTruthy();
    expect(saveButton(dialog).disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows a save error and lets staff cancel without submitting", () => {
    const { dialog, onClose, onSubmit } = renderEditor({
      saveError: "Could not save the reservation.",
    });

    expect(dialog.getByRole("alert").textContent).toContain(
      "Could not save the reservation.",
    );
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("disables editing and prevents a second submission while saving", () => {
    const { dialog, onClose, onSubmit } = renderEditor({ saving: true });

    const guests = dialog.getByRole("spinbutton", { name: "Guests" });
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const save = dialog.getByRole("button", { name: "Saving…" });

    expect(guests.disabled).toBe(true);
    expect(
      dialog.getByRole("radio", { name: "Yes" }).matches(":disabled"),
    ).toBe(true);
    expect(cancel.disabled).toBe(true);
    expect(save.disabled).toBe(true);

    fireEvent.submit(guests.closest("form"));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("table reassignment in the edit form", () => {
  const twoTables = [
    { id: 7, name: "Table A", availableSeats: 4 },
    { id: 8, name: "Table B", availableSeats: 4 },
  ];

  function guestsAt(dialog, tableName) {
    return dialog.getByRole("spinbutton", {
      name: `Guests assigned to ${tableName}`,
    });
  }

  function setGuestsAt(dialog, tableName, value) {
    fireEvent.change(guestsAt(dialog, tableName), { target: { value } });
  }

  function moveToTableB(dialog, seats) {
    setGuestsAt(dialog, "Table A", "");
    setGuestsAt(dialog, "Table B", seats);
  }

  it("keeps guests moved by staff at their new table when the party grows", () => {
    const { dialog, onSubmit } = renderEditor({ tables: twoTables });

    moveToTableB(dialog, "2");
    changeGuests(dialog, "3");

    expect(guestsAt(dialog, "Table A").value).toBe("");
    expect(guestsAt(dialog, "Table B").value).toBe("3");

    fireEvent.click(saveButton(dialog));

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        partySize: 3,
        allocations: [{ tableId: 8, seatsReserved: 3 }],
      }),
    );
  });

  it("restores the staff's arrangement after the guest count is retyped", () => {
    const { dialog } = renderEditor({ tables: twoTables });

    moveToTableB(dialog, "2");
    changeGuests(dialog, "");
    changeGuests(dialog, "2");

    expect(guestsAt(dialog, "Table A").value).toBe("");
    expect(guestsAt(dialog, "Table B").value).toBe("2");
    expect(saveButton(dialog).disabled).toBe(false);
  });

  it("completes a partial move instead of returning guests to the saved table", () => {
    const { dialog } = renderEditor({ tables: twoTables });

    moveToTableB(dialog, "1");
    fireEvent.click(dialog.getByRole("button", { name: "Suggest allocation" }));

    expect(guestsAt(dialog, "Table A").value).toBe("");
    expect(guestsAt(dialog, "Table B").value).toBe("2");
  });

  it("blocks an unnecessary split and accepts a valid reassignment", () => {
    const { dialog, onSubmit } = renderEditor({ tables: twoTables });

    setGuestsAt(dialog, "Table A", "1");
    setGuestsAt(dialog, "Table B", "1");
    expect(saveButton(dialog).disabled).toBe(true);
    expect(
      dialog.getByText(
        "Use the fewest tables and smallest available capacity, and fill all but one assigned table.",
      ),
    ).toBeTruthy();
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();

    setGuestsAt(dialog, "Table A", "");
    setGuestsAt(dialog, "Table B", "2");
    expect(saveButton(dialog).disabled).toBe(false);
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: [{ tableId: 8, seatsReserved: 2 }],
      }),
    );
  });

  it("blocks a move to a larger table and suggests the smallest available table", () => {
    const { dialog, onSubmit } = renderEditor({
      tables: [twoTables[0], { ...twoTables[1], availableSeats: 6 }],
    });

    moveToTableB(dialog, "2");
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole("button", { name: "Suggest allocation" }));
    expect(guestsAt(dialog, "Table A").value).toBe("2");
    expect(guestsAt(dialog, "Table B").value).toBe("");
    expect(saveButton(dialog).disabled).toBe(true);
  });

  it("allows dietary edits without changing a previously saved split", () => {
    const { dialog, onSubmit } = renderEditor({
      tables: twoTables,
      booking: {
        allocations: [
          { tableId: 7, tableName: "Table A", seatsReserved: 1 },
          { tableId: 8, tableName: "Table B", seatsReserved: 1 },
        ],
      },
    });

    fireEvent.change(dialog.getAllByLabelText("Description")[0], {
      target: { value: "Updated allergy" },
    });
    expect(saveButton(dialog).disabled).toBe(false);
    fireEvent.click(saveButton(dialog));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: [
          { tableId: 7, seatsReserved: 1 },
          { tableId: 8, seatsReserved: 1 },
        ],
      }),
    );
  });
});

it("blocks saving when the saved table is no longer available", () => {
  const { dialog, onSubmit } = renderEditor({ tables: [] });

  expect(
    dialog.getByText(
      "View table allocation and assign all guests without exceeding table capacity.",
    ),
  ).toBeTruthy();

  fireEvent.click(saveButton(dialog));

  expect(onSubmit).not.toHaveBeenCalled();
});
