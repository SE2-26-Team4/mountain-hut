import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sqlite3 from "sqlite3";

/* DATABASE TYPES */

/**
 * @typedef {string | number | null | Buffer} SqlValue
 */

/**
 * Query helpers available inside a transaction.
 *
 * @typedef {Object} TransactionQueries
 * @property {typeof runAsync} runAsync
 * @property {typeof getAsync} getAsync
 * @property {typeof allAsync} allAsync
 */

/* DATABASE CONFIGURATION */

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

const defaultDatabaseFile =
  process.env.NODE_ENV === "test"
    ? "mountain-hut-test.sqlite"
    : "mountain-hut.sqlite";

// Docker can override the path to use persistent storage.
const databasePath =
  process.env.DB_PATH ?? path.join(currentDirectory, defaultDatabaseFile);

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const schemaPath = path.join(currentDirectory, "mountain-hut-schema.sql");
const database = new sqlite3.Database(databasePath);

const baseTables = [
  "users",
  "meal_slots",
  "meal_slot_menus",
  "meal_slot_menu_details",
  "menu_images",
  "removed_demo_menu_images",
  "dining_tables",
  "slot_tables",
  "bookings",
  "booking_table_allocations",
  "schedule_copy_history",
  "password_reset_tokens",
];

const waitingListTables = [
  "waiting_list_requests",
  "waiting_list_table_allocations",
];

const waitingListMigration = `
  CREATE TABLE IF NOT EXISTS waiting_list_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hiker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    booking_date TEXT NOT NULL,
    slot_id INTEGER NOT NULL REFERENCES meal_slots(id) ON DELETE CASCADE,
    party_size INTEGER NOT NULL CHECK (party_size > 0),
    dietary_requirements TEXT NOT NULL DEFAULT '',
    request_order INTEGER NOT NULL CHECK (request_order > 0),
    status TEXT NOT NULL DEFAULT 'waiting'
      CHECK (status IN ('waiting', 'offered', 'accepted', 'expired', 'cancelled')),
    offer_deadline TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (booking_date, slot_id, request_order)
  );

  CREATE INDEX IF NOT EXISTS idx_waiting_list_requests_hiker
    ON waiting_list_requests(hiker_id, status);

  CREATE INDEX IF NOT EXISTS idx_waiting_list_requests_slot_order
    ON waiting_list_requests(booking_date, slot_id, status, request_order);

  CREATE TABLE IF NOT EXISTS waiting_list_table_allocations (
    request_id INTEGER NOT NULL
      REFERENCES waiting_list_requests(id) ON DELETE CASCADE,
    table_id INTEGER NOT NULL REFERENCES dining_tables(id),
    seats_reserved INTEGER NOT NULL CHECK (seats_reserved > 0),
    PRIMARY KEY (request_id, table_id)
  );

  CREATE INDEX IF NOT EXISTS idx_waiting_list_allocations_table
    ON waiting_list_table_allocations(table_id);
`;

/* DATABASE QUERY HELPERS */

/**
 * Executes a statement and returns its insertion/update metadata.
 *
 * @param {string} sql
 * @param {SqlValue[]} [parameters]
 * @returns {Promise<import('sqlite3').RunResult>}
 */
export function runAsync(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.run(sql, parameters, function (error) {
      if (error) {
        reject(error);
        return;
      }

      resolve(this);
    });
  });
}

/**
 * Returns all matching rows, or an empty array.
 * Row structure depends on the query and is described by the caller.
 *
 * @param {string} sql
 * @param {SqlValue[]} [parameters]
 * @returns {Promise<any[]>}
 */
export function allAsync(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.all(sql, parameters, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(rows);
    });
  });
}

/**
 * Returns the first matching row, or undefined.
 * Row structure depends on the query and is described by the caller.
 *
 * @param {string} sql
 * @param {SqlValue[]} [parameters]
 * @returns {Promise<any>}
 */
export function getAsync(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.get(sql, parameters, (error, row) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(row);
    });
  });
}

/**
 * Executes SQL statements without returning rows.
 *
 * @param {string} sql
 * @returns {Promise<void>}
 */
function execAsync(sql) {
  return new Promise((resolve, reject) => {
    database.exec(sql, (error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

/* TRANSACTION MANAGEMENT */

let transactionQueue = Promise.resolve();

/**
 * Runs a callback within a transaction.
 * Queues transactions on this connection and rolls back on failure.
 *
 * @template T
 * @param {(queries: TransactionQueries) => T | Promise<T>} callback
 * @returns {Promise<T>}
 */
export function withTransaction(callback) {
  const operation = transactionQueue.then(async () => {
    await execAsync("BEGIN IMMEDIATE");

    try {
      const result = await callback({
        runAsync,
        getAsync,
        allAsync,
      });

      await execAsync("COMMIT");

      return result;
    } catch (error) {
      try {
        await execAsync("ROLLBACK");
      } catch {
        // Preserve the original error if rollback also fails.
      }

      throw error;
    }
  });

  transactionQueue = operation.then(
    () => undefined,
    () => undefined,
  );

  return operation;
}

/* DATABASE INITIALIZATION */

/**
 * Creates a fresh schema or upgrades an existing complete schema.
 * Rejects a database containing only part of the base table set.
 *
 * @returns {Promise<void>}
 */
export async function initializeDatabase() {
  await runAsync("PRAGMA foreign_keys = ON");

  const expectedTables = [...baseTables, ...waitingListTables];
  const placeholders = expectedTables.map(() => "?").join(", ");

  const existingTables = await allAsync(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table'
       AND name IN (${placeholders})`,
    expectedTables,
  );

  if (existingTables.length === 0) {
    if (!fs.existsSync(schemaPath)) {
      throw new Error(`Database schema file not found: ${schemaPath}`);
    }

    const schema = fs.readFileSync(schemaPath, "utf8");

    await execAsync(schema);

    console.log("Mountain Hut database schema initialized.");

    return;
  }

  const baseTablePlaceholders = baseTables.map(() => "?").join(", ");
  const existingBaseTables = await allAsync(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table'
       AND name IN (${baseTablePlaceholders})`,
    baseTables,
  );

  if (existingBaseTables.length !== baseTables.length) {
    throw new Error(
      `Database schema is incomplete. Found ${existingBaseTables.length} of ${baseTables.length} expected base tables.`,
    );
  }

  await withTransaction(() => execAsync(waitingListMigration));

  const migratedTables = await allAsync(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table'
       AND name IN (${placeholders})`,
    expectedTables,
  );

  if (migratedTables.length !== expectedTables.length) {
    throw new Error(
      `Database schema is incomplete. Found ${migratedTables.length} of ${expectedTables.length} expected tables after migration.`,
    );
  }

  if (existingTables.length < expectedTables.length) {
    console.log("Mountain Hut database schema migrated.");
    return;
  }

  console.log("Mountain Hut database schema is ready.");
}

export default database;
