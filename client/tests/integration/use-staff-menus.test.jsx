import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import useStaffMenus from "../../src/hooks/useStaffMenus.js";

const slotId = 42;
const menuPath = `/api/capacity/meal-slots/${slotId}/menu`;
const previousPath = `/api/capacity/meal-slots/${slotId}/previous-menus`;
const menu = { id: 8, slotId, content: "Soup" };
const previousMenu = { id: 7, slotId: 41, content: "Polenta" };
const impact = { confirmedReservations: 3, reservationsWithEmail: 2 };
const savedMenu = {
  menu: { ...menu, content: "Barley soup" },
  menuChanged: true,
  menuEvent: "updated",
  emailOutcomes: { accepted: 1, failed: 1, missingAddresses: 1 },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useStaffMenus", () => {
  it("loads the selected menu and the earlier menus, then saves and deletes", async () => {
    const fetchMock = vi.fn(async (url, options) => {
      if (url === previousPath) {
        return Response.json({ menus: [previousMenu] });
      }

      if (url === menuPath && options.method === "PUT") {
        return Response.json(savedMenu);
      }

      if (url === menuPath && options.method === "DELETE") {
        return new Response(null, { status: 204 });
      }

      if (url === menuPath) return Response.json({ menu, impact });

      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useStaffMenus(slotId));

    expect(result.current.isLoadingMenu).toBe(true);
    await waitFor(() => {
      expect(result.current.isLoadingMenu).toBe(false);
      expect(result.current.isLoadingPreviousMenus).toBe(false);
    });

    expect(result.current.menu).toEqual(menu);
    expect(result.current.impact).toEqual(impact);
    expect(result.current.previousMenus).toEqual([previousMenu]);

    const details = { type: "Set menu", notes: "Barley soup", dishes: [] };

    await act(async () => {
      expect(await result.current.saveMenu("Barley soup", details)).toEqual(
        savedMenu,
      );
    });

    expect(fetchMock).toHaveBeenCalledWith(
      menuPath,
      expect.objectContaining({
        credentials: "include",
        method: "PUT",
        body: JSON.stringify({ content: "Barley soup", details }),
      }),
    );

    await act(async () => {
      expect(await result.current.deleteMenu()).toBe(true);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      menuPath,
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
    expect(result.current.isSaving).toBe(false);
  });

  it("reports load, save and delete failures separately", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options) => {
        let message = "Could not load the menu.";
        if (url === previousPath) message = "Could not load earlier menus.";
        if (options.method === "PUT") message = "Could not save the menu.";
        if (options.method === "DELETE") message = "Could not delete the menu.";

        return Response.json({ error: { message } }, { status: 409 });
      }),
    );

    const { result } = renderHook(() => useStaffMenus(slotId));

    await waitFor(() => {
      expect(result.current.loadError).toBe("Could not load the menu.");
      expect(result.current.previousMenusError).toBe(
        "Could not load earlier menus.",
      );
    });
    expect(result.current.isLoadingMenu).toBe(false);
    expect(result.current.isLoadingPreviousMenus).toBe(false);

    await act(async () => {
      expect(await result.current.saveMenu("Barley soup")).toBeNull();
    });
    expect(result.current.saveError).toBe("Could not save the menu.");

    await act(async () => {
      expect(await result.current.deleteMenu()).toBe(false);
    });
    expect(result.current.saveError).toBe("Could not delete the menu.");
    expect(result.current.isSaving).toBe(false);
  });
});
