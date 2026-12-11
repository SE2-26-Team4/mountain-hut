import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import StaffCapacityPage from "../../src/pages/StaffCapacityPage.jsx";
import MenuAPI from "../../src/API/menu-api.js";

const { slot } = vi.hoisted(() => ({
  slot: {
    id: 42,
    name: "Lunch",
    slotDate: "2092-12-02",
    startTime: "12:00",
    endTime: "13:00",
    tableIds: [],
    hasMenu: false,
    isActive: true,
  },
}));

vi.mock("../../src/contexts/auth-context.js", () => ({
  useAuth: () => ({ user: { role: "employee", name: "Test Employee" } }),
}));

vi.mock("../../src/hooks/useStaffCapacity.js", () => ({
  default: () => ({
    selectedDate: slot.slotDate,
    visibleMealSlots: [slot],
    diningTables: [],
    errorMessage: "",
    openCopyWeek: vi.fn(),
  }),
}));

vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: () => null,
}));
vi.mock("../../src/components/capacity/AssignTablesModal.jsx", () => ({
  default: () => null,
}));
vi.mock("../../src/components/capacity/CapacityFormModal.jsx", () => ({
  default: () => null,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openCapacity() {
  render(
    <MemoryRouter>
      <StaffCapacityPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add menu" }));
}

it("saves a formatted menu, reopens it and restores Add menu after deletion", async () => {
  let menu = null;
  const request = vi.fn(async (url, options) => {
    if (url.endsWith("/previous-menus")) return Response.json({ menus: [] });
    if (url.endsWith("/menu-images")) return Response.json({ images: [] });
    if (url.endsWith("/42/menu")) {
      if (options.method === "PUT") {
        const menuChanged = menu !== null;
        menu = JSON.parse(options.body);
        return Response.json({
          menu,
          menuChanged,
          menuEvent: menuChanged ? "updated" : "published",
          emailOutcomes: { accepted: 0, failed: 0, missingAddresses: 0 },
        });
      }
      if (options.method === "DELETE") {
        menu = null;
        return new Response(null, { status: 204 });
      }
      return Response.json({
        menu,
        impact: { confirmedReservations: 0, reservationsWithEmail: 0 },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", request);

  openCapacity();
  fireEvent.change(await screen.findByLabelText("Dish name"), {
    target: { value: "Barley Soup" },
  });
  fireEvent.change(screen.getByLabelText("Ingredients"), {
    target: { value: "Pearl Barley" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

  const edit = await screen.findByRole("button", { name: "Edit menu" });
  expect(menu.content).toBe("- **Barley Soup** — pearl barley");
  fireEvent.click(edit);
  expect((await screen.findByLabelText("Dish name")).value).toBe("Barley Soup");

  fireEvent.click(screen.getByRole("button", { name: "Delete menu" }));
  const confirmation = await screen.findByRole("dialog", {
    name: "Delete menu?",
  });
  fireEvent.click(
    within(confirmation).getByRole("button", { name: "Delete menu" }),
  );

  expect(await screen.findByRole("button", { name: "Add menu" })).toBeTruthy();
  expect(menu).toBeNull();
});

it("shows a menu load failure without opening an empty editor", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url.endsWith("/previous-menus")) return Response.json({ menus: [] });
      return Response.json(
        { error: { message: "Menu unavailable" } },
        { status: 500 },
      );
    }),
  );

  openCapacity();
  expect(await screen.findByText("Menu unavailable")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save menu" })).toBeNull();
});

it("treats a photo already removed as success but surfaces other failures", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: { code: "IMAGE_NOT_FOUND" } }, { status: 404 }),
    )
    .mockResolvedValueOnce(
      Response.json({ error: { message: "Access denied" } }, { status: 403 }),
    );
  vi.stubGlobal("fetch", request);

  await expect(MenuAPI.removeMenuImage("photo/1")).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledWith(
    "/api/capacity/menu-images/photo%2F1",
    expect.objectContaining({ method: "DELETE", credentials: "include" }),
  );
  await expect(MenuAPI.removeMenuImage("photo/1")).rejects.toMatchObject({
    status: 403,
    message: "Access denied",
  });
});

it.each([
  {
    menu: {
      content: "Published menu",
      details: {
        type: "Set menu",
        notes: "",
        dishes: [
          {
            id: "soup",
            name: "Barley Soup",
            ingredients: "",
            allergens: [],
            imageId: "soup-photo",
          },
          {
            id: "polenta",
            name: "Polenta",
            ingredients: "",
            allergens: [],
            imageId: "demo-polenta",
          },
          {
            id: "pie",
            name: "Apple Pie",
            ingredients: "",
            allergens: [],
            imageId: "",
          },
        ],
      },
    },
    expectedText: "Barley Soup",
    hasPhoto: true,
  },
  {
    menu: { content: "**Historical soup**" },
    expectedText: "Historical soup",
    hasPhoto: false,
  },
])(
  "opens a past menu in read-only mode: $expectedText",
  async ({ menu, expectedText, hasPhoto }) => {
    const previousDate = slot.slotDate;
    const previousHasMenu = slot.hasMenu;
    slot.slotDate = "2000-01-01";
    slot.hasMenu = true;

    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
          if (url.endsWith("/previous-menus"))
            return Response.json({ menus: [] });
          if (url.endsWith("/42/menu")) return Response.json({ menu });
          throw new Error(`Unexpected request: ${url}`);
        }),
      );

      render(
        <MemoryRouter>
          <StaffCapacityPage />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "View menu" }));

      const modal = await screen.findByRole("dialog", {
        name: "Menu for Lunch",
      });
      expect(await within(modal).findByText(expectedText)).toBeTruthy();
      expect(
        within(modal).queryByRole("button", { name: "Save menu" }),
      ).toBeNull();
      expect(
        within(modal).queryByRole("button", { name: "Delete menu" }),
      ).toBeNull();

      if (hasPhoto) {
        expect(
          modal.querySelector('img[src$="/menu-images/soup-photo"]'),
        ).toBeTruthy();
      }
    } finally {
      slot.slotDate = previousDate;
      slot.hasMenu = previousHasMenu;
    }
  },
);
