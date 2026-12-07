import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";

import { db } from "@norish/db";
import { resolveExistingWorkspacePath } from "@norish/shared-server/lib/workspace-paths";
import { dbLogger } from "@norish/shared-server/logger";

const MIGRATIONS_RELATIVE_PATH = path.join("packages", "db", "src", "migrations");
// Downstream (weekly dinners): its own folder and journal table, applied after upstream's, so an
// upstream migration is never skipped for being older than a downstream one.
const DOWNSTREAM_MIGRATIONS_RELATIVE_PATH = path.join(
  "packages",
  "db",
  "src",
  "migrations-weekly-menu"
);
const DOWNSTREAM_MIGRATIONS_TABLE = "__downstream_migrations";
const JOURNAL_FILENAME = path.join("meta", "_journal.json");

export function resolveMigrationsFolder(startDir = process.cwd()): string {
  const migrationsFolder = resolveExistingWorkspacePath(MIGRATIONS_RELATIVE_PATH, startDir);
  const journalPath = path.join(migrationsFolder, JOURNAL_FILENAME);

  if (!fs.existsSync(journalPath)) {
    throw new Error(`Unable to locate Drizzle migrations journal from ${startDir}`);
  }

  return migrationsFolder;
}

export function resolveDownstreamMigrationsFolder(startDir = process.cwd()): string {
  return resolveExistingWorkspacePath(DOWNSTREAM_MIGRATIONS_RELATIVE_PATH, startDir);
}

export async function runMigrations(): Promise<void> {
  dbLogger.info("Checking and applying DB migrations...");

  try {
    await migrate(db, { migrationsFolder: resolveMigrationsFolder() });
    await migrate(db, {
      migrationsFolder: resolveDownstreamMigrationsFolder(),
      migrationsTable: DOWNSTREAM_MIGRATIONS_TABLE,
    });
    dbLogger.info("Migrations complete");
  } catch (err) {
    dbLogger.error({ err }, "Migration failed");
    throw err;
  }
}
