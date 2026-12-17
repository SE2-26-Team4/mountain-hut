import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMealSlotMenu: vi.fn(),
  getPreviousMealSlotMenus: vi.fn(),
  replaceMealSlotMenu: vi.fn(),
}));

const bookingMocks = vi.hoisted(() => ({
  listStaffReservations: vi.fn(),
  sendBookingConfirmationEmail: vi.fn(),
}));

vi.mock("../../dao/menu-dao.js", () => mocks);
vi.mock("../../dao/booking-dao.js", () => ({
  listStaffReservations: bookingMocks.listStaffReservations,
}));
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: bookingMocks.sendBookingConfirmationEmail,
}));

import {
  getMenuReservationImpact,
  getMenuReuseDraft,
  MenuServiceError,
  saveMenuForSlot,
} from "../../services/menu-service.js";

const noEmails = { accepted: 0, failed: 0, missingAddresses: 0 };

/** Builds a reservation as listed by the staff reservations DAO. */
function reservation(id, overrides = {}) {
  return {
    id,
    bookingDate: "2091-01-02",
    slotId: 2,
    slotName: "Dinner",
    slotStartTime: "19:00",
    slotEndTime: "21:00",
    hikerId: id,
    hikerName: `Hiker ${id}`,
    hikerEmail: `hiker-${id}@example.com`,
    isTemporaryHiker: false,
    partySize: 2,
    status: "confirmed",
    ...overrides,
  };
}

const sourceMenu = {
  id: 11,
  slotId: 1,
  content: "  **Soup**\n- Bread\n  - Rye  ",
  updatedAt: "2091-01-01T00:00:00.000Z",
  slotName: "Lunch",
  slotDate: "2091-01-01",
  startTime: "12:00",
  endTime: "14:00",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getMealSlotMenu.mockResolvedValue(sourceMenu);
  mocks.getPreviousMealSlotMenus.mockResolvedValue([sourceMenu]);
  bookingMocks.listStaffReservations.mockResolvedValue([]);
});

describe("menu validation", () => {
  it.each([undefined, null, 0, -1, 1.5, "1", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid source and target slot IDs: %s",
    async (id) => {
      await expect(getMenuReuseDraft(id, 2)).rejects.toMatchObject({
        code: "INVALID_MENU",
      });
      await expect(getMenuReuseDraft(1, id)).rejects.toMatchObject({
        code: "INVALID_MENU",
      });
      await expect(saveMenuForSlot(id, "Menu")).rejects.toMatchObject({
        code: "INVALID_MENU",
      });
      await expect(getMenuReservationImpact(id)).rejects.toMatchObject({
        code: "INVALID_MENU",
      });
      expect(mocks.getMealSlotMenu).not.toHaveBeenCalled();
      expect(mocks.getPreviousMealSlotMenus).not.toHaveBeenCalled();
      expect(mocks.replaceMealSlotMenu).not.toHaveBeenCalled();
      expect(bookingMocks.listStaffReservations).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, null, 1, {}, "", " \n\t "])(
    "rejects invalid or blank menu text: %s",
    async (content) => {
      const result = saveMenuForSlot(2, content);
      await expect(result).rejects.toBeInstanceOf(MenuServiceError);
      await expect(result).rejects.toMatchObject({
        code: "INVALID_MENU",
      });
      expect(mocks.replaceMealSlotMenu).not.toHaveBeenCalled();
    },
  );
});

describe("menu reuse and saving", () => {
  it("returns an editable draft without saving and saves only the final text", async () => {
    const saved = { ...sourceMenu, id: 12, slotId: 2, content: "Edited menu" };

    const draft = await getMenuReuseDraft(1, 2);

    expect(draft).toBe(sourceMenu.content);
    expect(mocks.getMealSlotMenu).toHaveBeenCalledWith(1);
    expect(mocks.getPreviousMealSlotMenus).toHaveBeenCalledWith(2);
    expect(mocks.replaceMealSlotMenu).not.toHaveBeenCalled();

    const finalText = `${draft}\n- Apple pie`;
    mocks.replaceMealSlotMenu.mockResolvedValue({
      previousMenu: null,
      menu: { ...saved, content: finalText },
    });
    expect(await saveMenuForSlot(2, finalText)).toEqual({
      menu: expect.objectContaining({ slotId: 2, content: finalText }),
      menuChanged: false,
      menuEvent: "published",
      emailOutcomes: noEmails,
      notificationRecipients: [],
    });
    expect(mocks.replaceMealSlotMenu).toHaveBeenCalledOnce();
    expect(mocks.replaceMealSlotMenu).toHaveBeenCalledWith(2, finalText, undefined);
  });

  it("rejects a source without a reusable previous menu", async () => {
    mocks.getMealSlotMenu.mockResolvedValue(null);
    mocks.getPreviousMealSlotMenus.mockResolvedValue([]);

    await expect(getMenuReuseDraft(1, 2)).rejects.toMatchObject({
      code: "MENU_NOT_REUSABLE",
    });
    expect(mocks.replaceMealSlotMenu).not.toHaveBeenCalled();
  });

  it("rejects a source that is not earlier than the target", async () => {
    mocks.getPreviousMealSlotMenus.mockResolvedValue([]);

    await expect(getMenuReuseDraft(1, 2)).rejects.toMatchObject({
      code: "MENU_NOT_REUSABLE",
    });
  });

  it("rejects previous text consisting only of Unicode whitespace", async () => {
    mocks.getPreviousMealSlotMenus.mockResolvedValue([
      { ...sourceMenu, content: "\u00a0" },
    ]);

    await expect(getMenuReuseDraft(1, 2)).rejects.toMatchObject({
      code: "MENU_NOT_REUSABLE",
    });
  });

  it("propagates a missing source slot", async () => {
    const error = Object.assign(new Error("Missing source"), {
      code: "MEAL_SLOT_NOT_FOUND",
      slotId: 1,
    });
    mocks.getMealSlotMenu.mockRejectedValue(error);

    await expect(getMenuReuseDraft(1, 2)).rejects.toBe(error);
    expect(mocks.getPreviousMealSlotMenus).not.toHaveBeenCalled();
  });

  it("propagates a missing target slot for draft and save", async () => {
    const error = Object.assign(new Error("Missing target"), {
      code: "MEAL_SLOT_NOT_FOUND",
      slotId: 2,
    });
    mocks.getPreviousMealSlotMenus.mockRejectedValue(error);
    mocks.replaceMealSlotMenu.mockRejectedValue(error);

    await expect(getMenuReuseDraft(1, 2)).rejects.toBe(error);
    await expect(saveMenuForSlot(2, "Menu")).rejects.toBe(error);
  });
});

describe("menu update notifications", () => {
  const details = {
    type: "Set menu",
    notes: "",
    dishes: [
      {
        id: "soup",
        name: "Barley Soup",
        ingredients: "barley",
        imageId: "",
        allergens: ["Celery"],
      },
    ],
  };
  const storedMenu = {
    id: 20,
    slotId: 2,
    content: "- **Barley Soup** — barley (Allergens: celery)",
    updatedAt: "2091-01-01T00:00:00.000Z",
    detailsJson: JSON.stringify(details),
  };

  it("does not save the menu when the affected reservations cannot be read", async () => {
    const error = new Error("Database unavailable");
    bookingMocks.listStaffReservations.mockRejectedValue(error);

    await expect(saveMenuForSlot(2, "Menu")).rejects.toBe(error);
    expect(mocks.replaceMealSlotMenu).not.toHaveBeenCalled();
  });

  it("treats details with the same values in another key order as unchanged", async () => {
    bookingMocks.listStaffReservations.mockResolvedValue([reservation(1)]);
    const reordered = {
      dishes: details.dishes.map(({ allergens, imageId, ingredients, name, id }) => ({
        allergens,
        imageId,
        ingredients,
        name,
        id,
      })),
      notes: details.notes,
      type: details.type,
    };
    mocks.replaceMealSlotMenu.mockResolvedValue({
      previousMenu: storedMenu,
      menu: { ...storedMenu, detailsJson: JSON.stringify(reordered) },
    });

    const result = await saveMenuForSlot(2, storedMenu.content, reordered);

    expect(result.menuChanged).toBe(false);
    expect(result.menuEvent).toBe("unchanged");
    expect(result.notificationRecipients).toEqual([]);
    expect(result.emailOutcomes).toEqual(noEmails);
    expect(bookingMocks.sendBookingConfirmationEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["the menu text", { content: "- **Polenta**" }],
    ["only the editor details", { detailsJson: JSON.stringify({ ...details, type: "À la carte" }) }],
    ["the removal of the editor details", { detailsJson: undefined }],
  ])("notifies confirmed reservations after a change to %s", async (_, change) => {
    bookingMocks.listStaffReservations.mockResolvedValue([
      reservation(1),
      reservation(2, { status: "cancelled" }),
      reservation(3, { hikerEmail: null }),
      reservation(4, { hikerEmail: "  " }),
    ]);
    bookingMocks.sendBookingConfirmationEmail.mockResolvedValue({ id: "email-1" });
    const menu = { ...storedMenu, ...change };
    mocks.replaceMealSlotMenu.mockResolvedValue({ previousMenu: storedMenu, menu });

    const result = await saveMenuForSlot(2, menu.content);

    expect(bookingMocks.listStaffReservations).toHaveBeenCalledWith({ slotId: 2 });
    expect(result).toEqual({
      menu,
      menuChanged: true,
      menuEvent: "updated",
      emailOutcomes: { accepted: 1, failed: 0, missingAddresses: 2 },
      notificationRecipients: [
        { bookingId: 1, hikerName: "Hiker 1", hikerPhone: null, outcome: "accepted" },
        { bookingId: 3, hikerName: "Hiker 3", hikerPhone: null, outcome: "skipped" },
        { bookingId: 4, hikerName: "Hiker 4", hikerPhone: null, outcome: "skipped" },
      ],
    });
    expect(bookingMocks.sendBookingConfirmationEmail).toHaveBeenCalledOnce();
    expect(bookingMocks.sendBookingConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "hiker-1@example.com",
        subject: expect.stringContaining("booking #1"),
      }),
    );
  });

  it("counts an email that cannot be built as failed and keeps the saved menu", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    bookingMocks.listStaffReservations.mockResolvedValue([
      reservation(1, { hikerName: " " }),
      reservation(2),
    ]);
    bookingMocks.sendBookingConfirmationEmail.mockResolvedValue({ id: "email-2" });
    const menu = { ...storedMenu, content: "Polenta" };
    mocks.replaceMealSlotMenu.mockResolvedValue({ previousMenu: storedMenu, menu });

    const result = await saveMenuForSlot(2, menu.content);

    expect(result).toEqual({
      menu,
      menuChanged: true,
      menuEvent: "updated",
      emailOutcomes: { accepted: 1, failed: 1, missingAddresses: 0 },
      notificationRecipients: [
        { bookingId: 1, hikerName: " ", hikerPhone: null, outcome: "failed" },
        { bookingId: 2, hikerName: "Hiker 2", hikerPhone: null, outcome: "accepted" },
      ],
    });
    expect(bookingMocks.sendBookingConfirmationEmail).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("booking #1"),
      expect.any(Error),
    );
  });

  it("counts only confirmed reservations in the impact of a change", async () => {
    bookingMocks.listStaffReservations.mockResolvedValue([
      reservation(1),
      reservation(2, { hikerEmail: null }),
      reservation(3, { status: "cancelled" }),
    ]);

    expect(await getMenuReservationImpact(2)).toEqual({
      confirmedReservations: 2,
      reservationsWithEmail: 1,
    });
    expect(bookingMocks.listStaffReservations).toHaveBeenCalledWith({ slotId: 2 });
  });
});
