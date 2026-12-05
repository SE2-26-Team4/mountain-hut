import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { isAccessDenied } from "../../src/API/api-request.js";
import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import CapacityAPI, { CapacityApiError } from "../../src/API/capacity-api.js";
import ReservationDetailsModal from "../../src/components/staff-reservations/ReservationDetailsModal.jsx";
import ReservationEditDialog from "../../src/components/staff-reservations/ReservationEditDialog.jsx";
import StaffReservations from "../../src/components/staff-reservations/StaffReservations.jsx";
import useStaffReservations from "../../src/hooks/useStaffReservations.js";

// These tests only need the form's save action.
vi.mock("../../src/components/staff-booking/StaffEditBookingModal.jsx", () => ({
  default: ({ booking, onSubmit, saveError }) => (
    <section>
      <h2>Editing reservation {booking.id}</h2>
      {saveError && <p role="alert">{saveError}</p>}
      <button
        type="button"
        onClick={() => onSubmit({ partySize: 3, dietaryRequirements: "" })}
      >
        Save
      </button>
    </section>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Responses of the staff routes for a signed-out or non-staff session.
const refused = {
  401: () => new BookingApiError("Login is required.", 401, "UNAUTHENTICATED"),
  403: () =>
    new BookingApiError(
      "You do not have permission to access this resource.",
      403,
      "FORBIDDEN",
    ),
};

const upcoming = {
  id: 31,
  hikerId: 5,
  hikerName: "Anna Rossi",
  hikerEmail: "anna.rossi@example.com",
  bookingDate: "2092-12-02",
  slotId: 7,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  status: "confirmed",
};

const cancelled = {
  ...upcoming,
  id: 32,
  hikerName: "Marco Neri",
  status: "cancelled",
};

const details = {
  ...upcoming,
  dietaryRequirements: "",
  specialRequests: "",
  allocations: [],
};

/* ACCESS ERRORS */

it.each([
  ["a signed-out session", new BookingApiError("Login is required.", 401), true],
  ["a non-staff session", new CapacityApiError("Forbidden", 403), true],
  ["a rejected change", new BookingApiError("Too late", 409), false],
  ["a network failure", new TypeError("Failed to fetch"), false],
  [
    "an error that is not from the API",
    Object.assign(new Error("Login is required."), { status: 401 }),
    false,
  ],
])("tells whether access was denied for %s", (_label, error, expected) => {
  expect(isAccessDenied(error)).toBe(expected);
});

/* RESERVATION LIST */

it.each(["401", "403"])(
  "asks staff to sign in again when the list returns %s",
  async (status) => {
    vi.spyOn(BookingAPI, "listStaffReservations").mockRejectedValue(
      refused[status](),
    );
    const onSessionExpired = vi.fn();

    const { result } = renderHook(() =>
      useStaffReservations({ onSessionExpired }),
    );

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
    expect(result.current.results.error).toBe("");
    expect(result.current.results.isLoading).toBe(false);
  },
);

it("asks staff to sign in again when the hiker search is refused", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([]);
  vi.spyOn(BookingAPI, "searchHikers").mockRejectedValue(refused[401]());
  const onSessionExpired = vi.fn();

  const { result } = renderHook(() =>
    useStaffReservations({ onSessionExpired }),
  );
  await waitFor(() => expect(result.current.results.isLoading).toBe(false));

  act(() => result.current.filters.hikerPicker.onQueryChange("Anna"));
  await act(async () => result.current.filters.hikerPicker.onSearch());

  expect(onSessionExpired).toHaveBeenCalledTimes(1);
  expect(result.current.filters.hikerPicker.searchMessage).toBe("");
  expect(result.current.filters.hikerPicker.isSearching).toBe(false);
});

it("still reports other list and search failures", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockRejectedValue(
    new BookingApiError("Busy", 503),
  );
  vi.spyOn(BookingAPI, "searchHikers").mockRejectedValue(
    new BookingApiError("Busy", 503),
  );
  const onSessionExpired = vi.fn();

  const { result } = renderHook(() =>
    useStaffReservations({ onSessionExpired }),
  );
  await waitFor(() =>
    expect(result.current.results.error).toBe(
      "Could not load reservations for this date.",
    ),
  );

  act(() => result.current.filters.hikerPicker.onQueryChange("Anna"));
  await act(async () => result.current.filters.hikerPicker.onSearch());

  expect(result.current.filters.hikerPicker.searchMessage).toBe(
    "Could not search hikers. Please try again.",
  );
  expect(onSessionExpired).not.toHaveBeenCalled();
});

it("leaves refused requests to the page when no session handler is given", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockRejectedValue(
    refused[403](),
  );
  vi.spyOn(BookingAPI, "searchHikers").mockRejectedValue(refused[403]());

  const { result } = renderHook(() => useStaffReservations());
  await waitFor(() => expect(result.current.results.isLoading).toBe(false));

  act(() => result.current.filters.hikerPicker.onQueryChange("Anna"));
  await act(async () => result.current.filters.hikerPicker.onSearch());

  expect(result.current.results.error).toBe("");
  expect(result.current.filters.hikerPicker.searchMessage).toBe("");
});

/* SELECTION */

it("asks staff to sign in again when a selected reservation cannot be read", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([
    upcoming,
    cancelled,
  ]);
  const read = vi
    .spyOn(BookingAPI, "getStaffReservation")
    .mockRejectedValue(refused[401]());
  const onSessionExpired = vi.fn();

  render(<StaffReservations onSessionExpired={onSessionExpired} />);

  fireEvent.click(
    await screen.findByRole("button", {
      name: "View details for Marco Neri, reservation 32",
    }),
  );

  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  expect(read).toHaveBeenCalledWith(32);
  expect(screen.queryByText("Could not load reservation details.")).toBeNull();
});

it("asks staff to sign in again when the editor cannot load", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([upcoming]);
  vi.spyOn(BookingAPI, "getStaffReservation").mockRejectedValue(
    refused[403](),
  );
  const onSessionExpired = vi.fn();

  render(<StaffReservations onSessionExpired={onSessionExpired} />);

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Edit reservation for Anna Rossi, reservation 31",
    }),
  );

  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Could not load the reservation.")).toBeNull();
});

/* DETAILS */

it("still reports other details failures", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockRejectedValue(
    new BookingApiError("Not found", 404),
  );
  const onSessionExpired = vi.fn();

  render(
    <ReservationDetailsModal
      bookingId={32}
      onClose={vi.fn()}
      onSessionExpired={onSessionExpired}
    />,
  );

  expect(
    await screen.findByText("Could not load reservation details."),
  ).toBeTruthy();
  expect(onSessionExpired).not.toHaveBeenCalled();
});

it("ignores a refused details request after the modal closes", async () => {
  let reject;
  vi.spyOn(BookingAPI, "getStaffReservation").mockReturnValue(
    new Promise((_, rejectRequest) => {
      reject = rejectRequest;
    }),
  );
  const onSessionExpired = vi.fn();

  const { unmount } = render(
    <ReservationDetailsModal
      bookingId={32}
      onClose={vi.fn()}
      onSessionExpired={onSessionExpired}
    />,
  );
  unmount();
  await act(async () => reject(refused[401]()));

  expect(onSessionExpired).not.toHaveBeenCalled();
});

it("keeps waiting when details are refused without a session handler", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockRejectedValue(
    refused[401](),
  );

  render(<ReservationDetailsModal bookingId={32} onClose={vi.fn()} />);
  await act(async () => {});

  expect(screen.getByText("Loading reservation details…")).toBeTruthy();
  expect(screen.queryByText("Could not load reservation details.")).toBeNull();
});

/* EDITOR */

function openEditor(onSessionExpired, onSaved = vi.fn()) {
  render(
    <ReservationEditDialog
      bookingId={31}
      onClose={vi.fn()}
      onSaved={onSaved}
      onSessionExpired={onSessionExpired}
    />,
  );

  return onSaved;
}

it("asks staff to sign in again when the editor's tables are refused", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue(details);
  vi.spyOn(CapacityAPI, "getOccupancy").mockRejectedValue(
    new CapacityApiError("Forbidden", 403, "FORBIDDEN"),
  );
  const onSessionExpired = vi.fn();

  openEditor(onSessionExpired);

  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Could not load the reservation.")).toBeNull();
});

it("ignores a refused editor request after the dialog closes", async () => {
  let reject;
  vi.spyOn(BookingAPI, "getStaffReservation").mockReturnValue(
    new Promise((_, rejectRequest) => {
      reject = rejectRequest;
    }),
  );
  const onSessionExpired = vi.fn();

  const { unmount } = render(
    <ReservationEditDialog
      bookingId={31}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      onSessionExpired={onSessionExpired}
    />,
  );
  unmount();
  await act(async () => reject(refused[401]()));

  expect(onSessionExpired).not.toHaveBeenCalled();
});

it.each(["401", "403"])(
  "asks staff to sign in again when saving returns %s",
  async (status) => {
    vi.spyOn(BookingAPI, "getStaffReservation").mockResolvedValue(details);
    vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([
      { slotId: 7, tables: [] },
    ]);
    const save = vi
      .spyOn(BookingAPI, "updateStaffBooking")
      .mockRejectedValue(refused[status]());
    const onSessionExpired = vi.fn();

    const onSaved = openEditor(onSessionExpired);
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(31, {
      partySize: 3,
      dietaryRequirements: "",
    });
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

it("keeps the editor open when access is refused without a session handler", async () => {
  vi.spyOn(BookingAPI, "getStaffReservation")
    .mockRejectedValueOnce(refused[401]())
    .mockResolvedValueOnce(details);
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([
    { slotId: 7, tables: [] },
  ]);
  vi.spyOn(BookingAPI, "updateStaffBooking").mockRejectedValue(refused[401]());

  openEditor(undefined);
  await act(async () => {});
  expect(screen.getByText("Loading reservation…")).toBeTruthy();
  cleanup();

  openEditor(undefined);
  fireEvent.click(await screen.findByRole("button", { name: "Save" }));
  await act(async () => {});

  expect(
    screen.getByRole("heading", { name: "Editing reservation 31" }),
  ).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
