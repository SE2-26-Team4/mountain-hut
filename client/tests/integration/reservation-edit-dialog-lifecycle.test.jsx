import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import CapacityAPI from "../../src/API/capacity-api.js";
import ReservationEditDialog from "../../src/components/staff-reservations/ReservationEditDialog.jsx";

vi.mock("../../src/components/staff-booking/StaffEditBookingModal.jsx", () => ({
  default: ({ booking, tables, onSubmit, saving, saveError }) => (
    <section>
      <h2>Editing reservation {booking.id}</h2>
      {saveError && <p role="alert">{saveError}</p>}
      <ul aria-label="Tables">
        {tables.map((table) => (
          <li key={table.id}>
            {table.name}: {table.availableSeats}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          const details = { partySize: 2, dietaryRequirements: "" };
          void onSubmit(details);
          void onSubmit(details);
        }}
      >
        {saving ? "Saving…" : "Submit twice"}
      </button>
    </section>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const future = {
  slotId: 7,
  allocations: [],
  status: "confirmed",
  bookingDate: "2092-12-02",
  slotStartTime: "12:00",
};

beforeEach(() => {
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([
    { slotId: 7, tables: [] },
  ]);
});

it.each([
  [
    { ...future, status: "cancelled" },
    "This reservation can no longer be edited.",
  ],
  [
    { ...future, bookingDate: "2000-01-01" },
    "Staff changes close when the meal service starts.",
  ],
])(
  "rejects opening an ineligible reservation (%j)",
  async (booking, message) => {
    vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue(booking);
    const onClose = vi.fn();

    render(
      <ReservationEditDialog
        bookingId={42}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading reservation…");
    expect(await screen.findByText(message)).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: /Editing reservation/ }),
    ).toBeNull();

    const closeButtons = screen.getAllByRole("button", { name: "Close" });
    fireEvent.click(closeButtons.at(-1));

    expect(onClose).toHaveBeenCalledTimes(1);
  },
);

it("reports when the reservation cannot be loaded", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockRejectedValueOnce(
    new Error("Offline"),
  );

  render(
    <ReservationEditDialog
      bookingId={42}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );

  expect(
    await screen.findByText("Could not load the reservation."),
  ).toBeTruthy();
  expect(screen.queryByText("Loading reservation…")).toBeNull();
});

it.each(["resolve", "reject"])(
  "ignores the first load if it finishes after switching reservations (%s)",
  async (finish) => {
    let finishFirst;
    const fetch = vi
      .spyOn(BookingAPI, "getStaffReservation")
      .mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finishFirst =
              finish === "resolve"
                ? () => resolve({ ...future, id: 41 })
                : () => reject(new Error("Offline"));
          }),
      )
      .mockResolvedValueOnce({ ...future, id: 42 });
    const onClose = vi.fn();
    const onSaved = vi.fn();

    const { rerender } = render(
      <ReservationEditDialog
        bookingId={41}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );
    rerender(
      <ReservationEditDialog
        bookingId={42}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "Editing reservation 42" }),
    ).toBeTruthy();

    await act(async () => finishFirst());

    expect(
      screen.getByRole("heading", { name: "Editing reservation 42" }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fetch).toHaveBeenNthCalledWith(1, 41);
    expect(fetch).toHaveBeenNthCalledWith(2, 42);
  },
);

it("ignores stale table occupancy when switching reservations", async () => {
  let resolveFirstOccupancy;
  vi.spyOn(BookingAPI, "getStaffReservation")
    .mockResolvedValueOnce({ ...future, id: 41 })
    .mockResolvedValueOnce({ ...future, id: 42 });
  vi.spyOn(CapacityAPI, "getOccupancy")
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstOccupancy = resolve;
        }),
    )
    .mockResolvedValueOnce([{ slotId: 7, tables: [] }]);

  const onClose = vi.fn();
  const onSaved = vi.fn();
  const { rerender } = render(
    <ReservationEditDialog
      bookingId={41}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  await waitFor(() => {
    expect(CapacityAPI.getOccupancy).toHaveBeenCalledTimes(1);
  });
  rerender(
    <ReservationEditDialog
      bookingId={42}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );

  expect(
    await screen.findByRole("heading", { name: "Editing reservation 42" }),
  ).toBeTruthy();

  await act(async () => resolveFirstOccupancy([{ slotId: 7, tables: [] }]));

  expect(
    screen.getByRole("heading", { name: "Editing reservation 42" }),
  ).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("reports when occupancy has no matching meal slot", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue({
    ...future,
    id: 42,
    slotId: 8,
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([
    { slotId: 7, tables: [] },
  ]);

  render(
    <ReservationEditDialog
      bookingId={42}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );

  expect(
    await screen.findByText("Could not load tables for this meal service."),
  ).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: /Editing reservation/ }),
  ).toBeNull();
});

it("prevents duplicate saves and permits a retry after a network failure", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue({
    ...future,
    id: 42,
  });
  const updated = { id: 42, partySize: 2 };
  const save = vi
    .spyOn(BookingAPI, "updateStaffBooking")
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({
      booking: updated,
      emailSent: true,
      emailRecipient: "anna@example.com",
    });
  const onSaved = vi.fn();

  render(
    <ReservationEditDialog
      bookingId={42}
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  );

  fireEvent.click(await screen.findByRole("button", { name: "Submit twice" }));

  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Could not save the reservation. Please try again.",
  );
  expect(save).toHaveBeenCalledExactlyOnceWith(42, {
    partySize: 2,
    dietaryRequirements: "",
  });
  expect(onSaved).not.toHaveBeenCalled();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Submit twice" }));
  });

  expect(save).toHaveBeenCalledTimes(2);
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(updated, {
    emailSent: true,
    emailRecipient: "anna@example.com",
  });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows the capacity error returned by the staff booking API", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue({
    ...future,
    id: 42,
  });
  vi.spyOn(BookingAPI, "updateStaffBooking").mockRejectedValueOnce(
    new BookingApiError(
      "The selected tables do not have enough seats.",
      409,
      "NO_AVAILABILITY",
    ),
  );
  const onSaved = vi.fn();

  render(
    <ReservationEditDialog
      bookingId={42}
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  );

  fireEvent.click(await screen.findByRole("button", { name: "Submit twice" }));

  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "The selected tables do not have enough seats.",
  );
  expect(onSaved).not.toHaveBeenCalled();
});

describe("table availability after a rejected allocation", () => {
  const table = { isActive: true, isAssigned: true };
  const tableA = { ...table, id: 1, name: "Table A", configuredSeats: 4 };
  const tableB = { ...table, id: 2, name: "Table B", configuredSeats: 6 };
  const seatedAtTableA = {
    ...future,
    id: 42,
    allocations: [{ tableId: 1, tableName: "Table A", seatsReserved: 2 }],
  };
  const openingOccupancy = [
    {
      slotId: 7,
      tables: [
        { ...tableA, bookedSeats: 2 },
        { ...tableB, bookedSeats: 0 },
      ],
    },
  ];

  function listedTables() {
    return screen
      .getAllByRole("listitem")
      .map((item) => item.textContent);
  }

  async function submitRejected(error, reloadOccupancy) {
    vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue(
      seatedAtTableA,
    );
    vi.spyOn(CapacityAPI, "getOccupancy")
      .mockResolvedValueOnce(openingOccupancy)
      .mockImplementationOnce(reloadOccupancy);
    vi.spyOn(BookingAPI, "updateStaffBooking").mockRejectedValueOnce(error);
    const onSaved = vi.fn();

    render(
      <ReservationEditDialog
        bookingId={42}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Submit twice" }),
    );
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      error.message,
    );

    return onSaved;
  }

  it("reloads the free seats after a capacity conflict and keeps the draft open", async () => {
    let reload;
    const onSaved = await submitRejected(
      new BookingApiError(
        "Table B has only 1 available seat.",
        409,
        "NO_AVAILABILITY",
      ),
      () =>
        new Promise((resolve) => {
          reload = resolve;
        }),
    );

    // Staff cannot save again with the outdated seat counts.
    expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy();
    expect(listedTables()).toEqual(["Table A: 4", "Table B: 6"]);

    await act(async () =>
      reload([
        {
          slotId: 7,
          tables: [
            { ...tableA, bookedSeats: 2 },
            { ...tableB, bookedSeats: 5 },
          ],
        },
      ]),
    );

    expect(listedTables()).toEqual(["Table A: 4", "Table B: 1"]);
    expect(screen.getByRole("button", { name: "Submit twice" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Editing reservation 42" }),
    ).toBeTruthy();
    expect(CapacityAPI.getOccupancy).toHaveBeenNthCalledWith(2, "2092-12-02");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("keeps a table that is no longer eligible listed without free seats", async () => {
    await submitRejected(
      new BookingApiError(
        "Table 2 is not active or not assigned to this meal slot.",
        400,
        "INVALID_TABLE_ASSIGNMENT",
      ),
      async () => [
        {
          slotId: 7,
          tables: [
            { ...tableA, bookedSeats: 2 },
            { ...tableB, isActive: false, configuredSeats: 0, bookedSeats: 0 },
          ],
        },
      ],
    );

    await waitFor(() => {
      expect(listedTables()).toEqual(["Table A: 4", "Table B: 0"]);
    });
  });

  it.each([
    ["the reload fails", async () => Promise.reject(new Error("Offline"))],
    ["the meal service is missing", async () => []],
  ])("keeps the loaded tables when %s", async (_case, reloadOccupancy) => {
    await submitRejected(
      new BookingApiError(
        "Table B has only 1 available seat.",
        409,
        "NO_AVAILABILITY",
      ),
      reloadOccupancy,
    );

    expect(
      await screen.findByRole("button", { name: "Submit twice" }),
    ).toBeTruthy();
    expect(CapacityAPI.getOccupancy).toHaveBeenCalledTimes(2);
    expect(listedTables()).toEqual(["Table A: 4", "Table B: 6"]);
  });

  it("does not reload tables after an error unrelated to them", async () => {
    await submitRejected(
      new BookingApiError(
        "Staff changes close when the meal service starts.",
        409,
        "BOOKING_EDIT_TOO_LATE",
      ),
      async () => openingOccupancy,
    );

    expect(
      await screen.findByRole("button", { name: "Submit twice" }),
    ).toBeTruthy();
    expect(CapacityAPI.getOccupancy).toHaveBeenCalledTimes(1);
  });
});
