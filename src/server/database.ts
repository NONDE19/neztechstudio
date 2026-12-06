import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let database: DatabaseSync | undefined;

export function getDatabase(): DatabaseSync {
  if (database) return database;

  const configuredPath = process.env.DATABASE_PATH?.trim();
  const databasePath =
    configuredPath || path.join(process.cwd(), "data", "reelforge.sqlite");
  mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

  database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS render_jobs (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
  `);

  return database;
}

export function closeDatabase(): void {
  database?.close();
  database = undefined;
}
