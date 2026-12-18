import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useState } from "react";
import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import ReservationEditDialog from "../../src/components/staff-reservations/ReservationEditDialog.jsx";
import StaffReservations from "../../src/components/staff-reservations/StaffReservations.jsx";
import CapacityAPI from "../../src/API/capacity-api.js";
import * as reservationsCsv from "../../src/utils/reservations-csv.js";

vi.mock("../../src/API/capacity-api.js", () => ({
  default: { getOccupancy: vi.fn() },
}));

vi.mock("../../src/API/booking-api.js", async (importOriginal) => {
  const actual = await importOriginal();

  return {
    ...actual,
    default: {
      listStaffReservations: vi.fn(),
      searchHikers: vi.fn(),
      getStaffReservation: vi.fn(),
      updateStaffBooking: vi.fn(),
      cancelStaffBooking: vi.fn(),
    },
  };
});

const bookingDate = "2026-12-05";

const annaRossi = {
  id: 11,
  fullName: "Anna Rossi",
  email: "anna.rossi@example.com",
  phone: null,
  isTemporary: false,
};

const annaBianchi = {
  id: 12,
  fullName: "Anna Bianchi",
  email: null,
  phone: null,
  isTemporary: true,
};

const lunchReservation = {
  id: 101,
  hikerId: annaRossi.id,
  hikerName: annaRossi.fullName,
  hikerEmail: annaRossi.email,
  bookingDate,
  slotId: 21,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  status: "confirmed",
};

const secondLunchReservation = {
  ...lunchReservation,
  id: 102,
  hikerId: annaBianchi.id,
  hikerName: annaBianchi.fullName,
  hikerEmail: annaBianchi.email,
  partySize: 1,
  status: "cancelled",
};

const dinnerReservation = {
  ...lunchReservation,
  id: 103,
  hikerId: 13,
  hikerName: "Marco Riva",
  hikerEmail: null,
  slotId: 22,
  slotName: "Dinner",
  slotStartTime: "19:00",
  slotEndTime: "20:00",
  partySize: 3,
};

const bookings = [lunchReservation, secondLunchReservation, dinnerReservation];

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-04T10:00:00Z"));
  BookingAPI.listStaffReservations.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function selectDate(value) {
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value },
  });
}

async function renderDemoReservations(isWarden = false) {
  BookingAPI.listStaffReservations.mockImplementation(
    async ({ bookingDate: selectedDate }) =>
      selectedDate === bookingDate ? bookings : [],
  );

  render(<StaffReservations isWarden={isWarden} />);
  selectDate(bookingDate);
  return screen.findByRole("table", { name: "Reservations" });
}

function selectLunch() {
  fireEvent.change(screen.getByLabelText("Meal service"), {
    target: { value: String(lunchReservation.slotId) },
  });
}

function searchForHiker(query) {
  fireEvent.change(screen.getByRole("searchbox", { name: /search hikers/i }), {
    target: { value: query },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

it("filters reservations by date and meal service without an hiker", async () => {
  const table = await renderDemoReservations();

  expect(BookingAPI.listStaffReservations).toHaveBeenLastCalledWith({
    bookingDate,
  });
  expect(screen.getByText("3 reservations")).toBeTruthy();

  selectLunch();

  expect(screen.getByText("2 reservations")).toBeTruthy();
  expect(within(table).getByText("Anna Rossi")).toBeTruthy();
  expect(within(table).getByText("Anna Bianchi")).toBeTruthy();
  expect(within(table).queryByText("Marco Riva")).toBeNull();
  expect(BookingAPI.searchHikers).not.toHaveBeenCalled();

  selectDate("2026-12-06");

  expect(await screen.findByText(/no reservations match/i)).toBeTruthy();
  expect(screen.getByLabelText("Meal service").value).toBe("");
  expect(screen.queryByRole("table", { name: "Reservations" })).toBeNull();
});

it("combines the reservation status and meal service filters", async () => {
  const table = await renderDemoReservations();
  selectLunch();

  const status = screen.getByLabelText("Status");

  fireEvent.change(status, { target: { value: "cancelled" } });

  expect(within(table).getByText("Anna Bianchi")).toBeTruthy();
  expect(within(table).queryByText("Anna Rossi")).toBeNull();
  expect(within(table).queryByText("Marco Riva")).toBeNull();

  fireEvent.change(status, { target: { value: "confirmed" } });

  expect(within(table).getByText("Anna Rossi")).toBeTruthy();
  expect(within(table).queryByText("Anna Bianchi")).toBeNull();
  expect(within(table).queryByText("Marco Riva")).toBeNull();

  fireEvent.change(status, { target: { value: "" } });

  expect(within(table).getByText("Anna Rossi")).toBeTruthy();
  expect(within(table).getByText("Anna Bianchi")).toBeTruthy();
  expect(within(table).queryByText("Marco Riva")).toBeNull();
});

it("sorts reservations by hiker name or status and restores meal order", async () => {
  const table = await renderDemoReservations();
  const sortBy = screen.getByLabelText("Sort by");

  function hikerNames() {
    return within(table)
      .getAllByRole("rowheader")
      .map((header) => header.firstChild.textContent.trim());
  }

  expect(hikerNames()).toEqual(["Anna Rossi", "Anna Bianchi", "Marco Riva"]);

  fireEvent.change(sortBy, { target: { value: "hiker" } });
  expect(hikerNames()).toEqual(["Anna Bianchi", "Anna Rossi", "Marco Riva"]);

  fireEvent.change(sortBy, { target: { value: "status" } });
  expect(hikerNames()).toEqual(["Anna Rossi", "Marco Riva", "Anna Bianchi"]);

  fireEvent.change(sortBy, { target: { value: "meal-time" } });
  expect(hikerNames()).toEqual(["Anna Rossi", "Anna Bianchi", "Marco Riva"]);
});

it("keeps hiker search visible and lets staff replace or remove the filter", async () => {
  const table = await renderDemoReservations();
  selectLunch();

  BookingAPI.searchHikers
    .mockResolvedValueOnce([annaRossi, annaBianchi])
    .mockResolvedValueOnce([annaBianchi]);

  searchForHiker("Anna");

  const firstMatches = within(
    await screen.findByLabelText("Hiker search results"),
  );
  fireEvent.click(firstMatches.getByRole("button", { name: /anna rossi/i }));
  expect(BookingAPI.searchHikers).toHaveBeenNthCalledWith(1, "Anna");
  expect(screen.getByText("1 reservation")).toBeTruthy();
  expect(within(table).getByText("Anna Rossi")).toBeTruthy();
  expect(within(table).queryByText("Anna Bianchi")).toBeNull();

  searchForHiker("Anna Bianchi");

  const nextMatches = within(
    await screen.findByLabelText("Hiker search results"),
  );
  const nextHiker = nextMatches.getByRole("button", { name: /anna bianchi/i });
  expect(within(table).getByText("Anna Rossi")).toBeTruthy();

  fireEvent.click(nextHiker);
  expect(BookingAPI.searchHikers).toHaveBeenNthCalledWith(2, "Anna Bianchi");
  expect(within(table).getByText("Anna Bianchi")).toBeTruthy();
  expect(within(table).queryByText("Anna Rossi")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /remove hiker filter/i }));

  expect(
    screen.getByRole("searchbox", { name: /search hikers/i }),
  ).toBeTruthy();
  expect(screen.getByLabelText("Date").value).toBe(bookingDate);
  expect(screen.getByLabelText("Meal service").value).toBe("21");
  expect(screen.getByText("2 reservations")).toBeTruthy();
  expect(within(table).queryByText("Marco Riva")).toBeNull();
});

it("opens details for an editable confirmed reservation", async () => {
  const table = await renderDemoReservations();
  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  BookingAPI.getStaffReservation.mockResolvedValueOnce({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: "A table near the window",
    allocations: [],
  });

  expect(within(row).getByRole("button", {
    name: "Edit reservation for Anna Rossi, reservation 101",
  })).toBeTruthy();

  fireEvent.click(within(row).getByRole("button", {
    name: "View details for Anna Rossi, reservation 101",
  }));
  const modal = within(await screen.findByRole("dialog", { name: "Reservation details" }));
  expect(await modal.findByText("A table near the window")).toBeTruthy();
});

it("loads and closes the details for the selected reservation", async () => {
  await renderDemoReservations();
  BookingAPI.getStaffReservation.mockResolvedValue({
    ...secondLunchReservation,
    dietaryRequirements: "No peanuts",
    specialRequests: "Arriving ten minutes late",
    allocations: [{ tableId: 7, tableName: "Demo table A", seatsReserved: 2 }],
  });

  fireEvent.click(
    screen.getByRole("button", {
      name: "View details for Anna Bianchi, reservation 102",
    }),
  );

  const modal = within(
    await screen.findByRole("dialog", {
      name: "Reservation details",
    }),
  );
  expect(await modal.findByText("No peanuts")).toBeTruthy();
  expect(modal.getByText("Arriving ten minutes late")).toBeTruthy();
  expect(modal.getByText("Cancelled")).toBeTruthy();

  const summary = modal.getByText("Previous table allocation");
  const disclosure = summary.closest("details");

  expect(disclosure.open).toBe(false);
  fireEvent.click(summary);
  expect(disclosure.open).toBe(true);

  const allocation = within(
    modal.getByRole("table", { name: "Previous table allocation" }),
  );
  expect(
    allocation.getByRole("rowheader", { name: "Demo table A" }),
  ).toBeTruthy();
  expect(allocation.getByRole("cell", { name: "2" })).toBeTruthy();
  expect(BookingAPI.getStaffReservation).toHaveBeenCalledWith(102);

  fireEvent.click(modal.getByText("Close", { selector: "button" }));

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Reservation details" }),
    ).toBeNull();
  });
});

it("shows a request error separately from an empty reservation list", async () => {
  BookingAPI.listStaffReservations.mockRejectedValue(new Error("Unavailable"));

  render(<StaffReservations />);
  selectDate(bookingDate);

  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not load reservations for this date.",
  );
  expect(screen.queryByText(/no reservations match/i)).toBeNull();
});

it("ignores an older response after staff select a newer date", async () => {
  let resolveFirstDate;
  let resolveSecondDate;
  const firstResponse = new Promise((resolve) => {
    resolveFirstDate = resolve;
  });
  const secondResponse = new Promise((resolve) => {
    resolveSecondDate = resolve;
  });

  BookingAPI.listStaffReservations.mockImplementation(
    ({ bookingDate: date }) => {
      if (date === "2026-12-06") return firstResponse;
      if (date === "2026-12-07") return secondResponse;
      return Promise.resolve([]);
    },
  );

  render(<StaffReservations />);
  selectDate("2026-12-06");
  selectDate("2026-12-07");

  await act(async () => {
    resolveSecondDate([{ ...dinnerReservation, bookingDate: "2026-12-07" }]);
  });
  expect(await screen.findByText("Marco Riva")).toBeTruthy();

  await act(async () => {
    resolveFirstDate([{ ...lunchReservation, bookingDate: "2026-12-06" }]);
  });

  expect(screen.getByText("Marco Riva")).toBeTruthy();
  expect(screen.queryByText("Anna Rossi")).toBeNull();
  expect(screen.getByLabelText("Date").value).toBe("2026-12-07");
});

async function openReservationEditor() {
  BookingAPI.getStaffReservation.mockResolvedValue({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: null,
    allocations: [{ tableId: 7, tableName: "Table A", seatsReserved: 2 }],
  });

  CapacityAPI.getOccupancy.mockResolvedValue([
    {
      slotId: lunchReservation.slotId,
      tables: [
        {
          id: 7,
          name: "Table A",
          isActive: true,
          isAssigned: true,
          configuredSeats: 4,
          bookedSeats: 2,
        },
        {
          id: 8,
          name: "Table B",
          isActive: true,
          isAssigned: true,
          configuredSeats: 4,
          bookedSeats: 0,
        },
      ],
    },
  ]);

  fireEvent.click(
    screen.getByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 101",
    }),
  );

  const guests = await screen.findByRole("spinbutton", { name: "Guests" });
  const dialog = within(
    screen.getByRole("dialog", { name: "Edit reservation" }),
  );

  expect(BookingAPI.getStaffReservation).toHaveBeenCalledWith(101);
  expect(guests.value).toBe("2");

  return { dialog, guests };
}

it("saves the selected reservation and updates its row", async () => {
  const table = await renderDemoReservations();
  BookingAPI.updateStaffBooking.mockResolvedValue({
    booking: { ...lunchReservation, partySize: 3 },
    emailSent: true,
    emailOutcome: "accepted",
    emailRecipient: "anna.rossi@example.com",
  });

  const { dialog, guests } = await openReservationEditor();
  fireEvent.change(guests, { target: { value: "3" } });

  fireEvent.click(dialog.getByText(/^Table allocation ·/));

  const tableA = dialog.getByRole("spinbutton", {
    name: "Guests assigned to Table A",
  });
  const tableB = dialog.getByRole("spinbutton", {
    name: "Guests assigned to Table B",
  });

  expect(tableA.value).toBe("3");

  fireEvent.change(tableA, { target: { value: "" } });

  expect(dialog.getByRole("button", { name: "Save changes" }).disabled).toBe(
    true,
  );

  fireEvent.change(tableB, { target: { value: "3" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));

  expect(BookingAPI.updateStaffBooking).toHaveBeenCalledExactlyOnceWith(101, {
    partySize: 3,
    dietaryRequirements: "",
    allocations: [{ tableId: 8, seatsReserved: 3 }],
  });

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Edit reservation" }),
    ).toBeNull();
  });

  const confirmation = await screen.findByRole("dialog", {
    name: "Reservation updated",
  });

  fireEvent.click(within(confirmation).getByRole("button", { name: "Done" }));

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Reservation updated" }),
    ).toBeNull();
  });

  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("3")).toBeTruthy();
});

it("keeps the draft and allows retrying after a failed save", async () => {
  const table = await renderDemoReservations();
  BookingAPI.updateStaffBooking
    .mockRejectedValueOnce(new Error("Network failure"))
    .mockResolvedValueOnce({ booking: { ...lunchReservation, partySize: 3 } });

  const { dialog, guests } = await openReservationEditor();
  fireEvent.change(guests, { target: { value: "3" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));

  const error = await dialog.findByRole("alert");
  expect(error.textContent).toContain("Could not save the reservation");
  expect(guests.value).toBe("3");

  expect(error.textContent).toContain("Could not save the reservation");
  expect(
    screen.queryByRole("dialog", { name: "Reservation updated" }),
  ).toBeNull();
  expect(guests.value).toBe("3");

  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("2")).toBeTruthy();

  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Edit reservation" }),
    ).toBeNull();
  });
  expect(BookingAPI.updateStaffBooking).toHaveBeenCalledTimes(2);
  expect(within(row).getByText("3")).toBeTruthy();
});

it("shows a load error when the reservation cannot be opened for editing", async () => {
  await renderDemoReservations();
  BookingAPI.getStaffReservation.mockRejectedValue(new Error("Unavailable"));

  fireEvent.click(
    screen.getByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 101",
    }),
  );

  const dialog = within(
    await screen.findByRole("dialog", {
      name: "Edit reservation",
    }),
  );
  expect((await dialog.findByRole("alert")).textContent).toContain(
    "Could not load the reservation.",
  );
  expect(dialog.queryByRole("button", { name: "Save changes" })).toBeNull();
  expect(BookingAPI.updateStaffBooking).not.toHaveBeenCalled();
});

it.each([
  {
    scenario: "the occupancy request fails",
    loadOccupancy: () => Promise.reject(new Error("Occupancy unavailable")),
    message: "Could not load the reservation.",
  },
  {
    scenario: "occupancy only contains another meal slot",
    loadOccupancy: () =>
      Promise.resolve([{ slotId: dinnerReservation.slotId, tables: [] }]),
    message: "Could not load tables for this meal service.",
  },
])("blocks editing when $scenario", async ({ loadOccupancy, message }) => {
  await renderDemoReservations();

  BookingAPI.getStaffReservation.mockResolvedValue({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: null,
    allocations: [{ tableId: 7, tableName: "Table A", seatsReserved: 2 }],
  });
  CapacityAPI.getOccupancy.mockImplementationOnce(loadOccupancy);

  fireEvent.click(
    screen.getByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 101",
    }),
  );

  const dialog = within(
    await screen.findByRole("dialog", { name: "Edit reservation" }),
  );

  expect((await dialog.findByRole("alert")).textContent).toContain(message);
  expect(CapacityAPI.getOccupancy).toHaveBeenCalledWith(
    lunchReservation.bookingDate,
  );
  expect(dialog.queryByRole("button", { name: "Save changes" })).toBeNull();
  expect(BookingAPI.updateStaffBooking).not.toHaveBeenCalled();
});

it("offers details instead of editing once the meal service starts in Rome", async () => {
  vi.setSystemTime(new Date("2026-12-05T11:00:00Z"));

  const table = within(await renderDemoReservations());

  expect(
    table.getByRole("button", {
      name: "View details for Anna Rossi, reservation 101",
    }),
  ).toBeTruthy();
  expect(
    table.queryByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 101",
    }),
  ).toBeNull();
  expect(
    table.getByRole("button", {
      name: "Edit reservation for Marco Riva, reservation 103",
    }),
  ).toBeTruthy();
});

it.each([
  [
    "cancelled",
    { status: "cancelled" },
    "This reservation can no longer be edited.",
  ],
  [
    "started",
    { slotStartTime: "00:00", bookingDate: "2026-12-04" },
    "Staff changes close when the meal service starts.",
  ],
])(
  "rejects a reservation that is already %s when its details load",
  async (_, changes, message) => {
    BookingAPI.getStaffReservation.mockResolvedValue({
      ...lunchReservation,
      ...changes,
    });

    render(
      <ReservationEditDialog
        bookingId={101}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(CapacityAPI.getOccupancy).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  },
);

it.each(["details", "occupancy", "failed occupancy"])(
  "ignores %s that settle after the editor closes",
  async (stage) => {
    let finish;
    const pending = new Promise((resolve, reject) => {
      finish =
        stage === "failed occupancy"
          ? () => reject(new Error("Occupancy unavailable"))
          : () => resolve(stage === "details" ? lunchReservation : []);
    });

    BookingAPI.getStaffReservation.mockResolvedValue(
      stage === "details" ? pending : lunchReservation,
    );
    CapacityAPI.getOccupancy.mockReturnValue(pending);
    const onSaved = vi.fn();

    function Editor() {
      const [open, setOpen] = useState(true);

      return open ? (
        <ReservationEditDialog
          bookingId={101}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
        />
      ) : null;
    }

    render(<Editor />);

    if (stage !== "details") {
      await waitFor(() => expect(CapacityAPI.getOccupancy).toHaveBeenCalled());
    }

    const dialog = within(
      screen.getByRole("dialog", { name: "Edit reservation" }),
    );
    fireEvent.click(dialog.getAllByRole("button", { name: "Close" }).at(-1));

    await act(async () => finish());

    expect(
      screen.queryByRole("dialog", { name: "Edit reservation" }),
    ).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    if (stage === "details") {
      expect(CapacityAPI.getOccupancy).not.toHaveBeenCalled();
    }
    expect(onSaved).not.toHaveBeenCalled();
  },
);

it("prevents duplicate saves and preserves a manual allocation after a capacity conflict", async () => {
  const message = "Table B has only 1 available seat.";
  let rejectSave;
  const pending = new Promise((_, reject) => {
    rejectSave = reject;
  });

  BookingAPI.updateStaffBooking.mockReturnValueOnce(pending);
  await renderDemoReservations();

  const { dialog, guests } = await openReservationEditor();
  fireEvent.click(dialog.getByText(/^Table allocation ·/));

  const tableA = dialog.getByRole("spinbutton", {
    name: "Guests assigned to Table A",
  });
  const tableB = dialog.getByRole("spinbutton", {
    name: "Guests assigned to Table B",
  });

  fireEvent.change(guests, { target: { value: "3" } });
  fireEvent.change(tableA, { target: { value: "" } });
  fireEvent.change(tableB, { target: { value: "3" } });

  const form = guests.closest("form");
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });

  expect(BookingAPI.updateStaffBooking).toHaveBeenCalledTimes(1);

  await act(async () =>
    rejectSave(new BookingApiError(message, 409, "NO_AVAILABILITY")),
  );

  expect((await dialog.findByRole("alert")).textContent).toContain(message);
  expect(tableA.value).toBe("");
  expect(tableB.value).toBe("3");
  expect(dialog.getByRole("button", { name: "Save changes" }).disabled).toBe(
    false,
  );
});

it("closes a pending edit from the reservations list without saving", async () => {
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation]);
  BookingAPI.getStaffReservation.mockReturnValue(new Promise(() => {}));
  render(<StaffReservations />);
  selectDate(bookingDate);

  const editName = "Edit reservation for Anna Rossi, reservation 101";
  fireEvent.click(await screen.findByRole("button", { name: editName }));

  const modal = within(
    await screen.findByRole("dialog", { name: "Edit reservation" }),
  );
  expect(modal.getByRole("status").textContent).toBe("Loading reservation…");
  fireEvent.click(modal.getAllByRole("button", { name: "Close" }).at(-1));

  await waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Edit reservation" }),
    ).toBeNull();
  });
  expect(screen.getByRole("button", { name: editName })).toBeTruthy();
  expect(BookingAPI.updateStaffBooking).not.toHaveBeenCalled();
});

it("shows cancellation only to wardens and only for eligible reservations", async () => {
  const table = await renderDemoReservations(true);
  const confirmed = within(table).getByRole("row", { name: /Anna Rossi/ });
  const cancelled = within(table).getByRole("row", { name: /Anna Bianchi/ });

  expect(within(confirmed).getByRole("button", { name: /cancel reservation/i })).toBeTruthy();
  expect(within(cancelled).queryByRole("button", { name: /cancel reservation/i })).toBeNull();

  cleanup();
  const employeeTable = await renderDemoReservations(false);
  expect(within(employeeTable).queryByRole("button", { name: /cancel reservation/i })).toBeNull();
});

it("summarizes the hiker requests and lets the warden keep the reservation", async () => {
  BookingAPI.getStaffReservation.mockResolvedValueOnce({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: "A table near the window",
  });

  const table = await renderDemoReservations(true);
  fireEvent.click(within(table).getByRole("button", {
    name: "Cancel reservation for Anna Rossi, reservation 101",
  }));

  const modal = screen.getByRole("dialog", { name: "Cancel reservation #101?" });
  expect(
    within(modal).getByText("If the freed seats fit a party on the waiting list, the system will create a table offer and attempt to notify the hiker by email."),
  ).toBeTruthy();
  expect(within(modal).getByText("Anna Rossi")).toBeTruthy();
  expect(modal.querySelector(".mh-cancellation-mark")).toBeTruthy();
  expect(within(modal).getByRole("button", { name: "Cancel reservation" }).disabled).toBe(true);
  fireEvent.click(within(modal).getByRole("radio", { name: "Requested by the hiker" }));
  expect(within(modal).getByRole("button", { name: "Cancel reservation" }).disabled).toBe(false);
  const provided = await within(modal).findByText("Provided");
  const summary = provided.closest(".mh-reservation-summary");
  expect(summary).toBeTruthy();
  expect(within(summary).getByText("Special requests")).toBeTruthy();
  expect(within(summary).queryByText("Dietary requirements")).toBeNull();
  expect(within(modal).queryByText("A table near the window")).toBeNull();

  fireEvent.click(within(modal).getByRole("button", { name: "Keep reservation" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Cancel reservation #101?" })).toBeNull();
  });
  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("Confirmed")).toBeTruthy();
  expect(BookingAPI.cancelStaffBooking).not.toHaveBeenCalled();
});

it("lets the warden cancel during the meal but hides the action after it ends", async () => {
  vi.setSystemTime(new Date("2026-12-05T11:30:00Z"));
  const duringMeal = await renderDemoReservations(true);
  const cancelName = "Cancel reservation for Anna Rossi, reservation 101";
  expect(within(duringMeal).getByRole("button", { name: cancelName })).toBeTruthy();

  cleanup();
  vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
  const afterMeal = await renderDemoReservations(true);
  expect(within(afterMeal).queryByRole("button", { name: cancelName })).toBeNull();
  expect(within(afterMeal).getByRole("button", {
    name: "View details for Anna Rossi, reservation 101",
  })).toBeTruthy();
});

it("keeps the cancellation dialog dismissible when the requests fail to load", async () => {
  BookingAPI.getStaffReservation.mockRejectedValueOnce(new Error("Network unavailable"));
  const table = await renderDemoReservations(true);
  fireEvent.click(within(table).getByRole("button", {
    name: "Cancel reservation for Anna Rossi, reservation 101",
  }));

  const name = "Cancel reservation #101?";
  const modal = within(screen.getByRole("dialog", { name }));
  expect((await modal.findByRole("alert")).textContent).toBe(
    "Could not check the reservation requests.",
  );

  fireEvent.click(modal.getByRole("button", { name: "Close" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name })).toBeNull();
  });
  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("Confirmed")).toBeTruthy();
});

it("reports an expired session when loading cancellation details", async () => {
  const onSessionExpired = vi.fn();
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation]);
  BookingAPI.getStaffReservation.mockRejectedValueOnce(
    new BookingApiError("Sign in again", 401),
  );

  render(<StaffReservations isWarden onSessionExpired={onSessionExpired} />);
  selectDate(bookingDate);
  fireEvent.click(await screen.findByRole("button", {
    name: "Cancel reservation for Anna Rossi, reservation 101",
  }));

  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  const modal = within(screen.getByRole("dialog", { name: "Cancel reservation #101?" }));
  expect(modal.queryByRole("alert")).toBeNull();
});

async function openWardenCancellation() {
  BookingAPI.getStaffReservation.mockResolvedValue({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: null,
    allocations: [],
  });
  const table = await renderDemoReservations(true);
  fireEvent.click(within(table).getByRole("button", {
    name: "Cancel reservation for Anna Rossi, reservation 101",
  }));

  const name = "Cancel reservation #101?";
  const modal = within(screen.getByRole("dialog", { name }));
  await waitFor(() => expect(modal.queryByRole("status")).toBeNull());
  fireEvent.click(modal.getByRole("radio", { name: "Requested by the hiker" }));
  return { table, modal, name };
}

it.each([
  ["accepted", "The email provider accepted the cancellation notification."],
  ["failed", "The cancellation email could not be sent."],
  ["skipped", "No email address is available for this reservation."],
])("updates the cancelled row and reports the %s email outcome", async (emailOutcome, message) => {
  BookingAPI.cancelStaffBooking.mockResolvedValue({
    booking: { ...lunchReservation, status: "cancelled" },
    emailSent: emailOutcome === "accepted",
    emailRecipient: emailOutcome === "skipped" ? null : lunchReservation.hikerEmail,
    emailOutcome,
  });

  const { table, modal, name } = await openWardenCancellation();
  fireEvent.click(modal.getByRole("button", { name: "Cancel reservation" }));

  expect(await screen.findByText(`Reservation cancelled successfully. ${message}`)).toBeTruthy();
  expect(BookingAPI.cancelStaffBooking).toHaveBeenCalledExactlyOnceWith(101, { requestedBy: "hiker" });
  const row = within(table).getByRole("row", { name: /Anna Rossi/ });
  expect(within(row).getByText("Cancelled")).toBeTruthy();
  expect(within(row).queryByRole("button", { name: /cancel reservation/i })).toBeNull();
  expect(screen.queryByRole("dialog", { name })).toBeNull();
});

it("blocks a second cancellation while pending and keeps the dialog open after failure", async () => {
  let rejectCancellation;
  BookingAPI.cancelStaffBooking.mockReturnValueOnce(new Promise((_, reject) => {
    rejectCancellation = reject;
  }));

  const { table, modal } = await openWardenCancellation();
  const confirm = modal.getByRole("button", { name: "Cancel reservation" });

  act(() => {
    fireEvent.click(confirm);
    fireEvent.click(confirm);
  });

  expect(BookingAPI.cancelStaffBooking).toHaveBeenCalledExactlyOnceWith(101, { requestedBy: "hiker" });
  expect(modal.getByRole("button", { name: "Cancelling…" }).disabled).toBe(true);
  expect(modal.getByRole("button", { name: "Keep reservation" }).disabled).toBe(true);

  await act(async () => rejectCancellation(new Error("Network unavailable")));
  expect((await modal.findByRole("alert")).textContent).toContain(
    "Could not cancel the reservation. Please try again.",
  );
  expect(modal.getByRole("button", { name: "Cancel reservation" }).disabled).toBe(false);
  expect(within(within(table).getByRole("row", { name: /Anna Rossi/ })).getByText("Confirmed")).toBeTruthy();
});

it("handles an expired session when the warden confirms cancellation", async () => {
  const onSessionExpired = vi.fn();
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation]);
  BookingAPI.getStaffReservation.mockResolvedValue({
    ...lunchReservation,
    dietaryRequirements: null,
    specialRequests: null,
    allocations: [],
  });
  BookingAPI.cancelStaffBooking.mockRejectedValueOnce(
    new BookingApiError("Sign in again", 401),
  );

  render(<StaffReservations isWarden onSessionExpired={onSessionExpired} />);
  selectDate(bookingDate);
  fireEvent.click(await screen.findByRole("button", {
    name: "Cancel reservation for Anna Rossi, reservation 101",
  }));

  const modal = within(screen.getByRole("dialog", { name: "Cancel reservation #101?" }));
  await waitFor(() => expect(modal.queryByRole("status")).toBeNull());
  fireEvent.click(modal.getByRole("radio", { name: "Cancelled by Mountain Hut" }));
  fireEvent.click(modal.getByRole("button", { name: "Cancel reservation" }));

  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  expect(BookingAPI.cancelStaffBooking).toHaveBeenCalledExactlyOnceWith(101, { requestedBy: "mountain_hut" });
  expect(modal.queryByRole("alert")).toBeNull();
});

it.each([
  [
    lunchReservation,
    `The system will attempt to send a cancellation email to ${lunchReservation.hikerEmail}.`,
  ],
  [
    dinnerReservation,
    "No cancellation email will be sent because the hiker has no email address.",
  ],
])("previews the cancellation email for $hikerName", async (reservation, message) => {
  BookingAPI.getStaffReservation.mockResolvedValueOnce({
    ...reservation,
    dietaryRequirements: null,
    specialRequests: null,
    allocations: [],
  });

  const table = await renderDemoReservations(true);
  fireEvent.click(within(table).getByRole("button", {
    name: `Cancel reservation for ${reservation.hikerName}, reservation ${reservation.id}`,
  }));

  const modal = within(screen.getByRole("dialog", {
    name: `Cancel reservation #${reservation.id}?`,
  }));
  await waitFor(() => expect(modal.queryByRole("status")).toBeNull());
  expect(modal.getByText((text) => text.includes(message))).toBeTruthy();
  expect(BookingAPI.cancelStaffBooking).not.toHaveBeenCalled();
});

it("combines contact filters and exports exactly the matching reservations", async () => {
  const reachable = { ...secondLunchReservation, hikerPhone: "+39 333 123 4567" };
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation, reachable, dinnerReservation]);
  const download = vi.spyOn(reservationsCsv, "exportReservationsCsv").mockImplementation(() => {});
  try {
    render(<StaffReservations initialDate={bookingDate} />);
    const table = await screen.findByRole("table", { name: "Reservations" });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "missing" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "available" } });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText(reachable.hikerName)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export filtered CSV" }));
    expect(download).toHaveBeenCalledExactlyOnceWith([reachable], bookingDate);
  } finally {
    download.mockRestore();
  }
});

it("locks the slot filters while keeping contact filters and export available", async () => {
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation]);
  render(
    <StaffReservations
      initialDate={bookingDate}
      initialSlotId={String(lunchReservation.slotId)}
      initialStatus="confirmed"
      lockSlotFilters
    />,
  );
  await screen.findByRole("table", { name: "Reservations" });

  for (const label of ["Date", "Meal service", "Status"]) {
    expect(screen.getByLabelText(label).disabled).toBe(true);
  }
  expect(screen.getByLabelText("Date").value).toBe(bookingDate);
  expect(screen.getByLabelText("Meal service").value).toBe(String(lunchReservation.slotId));
  expect(screen.getByLabelText("Status").value).toBe("confirmed");
  for (const label of ["Sort by", "Email", "Phone"]) {
    expect(screen.getByLabelText(label).disabled).toBe(false);
  }
  expect(screen.getByRole("button", { name: "Export filtered CSV" }).disabled).toBe(false);
});

it("limits a notification result to its own reservation IDs", async () => {
  BookingAPI.listStaffReservations.mockResolvedValue([lunchReservation, secondLunchReservation, dinnerReservation]);
  render(<StaffReservations initialDate={bookingDate} notificationIds={new Set([secondLunchReservation.id])} />);
  const table = await screen.findByRole("table", { name: "Reservations" });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getByText(secondLunchReservation.hikerName)).toBeTruthy();
});
