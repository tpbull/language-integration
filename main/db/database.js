import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_DB_PATH = 'main/data/lif.db';
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

/**
 * Initialize and return a SQLite DatabaseSync connection with schema applied.
 * @param {string} [dbPath] - File path or ':memory:'. Defaults to process.env.DB_PATH or main/data/lif.db.
 * @returns {DatabaseSync}
 */
export function initDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
    const isMemory = dbPath === ':memory:';
    const resolvedPath = isMemory ? ':memory:' : path.resolve(PROJECT_ROOT, dbPath);

    if (!isMemory) {
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    const db = new DatabaseSync(resolvedPath);
    db.exec('PRAGMA foreign_keys = ON;');
    if (!isMemory) {
        db.exec('PRAGMA journal_mode = WAL;');
    }

    const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
    db.exec(schemaSql);

    return db;
}

export { PROJECT_ROOT, DEFAULT_DB_PATH };
