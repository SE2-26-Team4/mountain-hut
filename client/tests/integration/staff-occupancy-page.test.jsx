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
import { afterEach, expect, it, vi } from "vitest";

import StaffCapacityPage from "../../src/pages/StaffCapacityPage.jsx";
import CapacityAPI from "../../src/API/capacity-api.js";
import BookingAPI from "../../src/API/booking-api.js";

const auth = vi.hoisted(() => ({
  user: { role: "employee", name: "Test Employee" },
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  auth.user = { role: "employee", name: "Test Employee" };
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
  expect(within(modal).getByText("Lunch")).toBeTruthy();
  fireEvent.click(within(modal).getByRole("button", { name: "Keep slot open" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Close meal slot?" })).toBeNull();
  });
  expect(screen.getByRole("button", { name: closeName })).toBeTruthy();
  expect(request.mock.calls.some(([, options]) =>
    options?.method && options.method !== "GET",
  )).toBe(false);
});

it.each([true, false])(
  "loads the closure preview, including an empty result (%s)",
  async (hasConfirmed) => {
    auth.user = { role: "warden", name: "Test Warden" };
    mockCapacityRequests(Response.json({ occupancy: [] }));
    const listed = vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([
      { id: 11, status: "cancelled", hikerName: "Already Cancelled" },
      ...(hasConfirmed ? [{
        id: 12, status: "confirmed", hikerName: "Anna Rossi",
        hikerEmail: "anna@example.com", partySize: 2,
      }] : []),
    ]);
    openCapacity();

    const closeName = /close slot lunch/i;
    fireEvent.click(await screen.findByRole("button", { name: closeName }));
    const dialog = within(screen.getByRole("dialog", { name: "Close meal slot?" }));

    if (hasConfirmed) {
      const link = await dialog.findByRole("link", {
        name: "Click here to open all confirmed reservations for this meal slot in a new tab",
      });
      expect(link.textContent.trim()).toBe("Click here");
      expect(link.getAttribute("href")).toBe(
        `/staff/reservations?bookingDate=${date}&slotId=${slot.id}&status=confirmed`,
      );
      expect(link.getAttribute("target")).toBe("_blank");
      expect(dialog.getByText("1 reservation with an email address can be notified.")).toBeTruthy();
      expect(dialog.queryByText("View affected reservations (1)")).toBeNull();
      expect(dialog.getByText("1 confirmed reservation will be cancelled.")).toBeTruthy();
    } else {
      expect(await dialog.findByText("No confirmed reservations will be cancelled.")).toBeTruthy();
    }

    expect(dialog.queryByText("Already Cancelled")).toBeNull();
    expect(listed).toHaveBeenCalledExactlyOnceWith({ bookingDate: date, slotId: slot.id });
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
  vi.spyOn(BookingAPI, "listStaffReservations")
    .mockReturnValueOnce(new Promise((_, reject) => { rejectPreview = reject; }))
    .mockResolvedValueOnce([]);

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
