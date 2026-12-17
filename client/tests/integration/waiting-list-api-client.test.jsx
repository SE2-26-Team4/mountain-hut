import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import {
  acceptWaitingListOffer,
  getWaitingListRequests,
  withdrawWaitingListRequest,
  WaitingListApiError,
} from "../../src/API/my-bookings-api.js";
import WaitingListJoin from "../../src/components/booking/WaitingListJoin.jsx";
import useMyBookings from "../../src/hooks/useMyBookings.js";

const endpoint = /\/waiting-list-requests$/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lists, withdraws and accepts waiting list requests using the session cookie", async () => {
  const request = { id: 33, status: "waiting" };
  const withdrawn = { ...request, status: "cancelled" };
  const accepted = { booking: { id: 21, status: "confirmed" }, emailSent: false };
  const fetchRequest = vi.fn()
    .mockResolvedValueOnce(json({ requests: [request] }))
    .mockResolvedValueOnce(json({ request: withdrawn }))
    .mockResolvedValueOnce(json(accepted, 201));
  vi.stubGlobal("fetch", fetchRequest);
  const signal = new AbortController().signal;

  await expect(getWaitingListRequests(signal)).resolves.toEqual([request]);
  await expect(withdrawWaitingListRequest(33)).resolves.toEqual(withdrawn);
  await expect(acceptWaitingListOffer(34)).resolves.toEqual(accepted);

  expect(fetchRequest).toHaveBeenNthCalledWith(
    1, expect.stringMatching(endpoint), expect.objectContaining({ credentials: "include", signal }),
  );
  expect(fetchRequest).toHaveBeenNthCalledWith(
    2, expect.stringMatching(/\/waiting-list-requests\/33$/),
    expect.objectContaining({ credentials: "include", method: "DELETE" }),
  );
  expect(fetchRequest).toHaveBeenNthCalledWith(
    3, expect.stringMatching(/\/waiting-list-requests\/34\/acceptance$/),
    expect.objectContaining({ credentials: "include", method: "POST" }),
  );
});

it("preserves the server error code when an offer expires before acceptance", async () => {
  const message = "The deadline to accept this offer has passed.";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({
    error: { code: "WAITING_LIST_OFFER_EXPIRED", message },
  }, 409)));

  const rejection = acceptWaitingListOffer(33);
  await expect(rejection).rejects.toBeInstanceOf(WaitingListApiError);
  await expect(rejection).rejects.toMatchObject({
    status: 409,
    code: "WAITING_LIST_OFFER_EXPIRED",
    message,
  });
});

it("shows the join error and lets the hiker retry without losing their requests", async () => {
  const joinWaitingList = vi.fn()
    .mockRejectedValueOnce(new Error("This slot is no longer available."))
    .mockResolvedValueOnce({ id: 33, status: "waiting" });

  render(
    <MemoryRouter>
      <WaitingListJoin
        onClose={vi.fn()}
        booking={{
          joinWaitingList,
          requestsInvalid: false,
          requestedPartySize: 2,
          setRequests: vi.fn(),
          requests: { dietaryAnswer: "no", dietaryRequirements: [], special: "Window table" },
        }}
      />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Join waiting list" }));
  expect((await screen.findByRole("alert")).textContent).toBe("This slot is no longer available.");
  expect(screen.getByDisplayValue("Window table")).toBeTruthy();

  const retry = screen.getByRole("button", { name: "Join waiting list" });
  expect(retry.disabled).toBe(false);
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(joinWaitingList).toHaveBeenCalledTimes(2);
});

it("retries a failed waiting list load while retaining the bookings", async () => {
  const fetchRequest = vi.fn((url) => {
    if (!endpoint.test(url)) return Promise.resolve(json({ bookings: [{ id: 21 }] }));
    const attempts = fetchRequest.mock.calls.filter(([path]) => endpoint.test(path)).length;
    return Promise.resolve(attempts === 1
      ? json({ error: { message: "Waiting list unavailable." } }, 503)
      : json({ requests: [{ id: 33, status: "waiting" }] }));
  });
  vi.stubGlobal("fetch", fetchRequest);

  function Lists() {
    const data = useMyBookings(41, true);
    return (
      <>
        <p>Bookings: {data.bookings.length}</p>
        <p>Requests: {data.waitingList.length}</p>
        {data.waitingListError && <p role="alert">{data.waitingListError}</p>}
        <button type="button" onClick={data.reloadWaitingList}>Retry waiting list</button>
      </>
    );
  }

  render(<Lists />);
  expect((await screen.findByRole("alert")).textContent).toBe("Waiting list unavailable.");
  expect(await screen.findByText("Bookings: 1")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Retry waiting list" }));
  expect(await screen.findByText("Requests: 1")).toBeTruthy();
  expect(screen.getByText("Bookings: 1")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
