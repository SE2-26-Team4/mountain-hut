import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const emailMocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: emailMocks.send,
}));

import app from "../../app.js";
import { updateMealSlot } from "../../dao/capacity-dao.js";
import * as MenuDAO from "../../dao/menu-dao.js";
import { getMealSlotMenu, saveMealSlotMenu } from "../../dao/menu-dao.js";
import { getAsync, initializeDatabase, runAsync } from "../../db.js";
import { initializeAccounts } from "../../init/init-accounts.js";
import { hashPassword } from "../../services/password.js";

// Read the seeded hiker and employee credentials.
const hikerEmail = (process.env.TEST_HIKER_EMAIL ?? "hiker@example.com")
  .trim()
  .toLowerCase();

const hikerPassword = process.env.TEST_HIKER_PASSWORD ?? "HikerTest123!";

const employeeEmail = (
  process.env.TEST_EMPLOYEE_EMAIL ?? "employee@example.com"
)
  .trim()
  .toLowerCase();

const employeePassword =
  process.env.TEST_EMPLOYEE_PASSWORD ?? "EmployeeTest123!";

// Use unique names and credentials for fixtures created by this suite.
const uniqueSuffix = `${Date.now()}-${Math.random()}`;
const wardenEmail = `menu-warden-${uniqueSuffix}@example.com`;
const wardenPassword = "WardenTest123!";

// Every slot created here, removed with its menu after the suite.
const createdSlotIds = [];

let hikerAgent;
let employeeAgent;
let wardenAgent;

const menuPath = (slotId) => `/api/capacity/meal-slots/${slotId}/menu`;
const previousMenusPath = (slotId) =>
  `/api/capacity/meal-slots/${slotId}/previous-menus`;

/**
 * Inserts a slot directly, so tests can also create slots in the past.
 * A per-slot counter keeps names unique when a test runs once per case.
 */
async function insertSlot(slotDate, name, startTime, endTime) {
  const result = await runAsync(
    `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
     VALUES (?, ?, ?, ?)`,
    [
      slotDate,
      `${name} ${uniqueSuffix} #${createdSlotIds.length}`,
      startTime,
      endTime,
    ],
  );

  createdSlotIds.push(result.lastID);

  return result.lastID;
}

// Authenticate an account and keep its session cookie for later requests.
async function loginAgent(email, password, area = "hiker") {
  const agent = request.agent(app);

  const response = await agent
    .post(area === "staff" ? "/api/staff/sessions" : "/api/sessions")
    .send({ email, password });

  if (response.status !== 201) {
    throw new Error(`Could not sign in test account: ${email}`);
  }

  return agent;
}

beforeAll(async () => {
  await initializeDatabase();
  await initializeAccounts();

  // Add a warden account alongside the seeded employee and hiker.
  await runAsync(
    `INSERT INTO users (full_name, email, password_hash, role)
     VALUES (?, ?, ?, 'warden')`,
    ["Menu API Test Warden", wardenEmail, await hashPassword(wardenPassword)],
  );

  hikerAgent = await loginAgent(hikerEmail, hikerPassword);
  employeeAgent = await loginAgent(employeeEmail, employeePassword, "staff");
  wardenAgent = await loginAgent(wardenEmail, wardenPassword, "staff");
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (createdSlotIds.length > 0) {
    const placeholders = createdSlotIds.map(() => "?").join(", ");

    await runAsync(
      `DELETE FROM meal_slot_menus WHERE slot_id IN (${placeholders})`,
      createdSlotIds,
    );
    await runAsync(
      `DELETE FROM meal_slots WHERE id IN (${placeholders})`,
      createdSlotIds,
    );
  }

  await runAsync("DELETE FROM users WHERE email = ?", [wardenEmail]);
});

describe("menu read API: staff access", () => {
  it("rejects unauthenticated and hiker requests", async () => {
    const slotId = await insertSlot("2091-10-09", "Dinner", "19:00", "21:00");

    const unauthenticatedMenu = await request(app).get(menuPath(slotId));
    const unauthenticatedPrevious = await request(app).get(
      previousMenusPath(slotId),
    );
    const hikerMenu = await hikerAgent.get(menuPath(slotId));
    const hikerPrevious = await hikerAgent.get(previousMenusPath(slotId));

    expect(unauthenticatedMenu.status).toBe(401);
    expect(unauthenticatedMenu.body.error.code).toBe("UNAUTHENTICATED");
    expect(unauthenticatedPrevious.status).toBe(401);
    expect(unauthenticatedPrevious.body.error.code).toBe("UNAUTHENTICATED");
    expect(hikerMenu.status).toBe(403);
    expect(hikerMenu.body.error.code).toBe("FORBIDDEN");
    expect(hikerPrevious.status).toBe(403);
    expect(hikerPrevious.body.error.code).toBe("FORBIDDEN");
  });

  it("returns an empty menu distinctly from a missing slot", async () => {
    const slotId = await insertSlot("2091-10-10", "Dinner", "19:00", "21:00");

    const emptyMenu = await employeeAgent.get(menuPath(slotId));

    const { missingId } = await getAsync(
      "SELECT COALESCE(MAX(id), 0) + 1 AS missingId FROM meal_slots",
    );
    const missingMenu = await employeeAgent.get(menuPath(missingId));

    expect(emptyMenu.status).toBe(200);
    expect(emptyMenu.body).toEqual({ menu: null, impact: { confirmedReservations: 0, reservationsWithEmail: 0 } });
    expect(missingMenu.status).toBe(404);
    expect(missingMenu.body.error.code).toBe("MEAL_SLOT_NOT_FOUND");
  });

  it("returns previous menus for a slot", async () => {
    const previousSlotId = await insertSlot(
      "2091-10-11",
      "Lunch",
      "12:00",
      "14:00",
    );
    const targetSlotId = await insertSlot(
      "2091-10-12",
      "Dinner",
      "19:00",
      "21:00",
    );
    const menu = await saveMealSlotMenu(previousSlotId, "Soup");

    const response = await employeeAgent.get(previousMenusPath(targetSlotId));

    expect(response.status).toBe(200);
    expect(response.body.menus).toContainEqual({
      ...menu,
      slotName: expect.stringContaining("Lunch"),
      slotDate: "2091-10-11",
      startTime: "12:00",
      endTime: "14:00",
    });

    const { missingId } = await getAsync(
      "SELECT COALESCE(MAX(id), 0) + 1 AS missingId FROM meal_slots",
    );
    const missingPrevious = await employeeAgent.get(
      previousMenusPath(missingId),
    );

    expect(missingPrevious.status).toBe(404);
    expect(missingPrevious.body.error.code).toBe("MEAL_SLOT_NOT_FOUND");
  });
});

describe("menu write API: staff access", () => {
  it("rejects a request without a session and saves nothing", async () => {
    const slotId = await insertSlot("2091-10-01", "Dinner", "19:00", "21:00");

    const response = await request(app)
      .put(menuPath(slotId))
      .send({ content: "Soup" });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it("rejects a hiker and saves nothing", async () => {
    const slotId = await insertSlot("2091-10-02", "Dinner", "19:00", "21:00");

    const response = await hikerAgent
      .put(menuPath(slotId))
      .send({ content: "Soup" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it("rejects unauthorized menu deletion and preserves the menu", async () => {
    const slotId = await insertSlot("2091-10-02", "Dinner", "19:00", "21:00");
    await saveMealSlotMenu(slotId, "Soup");

    const anonymous = await request(app).delete(menuPath(slotId));
    const hiker = await hikerAgent.delete(menuPath(slotId));

    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("UNAUTHENTICATED");
    expect(hiker.status).toBe(403);
    expect(hiker.body.error.code).toBe("FORBIDDEN");
    expect(await getMealSlotMenu(slotId)).toMatchObject({ content: "Soup" });
  });

  it("lets an employee create a slot's menu, keeping the text as written", async () => {
    const slotId = await insertSlot("2091-10-03", "Dinner", "19:00", "21:00");
    const content = "**Soups**\n- Barley soup\n  - *with speck*\n";

    const response = await employeeAgent
      .put(menuPath(slotId))
      .send({ content });

    expect(response.status).toBe(200);
    expect(response.body.menu).toEqual({
      id: expect.any(Number),
      slotId,
      content,
      updatedAt: expect.any(String),
    });
    expect(response.body.menuChanged).toBe(false);
    expect(await getMealSlotMenu(slotId)).toEqual(response.body.menu);
  });

  it("lets a warden replace an existing menu", async () => {
    const slotId = await insertSlot("2091-10-04", "Lunch", "12:00", "14:00");
    const existing = await saveMealSlotMenu(slotId, "Soup");

    const response = await wardenAgent
      .put(menuPath(slotId))
      .send({ content: "Soup and salad" });

    expect(response.status).toBe(200);
    expect(response.body.menu).toMatchObject({
      id: existing.id,
      slotId,
      content: "Soup and salad",
    });
    // A changed menu is reported as such even when no hiker can be told.
    expect(response.body.menuChanged).toBe(true);
    expect(response.body.emailOutcomes).toEqual({
      accepted: 0,
      failed: 0,
      missingAddresses: 0,
    });
    expect(await getMealSlotMenu(slotId)).toEqual(response.body.menu);
  });
});

describe("menu write API: invalid requests", () => {
  it.each([
    ["missing content", {}],
    ["content that is not text", { content: 42 }],
    ["blank content", { content: " \n\t " }],
  ])("rejects %s and saves nothing", async (_, payload) => {
    const slotId = await insertSlot("2091-10-05", "Dinner", "19:00", "21:00");

    const response = await employeeAgent.put(menuPath(slotId)).send(payload);

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: "INVALID_MENU",
      message: "Menu text must not be empty.",
    });
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it("rejects a request without a body and saves nothing", async () => {
    const slotId = await insertSlot("2091-10-06", "Dinner", "19:00", "21:00");

    const response = await employeeAgent.put(menuPath(slotId));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_MENU");
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it.each(["abc", "0", "1.5", "-3", "9007199254740993"])(
    "rejects the slot ID %s",
    async (slotId) => {
      const response = await employeeAgent
        .put(menuPath(slotId))
        .send({ content: "Soup" });

      expect(response.status).toBe(400);
      expect(response.body.error).toEqual({
        code: "INVALID_MENU",
        message: "Target slot ID must be a positive safe integer.",
      });
    },
  );
});

describe("menu write API: slot state", () => {
  it("returns 404 for a missing slot and saves nothing", async () => {
    const { missingId } = await getAsync(
      "SELECT COALESCE(MAX(id), 0) + 1 AS missingId FROM meal_slots",
    );

    const response = await employeeAgent
      .put(menuPath(missingId))
      .send({ content: "Soup" });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("MEAL_SLOT_NOT_FOUND");
    expect(
      await getAsync(
        "SELECT COUNT(*) AS count FROM meal_slot_menus WHERE slot_id = ?",
        [missingId],
      ),
    ).toEqual({ count: 0 });
  });

  it("refuses to change the menu of a slot that has started", async () => {
    const slotId = await insertSlot("2020-10-07", "Dinner", "19:00", "21:00");
    await runAsync(
      "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
      [slotId, "Original menu"],
    );

    const response = await employeeAgent
      .put(menuPath(slotId))
      .send({ content: "Changed menu" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("MEAL_SLOT_STARTED");
    expect(await getMealSlotMenu(slotId)).toMatchObject({
      content: "Original menu",
    });
  });

  it("lets an employee delete the menu of a future slot", async () => {
    const slotId = await insertSlot("2091-10-13", "Dinner", "19:00", "21:00");
    await employeeAgent.put(menuPath(slotId)).send({ content: "Soup" });

    const response = await employeeAgent.delete(menuPath(slotId));

    expect(response.status).toBe(204);
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it("refuses to delete the menu of a slot that has started", async () => {
    const slotId = await insertSlot("2020-10-13", "Dinner", "19:00", "21:00");
    await runAsync(
      "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
      [slotId, "Original menu"],
    );

    const response = await employeeAgent.delete(menuPath(slotId));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("MEAL_SLOT_STARTED");
    expect(await getMealSlotMenu(slotId)).toMatchObject({
      content: "Original menu",
    });
  });

  it.each([
    ["date", { slotDate: "2091-10-13" }],
    ["start time", { startTime: "20:00" }],
  ])("prevents changing the %s of a started slot with a menu", async (_, changes) => {
    const slotId = await insertSlot("2020-10-13", "Dinner", "19:00", "21:00");
    const original = {
      slotDate: "2020-10-13",
      name: `Historical dinner ${uniqueSuffix}`,
      startTime: "19:00",
      endTime: "21:00",
      isActive: true,
    };
    await runAsync(
      "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
      [slotId, "Original menu"],
    );

    const response = await employeeAgent
      .put(`/api/capacity/meal-slots/${slotId}`)
      .send({ ...original, ...changes });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: "CAPACITY_CONFLICT",
      message: "The date and start time of a started slot with a menu cannot be changed.",
    });
    expect(await getAsync(
      "SELECT slot_date AS slotDate, start_time AS startTime, end_time AS endTime FROM meal_slots WHERE id = ?",
      [slotId],
    )).toEqual({
      slotDate: original.slotDate,
      startTime: original.startTime,
      endTime: original.endTime,
    });
    expect(await getMealSlotMenu(slotId)).toMatchObject({ content: "Original menu" });
    expect((await employeeAgent.put(menuPath(slotId)).send({ content: "Changed" })).status)
      .toBe(409);
    expect((await employeeAgent.delete(menuPath(slotId))).status).toBe(409);
  });

  it("allows rescheduling before the start, but protects the menu at the start", async () => {
    const slotId = await insertSlot("2035-01-03", "Dinner", "19:00", "21:00");
    const original = {
      slotDate: "2035-01-03",
      name: `Dinner ${uniqueSuffix}`,
      startTime: "19:00",
      endTime: "21:00",
      isActive: true,
    };
    await runAsync(
      "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
      [slotId, "Original menu"],
    );

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2035-01-03T17:59:59.999Z"));
      await expect(
        updateMealSlot(slotId, { ...original, startTime: "19:30" }),
      ).resolves.toMatchObject({ startTime: "19:30" });

      vi.setSystemTime(new Date("2035-01-03T18:30:00.000Z"));
      await expect(
        updateMealSlot(slotId, { ...original, startTime: "20:00" }),
      ).rejects.toMatchObject({ code: "CAPACITY_CONFLICT" });

      await expect(
        updateMealSlot(slotId, {
          ...original,
          startTime: "19:30",
          endTime: "22:00",
          name: `${original.name} renamed`,
        }),
      ).resolves.toMatchObject({
        name: `${original.name} renamed`,
        startTime: "19:30",
        endTime: "22:00",
      });
      expect(await getMealSlotMenu(slotId)).toMatchObject({ content: "Original menu" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows rescheduling a started slot without a menu", async () => {
    const slotId = await insertSlot("2020-10-13", "Dinner", "19:00", "21:00");
    const response = await employeeAgent
      .put(`/api/capacity/meal-slots/${slotId}`)
      .send({
        slotDate: "2090-02-13",
        name: `Dinner ${uniqueSuffix}`,
        startTime: "19:00",
        endTime: "21:00",
        isActive: true,
      });

    expect(response.status).toBe(200);
    expect(response.body.mealSlot.slotDate).toBe("2090-02-13");
  });

  it("returns a generic 500 error for unexpected failures", async () => {
    const slotId = await insertSlot("2091-10-08", "Dinner", "19:00", "21:00");

    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(MenuDAO, "replaceMealSlotMenu").mockRejectedValueOnce(
      new Error("Database unavailable"),
    );

    const response = await employeeAgent
      .put(menuPath(slotId))
      .send({ content: "Soup" });

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    });
  });
});

describe("structured staff menus and demo images", () => {
  const dish = {
    id: "soup",
    name: "Barley Soup",
    ingredients: "Barley and celery",
    imageId: "demo-barley-soup",
    allergens: ["Cereals containing gluten", "Celery"],
  };
  const details = { type: "Set menu", notes: "**Today**", dishes: [dish] };

  it("persists structured details and returns them for editing and reuse", async () => {
    const sourceId = await insertSlot("2092-10-01", "Lunch", "12:00", "13:00");
    const targetId = await insertSlot("2092-10-02", "Lunch", "12:00", "13:00");
    const content = "**Today**\n- Barley Soup";

    const saved = await employeeAgent
      .put(menuPath(sourceId))
      .send({ content, details });
    expect(saved.status).toBe(200);
    expect(saved.body.menu).toMatchObject({
      slotId: sourceId,
      content,
      details,
    });

    const reopened = await employeeAgent.get(menuPath(sourceId));
    expect(reopened.status).toBe(200);
    expect(reopened.body.menu).toEqual(saved.body.menu);

    const previous = await employeeAgent.get(previousMenusPath(targetId));
    expect(previous.status).toBe(200);
    expect(previous.body.menus).toContainEqual(
      expect.objectContaining({ slotId: sourceId, content, details }),
    );

    const copied = await employeeAgent.put(menuPath(targetId)).send({
      content: "Edited copy",
      details: { ...details, type: "À la carte", notes: "Edited copy" },
    });
    expect(copied.status).toBe(200);
    expect(copied.body.menu.details.type).toBe("À la carte");
    expect((await employeeAgent.get(menuPath(sourceId))).body.menu).toEqual(
      saved.body.menu,
    );

    const textOnly = await employeeAgent
      .put(menuPath(targetId))
      .send({ content: "Plain text replacement" });
    expect(textOnly.status).toBe(200);
    expect(textOnly.body.menu).not.toHaveProperty("details");
    expect(
      (await employeeAgent.get(menuPath(targetId))).body.menu,
    ).not.toHaveProperty("details");

    expect((await employeeAgent.delete(menuPath(sourceId))).status).toBe(204);
    expect(
      await getAsync(
        "SELECT slot_id FROM meal_slot_menu_details WHERE slot_id = ?",
        [sourceId],
      ),
    ).toBeUndefined();
  });

  it.each([
    ["null details", null],
    ["text details", "menu"],
    ["array details", []],
    ["unknown menu type", { ...details, type: "Other" }],
    ["non-text notes", { ...details, notes: 12 }],
    ["non-array dishes", { ...details, dishes: {} }],
    ["null dish", { ...details, dishes: [null] }],
    ["text dish", { ...details, dishes: ["soup"] }],
    ["array dish", { ...details, dishes: [[]] }],
    ["non-text dish ID", { ...details, dishes: [{ ...dish, id: 1 }] }],
    ["non-text dish name", { ...details, dishes: [{ ...dish, name: null }] }],
    ["blank dish name", { ...details, dishes: [{ ...dish, name: " " }] }],
    [
      "non-text ingredients",
      { ...details, dishes: [{ ...dish, ingredients: 1 }] },
    ],
    ["non-text image ID", { ...details, dishes: [{ ...dish, imageId: null }] }],
    [
      "non-array allergens",
      { ...details, dishes: [{ ...dish, allergens: {} }] },
    ],
    [
      "non-text allergen",
      { ...details, dishes: [{ ...dish, allergens: [12] }] },
    ],
  ])("rejects %s without saving a menu", async (_label, invalidDetails) => {
    const slotId = await insertSlot("2092-10-03", "Lunch", "12:00", "13:00");
    const response = await employeeAgent
      .put(menuPath(slotId))
      .send({ content: "Soup", details: invalidDetails });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_MENU");
    expect(await getMealSlotMenu(slotId)).toBeNull();
  });

  it.each(["false", "true"])(
    "serves the demo catalog with seed data set to %s",
    async (flag) => {
      vi.stubEnv("SEED_DEMO_DATA", flag);
      try {
        const response = await request(app).get("/api/demo/menu-images");
        expect(response.status).toBe(200);
        if (flag === "false") {
          expect(response.body.images).toEqual([]);
        } else {
          expect(response.body.images).toHaveLength(5);
          expect(response.body.images).toContainEqual({
            id: "demo-barley-soup",
            name: "Barley and Vegetable Soup",
            src: "/demo-menu-images/barley-vegetable-soup.jpg",
          });
        }
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});

it("reports menu presence per slot in the staff capacity response", async () => {
  const withMenu = await insertSlot("2092-10-04", "Lunch", "12:00", "13:00");
  const withoutMenu = await insertSlot("2092-10-05", "Lunch", "12:00", "13:00");
  await saveMealSlotMenu(withMenu, "Soup");

  const response = await employeeAgent.get("/api/capacity?includeMenu=true");
  expect(response.status).toBe(200);
  expect(response.body.mealSlots).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: withMenu, hasMenu: true }),
      expect.objectContaining({ id: withoutMenu, hasMenu: false }),
    ]),
  );
});

describe("staff menu image library", () => {
  const libraryPath = "/api/capacity/menu-images";
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = Buffer.from("RIFF\x04\x00\x00\x00WEBP", "ascii");
  const createdImageIds = [];

  function uploadImage(data, mimeType, name = "dish.jpg") {
    return employeeAgent
      .post(libraryPath)
      .set("Content-Type", mimeType)
      .set("X-Image-Name", name)
      .send(data);
  }

  function menuDetails(imageId) {
    return {
      type: "Set menu",
      notes: "",
      dishes: [
        {
          id: "soup",
          name: "Barley Soup",
          ingredients: "barley and celery",
          allergens: ["Celery"],
          imageId,
        },
      ],
    };
  }

  afterEach(async () => {
    for (const id of createdImageIds.splice(0)) {
      await runAsync("DELETE FROM menu_images WHERE id = ?", [id]);
    }
  });

  it("requires a staff session to list images", async () => {
    expect((await request(app).get(libraryPath)).status).toBe(401);
    expect((await hikerAgent.get(libraryPath)).status).toBe(403);
  });

  it("rejects unauthorized image uploads and deletion without changing the library", async () => {
    const uploaded = await uploadImage(jpeg, "image/jpeg");
    expect(uploaded.status).toBe(201);
    const imageId = uploaded.body.image.id;
    createdImageIds.push(imageId);

    const imageCountBefore = await getAsync(
      "SELECT COUNT(*) AS count FROM menu_images",
    );
    const anonymousUpload = await request(app)
      .post(libraryPath)
      .set("Content-Type", "image/jpeg")
      .set("X-Image-Name", "unauthorized.jpg")
      .send(jpeg);
    const hikerUpload = await hikerAgent
      .post(libraryPath)
      .set("Content-Type", "image/jpeg")
      .set("X-Image-Name", "unauthorized.jpg")
      .send(jpeg);
    const anonymousDelete = await request(app).delete(
      `${libraryPath}/${imageId}`,
    );
    const hikerDelete = await hikerAgent.delete(`${libraryPath}/${imageId}`);

    expect(anonymousUpload.status).toBe(401);
    expect(anonymousUpload.body.error.code).toBe("UNAUTHENTICATED");
    expect(hikerUpload.status).toBe(403);
    expect(hikerUpload.body.error.code).toBe("FORBIDDEN");
    expect(anonymousDelete.status).toBe(401);
    expect(anonymousDelete.body.error.code).toBe("UNAUTHENTICATED");
    expect(hikerDelete.status).toBe(403);
    expect(hikerDelete.body.error.code).toBe("FORBIDDEN");
    expect(await getAsync("SELECT COUNT(*) AS count FROM menu_images")).toEqual(
      imageCountBefore,
    );
    expect((await employeeAgent.get(`${libraryPath}/${imageId}`)).status).toBe(
      200,
    );
  });

  it.each([
    ["image/jpeg", jpeg],
    ["image/png", png],
    ["image/webp", webp],
  ])(
    "accepts the file signature for %s and removes unused images",
    async (mimeType, data) => {
      const uploaded = await uploadImage(data, mimeType, "Barley%20Soup");
      expect(uploaded.status).toBe(201);

      const image = uploaded.body.image;
      createdImageIds.push(image.id);
      expect(image.name).toBe("Barley Soup");

      const listed = await employeeAgent.get(libraryPath);
      expect(listed.status).toBe(200);
      expect(listed.body.images).toContainEqual(image);

      const read = await employeeAgent.get(`${libraryPath}/${image.id}`);
      expect(read.status).toBe(200);
      expect(read.headers["content-type"]).toBe(mimeType);

      expect(
        (await employeeAgent.delete(`${libraryPath}/${image.id}`)).status,
      ).toBe(204);
      expect(
        (await employeeAgent.get(`${libraryPath}/${image.id}`)).status,
      ).toBe(404);
      expect(
        (await employeeAgent.delete(`${libraryPath}/${image.id}`)).status,
      ).toBe(404);
    },
  );

  it.each([
    ["an empty name", jpeg, "image/jpeg", ""],
    ["a malformed name", jpeg, "image/jpeg", "%ZZ"],
    ["a name longer than 255 characters", jpeg, "image/jpeg", "a".repeat(256)],
    ["an unsupported format", Buffer.from("photo"), "text/plain", "dish.txt"],
    [
      "an invalid JPEG signature",
      Buffer.from("photo"),
      "image/jpeg",
      "dish.jpg",
    ],
    [
      "an invalid WebP container",
      Buffer.from("NOPE1234WEBP"),
      "image/webp",
      "dish.webp",
    ],
    [
      "an invalid WebP signature",
      Buffer.from("RIFF1234NOPE"),
      "image/webp",
      "dish.webp",
    ],
  ])("rejects %s", async (_label, data, mimeType, name) => {
    const response = await uploadImage(data, mimeType, name);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_IMAGE");
  });

  it("rejects an upload without an image name header", async () => {
    const response = await employeeAgent
      .post(libraryPath)
      .set("Content-Type", "image/jpeg")
      .send(jpeg);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_IMAGE");
  });

  it("rejects an upload without a content type header", async () => {
    const response = await employeeAgent
      .post(libraryPath)
      .set("X-Image-Name", "dish.jpg");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_IMAGE");
  });

  it("rejects images larger than 500 KB", async () => {
    const response = await uploadImage(
      Buffer.alloc(500 * 1024 + 1),
      "image/png",
    );
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("IMAGE_TOO_LARGE");
  });

  it("exposes structured menus and linked photos to signed-out visitors", async () => {
    const slotId = await insertSlot("2092-11-05", "Lunch", "12:00", "13:00");
    const otherSlotId = await insertSlot(
      "2092-11-06",
      "Lunch",
      "12:00",
      "13:00",
    );
    const table = await runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES (?, ?)",
      [`Public menu ${uniqueSuffix}`, 4],
    );

    try {
      await runAsync(
        "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?), (?, ?)",
        [slotId, table.lastID, otherSlotId, table.lastID],
      );

      const uploaded = await uploadImage(jpeg, "image/jpeg");
      expect(uploaded.status).toBe(201);
      const { id } = uploaded.body.image;
      createdImageIds.push(id);

      const saved = await employeeAgent.put(menuPath(slotId)).send({
        content: "Barley Soup",
        details: menuDetails(id),
      });
      expect(saved.status).toBe(200);

      const plain = await request(app).get("/api/meal-slots");
      expect(plain.status).toBe(200);
      const plainSlot = plain.body.mealSlots.find(({ id }) => id === slotId);
      expect(plainSlot).toBeDefined();
      expect(plainSlot).not.toHaveProperty("menuContent");
      expect(plainSlot).not.toHaveProperty("menuDetails");

      const response = await request(app).get(
        "/api/meal-slots?includeMenu=true",
      );
      expect(response.status).toBe(200);
      const publicSlot = response.body.mealSlots.find(
        ({ id }) => id === slotId,
      );
      const otherSlot = response.body.mealSlots.find(
        ({ id }) => id === otherSlotId,
      );
      const photoUrl = `/meal-slots/${slotId}/menu-images/${id}`;

      expect(publicSlot).toMatchObject({
        menuContent: "Barley Soup",
        menuDetails: {
          type: "Set menu",
          dishes: [
            {
              name: "Barley Soup",
              ingredients: "barley and celery",
              allergens: ["Celery"],
              photoUrl,
            },
          ],
        },
      });
      expect(otherSlot).toMatchObject({ menuContent: null, menuDetails: null });

      const photo = await request(app).get(`/api${photoUrl}`);
      expect(photo.status).toBe(200);
      expect(photo.headers["content-type"]).toMatch(/^image\/jpeg/);
      expect(photo.body).toEqual(jpeg);

      const unassignedPhoto = await request(app).get(
        `/api/meal-slots/${slotId}/menu-images/${id}-unassigned`,
      );
      expect(unassignedPhoto.status).toBe(404);

      const unrelatedPhoto = await request(app).get(
        `/api/meal-slots/${otherSlotId}/menu-images/${id}`,
      );
      expect(unrelatedPhoto.status).toBe(404);

      const staffPhoto = await request(app).get(`${libraryPath}/${id}`);
      expect(staffPhoto.status).toBe(401);
    } finally {
      await runAsync("DELETE FROM slot_tables WHERE table_id = ?", [
        table.lastID,
      ]);
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.lastID]);
    }
  });

  it("returns dishes without photos and limits access to public slot images", async () => {
    const slotId = await insertSlot("2092-11-07", "Lunch", "12:00", "13:00");
    const table = await runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES (?, ?)",
      [`Public demo menu ${uniqueSuffix}`, 4],
    );

    try {
      await runAsync(
        "INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)",
        [slotId, table.lastID],
      );

      const demoImageId = "demo-barley-soup";
      const details = menuDetails(demoImageId);
      details.dishes.push({
        id: "bread",
        name: "Bread",
        ingredients: "flour and water",
        allergens: ["Cereals containing gluten"],
        imageId: "",
      });

      const saved = await employeeAgent.put(menuPath(slotId)).send({
        content: "Barley Soup and Bread",
        details,
      });
      expect(saved.status).toBe(200);

      const response = await request(app).get(
        "/api/meal-slots?includeMenu=true",
      );
      expect(response.status).toBe(200);
      const slot = response.body.mealSlots.find(({ id }) => id === slotId);
      expect(slot.menuDetails.dishes).toMatchObject([
        {
          name: "Barley Soup",
          photoUrl: "/demo-menu-images/barley-vegetable-soup.jpg",
        },
        { name: "Bread", photoUrl: null },
      ]);

      // Demo photos are static assets and have no uploaded image record.
      const photoPath = `/api/meal-slots/${slotId}/menu-images/${demoImageId}`;
      const missingUpload = await request(app).get(photoPath);
      expect(missingUpload.status).toBe(404);
      expect(missingUpload.body.error.code).toBe("IMAGE_NOT_FOUND");

      await runAsync("UPDATE meal_slots SET is_active = 0 WHERE id = ?", [
        slotId,
      ]);

      const inactivePhoto = await request(app).get(photoPath);
      expect(inactivePhoto.status).toBe(404);

      const updatedList = await request(app).get(
        "/api/meal-slots?includeMenu=true",
      );
      expect(updatedList.status).toBe(200);
      expect(updatedList.body.mealSlots.some(({ id }) => id === slotId)).toBe(
        false,
      );
    } finally {
      await runAsync("DELETE FROM slot_tables WHERE table_id = ?", [
        table.lastID,
      ]);
      await runAsync("DELETE FROM dining_tables WHERE id = ?", [table.lastID]);
    }
  });

  it("keeps a removed photo readable for its saved menu and rejects new assignments", async () => {
    const sourceId = await insertSlot("2092-11-01", "Lunch", "12:00", "13:00");
    const targetId = await insertSlot("2092-11-02", "Lunch", "12:00", "13:00");
    const uploaded = await uploadImage(jpeg, "image/jpeg");
    expect(uploaded.status).toBe(201);

    const { id } = uploaded.body.image;
    createdImageIds.push(id);
    const payload = { content: "Barley Soup", details: menuDetails(id) };

    expect(
      (await employeeAgent.put(menuPath(sourceId)).send(payload)).status,
    ).toBe(200);
    expect((await employeeAgent.delete(`${libraryPath}/${id}`)).status).toBe(
      204,
    );

    const listed = await employeeAgent.get(libraryPath);
    expect(listed.body.images.map((image) => image.id)).not.toContain(id);
    expect((await employeeAgent.get(`${libraryPath}/${id}`)).status).toBe(200);

    expect(
      (await employeeAgent.put(menuPath(sourceId)).send(payload)).status,
    ).toBe(200);

    const rejected = await employeeAgent.put(menuPath(targetId)).send(payload);
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe("MENU_IMAGE_UNAVAILABLE");
  });

  it("removes a demo photo from the library while retaining its saved assignment", async () => {
    const imageId = "demo-barley-soup";
    const sourceId = await insertSlot("2092-11-03", "Lunch", "12:00", "13:00");
    const targetId = await insertSlot("2092-11-04", "Lunch", "12:00", "13:00");
    const payload = {
      content: "Barley Soup",
      details: menuDetails(imageId),
    };

    vi.stubEnv("SEED_DEMO_DATA", "true");
    try {
      expect(
        (await employeeAgent.put(menuPath(sourceId)).send(payload)).status,
      ).toBe(200);
      expect(
        (await employeeAgent.delete(`${libraryPath}/${imageId}`)).status,
      ).toBe(204);

      const catalog = await request(app).get("/api/demo/menu-images");
      expect(catalog.body.images).toContainEqual(
        expect.objectContaining({ id: imageId, inLibrary: false }),
      );

      expect(
        (await employeeAgent.put(menuPath(sourceId)).send(payload)).status,
      ).toBe(200);
      const rejected = await employeeAgent
        .put(menuPath(targetId))
        .send(payload);
      expect(rejected.status).toBe(409);
      expect(rejected.body.error.code).toBe("MENU_IMAGE_UNAVAILABLE");
    } finally {
      vi.unstubAllEnvs();
      await runAsync(
        "DELETE FROM removed_demo_menu_images WHERE image_id = ?",
        [imageId],
      );
    }
  });
});


describe("menu edit reservation impact and email outcomes", () => {
  it("counts only confirmed reservations for the slot and preserves the menu after failed sends", async () => {
    const date = "2091-11-01";
    const slotId = await insertSlot(date, "Lunch", "12:00", "14:00");
    const otherSlotId = await insertSlot(date, "Dinner", "19:00", "21:00");
    const userIds = [];
    const accepted = `menu-accepted-${uniqueSuffix}@example.com`;
    const failed = `menu-failed-${uniqueSuffix}@example.com`;
    try {
      for (const [email, status, target] of [
        [accepted, "confirmed", slotId],
        [failed, "confirmed", slotId],
        [null, "confirmed", slotId],
        [`menu-cancelled-${uniqueSuffix}@example.com`, "cancelled", slotId],
        [`menu-other-${uniqueSuffix}@example.com`, "confirmed", otherSlotId],
      ]) {
        const user = await runAsync(
          "INSERT INTO users (full_name, email, role, is_temporary) VALUES (?, ?, 'hiker', 1)",
          ["Menu impact hiker", email],
        );
        userIds.push(user.lastID);
        await runAsync(
          "INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status) VALUES (?, ?, ?, 1, ?)",
          [user.lastID, date, target, status],
        );
      }
      await saveMealSlotMenu(slotId, "Old menu");
      const read = await employeeAgent.get(menuPath(slotId));
      expect(read.status).toBe(200);
      expect(read.body.impact).toEqual({ confirmedReservations: 3, reservationsWithEmail: 2 });
      expect(read.body.menu.content).toBe("Old menu");
      emailMocks.send.mockReset();
      emailMocks.send.mockImplementation(async ({ to }) => {
        if (to === failed) throw new Error("Provider unavailable");
        return { id: "accepted-id" };
      });
      const saved = await employeeAgent.put(menuPath(slotId)).send({ content: "New menu" });
      expect(saved.status).toBe(200);
      expect(saved.body.emailOutcomes).toEqual({ accepted: 1, failed: 1, missingAddresses: 1 });
      expect(saved.body.notificationRecipients).toHaveLength(3);
      expect(saved.body.notificationRecipients).toEqual(expect.arrayContaining([
        expect.objectContaining({ bookingId: expect.any(Number), outcome: "accepted" }),
        expect.objectContaining({ bookingId: expect.any(Number), outcome: "failed" }),
        expect.objectContaining({ bookingId: expect.any(Number), outcome: "skipped" }),
      ]));
      expect(saved.body.menu.content).toBe("New menu");
      expect(await getMealSlotMenu(slotId)).toEqual(saved.body.menu);
      expect(emailMocks.send).toHaveBeenCalledTimes(2);
      expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({ to: accepted, text: expect.stringContaining("New menu") }));
      expect(emailMocks.send).toHaveBeenCalledWith(expect.objectContaining({ to: failed }));
    } finally {
      emailMocks.send.mockReset();
      for (const id of userIds) {
        await runAsync("DELETE FROM bookings WHERE hiker_id = ?", [id]);
        await runAsync("DELETE FROM users WHERE id = ?", [id]);
      }
    }
  });
});

describe("menu edit notifications", () => {
  const noEmails = { accepted: 0, failed: 0, missingAddresses: 0 };
  const insertedUserIds = [];

  /** Adds a reservation for a new hiker and returns the booking ID. */
  async function insertReservation(slotId, bookingDate, email, status = "confirmed") {
    const user = await runAsync(
      "INSERT INTO users (full_name, email, role, is_temporary) VALUES (?, ?, 'hiker', 1)",
      ["Menu Update Hiker", email],
    );
    insertedUserIds.push(user.lastID);

    const booking = await runAsync(
      "INSERT INTO bookings (hiker_id, booking_date, slot_id, party_size, status) VALUES (?, ?, ?, 2, ?)",
      [user.lastID, bookingDate, slotId, status],
    );

    return booking.lastID;
  }

  afterEach(async () => {
    emailMocks.send.mockReset();

    for (const id of insertedUserIds.splice(0)) {
      await runAsync("DELETE FROM bookings WHERE hiker_id = ?", [id]);
      await runAsync("DELETE FROM users WHERE id = ?", [id]);
    }
  });

  it("emails on publication and changes, and skips an unchanged save", async () => {
    const date = "2091-11-02";
    const slotId = await insertSlot(date, "Dinner", "19:00", "21:00");
    await insertReservation(slotId, date, `menu-unchanged-${uniqueSuffix}@example.com`);
    emailMocks.send.mockResolvedValue({ id: "email-id" });

    const payload = {
      content: "- **Barley Soup**",
      details: {
        type: "Set menu",
        notes: "",
        dishes: [
          {
            id: "soup",
            name: "Barley Soup",
            ingredients: "",
            imageId: "",
            allergens: [],
          },
        ],
      },
    };

    const created = await employeeAgent.put(menuPath(slotId)).send(payload);
    const unchanged = await employeeAgent.put(menuPath(slotId)).send(payload);

    expect(created.status).toBe(200);
    expect(created.body.menuChanged).toBe(false);
    expect(created.body.menuEvent).toBe("published");
    expect(created.body.emailOutcomes).toEqual({ ...noEmails, accepted: 1 });
    expect(unchanged.status).toBe(200);
    expect(unchanged.body.menuChanged).toBe(false);
    expect(unchanged.body.menuEvent).toBe("unchanged");
    expect(unchanged.body.emailOutcomes).toEqual(noEmails);
    expect(unchanged.body.notificationRecipients).toEqual([]);
    expect(emailMocks.send).toHaveBeenCalledTimes(1);
    expect(emailMocks.send.mock.calls[0][0].subject).toContain("Menu available");
    expect(emailMocks.send.mock.calls[0][0].text).toContain("Menu type: Set menu");

    const changed = await employeeAgent.put(menuPath(slotId)).send({
      ...payload,
      details: { ...payload.details, type: "À la carte" },
    });

    expect(changed.status).toBe(200);
    expect(changed.body.menuChanged).toBe(true);
    expect(changed.body.menuEvent).toBe("updated");
    expect(changed.body.emailOutcomes).toEqual({ ...noEmails, accepted: 1 });
    expect(emailMocks.send).toHaveBeenCalledTimes(2);
    expect(emailMocks.send.mock.calls[1][0].subject).toContain("Menu updated");
    expect(emailMocks.send.mock.calls[1][0].text).toContain("Menu type: À la carte");
    expect(emailMocks.send.mock.calls[1][0].html).toContain("À la carte");
  });

  it("emails each confirmed reservation the updated menu with its reference and meal slot", async () => {
    const date = "2091-11-03";
    const slotId = await insertSlot(date, "Lunch", "12:00", "14:00");
    const otherSlotId = await insertSlot(date, "Dinner", "19:00", "21:00");
    const email = `menu-update-${uniqueSuffix}@example.com`;
    const bookingId = await insertReservation(slotId, date, email);
    await insertReservation(slotId, date, `menu-cancelled-${uniqueSuffix}@example.com`, "cancelled");
    await insertReservation(otherSlotId, date, `menu-other-slot-${uniqueSuffix}@example.com`);
    await saveMealSlotMenu(slotId, "Soup");
    emailMocks.send.mockResolvedValue({ id: "email-id" });

    const response = await wardenAgent
      .put(menuPath(slotId))
      .send({ content: "**Polenta**\n- Mountain cheese" });

    expect(response.status).toBe(200);
    expect(response.body.emailOutcomes).toEqual({ ...noEmails, accepted: 1 });
    expect(emailMocks.send).toHaveBeenCalledOnce();

    const [message] = emailMocks.send.mock.calls[0];
    expect(message.to).toBe(email);
    expect(message.subject).toContain(`Menu updated for booking #${bookingId} - Lunch`);
    expect(message.text).toContain(`Booking reference: #${bookingId}`);
    expect(message.text).toContain("Meal service: Lunch");
    expect(message.text).toContain("12:00-14:00");
    expect(message.text).toContain("Updated menu:\nPolenta\n- Mountain cheese");
    expect(message.html).toContain("<strong>Polenta</strong>");
  });

  it("keeps the changed menu saved when every email fails", async () => {
    const date = "2091-11-04";
    const slotId = await insertSlot(date, "Dinner", "19:00", "21:00");
    await insertReservation(slotId, date, `menu-failed-a-${uniqueSuffix}@example.com`);
    await insertReservation(slotId, date, `menu-failed-b-${uniqueSuffix}@example.com`);
    await saveMealSlotMenu(slotId, "Soup");
    vi.spyOn(console, "error").mockImplementation(() => {});
    emailMocks.send.mockRejectedValue(new Error("Provider unavailable"));

    const response = await employeeAgent
      .put(menuPath(slotId))
      .send({ content: "Soup and salad" });

    expect(response.status).toBe(200);
    expect(response.body.menuChanged).toBe(true);
    expect(response.body.emailOutcomes).toEqual({ ...noEmails, failed: 2 });
    expect(await getMealSlotMenu(slotId)).toEqual(response.body.menu);
    expect(response.body.menu.content).toBe("Soup and salad");
  });
});
