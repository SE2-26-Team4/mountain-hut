import { execFile } from 'node:child_process';

import {
  copyFile,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

// Allow child-process execution to be awaited.
const execFileAsync = promisify(execFile);

// Locate the server directory relative to this test file.
const serverDirectory = fileURLToPath(
  new URL('../../', import.meta.url),
);

// Initialization must report the expected schema path when the file is missing.
it('rejects initialization when the SQL schema file is missing', async () => {
  const temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), 'mountain-hut-missing-schema-test-'),
  );

  try {
    // Resolve filesystem aliases before comparing absolute paths.
    const resolvedDirectory = await realpath(temporaryDirectory);

    // Copy the database module without copying its SQL schema.
    await copyFile(
      path.join(serverDirectory, 'db.js'),
      path.join(resolvedDirectory, 'db.js'),
    );

    // Keep the copied database module running as an ES module.
    await writeFile(
      path.join(resolvedDirectory, 'package.json'),
      JSON.stringify({ type: 'module' }),
    );

    // Reuse the server's installed dependencies in the temporary directory.
    await symlink(
      path.join(serverDirectory, 'node_modules'),
      path.join(resolvedDirectory, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    // Define the isolated script location and the missing schema's expected path.
    const scriptPath = path.join(
      resolvedDirectory,
      'check-schema.mjs',
    );

    const expectedSchemaPath = path.join(
      resolvedDirectory,
      'mountain-hut-schema.sql',
    );

    // Create a script that reports initialization errors and closes the database.
    await writeFile(
      scriptPath,
      `
        import database, {
          initializeDatabase,
        } from './db.js';

        try {
          try {
            await initializeDatabase();
          } catch (error) {
            process.stdout.write(error.message);
          }
        } finally {
          await new Promise((resolve, reject) => {
            database.close((error) => {
              if (error) {
                reject(error);
                return;
              }

              resolve();
            });
          });
        }
      `,
    );

    // Run the check in a separate process with a dedicated test database.
    const { stdout } = await execFileAsync(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DB_PATH: path.join(resolvedDirectory, 'test.sqlite'),
        SEED_DEMO_ACCOUNTS: 'false',
      },
      timeout: 10000,
    });

    expect(stdout).toBe(`Database schema file not found: ${expectedSchemaPath}`);
  } finally {
    // Remove the temporary files and database even if the check fails.
    await rm(temporaryDirectory, {
      recursive: true,
      force: true,
    });
  }
}, 15000);

// The checked-in SQL file must also work independently of db.js on a fresh DB.
it('defines the same menu table and constraints in the SQL schema file', async () => {
  const { readFile } = await import('node:fs/promises');
  const sqlite3 = (await import('sqlite3')).default;
  const schema = await readFile(
    path.join(serverDirectory, 'mountain-hut-schema.sql'), 'utf8',
  );
  const connection = new sqlite3.Database(':memory:');
  const exec = (statement) => new Promise((resolve, reject) =>
    connection.exec(statement, (error) => error ? reject(error) : resolve()));
  const get = (statement) => new Promise((resolve, reject) =>
    connection.get(statement, (error, row) => error ? reject(error) : resolve(row)));
  try {
    await exec(schema);
    await exec(`INSERT INTO meal_slots (slot_date, name, start_time, end_time)
      VALUES ('2099-01-01', 'Lunch', '12:00', '13:00')`);
    await exec(`INSERT INTO meal_slot_menus (slot_id, content)
      VALUES (1, 'Soup')`);
    expect(await get('SELECT content FROM meal_slot_menus')).toEqual({ content: 'Soup' });
    await expect(exec('INSERT INTO meal_slot_menus (slot_id) VALUES (1)'))
      .rejects.toThrow();
    await expect(exec('INSERT INTO meal_slot_menus (slot_id) VALUES (999)'))
      .rejects.toThrow();

    await exec(`INSERT INTO users (full_name, email, password_hash, role)
      VALUES ('Waiting Hiker', 'waiting@example.com', 'hash', 'hiker')`);
    await exec(`INSERT INTO dining_tables (name, seat_count)
      VALUES ('Table 1', 4)`);
    await exec(`INSERT INTO waiting_list_requests
      (hiker_id, booking_date, slot_id, party_size, dietary_requirements,
       special_requests, request_order, status, offer_deadline)
      VALUES (1, '2099-01-01', 1, 2, 'Vegetarian', 'Near a window', 1, 'offered',
       '2099-01-01T11:00:00Z')`);
    await exec(`INSERT INTO waiting_list_table_allocations
      (request_id, table_id, seats_reserved)
      VALUES (1, 1, 2)`);
    expect(await get(`SELECT status, offer_deadline, special_requests
      FROM waiting_list_requests WHERE id = 1`)).toEqual({
      status: 'offered',
      offer_deadline: '2099-01-01T11:00:00Z',
      special_requests: 'Near a window',
    });
    expect(await get(`SELECT seats_reserved
      FROM waiting_list_table_allocations WHERE request_id = 1`)).toEqual({
      seats_reserved: 2,
    });
    await expect(exec(`INSERT INTO waiting_list_requests
      (hiker_id, booking_date, slot_id, party_size, request_order, status)
      VALUES (1, '2099-01-01', 1, 0, 2, 'waiting')`)).rejects.toThrow();
    await expect(exec(`INSERT INTO waiting_list_requests
      (hiker_id, booking_date, slot_id, party_size, request_order, special_requests)
      VALUES (1, '2099-01-01', 1, 2, 2, '${'x'.repeat(1001)}')`)).rejects.toThrow();
    await expect(exec(`INSERT INTO waiting_list_table_allocations
      (request_id, table_id, seats_reserved)
      VALUES (999, 1, 1)`)).rejects.toThrow();
  } finally {
    await new Promise((resolve, reject) => connection.close((error) =>
      error ? reject(error) : resolve()));
  }
});

it('rejects an older schema without changing its reservations', async () => {
  const temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), 'mountain-hut-waiting-list-migration-test-'),
  );

  try {
    const resolvedDirectory = await realpath(temporaryDirectory);
    await copyFile(
      path.join(serverDirectory, 'db.js'),
      path.join(resolvedDirectory, 'db.js'),
    );
    await copyFile(
      path.join(serverDirectory, 'mountain-hut-schema.sql'),
      path.join(resolvedDirectory, 'mountain-hut-schema.sql'),
    );
    await writeFile(
      path.join(resolvedDirectory, 'package.json'),
      JSON.stringify({ type: 'module' }),
    );
    await symlink(
      path.join(serverDirectory, 'node_modules'),
      path.join(resolvedDirectory, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    const scriptPath = path.join(resolvedDirectory, 'check-existing-database.mjs');
    await writeFile(
      scriptPath,
      `
        import fs from 'node:fs';
        import sqlite3 from 'sqlite3';

        const path = process.env.DB_PATH;
        const legacyDatabase = new sqlite3.Database(path);
        const execLegacy = (sql) => new Promise((resolve, reject) =>
          legacyDatabase.exec(sql, (error) => error ? reject(error) : resolve()));
        const closeLegacy = () => new Promise((resolve, reject) =>
          legacyDatabase.close((error) => error ? reject(error) : resolve()));

        await execLegacy('PRAGMA foreign_keys = ON');
        await execLegacy(fs.readFileSync(
          new URL('./mountain-hut-schema.sql', import.meta.url),
          'utf8',
        ));
        await execLegacy(
          'DROP TABLE waiting_list_table_allocations; DROP TABLE waiting_list_requests;',
        );
        await execLegacy(\`
          INSERT INTO users (full_name, email, password_hash, role)
          VALUES ('Existing Hiker', 'existing@example.com', 'existing-hash', 'hiker');
          INSERT INTO meal_slots (slot_date, name, start_time, end_time)
          VALUES ('2099-01-01', 'Lunch', '12:00', '13:00');
          INSERT INTO dining_tables (name, seat_count) VALUES ('Table 1', 4);
          INSERT INTO bookings
            (hiker_id, booking_date, slot_id, party_size, dietary_requirements)
          VALUES (1, '2099-01-01', 1, 2, 'Vegetarian');
          INSERT INTO booking_table_allocations (booking_id, table_id, seats_reserved)
          VALUES (1, 1, 2);
        \`);
        await closeLegacy();

        const database = await import('./db.js');
        let initializationError;
        try {
          await database.initializeDatabase();
        } catch (error) {
          initializationError = error.message;
        }

        const booking = await database.getAsync(
          'SELECT id, hiker_id AS hikerId, party_size AS partySize, dietary_requirements AS dietaryRequirements FROM bookings WHERE id = 1',
        );
        const allocation = await database.getAsync(
          'SELECT booking_id AS bookingId, table_id AS tableId, seats_reserved AS seatsReserved FROM booking_table_allocations WHERE booking_id = 1',
        );
        const tables = await database.allAsync(
          \`SELECT name FROM sqlite_master
           WHERE type = 'table'
             AND name IN ('waiting_list_requests', 'waiting_list_table_allocations')
           ORDER BY name\`,
        );
        const foreignKeyViolations = await database.allAsync(
          'PRAGMA foreign_key_check',
        );

        process.stdout.write('INITIALIZATION_RESULT:' + JSON.stringify({
          initializationError,
          booking,
          allocation,
          tables: tables.map(({ name }) => name),
          foreignKeyViolations,
        }));

        await new Promise((resolve, reject) =>
          database.default.close((error) => error ? reject(error) : resolve()));
      `,
    );

    const { stdout } = await execFileAsync(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DB_PATH: path.join(resolvedDirectory, 'existing.sqlite'),
      },
      timeout: 10000,
    });
    const resultLine = stdout.match(/INITIALIZATION_RESULT:(\{.*\})/);
    expect(resultLine).not.toBeNull();
    expect(JSON.parse(resultLine[1])).toEqual({
      initializationError: 'Database schema is incomplete. Found 12 of 14 expected tables. Existing data was not modified.',
      booking: {
        id: 1,
        hikerId: 1,
        partySize: 2,
        dietaryRequirements: 'Vegetarian',
      },
      allocation: { bookingId: 1, tableId: 1, seatsReserved: 2 },
      tables: [],
      foreignKeyViolations: [],
    });
  } finally {
    await rm(temporaryDirectory, {
      recursive: true,
      force: true,
    });
  }
}, 15000);
