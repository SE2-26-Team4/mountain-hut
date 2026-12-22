import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import BookingAPI, { BookingApiError } from "../../src/API/booking-api.js";
import * as MyBookingsAPI from "../../src/API/my-bookings-api.js";
import BookingForm from "../../src/components/booking/BookingForm.jsx";

const slot = {
  id: 42,
  name: "Lunch",
  slotDate: "2092-12-02",
  startTime: "12:00",
  endTime: "13:00",
  bookingClosesAt: "2092-12-02T09:00:00Z",
  isActive: true,
};

const originalScroll = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();

  if (originalScroll) {
    Object.defineProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      originalScroll,
    );
  } else {
    delete HTMLElement.prototype.scrollIntoView;
  }
});

it("checks availability once the selected slot has loaded, without a click", async () => {
  let loadSlots;
  vi.spyOn(BookingAPI, "getMealSlots").mockReturnValue(
    new Promise((resolve) => {
      loadSlots = resolve;
    }),
  );
  const checkAvailability = vi
    .spyOn(BookingAPI, "getAvailability")
    .mockRejectedValue(new Error("Availability temporarily unavailable."));

  render(
    <MemoryRouter>
      <BookingForm
        user={null}
        initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
      />
    </MemoryRouter>,
  );

  expect(checkAvailability).not.toHaveBeenCalled();

  await act(async () => loadSlots([slot]));

  expect(screen.getByLabelText("Date").value).toBe(slot.slotDate);
  expect(screen.getByLabelText(/meal service/i).value).toBe(String(slot.id));
  expect(screen.getByLabelText("Guests").value).toBe("2");
  expect(checkAvailability).toHaveBeenCalledExactlyOnceWith(
    slot.slotDate,
    slot.id,
  );
  expect(
    await screen.findByText("Availability temporarily unavailable."),
  ).toBeTruthy();
});

it("opens the normal booking form without checking availability automatically", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
  const checkAvailability = vi.spyOn(BookingAPI, "getAvailability");

  await act(async () => {
    render(
      <MemoryRouter>
        <BookingForm user={null} />
      </MemoryRouter>,
    );
  });

  expect(screen.getByLabelText("Date").value).toBe("");
  expect(checkAvailability).not.toHaveBeenCalled();
});

it.each([
  [true, "instant"],
  [false, "smooth"],
])(
  "scrolls to available seats with reduced motion set to %s",
  async (matches, behavior) => {
    const matchMedia = vi.fn().mockReturnValue({ matches });
    vi.stubGlobal("matchMedia", matchMedia);

    try {
      vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
      vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
        totalAvailableSeats: 4,
        tables: [{ availableSeats: 4 }],
        bookingClosesAt: slot.bookingClosesAt,
        slotName: slot.name,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });

      render(
        <MemoryRouter>
          <BookingForm
            user={null}
            initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
          />
        </MemoryRouter>,
      );

      expect(
        await screen.findByRole("button", { name: "Sign in to continue" }),
      ).toBeTruthy();

      const scroll = HTMLElement.prototype.scrollIntoView;
      await waitFor(() => {
        expect(matchMedia).toHaveBeenCalledWith(
          "(prefers-reduced-motion: reduce)",
        );
        expect(scroll).toHaveBeenLastCalledWith({ behavior, block: "start" });
        expect(
          scroll.mock.contexts
            .at(-1)
            ?.classList.contains("mh-booking-availability-anchor"),
        ).toBe(true);
      });
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  },
);

it("explains that a preselected service no longer exists when opening an old menu link", async () => {
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([]);
  const availability = vi.spyOn(BookingAPI, "getAvailability");

  render(
    <MemoryRouter>
      <BookingForm
        user={null}
        initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
      />
    </MemoryRouter>,
  );

  expect(
    await screen.findByText(
      "This meal service is no longer available. Choose another service.",
    ),
  ).toBeTruthy();
  expect(availability).not.toHaveBeenCalled();
});

it.each([
  { seats: 1, hasBooking: false, heading: "You can join the waiting list", canJoin: true },
  { seats: 4, hasBooking: false, heading: "Seats are available", canJoin: false },
  { seats: 1, hasBooking: true, heading: "You already have a booking", canJoin: false },
])("shows the waiting list action only for eligible searches: $heading", async ({
  seats, hasBooking, heading, canJoin,
}) => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));

  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
  vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
    totalAvailableSeats: seats,
    tables: [{ availableSeats: seats }],
    bookingClosesAt: slot.bookingClosesAt,
    slotName: slot.name,
    startTime: slot.startTime,
    endTime: slot.endTime,
  });
  vi.spyOn(MyBookingsAPI, "getMyBookings").mockResolvedValue(
    hasBooking
      ? [{ id: 21, status: "confirmed", bookingDate: slot.slotDate, slotId: slot.id }]
      : [],
  );

  const hiker = {
    id: 41,
    full_name: "Test Hiker",
    email: "hiker@example.com",
    role: "hiker",
    mustChangePassword: false,
  };
  const joinRequest = vi.spyOn(BookingAPI, "joinWaitingList");

  try {
    render(
      <MemoryRouter>
        <BookingForm
          user={hiker}
          initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
    const join = screen.queryByRole("button", { name: "Join waiting list" });

    if (canJoin) {
      expect(join?.disabled).toBe(true);
      fireEvent.click(screen.getByRole("radio", { name: "No" }));
      expect(join?.disabled).toBe(false);

      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("button", { name: "Join waiting list" })).toBeNull();
      expect(screen.getByLabelText("Date").value).toBe(slot.slotDate);
      expect(screen.getByLabelText("Guests").value).toBe("2");
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Check availability" }),
      );
      expect(joinRequest).not.toHaveBeenCalled();
    } else {
      expect(join).toBeNull();
    }
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});


it("submits the selected details to the waiting list API", async () => {
  vi.spyOn(MyBookingsAPI, "getWaitingListRequests").mockResolvedValue([]);
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
  vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
  vi.spyOn(MyBookingsAPI, "getMyBookings").mockResolvedValue([]);
  vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
    totalAvailableSeats: 0,
    tables: [],
    bookingClosesAt: slot.bookingClosesAt,
    slotName: slot.name,
    startTime: slot.startTime,
    endTime: slot.endTime,
  });
  const fetchRequest = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ request: { id: 33, status: "waiting" } }), {
      status: 201,
    }),
  );
  vi.stubGlobal("fetch", fetchRequest);

  try {
    render(
      <MemoryRouter>
        <BookingForm
          user={{
            id: 41,
            full_name: "Test Hiker",
            email: "hiker@example.com",
            role: "hiker",
            mustChangePassword: false,
          }}
          initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
        />
      </MemoryRouter>,
    );

    const join = await screen.findByRole("button", { name: "Join waiting list" });
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    expect(join.disabled).toBe(false);
    fireEvent.click(join);

    await waitFor(() => expect(fetchRequest).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/waiting-list-requests$/),
      expect.objectContaining({
        credentials: "include",
        method: "POST",
        body: JSON.stringify({
          bookingDate: slot.slotDate,
          slotId: slot.id,
          partySize: 2,
          dietaryRequirements: "",
          specialRequests: "",
        }),
      }),
    ));
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});


it.each(["waiting", "offered"])("shows the existing %s request instead of the join form", async (status) => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
  try {
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
    vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
      totalAvailableSeats: 0,
      tables: [],
      bookingClosesAt: slot.bookingClosesAt,
      slotName: slot.name,
      startTime: slot.startTime,
      endTime: slot.endTime,
    });
    vi.spyOn(MyBookingsAPI, "getMyBookings").mockResolvedValue([]);
    vi.spyOn(MyBookingsAPI, "getWaitingListRequests").mockResolvedValue([
      { id: 33, bookingDate: slot.slotDate, slotId: slot.id, status },
    ]);
    const joinRequest = vi.spyOn(BookingAPI, "joinWaitingList");

    render(
      <MemoryRouter>
        <BookingForm
          user={{ id: 41, role: "hiker", mustChangePassword: false }}
          initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", {
      name: "You’re already on the waiting list",
    })).toBeTruthy();
    expect(screen.getByRole("link", {
      name: "View request in My Bookings",
    }).getAttribute("href")).toBe("/my-bookings?waitingListId=33");
    expect(screen.queryByRole("button", { name: "Join waiting list" })).toBeNull();
    expect(joinRequest).not.toHaveBeenCalled();
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

it("keeps the join form closed when a duplicate request cannot be reloaded", async () => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));

  try {
    vi.spyOn(BookingAPI, "getMealSlots").mockResolvedValue([slot]);
    vi.spyOn(BookingAPI, "getAvailability").mockResolvedValue({
      totalAvailableSeats: 0,
      tables: [],
      bookingClosesAt: slot.bookingClosesAt,
      slotName: slot.name,
      startTime: slot.startTime,
      endTime: slot.endTime,
    });
    vi.spyOn(MyBookingsAPI, "getMyBookings").mockResolvedValue([]);
    const getRequests = vi.spyOn(MyBookingsAPI, "getWaitingListRequests")
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error("Could not load waiting list"));
    const joinRequest = vi.spyOn(BookingAPI, "joinWaitingList").mockRejectedValue(
      new BookingApiError("Existing waiting list request", 409, "DUPLICATE_WAITING_LIST_REQUEST"),
    );

    render(
      <MemoryRouter>
        <BookingForm
          user={{ id: 41, role: "hiker", mustChangePassword: false }}
          initialSelection={{ date: slot.slotDate, slotId: String(slot.id) }}
        />
      </MemoryRouter>,
    );

    const join = await screen.findByRole("button", { name: "Join waiting list" });
    fireEvent.click(screen.getByRole("radio", { name: "No" }));

    await act(async () => {
      fireEvent.click(join);
    });

    expect(joinRequest).toHaveBeenCalledTimes(1);
    expect(getRequests).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", {
      name: "You’re already on the waiting list",
    })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Join waiting list" })).toBeNull();
    expect(screen.getByRole("link", {
      name: "View request in My Bookings",
    }).getAttribute("href")).toBe("/my-bookings");
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});
