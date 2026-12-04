import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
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
