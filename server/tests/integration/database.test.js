import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Keep requested database paths available to the hoisted SQLite mock.
const state = vi.hoisted(() => ({
  openedPaths: [],
}));

// Record the requested path while opening an isolated in-memory database.
vi.mock("sqlite3", async () => {
  const actual = await vi.importActual("sqlite3");

  return {
    default: {
      ...actual.default,
      Database: function (filename) {
        state.openedPaths.push(filename);

        return new actual.default.Database(":memory:");
      },
    },
  };
});

// Keep the imported database module available for queries and cleanup.
let db;

// Reset module state and configure an in-memory test database before each test.
beforeEach(() => {
  vi.resetModules();

  state.openedPaths.length = 0;

  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DB_PATH", ":memory:");
});

// Close the database and restore mocks and environment variables after each test.
afterEach(async () => {
  try {
    if (db) {
      await new Promise((resolve, reject) => {
        db.default.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }
  } finally {
    // Restore test state even if closing the database fails.
    db = undefined;

    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});

// Import the database module after applying the current test's environment.
async function loadDatabase() {
  db = await import("../../db.js");

  return db;
}

describe("database initialization", () => {

  it("creates meal slots with no closure timestamp by default", async () => {
    await loadDatabase();
    await db.initializeDatabase();
    await db.runAsync(
      "INSERT INTO meal_slots (slot_date, name, start_time, end_time, is_active) VALUES (?, ?, ?, ?, ?)",
      ["2099-12-17", "Inactive Lunch", "12:00", "13:00", 0],
    );

    expect(await db.getAsync(
      "SELECT is_active AS isActive, closed_at AS closedAt FROM meal_slots WHERE name = ?",
      ["Inactive Lunch"],
    )).toEqual({ isActive: 0, closedAt: null });
  });

  // Initialization must create the application tables and enforce foreign keys.
  it("creates the expected tables and enables foreign keys", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    const tables = await db.allAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );

    expect(tables.map((table) => table.name)).toEqual(
      expect.arrayContaining([
        "users",
        "meal_slots",
        "dining_tables",
        "slot_tables",
        "bookings",
        "booking_table_allocations",
        "password_reset_tokens",
      ]),
    );

    expect(await db.getAsync("PRAGMA foreign_keys")).toEqual({
      foreign_keys: 1,
    });
  });

  it("creates one editable menu per meal slot with a real foreign key", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    const slot = await db.runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES ('2099-01-01', 'Lunch', '12:00', '13:00')`,
    );
    await db.runAsync(
      "INSERT INTO meal_slot_menus (slot_id, content) VALUES (?, ?)",
      [slot.lastID, "Soup"],
    );
    await db.runAsync(
      "UPDATE meal_slot_menus SET content = ? WHERE slot_id = ?",
      ["Soup and salad", slot.lastID],
    );
    expect(await db.getAsync(
      "SELECT content FROM meal_slot_menus WHERE slot_id = ?",
      [slot.lastID],
    )).toEqual({ content: "Soup and salad" });

    await expect(db.runAsync(
      "INSERT INTO meal_slot_menus (slot_id) VALUES (?)", [slot.lastID],
    )).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT" });
    await expect(db.runAsync(
      "INSERT INTO meal_slot_menus (slot_id) VALUES (999999)",
    )).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT" });

    await db.runAsync("DELETE FROM meal_slots WHERE id = ?", [slot.lastID]);
    expect(await db.getAsync(
      "SELECT COUNT(*) AS count FROM meal_slot_menus",
    )).toEqual({ count: 0 });
  });

  // No migrations: a database created before the menu table must be recreated.
  it("rejects a database created without the menu table", async () => {
    await loadDatabase();
    await db.initializeDatabase();
    await db.runAsync("DROP TABLE meal_slot_menus");

    await expect(db.initializeDatabase()).rejects.toThrow(
      "Database schema is incomplete.",
    );
  });

  it("rejects a waiting-list schema missing special requests without altering it", async () => {
    await loadDatabase();
    await db.initializeDatabase();
    await db.runAsync("DROP TABLE waiting_list_table_allocations");
    await db.runAsync("DROP TABLE waiting_list_requests");
    await db.runAsync(`
      CREATE TABLE waiting_list_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hiker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        booking_date TEXT NOT NULL,
        slot_id INTEGER NOT NULL REFERENCES meal_slots(id) ON DELETE CASCADE,
        party_size INTEGER NOT NULL CHECK (party_size > 0),
        dietary_requirements TEXT NOT NULL DEFAULT '',
        request_order INTEGER NOT NULL CHECK (request_order > 0),
        status TEXT NOT NULL DEFAULT 'waiting',
        offer_deadline TEXT
      )
    `);
    await db.runAsync(`
      CREATE TABLE waiting_list_table_allocations (
        request_id INTEGER NOT NULL REFERENCES waiting_list_requests(id) ON DELETE CASCADE,
        table_id INTEGER NOT NULL REFERENCES dining_tables(id),
        seats_reserved INTEGER NOT NULL CHECK (seats_reserved > 0),
        PRIMARY KEY (request_id, table_id)
      )
    `);

    await expect(db.initializeDatabase()).rejects.toThrow(
      "Database schema is incompatible: waiting_list_requests.special_requests is missing.",
    );

    const columns = await db.allAsync(
      "PRAGMA table_info(waiting_list_requests)",
    );
    expect(columns.some(({ name }) => name === "special_requests")).toBe(false);
    expect(
      await db.getAsync(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name = 'waiting_list_table_allocations'`,
      ),
    ).toEqual({ name: "waiting_list_table_allocations" });
  });

  // Reset links are removed together with their account.
  it("deletes the reset links of a deleted account", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    const { lastID } = await db.runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ('Reset', 'reset@example.com', 'hash', 'hiker')`,
    );

    await db.runAsync(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES (?, 'hash', '2099-01-01T00:00:00.000Z')`,
      [lastID],
    );

    await db.runAsync("DELETE FROM users WHERE id = ?", [lastID]);

    expect(
      await db.getAsync("SELECT COUNT(*) AS total FROM password_reset_tokens"),
    ).toEqual({ total: 0 });
  });

  // Repeated initialization must preserve existing records without duplicating them.
  it("preserves existing data when initialized again", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    const result = await db.runAsync(
      `INSERT INTO meal_slots (
         slot_date, name, start_time, end_time
       )
       VALUES (?, ?, ?, ?)`,
      ["2099-12-30", "Test Dinner", "18:00", "20:00"],
    );

    await db.initializeDatabase();

    // Verify that the original record retains all its saved values.
    expect(
      await db.getAsync(
        `SELECT id, slot_date, name, start_time, end_time
         FROM meal_slots
         WHERE id = ?`,
        [result.lastID],
      ),
    ).toEqual({
      id: result.lastID,
      slot_date: "2099-12-30",
      name: "Test Dinner",
      start_time: "18:00",
      end_time: "20:00",
    });

    expect(
      await db.getAsync("SELECT COUNT(*) AS total FROM meal_slots"),
    ).toEqual({
      total: 1,
    });
  });

  it("preserves waiting-list requests and allocations when initialized again", async () => {
    await loadDatabase();
    await db.initializeDatabase();
    await db.runAsync(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ('Hiker', 'waiting@example.com', 'hash', 'hiker')`,
    );
    await db.runAsync(
      `INSERT INTO meal_slots (slot_date, name, start_time, end_time)
       VALUES ('2099-12-30', 'Lunch', '12:00', '13:00')`,
    );
    await db.runAsync(
      "INSERT INTO dining_tables (name, seat_count) VALUES ('Table', 4)",
    );
    await db.runAsync(
      `INSERT INTO waiting_list_requests
       (hiker_id, booking_date, slot_id, party_size, request_order, status,
        dietary_requirements, special_requests, offer_deadline)
       VALUES (1, '2099-12-30', 1, 2, 1, 'offered',
               'Vegetarian', 'Near a window', '2099-12-30T11:00:00Z')`,
    );
    await db.runAsync(
      `INSERT INTO waiting_list_table_allocations
       (request_id, table_id, seats_reserved) VALUES (1, 1, 2)`,
    );

    await db.initializeDatabase();

    expect(await db.getAsync(
        `SELECT status, dietary_requirements, special_requests, offer_deadline
         FROM waiting_list_requests WHERE id = 1`,
    )).toEqual({
      status: "offered",
      dietary_requirements: "Vegetarian",
      special_requests: "Near a window",
      offer_deadline: "2099-12-30T11:00:00Z",
    });
    expect(await db.getAsync(
      "SELECT table_id, seats_reserved FROM waiting_list_table_allocations WHERE request_id = 1",
    )).toEqual({ table_id: 1, seats_reserved: 2 });
  });

  it("rejects a waiting-list schema missing special requests without altering it", async () => {
    await loadDatabase();
    await db.initializeDatabase();
    await db.runAsync(
      "ALTER TABLE waiting_list_requests DROP COLUMN special_requests",
    );

    await expect(db.initializeDatabase()).rejects.toThrow(
      "Database schema is incompatible: waiting_list_requests.special_requests is missing.",
    );
    const columns = await db.allAsync("PRAGMA table_info(waiting_list_requests)");
    expect(columns.some(({ name }) => name === "special_requests")).toBe(false);
  });

  // The users table must reject inconsistent accounts.
  it.each([
    [
      "a temporary hiker with a password",
      `INSERT INTO users (full_name, password_hash, role, is_temporary)
       VALUES ('Temp', 'hash', 'hiker', 1)`,
    ],
    [
      "a temporary staff account",
      `INSERT INTO users (full_name, role, is_temporary)
       VALUES ('Temp', 'employee', 1)`,
    ],
    [
      "a registered account without email",
      `INSERT INTO users (full_name, password_hash, role)
       VALUES ('Registered', 'hash', 'hiker')`,
    ],
    [
      "a registered account without password",
      `INSERT INTO users (full_name, email, role)
       VALUES ('Registered', 'registered@example.com', 'hiker')`,
    ],
    [
      "an invalid must_change_password flag",
      `INSERT INTO users (
         full_name, email, password_hash, role, must_change_password
       )
       VALUES ('Registered', 'flag@example.com', 'hash', 'hiker', 2)`,
    ],
  ])("rejects %s", async (_label, sql) => {
    await loadDatabase();
    await db.initializeDatabase();

    await expect(db.runAsync(sql)).rejects.toMatchObject({
      code: "SQLITE_CONSTRAINT",
    });
  });

  it("stores a temporary hiker with an email and no password", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    await db.runAsync(`
    INSERT INTO users (full_name, email, role, is_temporary)
    VALUES ('Temp', 'temp@example.com', 'hiker', 1)
  `);

    expect(
      await db.getAsync(
        "SELECT email, password_hash FROM users WHERE email = ?",
        ["temp@example.com"],
      ),
    ).toEqual({
      email: "temp@example.com",
      password_hash: null,
    });
  });

  // Unique emails must still allow several temporary hikers without email.
  it("stores several temporary hikers without email", async () => {
    await loadDatabase();
    await db.initializeDatabase();

    for (const name of ["First Walk-in", "Second Walk-in"]) {
      await db.runAsync(
        `INSERT INTO users (full_name, phone, role, is_temporary)
         VALUES (?, NULL, 'hiker', 1)`,
        [name],
      );
    }

    expect(
      await db.getAsync(
        "SELECT COUNT(*) AS total FROM users WHERE is_temporary = 1",
      ),
    ).toEqual({ total: 2 });
  });

  // An existing schema that lacks required structures must be rejected.
  it("rejects an incomplete schema", async () => {
    await loadDatabase();

    await db.runAsync("CREATE TABLE users (id INTEGER PRIMARY KEY)");

    await expect(db.initializeDatabase()).rejects.toThrow(
      "Database schema is incomplete.",
    );
  });

  // Simulate a missing schema file by mocking its existence check.
  it("rejects a missing schema file without deleting the real file", async () => {
    await loadDatabase();

    const schemaPath = fileURLToPath(
      new URL("../../mountain-hut-schema.sql", import.meta.url),
    );

    const originalExistsSync = fs.existsSync.bind(fs);

    // Report only the schema file as missing and preserve other filesystem checks.
    vi.spyOn(fs, "existsSync").mockImplementation((filename) => {
      if (String(filename) === schemaPath) {
        return false;
      }

      return originalExistsSync(filename);
    });

    await expect(db.initializeDatabase()).rejects.toThrow(
      `Database schema file not found: ${schemaPath}`,
    );
  });
});

describe("default database paths", () => {
  // Without DB_PATH, the environment must determine the default database filename.
  it.each([
    ["test", "mountain-hut-test.sqlite"],
    ["development", "mountain-hut.sqlite"],
  ])("uses the expected filename in %s", async (environment, filename) => {
    vi.stubEnv("NODE_ENV", environment);
    vi.stubEnv("DB_PATH", undefined);

    await loadDatabase();

    const expectedPath = fileURLToPath(
      new URL(`../../${filename}`, import.meta.url),
    );

    // Compare normalized paths recorded by the SQLite mock.
    expect(path.normalize(state.openedPaths[0])).toBe(
      path.normalize(expectedPath),
    );

    // Verify that the isolated database connection remains usable.
    await expect(db.getAsync("SELECT 1 AS value")).resolves.toEqual({
      value: 1,
    });
  });
});
