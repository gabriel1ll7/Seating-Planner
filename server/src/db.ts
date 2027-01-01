import "dotenv/config"; // Must run before DATABASE_URL is read below
import { Pool } from "pg";
import type { QueryResultRow } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("Error: DATABASE_URL is not set in the environment variables.");
  console.error(
    "Please ensure you have a .env file in the /server directory with DATABASE_URL defined.",
  );
  console.error(
    'Example: DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE_NAME"',
  );
}

const pool = new Pool({
  connectionString: databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (err) => {
  console.error(
    "Unexpected error on idle client in PostgreSQL pool:",
    err.message,
  );
});

export default {
  query: <T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) =>
    pool.query<T>(text, params),
  getPool: () => pool, // Exporting the pool instance itself if needed elsewhere
};
