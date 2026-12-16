import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import WaitingListDemo from "../../src/components/booking/WaitingListDemo.jsx";
import WaitingListDemoJoin from "../../src/components/booking/WaitingListDemoJoin.jsx";
import {
  readDemoEntries,
  saveDemoEntries,
} from "../../src/components/booking/waiting-list-demo-store.js";

const hikerId = 41;
const storageKey = `mh-waitlist-demo:${hikerId}`;
const entry = {
  id: "2092-12-02:42",
  bookingDate: "2092-12-02",
  slotId: 42,
  mealName: "Dinner",
  startTime: "19:00",
  endTime: "20:00",
  partySize: 2,
  dietaryRequirements: "",
  specialRequests: "",
  status: "waiting",
};

afterEach(() => {
  cleanup();
  sessionStorage.removeItem(storageKey);
});

it("joins with the selected meal, party size and requirements, then accepts a simulated offer", async () => {
  const booking = {
    bookingDate: entry.bookingDate,
    selectedMealSlot: {
      id: entry.slotId,
      name: entry.mealName,
      startTime: entry.startTime,
      endTime: entry.endTime,
    },
    requestedPartySize: entry.partySize,
    requestsInvalid: false,
    requests: {
      dietaryAnswer: "yes",
      dietaryRequirements: [{ description: "Peanuts", hasAllergies: true }],
      special: "Window table",
    },
    setRequests: vi.fn(),
  };

  render(
    <MemoryRouter>
      <Routes>
        <Route
          path="/"
          element={
            <WaitingListDemoJoin hikerId={hikerId} booking={booking} onClose={vi.fn()} />
          }
        />
        <Route path="/my-bookings" element={<WaitingListDemo hikerId={hikerId} />} />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Join waiting list" }));

  expect(await screen.findByText("Waiting list")).toBeTruthy();
  expect(screen.getAllByText("Received")).toHaveLength(2);
  expect(readDemoEntries(hikerId)).toEqual([
    {
      ...entry,
      dietaryRequirements: JSON.stringify([
        { description: "Peanuts", hasAllergies: true },
      ]),
      specialRequests: "Window table",
    },
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Simulate offer" }));
  expect(screen.getByRole("heading", { name: "You have a table offer" })).toBeTruthy();
  expect(screen.getByText("Accept by")).toBeTruthy();
  expect(screen.getByText(/Rome time/)).toBeTruthy();
  expect(readDemoEntries(hikerId)[0].offerExpiresAt).toBeGreaterThan(Date.now());

  fireEvent.click(screen.getByRole("button", { name: "Accept offer" }));
  expect(screen.getByText("Confirmed · demo")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Demo reservation confirmed.");
  expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();
  expect(readDemoEntries(hikerId)[0].status).toBe("confirmed");
});

it("shows multiple offers and supports withdrawing one and expiring the other", () => {
  const offer = { ...entry, status: "offered", offerExpiresAt: Date.now() + 60_000 };
  saveDemoEntries(hikerId, [
    offer,
    { ...offer, id: "2092-12-03:43", slotId: 43, bookingDate: "2092-12-03" },
  ]);

  render(<WaitingListDemo hikerId={hikerId} />);

  expect(screen.getByRole("heading", { name: "You have table offers" })).toBeTruthy();
  const [firstOffer] = screen.getAllByRole("article");
  fireEvent.click(within(firstOffer).getByRole("button", { name: "Withdraw" }));
  expect(screen.getByText("Waiting list request withdrawn.")).toBeTruthy();
  expect(readDemoEntries(hikerId).map(({ id }) => id)).toEqual(["2092-12-03:43"]);

  fireEvent.click(screen.getByRole("button", { name: "Simulate expiry" }));
  expect(screen.getByText("Offer expired")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();
  expect(readDemoEntries(hikerId)[0].status).toBe("expired");
});

it("hides offer actions after the deadline and waiting list actions after the meal starts", () => {
  saveDemoEntries(hikerId, [
    { ...entry, status: "offered", offerExpiresAt: Date.now() - 1 },
    { ...entry, id: "2020-12-02:43", slotId: 43, bookingDate: "2020-12-02" },
  ]);

  render(<WaitingListDemo hikerId={hikerId} />);

  expect(screen.getAllByText("Offer expired")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Simulate offer" })).toBeNull();
});
