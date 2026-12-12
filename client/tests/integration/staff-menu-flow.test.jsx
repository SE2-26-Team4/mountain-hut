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

  const saved = await screen.findByRole("dialog", { name: "Menu published" });
  fireEvent.click(within(saved).getByRole("button", { name: "Done" }));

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

it("warns before editing a booked slot and reports partial email failures", async () => {
  const menu = {
    content: "- **Barley Soup**",
    details: {
      type: "Set menu",
      notes: "",
      dishes: [{
        id: "soup",
        name: "Barley Soup",
        ingredients: "",
        allergens: [],
        imageId: "",
      }],
    },
  };
  const impact = { confirmedReservations: 3, reservationsWithEmail: 2 };
  const save = vi.fn();

  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    if (url.endsWith("/previous-menus")) return Response.json({ menus: [] });
    if (url.endsWith("/menu-images")) return Response.json({ images: [] });

    if (url.endsWith("/42/menu") && options?.method === "PUT") {
      const payload = JSON.parse(options.body);
      save(payload);
      return Response.json({
        menu: { ...menu, ...payload },
        menuChanged: true,
        menuEvent: "updated",
        emailOutcomes: { accepted: 1, failed: 1, missingAddresses: 1 },
        notificationRecipients: [
          { bookingId: 11, hikerName: "Ada Rossi", hikerPhone: null, outcome: "accepted" },
          { bookingId: 12, hikerName: "Luca Bianchi", hikerPhone: "+39 333 123 4567", outcome: "failed" },
          { bookingId: 13, hikerName: "Anna Conti", hikerPhone: "+39 333 765 4321", outcome: "skipped" },
        ],
      });
    }

    if (url.endsWith("/42/menu")) return Response.json({ menu, impact });

    throw new Error(`Unexpected request: ${url}`);
  }));

  const previousHasMenu = slot.hasMenu;
  slot.hasMenu = true;

  try {
    render(<MemoryRouter><StaffCapacityPage /></MemoryRouter>);

    const warningName = "Edit menu for a booked meal slot?";
    fireEvent.click(screen.getByRole("button", { name: "Edit menu" }));

    const warning = await screen.findByRole("dialog", { name: warningName });
    expect(within(warning).getByText("3 confirmed reservations")).toBeTruthy();

    const contacts = within(warning).getByRole("link", {
      name: "Click here to open all confirmed reservations for this meal slot in a new tab",
    });
    expect(contacts.textContent.trim()).toBe("Click here");
    expect(contacts.getAttribute("href")).toBe(
      "/staff/reservations?bookingDate=2092-12-02&slotId=42&status=confirmed",
    );
    expect(contacts.getAttribute("target")).toBe("_blank");

    fireEvent.click(within(warning).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: warningName })).toBeNull();
    expect(screen.queryByLabelText("Dish name")).toBeNull();
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit menu" }));
    const reopened = await screen.findByRole("dialog", { name: warningName });
    fireEvent.click(within(reopened).getByRole("button", { name: "Continue to edit" }));

    const dishName = await screen.findByLabelText("Dish name");

    // The original menu remains unchanged after cancelling the warning.
    expect(dishName.value).toBe("Barley Soup");
    expect(save).not.toHaveBeenCalled();

    fireEvent.change(dishName, {
      target: { value: "Mushroom Soup" },
    });

    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

    const result = await screen.findByRole("dialog", { name: "Menu updated" });
    for (const label of [
      "Accepted by the email provider",
      "Failed to send",
      "Skipped because no email address was available",
    ]) {
      const term = within(result).getByText(label);
      expect(term.nextElementSibling?.textContent).toBe("1");
    }

    for (const [outcome, label, name, reference] of [
      ["accepted", "Accepted by the email provider", "Ada Rossi", "#11"],
      ["failed", "Failed to send", "Luca Bianchi", "#12"],
      ["skipped", "Skipped because no email address was available", "Anna Conti", "#13"],
    ]) {
      const summary = within(result).getByText(`View ${outcome} reservations (1)`);
      const details = summary.closest("details");

      expect(details?.open).toBe(false);
      fireEvent.click(summary);
      expect(details?.open).toBe(true);

      const list = within(result).getByRole("region", {
        name: `${label} — reservation details`,
      });
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
      expect(list.textContent).toContain(name);
      expect(list.textContent).toContain(reference);

      if (outcome === "failed") {
        expect(
          within(list).getByRole("link", { name: "+39 333 123 4567" }).getAttribute("href"),
        ).toBe("tel:+393331234567");
      }

      fireEvent.click(summary);
      expect(details?.open).toBe(false);
    }

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].content).toContain("Mushroom Soup");
  } finally {
    slot.hasMenu = previousHasMenu;
  }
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
