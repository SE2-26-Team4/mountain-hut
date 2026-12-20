import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import StaffCapacityPage from "../../src/pages/StaffCapacityPage.jsx";
import CapacityAPI, { CapacityApiError } from "../../src/API/capacity-api.js";
import MenuAPI from "../../src/API/menu-api.js";

const auth = vi.hoisted(() => ({
  user: { role: "employee", name: "Test Employee" },
  handleSessionExpired: vi.fn(),
}));

vi.mock("../../src/contexts/auth-context.js", () => ({
  useAuth: () => auth,
}));

vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: () => null,
}));

const date = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
  dateStyle: "short",
}).format(new Date());

const closedAt = "2026-12-17T11:00:00.000Z";

const slot = {
  id: 42,
  name: "Lunch",
  slotDate: date,
  startTime: "12:00",
  endTime: "13:00",
  isActive: true,
  hasMenu: false,
};
const activeTable = { id: 7, name: "Table A", seatCount: 6, isActive: true };
const inactiveTable = { id: 8, name: "Table B", seatCount: 4, isActive: false };
const tables = [activeTable, inactiveTable];

function mockCapacityRequests(occupancyResponse) {
  const request = vi.fn(async (url) => {
    if (url === "/api/capacity?includeMenu=true") {
      return Response.json({ mealSlots: [slot], diningTables: tables });
    }
    if (url === `/api/capacity/meal-slots/${slot.id}`) {
      return Response.json({ capacity: { tables } });
    }
    if (url === `/api/capacity?date=${date}`) return occupancyResponse;
    throw new Error(`Unexpected request: ${url}`);
  });

  vi.stubGlobal("fetch", request);
  return request;
}

function openCapacity() {
  render(
    <MemoryRouter>
      <StaffCapacityPage />
    </MemoryRouter>,
  );
}

async function openCapacityForDate(selectedDate) {
  openCapacity();
  const input = await screen.findByLabelText("Configuration date");
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { value: selectedDate } });
  return input;
}

function mockUnassignedSlot(slotDate) {
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [{ ...slot, slotDate, tableIds: [] }],
    diningTables: [activeTable],
  });
}

async function selectTableForAssignment(slotDate) {
  await openCapacityForDate(slotDate);
  expect(await screen.findByText("0 seats remaining")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Assign tables" }));
  fireEvent.click(screen.getByLabelText("Select Table A"));
}

function closurePreview(bookings = []) {
  return { slotId: slot.id, bookingDate: date, bookings };
}

beforeEach(() => {
  vi.spyOn(CapacityAPI, "getMealSlotClosurePreview").mockResolvedValue(closurePreview());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  auth.user = { role: "employee", name: "Test Employee" };
  auth.handleSessionExpired.mockReset();
});

it("loads occupancy for the selected date and shows inactive tables in the breakdown", async () => {
  let completeRequest;
  const request = mockCapacityRequests(
    new Promise((resolve) => {
      completeRequest = resolve;
    }),
  );

  openCapacity();
  expect(await screen.findByText("Loading occupancy…")).toBeTruthy();

  await act(async () => {
    completeRequest(
      Response.json({
        occupancy: [
          {
            slotId: slot.id,
            slotName: slot.name,
            bookingDate: date,
            totalConfiguredSeats: 6,
            totalBookedSeats: 2,
            totalRemainingSeats: 4,
            tables: [
              {
                ...activeTable,
                isAssigned: true,
                configuredSeats: 6,
                bookedSeats: 2,
                remainingSeats: 4,
              },
              {
                ...inactiveTable,
                isAssigned: true,
                configuredSeats: 0,
                bookedSeats: 0,
                remainingSeats: 0,
              },
            ],
          },
        ],
      }),
    );
  });

  expect(request).toHaveBeenCalledWith(
    `/api/capacity?date=${date}`,
    expect.objectContaining({
      credentials: "include",
      signal: expect.any(AbortSignal),
    }),
  );
  expect(screen.queryByText("Loading occupancy…")).toBeNull();
  expect(screen.getByText("4 seats remaining")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "View table occupancy" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Table occupancy" }),
  );
  const row = within(dialog.getByRole("row", { name: /table b/i }));
  expect(row.getByText("Inactive")).toBeTruthy();
  expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "0",
    "0",
    "0",
  ]);
});

it.each([
  [503, "Occupancy temporarily unavailable."],
  [403, "Access denied."],
])("shows a clear %i request error and keeps the configured slot visible", async (status, message) => {
  mockCapacityRequests(
    Response.json(
      { error: { message } },
      { status },
    ),
  );

  openCapacity();

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(`Could not load occupancy. ${message}`);
  expect(screen.getByText("Lunch", { selector: "small" })).toBeTruthy();
  expect(screen.getByText("Occupancy unavailable")).toBeTruthy();
  expect(screen.queryByText("0 seats remaining")).toBeNull();
});

it.each([
  [null, "/staff/login"],
  [{ role: "hiker" }, "/"],
])("redirects unauthorized users without loading occupancy", (user, destination) => {
  auth.user = user;
  const configuration = vi.spyOn(CapacityAPI, "getConfiguration");
  const occupancy = vi.spyOn(CapacityAPI, "getOccupancy");

  render(
    <MemoryRouter initialEntries={["/staff/capacity"]}>
      <Routes>
        <Route path="/staff/capacity" element={<StaffCapacityPage />} />
        <Route path="/staff/login" element={<p>Staff login</p>} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>,
  );

  expect(screen.getByText(destination === "/" ? "Home" : "Staff login")).toBeTruthy();
  expect(configuration).not.toHaveBeenCalled();
  expect(occupancy).not.toHaveBeenCalled();
});

it("shows only the latest date when an older occupancy request finishes late", async () => {
  const firstDate = "2092-12-02";
  const secondDate = "2092-12-03";
  const firstSlot = { ...slot, slotDate: firstDate };
  const secondSlot = { ...slot, id: 43, name: "Dinner", slotDate: secondDate };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [{ ...firstSlot, tableIds: [7] }, { ...secondSlot, tableIds: [7] }],
    diningTables: [activeTable],
  });
  const requests = new Map();
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(
    (requestedDate, signal) => new Promise((resolve) => {
      requests.set(requestedDate, { resolve, signal });
    }),
  );

  const input = await openCapacityForDate(firstDate);
  await waitFor(() => expect(requests.has(firstDate)).toBe(true));
  fireEvent.change(input, { target: { value: secondDate } });
  await waitFor(() => expect(requests.has(secondDate)).toBe(true));
  expect(requests.get(firstDate).signal.aborted).toBe(true);

  await act(async () => requests.get(secondDate).resolve([{
    slotId: secondSlot.id, totalConfiguredSeats: 6,
    totalBookedSeats: 4, totalRemainingSeats: 2, tables: [],
  }]));
  await act(async () => requests.get(firstDate).resolve([{
    slotId: firstSlot.id, totalConfiguredSeats: 6,
    totalBookedSeats: 1, totalRemainingSeats: 5, tables: [],
  }]));
  expect(screen.getByText("2 seats remaining")).toBeTruthy();
  expect(screen.queryByText("5 seats remaining")).toBeNull();
  expect(screen.getByText("Dinner", { selector: "small" })).toBeTruthy();
});

it("refreshes visible occupancy after saving assignments and reports save failures", async () => {
  const slotDate = "2092-12-02";
  mockUnassignedSlot(slotDate);
  let assigned = false;
  const getOccupancy = vi.spyOn(CapacityAPI, "getOccupancy")
    .mockImplementation(async () => [{
      slotId: slot.id,
      totalConfiguredSeats: assigned ? 6 : 0,
      totalBookedSeats: assigned ? 2 : 0,
      totalRemainingSeats: assigned ? 4 : 0,
      tables: [],
    }]);
  const save = vi.spyOn(CapacityAPI, "saveMealSlotTables")
    .mockRejectedValueOnce(new Error("Cannot save assignments."))
    .mockImplementationOnce(async () => {
      assigned = true;
      return { tables: [activeTable] };
    });

  await selectTableForAssignment(slotDate);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Cannot save assignments.")).toBeTruthy();
  expect(screen.getByLabelText("Select Table A").checked).toBe(true);
  const callsBeforeSave = getOccupancy.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("4 seats remaining")).toBeTruthy();
  expect(screen.getByText("2 booked · 6 total")).toBeTruthy();
  expect(save).toHaveBeenLastCalledWith(slot.id, [activeTable.id]);
  expect(getOccupancy).toHaveBeenCalledTimes(callsBeforeSave + 1);
});

it("reports an occupancy refresh failure after a successful assignment", async () => {
  const slotDate = "2092-12-02";
  mockUnassignedSlot(slotDate);
  let saved = false;
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(async () => {
    if (saved) throw new Error("Refresh failed.");
    return [{
      slotId: slot.id,
      totalConfiguredSeats: 0,
      totalBookedSeats: 0,
      totalRemainingSeats: 0,
      tables: [],
    }];
  });
  vi.spyOn(CapacityAPI, "saveMealSlotTables").mockImplementation(async () => {
    saved = true;
    return { tables: [activeTable] };
  });

  await selectTableForAssignment(slotDate);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

  expect(await screen.findByText(/Could not load occupancy. Refresh failed/))
    .toBeTruthy();
  expect(screen.getByText("Table assignments saved successfully.")).toBeTruthy();
  expect(screen.getByText("Occupancy unavailable")).toBeTruthy();
  expect(screen.queryByText("0 seats remaining")).toBeNull();
});

it("clears an occupancy error and displays data after changing to a working date", async () => {
  const failedDate = "2092-12-02";
  const workingDate = "2092-12-03";
  const nextSlot = { ...slot, id: 43, name: "Dinner", slotDate: workingDate };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [
      { ...slot, slotDate: failedDate, tableIds: [activeTable.id] },
      { ...nextSlot, tableIds: [activeTable.id] },
    ],
    diningTables: [activeTable],
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation(async (requestedDate) => {
    if (requestedDate === failedDate) throw new Error("Unavailable.");
    return [{
      slotId: nextSlot.id,
      totalConfiguredSeats: 6,
      totalBookedSeats: 2,
      totalRemainingSeats: 4,
      tables: [],
    }];
  });

  const input = await openCapacityForDate(failedDate);
  expect(await screen.findByText(/Could not load occupancy. Unavailable/))
    .toBeTruthy();

  fireEvent.change(input, { target: { value: workingDate } });
  expect(await screen.findByText("4 seats remaining")).toBeTruthy();
  expect(screen.queryByText(/Could not load occupancy/)).toBeNull();
  expect(screen.getByText("2 booked · 6 total")).toBeTruthy();
});

it.each([
  ["employee", true, false],
  ["warden", false, false],
  ["warden", true, true],
])("offers closure to %s for an active slot (%s)", async (role, isActive, canClose) => {
  auth.user = { role, name: "Test Staff" };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [{ ...slot, isActive, tableIds: [activeTable.id] }],
    diningTables: [activeTable],
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([]);

  openCapacity();
  await screen.findByText("Lunch", { selector: ".cap-slot-time small" });
  const button = screen.queryByRole("button", { name: /close slot lunch/i });
  expect(Boolean(button)).toBe(canClose);
});

it("keeps the meal slot active when the warden dismisses the confirmation", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  const request = mockCapacityRequests(Response.json({ occupancy: [] }));
  openCapacity();

  const closeName = /close slot lunch/i;
  fireEvent.click(await screen.findByRole("button", { name: closeName }));

  const modal = screen.getByRole("dialog", { name: "Close meal slot?" });
  expect(within(modal).getByText("Lunch, 12:00 - 13:00")).toBeTruthy();
  fireEvent.click(within(modal).getByRole("button", { name: "Keep slot open" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Close meal slot?" })).toBeNull();
  });
  expect(screen.getByRole("button", { name: closeName })).toBeTruthy();
  expect(request.mock.calls.some(([, options]) =>
    options?.method && options.method !== "GET",
  )).toBe(false);
});

it.each([false, true])("menu stays read-only for a closed slot (existing menu: %s)", async (hasMenu) => {
  auth.user = { role: "warden", name: "Test Warden" };
  const futureSlot = {
    ...slot,
    slotDate: "2099-12-17",
    hasMenu,
    tableIds: [activeTable.id],
  };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [futureSlot],
    diningTables: [activeTable],
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([]);

  const fetchRequest = vi.fn(async (url) => {
    if (url === "/api/demo/menu-images") {
      return Response.json({
        images: [{ id: "demo-polenta", name: "Polenta", src: "/demo-menu-images/polenta.jpg" }],
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchRequest);
  vi.spyOn(MenuAPI, "getPreviousMealSlotMenus").mockResolvedValue([]);
  const getMenu = vi.spyOn(MenuAPI, "getMealSlotMenu").mockResolvedValue({
    menu: {
      content: "Lunch menu",
      details: {
        type: "Set menu",
        notes: "Served warm",
        dishes: [
          { id: "polenta", name: "Polenta", ingredients: "Cornmeal", allergens: [], imageId: "demo-polenta" },
          { id: "soup", name: "Soup", ingredients: "", allergens: [], imageId: "soup-photo" },
        ],
      },
    },
  });

  await openCapacityForDate(futureSlot.slotDate);
  const closeName = /close slot lunch/i;
  const close = await screen.findByRole("button", { name: closeName });
  const editableAction = hasMenu ? "Edit menu" : "Add menu";
  expect(screen.getByRole("button", { name: editableAction })).toBeTruthy();

  fireEvent.click(close);
  const confirmation = screen.getByRole("dialog", { name: "Close meal slot?" });
  expect(within(confirmation).getByText("Closing this slot prevents new bookings.")).toBeTruthy();
  const closeRequest = vi.spyOn(CapacityAPI, "closeMealSlot").mockResolvedValue({
    mealSlot: { ...futureSlot, isActive: false, closedAt },
    cancellationCount: 0,
    emailOutcomes: [],
  });
  await screen.findByText("No confirmed reservations will be cancelled.");
  fireEvent.click(within(confirmation).getByRole("button", { name: "Close slot" }));

  const closed = await screen.findByText("Closed");
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Close meal slot?" })).toBeNull();
  });
  expect(closed.closest(".cap-slot-row-inactive")).toBeTruthy();
  expect(screen.queryByRole("button", { name: closeName })).toBeNull();
  expect(screen.queryByRole("button", { name: editableAction })).toBeNull();
  expect(fetchRequest).not.toHaveBeenCalled();
  expect(closeRequest).toHaveBeenCalledExactlyOnceWith(slot.id);

  const result = within(await screen.findByRole("dialog", { name: "Meal slot closed" }));
  fireEvent.click(result.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Meal slot closed" })).toBeNull());

  if (!hasMenu) {
    expect(screen.queryByRole("button", { name: "View menu" })).toBeNull();
    expect(getMenu).not.toHaveBeenCalled();
    return;
  }

  fireEvent.click(screen.getByRole("button", { name: "View menu" }));
  const preview = await screen.findByRole("dialog", { name: "Menu for Lunch" });
  expect(within(preview).getByText("Polenta")).toBeTruthy();
  expect(within(preview).getByText("Served warm")).toBeTruthy();
  expect(within(preview).getByText(/ingredients: cornmeal/i)).toBeTruthy();
  expect(preview.querySelector('img[src$="/menu-images/soup-photo"]')).toBeTruthy();
  await waitFor(() => {
    expect(preview.querySelector('img[src="/demo-menu-images/polenta.jpg"]')).toBeTruthy();
  });
  expect(within(preview).queryByRole("button", { name: /^save/i })).toBeNull();
  expect(within(preview).queryByRole("button", { name: /^delete/i })).toBeNull();
});

it("keeps the slot open on error and refreshes occupancy after one successful retry", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [{ ...slot, tableIds: [activeTable.id] }],
    diningTables: [activeTable],
  });
  const occupancy = {
    slotId: slot.id,
    totalConfiguredSeats: 6,
    totalBookedSeats: 2,
    totalRemainingSeats: 4,
    tables: [],
  };
  const loadOccupancy = vi.spyOn(CapacityAPI, "getOccupancy")
    .mockResolvedValueOnce([occupancy])
    .mockResolvedValue([{ ...occupancy, totalBookedSeats: 0, totalRemainingSeats: 0 }]);
  let finish;
  const close = vi.spyOn(CapacityAPI, "closeMealSlot")
    .mockRejectedValueOnce(new Error("Please try again."))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));

  openCapacity();
  expect(await screen.findByText("2 booked · 6 total")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /close slot lunch/i }));
  const modal = within(screen.getByRole("dialog", { name: "Close meal slot?" }));
  await modal.findByText("No confirmed reservations will be cancelled.");
  fireEvent.click(modal.getByRole("button", { name: "Close slot" }));
  expect(await modal.findByText("Please try again.")).toBeTruthy();
  expect(screen.queryByText("Closed")).toBeNull();

  fireEvent.click(modal.getByRole("button", { name: "Close slot" }));
  const pending = modal.getByRole("button", { name: "Closing slot…" });
  expect(pending.disabled).toBe(true);
  expect(modal.getByRole("button", { name: "Keep slot open" }).disabled).toBe(true);
  fireEvent.click(pending);
  expect(close).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Closed")).toBeNull();
  expect(loadOccupancy).toHaveBeenCalledTimes(1);

  await act(async () => finish({
    mealSlot: { ...slot, isActive: false, closedAt },
    cancellationCount: 2,
    emailOutcomes: [
      { bookingId: 7, emailOutcome: "failed" },
      { bookingId: 8, emailOutcome: "skipped" },
    ],
  }));

  expect(await screen.findByText("Closed")).toBeTruthy();
  const result = within(await screen.findByRole("dialog", { name: "Meal slot closed" }));
  expect(result.getByText("2 reservations cancelled.")).toBeTruthy();
  expect(result.getByRole("link", { name: "View reservations with failed notifications (1)" })
    .getAttribute("href")).toContain("status=cancelled#notification-bookings=7&notification-outcome=failed");
  expect(result.getByRole("link", { name: "View reservations without email (1)" })
    .getAttribute("href")).toContain("status=cancelled#notification-bookings=8&notification-outcome=skipped");
  fireEvent.click(result.getByRole("button", { name: "Done" }));
  expect(screen.queryByText("2 booked · 6 total")).toBeNull();
  expect(loadOccupancy).toHaveBeenCalledTimes(2);
  expect(loadOccupancy).toHaveBeenLastCalledWith(date, expect.any(AbortSignal));
});

it("ignores the occupancy refresh for a closed slot after changing date", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  const nextSlot = {
    ...slot,
    id: 43,
    name: "Dinner",
    slotDate: "2099-12-18",
    tableIds: [activeTable.id],
  };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [{ ...slot, tableIds: [activeTable.id] }, nextSlot],
    diningTables: [activeTable],
  });

  const initialOccupancy = {
    slotId: slot.id,
    totalConfiguredSeats: 6,
    totalBookedSeats: 2,
    totalRemainingSeats: 4,
    tables: [],
  };
  let resolveClosedDate;
  let closedDateSignal;
  let requestsForOriginalDate = 0;
  vi.spyOn(CapacityAPI, "getOccupancy").mockImplementation((requestedDate, signal) => {
    if (requestedDate === nextSlot.slotDate) {
      return Promise.resolve([{
        ...initialOccupancy,
        slotId: nextSlot.id,
        totalBookedSeats: 1,
        totalRemainingSeats: 5,
      }]);
    }

    requestsForOriginalDate += 1;
    if (requestsForOriginalDate === 1) return Promise.resolve([initialOccupancy]);

    closedDateSignal = signal;
    return new Promise((resolve) => { resolveClosedDate = resolve; });
  });
  vi.spyOn(CapacityAPI, "closeMealSlot").mockResolvedValue({
    mealSlot: { ...slot, isActive: false, closedAt },
    cancellationCount: 2,
    emailOutcomes: [],
  });

  openCapacity();
  expect(await screen.findByText("2 booked · 6 total")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /close slot lunch/i }));
  const confirmation = within(screen.getByRole("dialog", { name: "Close meal slot?" }));
  await screen.findByText("No confirmed reservations will be cancelled.");
  fireEvent.click(confirmation.getByRole("button", { name: "Close slot" }));

  expect(await screen.findByText("Closed")).toBeTruthy();
  await waitFor(() => expect(resolveClosedDate).toBeTypeOf("function"));
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Close meal slot?" })).toBeNull();
  });

  const result = within(await screen.findByRole("dialog", { name: "Meal slot closed" }));
  fireEvent.click(result.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Meal slot closed" })).toBeNull());
  const dateInput = screen.getByLabelText("Configuration date");
  fireEvent.change(dateInput, { target: { value: nextSlot.slotDate } });
  expect(await screen.findByText("5 seats remaining")).toBeTruthy();
  expect(closedDateSignal.aborted).toBe(true);

  await act(async () => {
    resolveClosedDate([{
      ...initialOccupancy,
      totalBookedSeats: 0,
      totalRemainingSeats: 0,
    }]);
  });

  expect(dateInput.value).toBe(nextSlot.slotDate);
  expect(screen.getByText("Dinner", { selector: ".cap-slot-time small" })).toBeTruthy();
  expect(screen.getByText("5 seats remaining")).toBeTruthy();
  expect(screen.getByText("1 booked · 6 total")).toBeTruthy();
  expect(screen.queryByText("Lunch", { selector: ".cap-slot-time small" })).toBeNull();
});

it.each([
  ["Inactive", {}],
  ["Closed", { closedAt }],
])("shows a server slot as %s and keeps it read-only on a fresh page load", async (label, closure) => {
  auth.user = { role: "warden", name: "Test Warden" };
  const inactiveSlot = {
    ...slot,
    slotDate: "2099-12-17",
    isActive: false,
    ...closure,
    hasMenu: true,
    tableIds: [activeTable.id],
  };
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [inactiveSlot],
    diningTables: [activeTable],
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([]);
  const closeRequest = vi.spyOn(CapacityAPI, "closeMealSlot");
  vi.spyOn(MenuAPI, "getPreviousMealSlotMenus").mockResolvedValue([]);
  const getMenu = vi.spyOn(MenuAPI, "getMealSlotMenu").mockResolvedValue({
    menu: { content: "**Saved lunch menu**" },
  });

  await openCapacityForDate(inactiveSlot.slotDate);
  const inactive = await screen.findByText(label);
  expect(inactive.closest(".cap-slot-row-inactive")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /close slot lunch/i })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit menu" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add menu" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "View menu" }));
  const menu = within(await screen.findByRole("dialog", { name: "Menu for Lunch" }));
  expect(menu.getByText("Saved lunch menu")).toBeTruthy();
  expect(menu.queryByRole("button", { name: /^save/i })).toBeNull();
  expect(menu.queryByRole("button", { name: /^delete/i })).toBeNull();
  expect(getMenu).toHaveBeenCalledExactlyOnceWith(inactiveSlot.id);
  expect(closeRequest).not.toHaveBeenCalled();
});

it.each([true, false])(
  "loads the closure preview, including an empty result (%s)",
  async (hasConfirmed) => {
    auth.user = { role: "warden", name: "Test Warden" };
    mockCapacityRequests(Response.json({ occupancy: [] }));
    const listed = vi.mocked(CapacityAPI.getMealSlotClosurePreview)
      .mockResolvedValueOnce(closurePreview(hasConfirmed ? [{
        reference: "#12", hikerName: "Anna Rossi",
        email: "anna@example.com", phone: null, partySize: 2,
      }] : []));
    openCapacity();

    const closeName = /close slot lunch/i;
    fireEvent.click(await screen.findByRole("button", { name: closeName }));
    const dialog = within(screen.getByRole("dialog", { name: "Close meal slot?" }));

    if (hasConfirmed) {
      const link = await dialog.findByRole("link", {
        name: "View affected reservations (opens in a new tab)",
      });
      expect(link.getAttribute("href")).toBe(
        `/staff/reservations?bookingDate=${date}&slotId=${slot.id}&status=confirmed`,
      );
      expect(link.getAttribute("target")).toBe("_blank");
      expect(dialog.getByText("With an email address").nextElementSibling.textContent).toBe("1");
      expect(dialog.getByText("A cancellation email will be sent where possible to guests with an email address.")).toBeTruthy();
      expect(dialog.queryByText("View affected reservations (1)")).toBeNull();
      expect(dialog.getByText("Confirmed reservations to cancel").nextElementSibling.textContent).toBe("1");
    } else {
      expect(await dialog.findByText("No confirmed reservations will be cancelled.")).toBeTruthy();
    }

    expect(listed).toHaveBeenCalledExactlyOnceWith(slot.id, expect.any(AbortSignal));
    expect(dialog.getByRole("button", { name: "Close slot" }).disabled).toBe(false);

    fireEvent.click(dialog.getByRole("button", { name: "Keep slot open" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Close meal slot?" })).toBeNull());
    expect(screen.getByRole("button", { name: closeName })).toBeTruthy();
  },
);

it("blocks closure while the preview loads or fails and enables it after retry", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  mockCapacityRequests(Response.json({ occupancy: [] }));

  let rejectPreview;
  vi.mocked(CapacityAPI.getMealSlotClosurePreview)
    .mockReturnValueOnce(new Promise((_, reject) => { rejectPreview = reject; }))
    .mockResolvedValueOnce(closurePreview());

  openCapacity();
  fireEvent.click(await screen.findByRole("button", { name: /close slot lunch/i }));
  const dialog = within(screen.getByRole("dialog", { name: "Close meal slot?" }));

  expect(dialog.getByText("Loading affected reservations…")).toBeTruthy();
  expect(dialog.getByRole("button", { name: "Close slot" }).disabled).toBe(true);
  await act(async () => rejectPreview(new Error("Service unavailable")));
  expect(await dialog.findByText("Could not load affected reservations.")).toBeTruthy();
  expect(dialog.getByRole("button", { name: "Close slot" }).disabled).toBe(true);

  fireEvent.click(dialog.getByRole("button", { name: "Try again" }));
  expect(await dialog.findByText("No confirmed reservations will be cancelled.")).toBeTruthy();
  expect(dialog.getByRole("button", { name: "Close slot" }).disabled).toBe(false);
});

it("keeps the affected reservations link available when no guests have an email address", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  mockCapacityRequests(Response.json({ occupancy: [] }));
  vi.mocked(CapacityAPI.getMealSlotClosurePreview).mockResolvedValueOnce(closurePreview([
    { reference: "#12", hikerName: "Anna Rossi", email: null, phone: null, partySize: 2 },
  ]));

  openCapacity();
  fireEvent.click(await screen.findByRole("button", { name: /close slot lunch/i }));
  const dialog = within(screen.getByRole("dialog", { name: "Close meal slot?" }));

  expect((await dialog.findByText("Without an email address")).nextElementSibling.textContent).toBe("1");
  expect(dialog.getByRole("link", {
    name: "View affected reservations (opens in a new tab)",
  }).getAttribute("href")).toBe(
    `/staff/reservations?bookingDate=${date}&slotId=${slot.id}&status=confirmed`,
  );
});

it("ignores a preview failure after the closure dialog has been dismissed", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  mockCapacityRequests(Response.json({ occupancy: [] }));

  let rejectPreview;
  const listReservations = vi.mocked(CapacityAPI.getMealSlotClosurePreview)
    .mockReturnValueOnce(new Promise((_, reject) => { rejectPreview = reject; }))
    .mockResolvedValueOnce(closurePreview());
  const closeRequest = vi.spyOn(CapacityAPI, "closeMealSlot");

  openCapacity();
  const closeName = /close slot lunch/i;
  fireEvent.click(await screen.findByRole("button", { name: closeName }));

  const dialogName = "Close meal slot?";
  const dialog = within(screen.getByRole("dialog", { name: dialogName }));
  expect(dialog.getByText("Loading affected reservations…")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Keep slot open" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: dialogName })).toBeNull();
  });

  fireEvent.click(screen.getByRole("button", { name: closeName }));
  const reopened = within(await screen.findByRole("dialog", { name: dialogName }));
  expect(await reopened.findByText("No confirmed reservations will be cancelled.")).toBeTruthy();

  await act(async () => {
    rejectPreview(new Error("Late preview failure"));
  });

  expect(reopened.getByText("No confirmed reservations will be cancelled.")).toBeTruthy();
  expect(reopened.queryByText(/Could not load affected reservations/)).toBeNull();
  expect(listReservations).toHaveBeenCalledTimes(2);
  expect(listReservations.mock.calls[0][1].aborted).toBe(true);
  expect(listReservations.mock.calls[1][1].aborted).toBe(false);
  expect(closeRequest).not.toHaveBeenCalled();
});

it.each([401, 403])("asks the warden to sign in again when closing returns %s", async (status) => {
  auth.user = { role: "warden", name: "Test Warden" };
  mockCapacityRequests(Response.json({ occupancy: [] }));
  const close = vi.spyOn(CapacityAPI, "closeMealSlot")
    .mockRejectedValue(new CapacityApiError("Authentication required.", status));

  openCapacity();
  fireEvent.click(await screen.findByRole("button", { name: /close slot lunch/i }));
  const modal = within(screen.getByRole("dialog", { name: "Close meal slot?" }));
  await modal.findByText("No confirmed reservations will be cancelled.");
  fireEvent.click(modal.getByRole("button", { name: "Close slot" }));

  await waitFor(() => expect(auth.handleSessionExpired).toHaveBeenCalledOnce());
  expect(close).toHaveBeenCalledExactlyOnceWith(slot.id);
  expect(modal.queryByText("Authentication required.")).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Meal slot closed" })).toBeNull();
});

it("asks the warden to sign in again instead of retrying a refused closure preview", async () => {
  auth.user = { role: "warden", name: "Test Warden" };
  mockCapacityRequests(Response.json({ occupancy: [] }));
  vi.mocked(CapacityAPI.getMealSlotClosurePreview).mockRejectedValueOnce(
    new CapacityApiError("Authentication required.", 401),
  );
  const close = vi.spyOn(CapacityAPI, "closeMealSlot");

  openCapacity();
  fireEvent.click(await screen.findByRole("button", { name: /close slot lunch/i }));
  const modal = within(screen.getByRole("dialog", { name: "Close meal slot?" }));

  await waitFor(() => expect(auth.handleSessionExpired).toHaveBeenCalledOnce());
  expect(modal.queryByText("Could not load affected reservations.")).toBeNull();
  expect(modal.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(modal.getByRole("button", { name: "Close slot" }).disabled).toBe(true);
  expect(close).not.toHaveBeenCalled();
});
