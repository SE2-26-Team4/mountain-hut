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

import BookingAPI from "../../src/API/booking-api.js";
import StaffReservations from "../../src/components/staff-reservations/StaffReservations.jsx";

vi.mock("../../src/API/booking-api.js", () => ({
  default: {
    listStaffReservations: vi.fn(),
    searchHikers: vi.fn(),
    getStaffReservation: vi.fn(),
  },
}));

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

async function renderDemoReservations() {
  BookingAPI.listStaffReservations.mockImplementation(
    async ({ bookingDate: selectedDate }) =>
      selectedDate === bookingDate ? bookings : [],
  );

  render(<StaffReservations />);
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

it("loads and closes the details for the selected reservation", async () => {
  await renderDemoReservations();
  BookingAPI.getStaffReservation.mockResolvedValue({
    ...lunchReservation,
    dietaryRequirements: "No peanuts",
    specialRequests: "Arriving ten minutes late",
    allocations: [{ tableId: 7, tableName: "Demo table A", seatsReserved: 2 }],
  });

  fireEvent.click(
    screen.getByRole("button", {
      name: "View details for Anna Rossi, reservation 101",
    }),
  );

  const modal = within(
    await screen.findByRole("dialog", {
      name: "Reservation details",
    }),
  );
  expect(await modal.findByText("No peanuts")).toBeTruthy();
  expect(modal.getByText("Arriving ten minutes late")).toBeTruthy();
  expect(modal.getByText("Demo table A · 2 reserved")).toBeTruthy();
  expect(BookingAPI.getStaffReservation).toHaveBeenCalledWith(101);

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
