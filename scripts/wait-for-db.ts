import { closePool, waitForDatabase } from "../src/framework/db/pool.js";

// Used by `npm run dev:all` so the API starts only after the local database accepts connections.
await waitForDatabase(60, 1000);
await closePool();
console.log("[wait-for-db] database is reachable");
