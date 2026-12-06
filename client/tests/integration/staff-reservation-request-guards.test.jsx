import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BookingAPI from "../../src/API/booking-api.js";
import useStaffReservations from "../../src/hooks/useStaffReservations.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("clears a failed date and skips loading until a new date is selected", async () => {
  const load = vi
    .spyOn(BookingAPI, "listStaffReservations")
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce([]);
  const { result } = renderHook(() => useStaffReservations());

  await waitFor(() => {
    expect(result.current.results.error).toBe(
      "Could not load reservations for this date.",
    );
    expect(result.current.results.isLoading).toBe(false);
  });

  const date = result.current.filters.bookingDate;
  act(() => result.current.filters.onDateChange(date));
  expect(load).toHaveBeenCalledTimes(1);

  act(() => result.current.filters.onDateChange(""));
  expect(result.current.results.error).toBe("");
  expect(result.current.results.isLoading).toBe(false);
  expect(load).toHaveBeenCalledTimes(1);

  act(() => result.current.filters.onDateChange("2092-12-02"));
  await waitFor(() => expect(result.current.results.isLoading).toBe(false));

  expect(load).toHaveBeenNthCalledWith(2, { bookingDate: "2092-12-02" });
});

it("ignores an older date's failure after the new date has loaded", async () => {
  let rejectOld;
  const booking = { id: 11, slotId: 7, slotName: "Lunch" };

  vi.spyOn(BookingAPI, "listStaffReservations")
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectOld = reject;
      }),
    )
    .mockResolvedValueOnce([booking]);

  const { result } = renderHook(() => useStaffReservations());

  act(() => result.current.filters.onDateChange("2092-12-02"));
  await waitFor(() => {
    expect(result.current.results.reservations).toEqual([booking]);
  });

  await act(async () => rejectOld(new Error("Old request failed")));

  expect(result.current.results.reservations).toEqual([booking]);
  expect(result.current.results.error).toBe("");
});

it("ignores short and duplicate hiker searches and clears feedback on query change", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([]);
  let rejectSearch;
  const search = vi.spyOn(BookingAPI, "searchHikers").mockReturnValueOnce(
    new Promise((_, reject) => {
      rejectSearch = reject;
    }),
  );

  const { result } = renderHook(() => useStaffReservations());
  await waitFor(() => expect(result.current.results.isLoading).toBe(false));

  act(() => result.current.filters.hikerPicker.onQueryChange(" A "));
  await act(async () => result.current.filters.hikerPicker.onSearch());
  expect(search).not.toHaveBeenCalled();

  act(() => result.current.filters.hikerPicker.onQueryChange(" Anna "));
  let pending;
  act(() => {
    pending = result.current.filters.hikerPicker.onSearch();
  });

  expect(result.current.filters.hikerPicker.isSearching).toBe(true);
  await act(async () => result.current.filters.hikerPicker.onSearch());
  expect(search).toHaveBeenCalledExactlyOnceWith("Anna");

  await act(async () => {
    rejectSearch(new Error("Offline"));
    await pending;
  });

  expect(result.current.filters.hikerPicker.searchMessage).toBe(
    "Could not search hikers. Please try again.",
  );
  expect(result.current.filters.hikerPicker.isSearching).toBe(false);

  act(() => result.current.filters.hikerPicker.onQueryChange("Rossi"));
  expect(result.current.filters.hikerPicker.searchMessage).toBe("");
});

it("shows an empty result message for a valid hiker search", async () => {
  vi.spyOn(BookingAPI, "listStaffReservations").mockResolvedValue([]);
  const search = vi.spyOn(BookingAPI, "searchHikers").mockResolvedValue([]);
  const { result } = renderHook(() => useStaffReservations());
  await waitFor(() => expect(result.current.results.isLoading).toBe(false));

  act(() => result.current.filters.hikerPicker.onQueryChange("Anna"));
  await act(async () => result.current.filters.hikerPicker.onSearch());

  expect(search).toHaveBeenCalledExactlyOnceWith("Anna");
  expect(result.current.filters.hikerPicker.searchResults).toEqual([]);
  expect(result.current.filters.hikerPicker.searchMessage).toBe(
    "No hikers found. Try a different name, email or phone number.",
  );
});
