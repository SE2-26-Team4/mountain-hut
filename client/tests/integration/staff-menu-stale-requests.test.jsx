import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuAPI from "../../src/API/menu-api.js";
import useStaffMenus from "../../src/hooks/useStaffMenus.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

it.each(["resolve", "reject"])(
  "ignores requests for the previous slot when they %s after the new slot loads",
  async (finish) => {
    const oldMenu = deferred();
    const oldHistory = deferred();
    const menu = { content: "Dinner menu" };
    const impact = { confirmedReservations: 3, reservationsWithEmail: 2 };
    const history = [{ slotId: 7, content: "Previous dinner" }];

    vi.spyOn(MenuAPI, "getMealSlotMenu")
      .mockReturnValueOnce(oldMenu.promise)
      .mockResolvedValueOnce({ menu, impact });
    vi.spyOn(MenuAPI, "getPreviousMealSlotMenus")
      .mockReturnValueOnce(oldHistory.promise)
      .mockResolvedValueOnce(history);

    const { result, rerender } = renderHook(
      ({ slotId }) => useStaffMenus(slotId),
      { initialProps: { slotId: 41 } },
    );

    rerender({ slotId: 42 });
    await waitFor(() => {
      expect(result.current.isLoadingMenu).toBe(false);
      expect(result.current.isLoadingPreviousMenus).toBe(false);
    });

    await act(async () => {
      if (finish === "resolve") {
        oldMenu.resolve({
          menu: { content: "Stale menu" },
          impact: { confirmedReservations: 9, reservationsWithEmail: 8 },
        });
      } else {
        oldMenu.reject(new Error("Stale menu response"));
      }
      oldHistory[finish](new Error("Stale history response"));
    });

    expect(result.current.menu).toEqual(menu);
    expect(result.current.impact).toEqual(impact);
    expect(result.current.previousMenus).toEqual(history);
    expect(result.current.loadError).toBe("");
    expect(result.current.previousMenusError).toBe("");
  },
);

it("reports fallback errors for save and delete and clears the error after a retry", async () => {
  vi.spyOn(MenuAPI, "getMealSlotMenu").mockResolvedValue({
    menu: null,
    impact: { confirmedReservations: 0, reservationsWithEmail: 0 },
  });
  vi.spyOn(MenuAPI, "getPreviousMealSlotMenus").mockResolvedValue([]);

  const menu = { content: "Dinner menu" };
  const savedMenu = {
    menu,
    menuChanged: false,
    menuEvent: "published",
    emailOutcomes: { accepted: 0, failed: 0, missingAddresses: 0 },
  };
  const save = vi
    .spyOn(MenuAPI, "saveMealSlotMenu")
    .mockRejectedValueOnce("Unexpected failure")
    .mockResolvedValueOnce(savedMenu);
  const remove = vi
    .spyOn(MenuAPI, "deleteMealSlotMenu")
    .mockRejectedValueOnce("Unexpected failure")
    .mockResolvedValueOnce(undefined);

  const { result } = renderHook(() => useStaffMenus(42));
  await waitFor(() => expect(result.current.isLoadingMenu).toBe(false));

  await act(async () => {
    expect(await result.current.saveMenu(menu.content)).toBeNull();
  });
  expect(result.current.saveError).toBe("The menu could not be saved.");
  expect(result.current.isSaving).toBe(false);

  await act(async () => {
    expect(await result.current.saveMenu(menu.content)).toEqual(savedMenu);
  });
  expect(result.current.saveError).toBe("");
  expect(save).toHaveBeenNthCalledWith(2, 42, menu.content, undefined);

  await act(async () => {
    expect(await result.current.deleteMenu()).toBe(false);
  });
  expect(result.current.saveError).toBe("The menu could not be deleted.");

  await act(async () => {
    expect(await result.current.deleteMenu()).toBe(true);
  });
  expect(result.current.saveError).toBe("");
  expect(result.current.isSaving).toBe(false);
  expect(remove).toHaveBeenNthCalledWith(2, 42);
});
