import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import StaffCapacityPage from "../../src/pages/StaffCapacityPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({
  useAuth: () => ({ user: { role: "employee", name: "Test Employee" } }),
}));

vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: () => null,
}));
vi.mock("../../src/components/capacity/AssignTablesModal.jsx", () => ({
  default: () => null,
}));
vi.mock("../../src/components/capacity/CapacityFormModal.jsx", () => ({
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
                configuredSeats: 6,
                bookedSeats: 2,
                remainingSeats: 4,
              },
              {
                ...inactiveTable,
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

it("shows a clear request error and keeps the configured slot visible", async () => {
  mockCapacityRequests(
    Response.json(
      { error: { message: "Occupancy temporarily unavailable." } },
      { status: 503 },
    ),
  );

  openCapacity();

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(
    "Could not load occupancy. Occupancy temporarily unavailable.",
  );
  expect(screen.getByText("Lunch", { selector: "small" })).toBeTruthy();
  expect(screen.getByText("Occupancy unavailable")).toBeTruthy();
  expect(screen.queryByText("0 seats remaining")).toBeNull();
});
