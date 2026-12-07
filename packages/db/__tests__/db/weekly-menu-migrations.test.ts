// @vitest-environment node
/**
 * Downstream weekly-menu migration track: its own folder and journal table, run after upstream's.
 * Fresh install, and an upgrade of a database left by upstream v0.27.0-beta (journal entries 0-86).
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestDatabase, dropTestDatabase, generateTestDbName } from "../helpers/db-setup";

const here = path.dirname(fileURLToPath(import.meta.url));
const upstream = path.resolve(here, "../../src/migrations");
const downstream = path.resolve(here, "../../src/migrations-weekly-menu");
const DOWNSTREAM_TABLE = "__downstream_migrations";
// The last migration upstream v0.27.0-beta shipped; everything after it arrived in 0.28.
const LAST_0_27_TAG = "0086_extra_nutrients";

const names: string[] = [];
const open: pg.Pool[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((pool) => pool.end()));
  await Promise.all(names.splice(0).map((name) => dropTestDatabase(name)));
});

async function blankDatabase() {
  const name = generateTestDbName("weekly_menu_migrations");

  names.push(name);
  const pool = new pg.Pool({ connectionString: await createTestDatabase(name) });

  open.push(pool);

  return { pool, db: drizzle(pool) };
}

/** A copy of the upstream folder with the journal cut after v0.27's last migration. */
function upstream027Folder() {
  const folder = mkdtempSync(path.join(tmpdir(), "norish-0.27-"));

  cpSync(upstream, folder, { recursive: true });
  const journalPath = path.join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  const cut = journal.entries.findIndex((e: { tag: string }) => e.tag === LAST_0_27_TAG);

  journal.entries = journal.entries.slice(0, cut + 1);
  writeFileSync(journalPath, JSON.stringify(journal));

  return folder;
}

const applyDownstream = (db: ReturnType<typeof drizzle>) =>
  migrate(db, { migrationsFolder: downstream, migrationsTable: DOWNSTREAM_TABLE });
const count = async (pool: pg.Pool, table: string) =>
  Number((await pool.query(`SELECT count(*) FROM drizzle.${table}`)).rows[0].count);

// Applying ~100 migrations on a CI runner takes well over the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

describe("weekly menu migrations", () => {
  it("fresh install: upstream then downstream, each in its own journal, rerun is a no-op", async () => {
    const { pool, db } = await blankDatabase();

    await migrate(db, { migrationsFolder: upstream });
    await applyDownstream(db);
    await applyDownstream(db);

    const upstreamEntries = JSON.parse(
      readFileSync(path.join(upstream, "meta/_journal.json"), "utf8")
    ).entries.length;

    expect(await count(pool, "__drizzle_migrations")).toBe(upstreamEntries);
    expect(await count(pool, DOWNSTREAM_TABLE)).toBe(1);
    expect(
      (await pool.query("SELECT to_regclass('public.weekly_menu_items') AS t")).rows[0].t
    ).toBe("weekly_menu_items");
  });

  it("upgrade from v0.27.0-beta: data kept, upstream's later migrations all applied, downstream after", async () => {
    const { pool, db } = await blankDatabase();

    await migrate(db, { migrationsFolder: upstream027Folder() });
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified") VALUES ('u1','Ada','ada@example.com',true)`
    );
    const before = await count(pool, "__drizzle_migrations");

    await migrate(db, { migrationsFolder: upstream });
    await applyDownstream(db);

    expect(await count(pool, "__drizzle_migrations")).toBeGreaterThan(before);
    expect((await pool.query(`SELECT name FROM "user" WHERE id='u1'`)).rows).toEqual([
      { name: "Ada" },
    ]);
    // Every upstream migration after v0.27 ran (none skipped), including the households ones the new table references.
    expect((await pool.query("SELECT to_regclass('public.households') AS t")).rows[0].t).toBe(
      "households"
    );
    expect(await count(pool, DOWNSTREAM_TABLE)).toBe(1);
  });

  it("v0.28 install (upstream fully applied, with data): downstream applies alone and leaves upstream's journal untouched", async () => {
    const { pool, db } = await blankDatabase();

    await migrate(db, { migrationsFolder: upstream });
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified") VALUES ('u1','Ada','ada@example.com',true)`
    );
    const upstreamBefore = await count(pool, "__drizzle_migrations");

    await applyDownstream(db);

    expect(await count(pool, "__drizzle_migrations")).toBe(upstreamBefore);
    expect(await count(pool, DOWNSTREAM_TABLE)).toBe(1);
    expect((await pool.query(`SELECT name FROM "user" WHERE id='u1'`)).rows).toEqual([
      { name: "Ada" },
    ]);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM pg_constraint WHERE conname = 'weekly_menu_items_household_week_recipe_key'"
        )
      ).rowCount
    ).toBe(1);
  });
});
