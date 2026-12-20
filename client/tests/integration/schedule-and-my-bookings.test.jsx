import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import CapacityAPI from "../../src/API/capacity-api.js";
import {
  cancelMyBooking,
  acceptWaitingListOffer,
  getWaitingListRequests,
  WaitingListApiError,
  withdrawWaitingListRequest,
  getMyBookings,
  MyBookingsApiError,
} from "../../src/API/my-bookings-api.js";
import MyBookingsList from "../../src/components/booking/MyBookingsList.jsx";
import CopyWeekModal from "../../src/components/capacity/CopyWeekModal.jsx";
import ScheduleCopyHistoryModal from "../../src/components/capacity/ScheduleCopyHistoryModal.jsx";
import BookingAPI from "../../src/API/booking-api.js";
import useMyBookings from "../../src/hooks/useMyBookings.js";

vi.mock("../../src/API/my-bookings-api.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getMyBookings: vi.fn(),
  cancelMyBooking: vi.fn(),
  acceptWaitingListOffer: vi.fn(),
  getWaitingListRequests: vi.fn(),
  withdrawWaitingListRequest: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function change(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function renderCopy() {
  const onCopy = vi.fn().mockResolvedValue(undefined);
  const onCopyWeeks = vi.fn().mockResolvedValue(undefined);

  render(
    <CopyWeekModal
      date="2092-12-01"
      hasSlotsInWeek={() => true}
      saving={false}
      error=""
      onClearError={vi.fn()}
      onHide={vi.fn()}
      onCopy={onCopy}
      onCopyWeeks={onCopyWeeks}
    />,
  );
  change("Source week starts", "2092-12-01");
  change("First destination week", "2092-12-08");

  return { onCopy, onCopyWeeks };
}

const bookedSlot = {
  bookingId: 30,
  bookingDate: "2092-12-15",
  slotDate: "2092-12-15",
  slotName: "Lunch",
  startTime: "12:00",
  partySize: 2,
};

describe("copy weekly schedule", () => {
  it("retries a failed preview and copies a week after showing the replacement warning", async () => {
    const preview = vi
      .spyOn(CapacityAPI, "getScheduleCopyPreview")
      .mockRejectedValueOnce(new Error("Schedule preview unavailable."))
      .mockResolvedValueOnce({
        bookings: [],
        scheduledDates: ["2092-12-08"],
      });

    const { onCopy } = renderCopy();
    expect(
      await screen.findByText("Schedule preview unavailable."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy week" }).disabled).toBe(
      true,
    );

    click("Try again");
    expect(
      await screen.findByText("Existing slots will be replaced on 1 date"),
    ).toBeTruthy();

    click("Copy week");
    expect(onCopy).toHaveBeenCalledExactlyOnceWith("2092-12-01", "2092-12-08");
    expect(preview).toHaveBeenCalledTimes(2);
  });

  it("submits a repeat schedule with separately booked and excluded weeks", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [bookedSlot],
      scheduledDates: [],
    });

    const { onCopyWeeks } = renderCopy();
    fireEvent.click(screen.getByLabelText("Repeat every week"));
    fireEvent.click(screen.getByLabelText("After a number of copies"));
    change("Number of copies", "3");

    expect(
      await screen.findByText(/2 weeks selected.*1 blocked by bookings/),
    ).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /, included$/ })[0]);
    expect(
      screen.getByText(
        /1 week selected.*1 excluded by staff.*1 blocked by bookings/,
      ),
    ).toBeTruthy();

    click("Copy 1 week");
    expect(onCopyWeeks).toHaveBeenCalledExactlyOnceWith(
      "2092-12-01",
      ["2092-12-08", "2092-12-15", "2092-12-22"],
      ["2092-12-08"],
      ["2092-12-15"],
    );
  });
});

describe("schedule copy history", () => {
  it("retries a rejected request and offers to add a schedule when history is empty", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyHistory")
      .mockRejectedValueOnce(new Error("History unavailable."))
      .mockResolvedValueOnce([]);

    const onAddSchedule = vi.fn();
    const onHide = vi.fn();
    render(
      <ScheduleCopyHistoryModal
        onHide={onHide}
        onAddSchedule={onAddSchedule}
      />,
    );

    expect(await screen.findByText("History unavailable.")).toBeTruthy();
    click("Try again");
    expect(
      await screen.findByText("No schedule copies have been saved yet."),
    ).toBeTruthy();

    click("Add schedule");
    expect(onAddSchedule).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it("marks replaced dates, displays booking conflicts, and switches calendar views", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyHistory").mockResolvedValue([
      {
        id: 2,
        sourceWeekStart: "2092-12-01",
        createdAt: "2092-12-02T10:00:00Z",
        weeks: [{ start: "2092-12-10", status: "copied" }],
      },
      {
        id: 1,
        sourceWeekStart: "2092-12-01",
        createdAt: "2092-12-01T10:00:00Z",
        weeks: [
          { start: "2092-12-08", status: "copied" },
          { start: "2092-12-15", status: "booked", bookings: [bookedSlot] },
          { start: "2092-12-22", status: "excluded" },
        ],
      },
    ]);
    render(
      <ScheduleCopyHistoryModal onHide={vi.fn()} onAddSchedule={vi.fn()} />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /copy #1/i }));
    expect(
      screen.getByLabelText("2092-12-10 Replaced by copy #2"),
    ).toBeTruthy();
    expect(screen.getByLabelText("2092-12-22 Excluded by staff")).toBeTruthy();

    fireEvent.click(screen.getByText("Week details (3)"));
    expect(screen.getByText(/partially replaced/i)).toBeTruthy();
    expect(screen.getByText(/Booking #30/)).toBeTruthy();

    click("Year");
    click("Next 12 months");
    click("Previous 12 months");
    click("Month");
    expect(
      screen
        .getByRole("button", { name: "Month" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    click("Year");
    click("Open January 2093");
    expect(
      screen
        .getByRole("button", { name: "Month" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    click("Previous month");
    expect(
      screen.getByLabelText("2092-12-10 Replaced by copy #2"),
    ).toBeTruthy();
  });
});

const booking = {
  id: 21,
  status: "confirmed",
  bookingDate: "2092-12-08",
  slotId: 42,
  slotName: "Lunch",
  slotStartTime: "12:00",
  slotEndTime: "13:00",
  partySize: 2,
  dietaryRequirements: "",
  specialRequests: "",
  editClosesAt: "2092-12-06T11:00:00Z",
};

function renderBookings(showWaitingList = false) {
  render(
    <MemoryRouter>
      <MyBookingsList hikerId={11} showWaitingList={showWaitingList} />
    </MemoryRouter>,
  );
}

async function openCancellation() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Cancel booking #21" }),
  );
  return within(screen.getByRole("dialog", { name: "Cancel booking #21?" }));
}

describe("my bookings", () => {
  it("retries loading and displays the empty state", async () => {
    getMyBookings
      .mockRejectedValueOnce(new Error("Bookings unavailable."))
      .mockResolvedValueOnce([]);

    renderBookings();

    expect(await screen.findByText("Bookings unavailable.")).toBeTruthy();
    click("Try again");
    expect(await screen.findByText("You have no bookings yet.")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Reserve a table" })
        .getAttribute("href"),
    ).toBe("/#reserve");
  });

  it("sorts and paginates upcoming bookings and resets pagination on filtering", async () => {
    getMyBookings.mockResolvedValue(
      Array.from({ length: 7 }, (_, index) => ({
        ...booking,
        id: index + 21,
        bookingDate: `2092-12-${String(8 + index).padStart(2, "0")}`,
      })),
    );
    renderBookings();

    expect(await screen.findByText("Showing 6 of 7 bookings")).toBeTruthy();
    click("Show more bookings");
    expect(screen.getByText("Showing 7 of 7 bookings")).toBeTruthy();

    change("Sort by", "newest");
    const upcoming = within(
      screen.getByRole("region", { name: "Upcoming bookings" }),
    );
    expect(upcoming.getAllByRole("heading", { level: 3 })[0].textContent).toBe(
      "Booking #27",
    );
    expect(screen.getByText("Showing 6 of 7 bookings")).toBeTruthy();

    change("Status", "Cancelled");
    expect(screen.getByText("No bookings match these filters.")).toBeTruthy();

    change("Status", "All");
    change("Date", booking.bookingDate);
    expect(screen.getByRole("heading", { name: "Booking #21" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Booking #27" })).toBeNull();
  });

  it("keeps the cancellation dialog open on a network error and succeeds on retry", async () => {
    const cancelled = { ...booking, status: "cancelled" };
    getMyBookings
      .mockResolvedValueOnce([booking])
      .mockResolvedValueOnce([cancelled]);
    cancelMyBooking
      .mockRejectedValueOnce(new Error("Network unavailable."))
      .mockResolvedValueOnce({ booking: cancelled, emailSent: false });

    renderBookings();
    const dialog = await openCancellation();

    fireEvent.click(dialog.getByRole("button", { name: "Cancel booking" }));
    expect(await dialog.findByText("Network unavailable.")).toBeTruthy();

    fireEvent.click(dialog.getByRole("button", { name: "Cancel booking" }));
    expect(
      await screen.findByText(/the cancellation email could not be sent/i),
    ).toBeTruthy();
    await waitFor(() => expect(getMyBookings).toHaveBeenCalledTimes(2));
    expect(cancelMyBooking).toHaveBeenCalledWith(21);
  });

  it("reloads the list when another request already cancelled the booking", async () => {
    getMyBookings
      .mockResolvedValueOnce([booking])
      .mockResolvedValueOnce([{ ...booking, status: "cancelled" }]);
    cancelMyBooking.mockRejectedValueOnce(
      new MyBookingsApiError("Already cancelled.", 409),
    );

    renderBookings();
    const dialog = await openCancellation();

    fireEvent.click(dialog.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByText("Already cancelled.")).toBeTruthy();
    expect(
      await screen.findByRole("region", {
        name: "Past and cancelled bookings",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Cancel booking #21" }),
    ).toBeNull();
  });
});

describe("copy week selection boundaries", () => {
  it("blocks copying when all destination weeks are booked", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [
        {
          ...bookedSlot,
          slotDate: "2092-12-08",
          bookingDate: "2092-12-08",
        },
      ],
      scheduledDates: ["2092-12-08"],
    });
    const { onCopy } = renderCopy();

    expect(
      await screen.findByText(/0 weeks selected.*1 blocked by bookings/),
    ).toBeTruthy();
    expect(
      screen.getByText("Select at least one destination week."),
    ).toBeTruthy();

    const copy = screen.getByRole("button", { name: "Copy week" });
    expect(copy.disabled).toBe(true);
    fireEvent.submit(copy.closest("form"));
    expect(onCopy).not.toHaveBeenCalled();
  });

  it("clears exclusions after changing the first destination week", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [],
      scheduledDates: [],
    });
    const { onCopyWeeks } = renderCopy();

    fireEvent.click(screen.getByLabelText("Repeat every week"));
    fireEvent.click(screen.getByLabelText("After a number of copies"));
    change("Number of copies", "0");
    expect(
      screen.getByText(/enter the number of copies to preview/i),
    ).toBeTruthy();

    change("Number of copies", "2");
    expect(await screen.findByText("2 weeks selected")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /, included$/ })[0]);
    expect(
      screen.getByText(/1 week selected.*1 excluded by staff/),
    ).toBeTruthy();

    change("First destination week", "2092-12-22");
    expect(await screen.findByText("2 weeks selected")).toBeTruthy();

    click("Copy 2 weeks");
    expect(onCopyWeeks).toHaveBeenCalledExactlyOnceWith(
      "2092-12-01",
      ["2092-12-22", "2092-12-29"],
      [],
      [],
    );
  });

  it("allows including a previously excluded destination week again", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [],
      scheduledDates: [],
    });
    const { onCopyWeeks } = renderCopy();

    fireEvent.click(screen.getByLabelText("Repeat every week"));
    fireEvent.click(screen.getByLabelText("After a number of copies"));
    change("Number of copies", "2");
    await screen.findByText("2 weeks selected");

    const firstWeek = screen.getAllByRole("button", { name: /, included$/ })[0];
    fireEvent.click(firstWeek);
    expect(firstWeek.getAttribute("aria-pressed")).toBe("false");
    expect(
      screen.getByText(/1 week selected.*1 excluded by staff/),
    ).toBeTruthy();

    fireEvent.click(firstWeek);
    expect(firstWeek.getAttribute("aria-pressed")).toBe("true");
    click("Copy 2 weeks");

    expect(onCopyWeeks).toHaveBeenCalledExactlyOnceWith(
      "2092-12-01",
      ["2092-12-08", "2092-12-15"],
      [],
      [],
    );
  });

  it("reloads My bookings after the hiker closes a successful edit confirmation", async () => {
    const updated = { ...booking, partySize: 3 };
    getMyBookings
      .mockResolvedValueOnce([booking])
      .mockResolvedValueOnce([updated]);
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
    const update = vi.spyOn(BookingAPI, "updateBooking").mockResolvedValue({
      booking: updated,
      emailSent: true,
    });

    renderBookings();
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit booking #21" }),
    );
    change("Party size", "3");
    click("Save changes");

    const confirmation = within(
      await screen.findByRole("dialog", { name: "Your booking is updated" }),
    );
    expect(getMyBookings).toHaveBeenCalledTimes(1);
    fireEvent.click(confirmation.getByRole("button", { name: "Done" }));

    await waitFor(() => expect(getMyBookings).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenCalledExactlyOnceWith(
      21,
      expect.objectContaining({ slotId: booking.slotId, partySize: 3 }),
    );
  });

  it("shows booked and excluded destination days in year view", async () => {
    vi.spyOn(CapacityAPI, "getScheduleCopyPreview").mockResolvedValue({
      bookings: [bookedSlot],
      scheduledDates: [],
    });
    const { onCopyWeeks } = renderCopy();

    fireEvent.click(screen.getByLabelText("Repeat every week"));
    fireEvent.click(screen.getByLabelText("After a number of copies"));
    change("Number of copies", "3");
    await screen.findByText(/2 weeks selected.*1 blocked by bookings/);

    fireEvent.click(screen.getAllByRole("button", { name: /, included$/ })[0]);
    click("Year");

    const december = screen.getByRole("button", { name: "Open December 2092" });
    expect(december.querySelector(".copy-calendar__day--booked")).toBeTruthy();
    expect(
      december.querySelector(".copy-calendar__day--excluded"),
    ).toBeTruthy();

    click("Month");
    expect(
      screen.queryByRole("button", { name: "Open December 2092" }),
    ).toBeNull();

    fireEvent.click(screen.getByLabelText("On a date"));
    expect(screen.getByLabelText("End date")).toBeTruthy();
    expect(onCopyWeeks).not.toHaveBeenCalled();
  });
});

it.each(["confirmed", "cancelled"])(
  "opens only the linked %s reservation and returns to the full list",
  async (status) => {
    getMyBookings.mockResolvedValue([
      { ...booking, status },
      { ...booking, id: 22 },
    ]);

    render(
      <MemoryRouter initialEntries={["/my-bookings?bookingId=21"]}>
        <MyBookingsList hikerId={11} />
      </MemoryRouter>,
    );

    const details = await screen.findByRole("region", { name: "Reservation details" });
    expect(within(details).getByRole("heading", { name: "Booking #21" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Booking #22" })).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "View all bookings" }));
    expect(await screen.findByRole("heading", { name: "Booking #22" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Upcoming bookings" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "View all bookings" })).toBeNull();
  },
);

it("shows the unavailable message when the linked reservation cannot be found", async () => {
  getMyBookings.mockResolvedValue([booking]);

  render(
    <MemoryRouter initialEntries={["/my-bookings?bookingId=99"]}>
      <MyBookingsList hikerId={11} />
    </MemoryRouter>,
  );

  expect(await screen.findByText("This reservation is unavailable.")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Booking #21" })).toBeNull();
  expect(screen.getByRole("link", { name: "View all bookings" }).getAttribute("href"))
    .toBe("/my-bookings");
});


describe("waiting list in my bookings", () => {
  const request = {
    id: 33,
    bookingDate: booking.bookingDate,
    slotId: booking.slotId,
    slotName: booking.slotName,
    slotStartTime: booking.slotStartTime,
    slotEndTime: booking.slotEndTime,
    partySize: booking.partySize,
    dietaryRequirements: "",
    specialRequests: "",
    status: "waiting",
    offer: null,
  };

  const offered = {
    ...request,
    status: "offered",
    offer: { acceptanceDeadline: "2092-12-08T10:00:00Z", allocations: [] },
  };

  it("refreshes offers while visible and when returning to the page", async () => {
    vi.useFakeTimers();
    let visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests.mockResolvedValueOnce([request]).mockResolvedValue([offered]);

    await act(async () => renderBookings(true));
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();

    visibility = "hidden";
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(getWaitingListRequests).toHaveBeenCalledTimes(1);

    visibility = "visible";
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByRole("button", { name: "Accept offer" })).toBeTruthy();
    expect(getWaitingListRequests).toHaveBeenCalledTimes(2);

    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(getWaitingListRequests).toHaveBeenCalledTimes(3);

    cleanup();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getWaitingListRequests).toHaveBeenCalledTimes(3);
  });

  it("reports a failed background refresh and clears the error after recovery", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests
      .mockResolvedValueOnce([request])
      .mockRejectedValueOnce(new Error("Waiting list unavailable."))
      .mockResolvedValue([offered]);

    await act(async () => renderBookings(true));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("Waiting list unavailable.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeTruthy();

    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.queryByText("Waiting list unavailable.")).toBeNull();
    expect(screen.getByRole("button", { name: "Accept offer" })).toBeTruthy();
  });

  it("does not overlap refreshes or apply a stale response during withdrawal", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    let resolveRefresh;
    let resolveWithdrawal;
    const withdrawn = { ...request, status: "cancelled" };
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests
      .mockResolvedValueOnce([request])
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve; }))
      .mockResolvedValue([withdrawn]);
    withdrawWaitingListRequest.mockImplementation(
      () => new Promise((resolve) => { resolveWithdrawal = resolve; }),
    );

    await act(async () => renderBookings(true));
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(getWaitingListRequests).toHaveBeenCalledTimes(2);
    const signal = getWaitingListRequests.mock.calls[1][0];

    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolveRefresh([offered]);
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getWaitingListRequests).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();

    await act(async () => resolveWithdrawal(withdrawn));
    expect(screen.getByText("Request closed")).toBeTruthy();
    expect(getWaitingListRequests).toHaveBeenCalledTimes(3);
  });

  it("ignores an aborted refresh failure without losing the replacement request", async () => {
    let rejectOldRequest;
    let resolveReplacement;
    let resolveWithdrawal;
    const withdrawn = { ...request, status: "cancelled" };
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectOldRequest = reject; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveReplacement = resolve; }))
      .mockResolvedValue([withdrawn]);
    withdrawWaitingListRequest.mockImplementation(
      () => new Promise((resolve) => { resolveWithdrawal = resolve; }),
    );

    const { result } = renderHook(() => useMyBookings(11, true));
    const oldSignal = getWaitingListRequests.mock.calls[0][0];
    act(() => result.current.reloadWaitingList());
    const replacementSignal = getWaitingListRequests.mock.calls[1][0];
    expect(oldSignal.aborted).toBe(true);

    await act(async () => rejectOldRequest(new Error("Request cancelled.")));
    expect(result.current.waitingListError).toBe("");
    expect(result.current.waitingListLoaded).toBe(false);

    let update;
    act(() => { update = result.current.updateWaitingList(request.id, "withdraw"); });
    expect(replacementSignal.aborted).toBe(true);
    await act(async () => resolveReplacement([offered]));
    expect(result.current.waitingList).toEqual([]);

    await act(async () => {
      resolveWithdrawal(withdrawn);
      await update;
    });
    expect(result.current.waitingList).toEqual([withdrawn]);
  });

  it("reports a non-Error failure when refreshing the waiting list", async () => {
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests.mockRejectedValue("network failure");

    renderBookings(true);

    expect(await screen.findByText("Could not load your waiting list.")).toBeTruthy();
  });

  it("opens only the linked waiting list request and keeps its offer actionable", async () => {
    getMyBookings.mockResolvedValue([booking]);
    getWaitingListRequests.mockResolvedValue([
      { ...request, id: 34, slotName: "Other waiting list service" },
      offered,
    ]);

    render(
      <MemoryRouter initialEntries={["/my-bookings?waitingListId=33"]}>
        <MyBookingsList hikerId={11} showWaitingList />
      </MemoryRouter>,
    );

    const accept = await screen.findByRole("button", { name: "Accept offer" });
    expect(accept.disabled).toBe(false);
    expect(screen.queryByText("Other waiting list service")).toBeNull();
    expect(screen.queryByText("Booking #21")).toBeNull();
    expect(screen.getByRole("link", { name: "View all bookings" })
      .getAttribute("href")).toBe("/my-bookings");
  });

  it("filters ordinary bookings and waiting list requests by status", async () => {
    getMyBookings.mockResolvedValue([booking]);
    getWaitingListRequests.mockResolvedValue([request]);
    renderBookings(true);

    expect(await screen.findByRole("region", { name: "Upcoming bookings" })).toBeTruthy();
    const waitingList = await screen.findByRole("region", { name: "Waiting list" });
    const statusFilter = screen.getByLabelText("Status");
    expect(
      statusFilter.compareDocumentPosition(waitingList) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    change("Status", "Waiting list");
    expect(screen.queryByRole("region", { name: "Upcoming bookings" })).toBeNull();
    expect(screen.getByRole("region", { name: "Waiting list" })).toBeTruthy();

    change("Status", "Upcoming");
    expect(screen.queryByRole("region", { name: "Waiting list" })).toBeNull();
    expect(screen.getByRole("region", { name: "Upcoming bookings" })).toBeTruthy();
  });

  it("sorts waiting list requests and filters them by date", async () => {
    const earlier = { ...request, slotName: "Lunch" };
    const later = {
      ...request,
      id: 34,
      bookingDate: "2092-12-09",
      slotName: "Dinner",
    };

    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests.mockResolvedValue([earlier, later]);
    renderBookings(true);

    const list = await screen.findByRole("region", { name: "Waiting list" });

    change("Sort by", "newest");
    expect(within(list).getAllByRole("heading", { level: 3 }).map(
      (heading) => heading.textContent,
    )).toEqual(["Dinner", "Lunch"]);

    change("Sort by", "oldest");
    expect(within(list).getAllByRole("heading", { level: 3 }).map(
      (heading) => heading.textContent,
    )).toEqual(["Lunch", "Dinner"]);

    change("Date", later.bookingDate);
    expect(within(list).queryByRole("heading", { name: "Lunch" })).toBeNull();
    expect(within(list).getByRole("heading", { name: "Dinner" })).toBeTruthy();
  });

  it("withdraws a request and refreshes the waiting list", async () => {
    const withdrawn = { ...request, status: "cancelled" };
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests.mockResolvedValueOnce([request]).mockResolvedValue([withdrawn]);
    withdrawWaitingListRequest.mockResolvedValue(withdrawn);

    renderBookings(true);
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw" }));

    expect(await screen.findByText("Waiting list request withdrawn.")).toBeTruthy();
    expect(await screen.findByText("Request closed")).toBeTruthy();
    expect(withdrawWaitingListRequest).toHaveBeenCalledExactlyOnceWith(request.id);
    await waitFor(() => expect(getWaitingListRequests).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  });

  it.each([
    [true, /a confirmation email has been sent/i],
    [false, /the confirmation email could not be sent/i],
  ])("turns an accepted offer into an upcoming booking when emailSent is %s", async (emailSent, message) => {
    getMyBookings.mockResolvedValueOnce([]).mockResolvedValue([booking]);
    getWaitingListRequests.mockResolvedValueOnce([offered]).mockResolvedValue([]);
    acceptWaitingListOffer.mockResolvedValue({ booking, emailSent });

    renderBookings(true);
    const accept = await screen.findByRole("button", { name: "Accept offer" });
    expect(screen.getByText("Accept by")).toBeTruthy();
    fireEvent.click(accept);

    const upcoming = await screen.findByRole("region", { name: "Upcoming bookings" });
    expect(within(upcoming).getByText("Booking #21")).toBeTruthy();
    const confirmation = await screen.findByRole("dialog", {
      name: "Your booking is confirmed",
    });
    expect(within(confirmation).getByText(message)).toBeTruthy();
    expect(acceptWaitingListOffer).toHaveBeenCalledExactlyOnceWith(request.id);
    await waitFor(() => expect(getMyBookings).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();
  });

  it("keeps the accepted meal details visible when the bookings refresh fails", async () => {
    const savedBooking = {
      id: booking.id,
      status: booking.status,
      bookingDate: booking.bookingDate,
      slotId: booking.slotId,
      partySize: booking.partySize,
      dietaryRequirements: booking.dietaryRequirements,
      specialRequests: booking.specialRequests,
    };
    getMyBookings.mockResolvedValueOnce([]).mockRejectedValue(new Error("Bookings unavailable."));
    getWaitingListRequests.mockResolvedValueOnce([offered]).mockResolvedValue([]);
    acceptWaitingListOffer.mockResolvedValue({ booking: savedBooking, emailSent: true });

    renderBookings(true);
    fireEvent.click(await screen.findByRole("button", { name: "Accept offer" }));

    const upcoming = await screen.findByRole("region", { name: "Upcoming bookings" });
    await waitFor(() => expect(getMyBookings).toHaveBeenCalledTimes(2));
    expect(within(upcoming).getByText("Lunch")).toBeTruthy();
    expect(within(upcoming).getByText("12:00 - 13:00")).toBeTruthy();
    expect(within(upcoming).queryByText("Meal details unavailable")).toBeNull();
  });

  it("replaces an existing booking with the accepted booking and preserves other bookings", async () => {
    const otherBooking = { ...booking, id: 22 };
    const acceptedBooking = { ...booking, partySize: 3 };
    getMyBookings
      .mockResolvedValueOnce([booking, otherBooking])
      .mockImplementation(() => new Promise(() => {}));
    getWaitingListRequests.mockResolvedValueOnce([offered]).mockResolvedValue([]);
    acceptWaitingListOffer.mockResolvedValue({ booking: acceptedBooking, emailSent: true });

    const { result } = renderHook(() => useMyBookings(11, true));
    await waitFor(() => expect(result.current.waitingList).toEqual([offered]));
    await act(async () => result.current.updateWaitingList(request.id, "accept"));

    expect(result.current.bookings).toEqual([otherBooking, acceptedBooking]);
  });

  it("shows expiry feedback when acceptance returns a conflict", async () => {
    const expired = { ...request, status: "expired" };
    const message = "The deadline to accept this offer has passed.";
    getMyBookings.mockResolvedValue([]);
    getWaitingListRequests.mockResolvedValueOnce([offered]).mockResolvedValue([expired]);
    acceptWaitingListOffer.mockRejectedValue(
      new WaitingListApiError(message, 409, "WAITING_LIST_OFFER_EXPIRED"),
    );

    renderBookings(true);
    fireEvent.click(await screen.findByRole("button", { name: "Accept offer" }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(await screen.findByText("Offer expired")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();
    expect(getMyBookings).toHaveBeenCalledTimes(1);
  });
});
