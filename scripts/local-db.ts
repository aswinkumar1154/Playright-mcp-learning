/**
 * Local PostgreSQL without Docker: runs a real PostgreSQL server (embedded-postgres binaries)
 * bound to 127.0.0.1, storing data under .local/pgdata. Stop with Ctrl+C.
 *
 *   npm run db:local          start (initialises on first run)
 *   npm run db:local:stop     stop a cluster left running in the background
 *   npm run db:local -- --reset   delete the local data directory first (asks no questions; local demo data only)
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { PROJECT_ROOT } from "../src/config/index.js";

const dataDir = path.join(PROJECT_ROOT, ".local", "pgdata");
const port = Number(process.env.LOCAL_PG_PORT ?? 5432);
const user = "showcase";
const password = "showcase_local_only";

if (process.argv.includes("--stop")) {
  // Stops a cluster left running (e.g. after a terminal was closed without Ctrl+C).
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const binaries = (await import(`@embedded-postgres/${platform}-${process.arch}`)) as { pg_ctl: string };
  if (!existsSync(path.join(dataDir, "postmaster.pid"))) {
    console.log("[db:local] not running");
    process.exit(0);
  }
  const r = spawnSync(binaries.pg_ctl, ["stop", "-D", dataDir, "-m", "fast"], { stdio: "inherit", shell: false });
  if (r.status === 0) process.exit(0);
  // The postmaster was killed abruptly but child processes still hold the port: end only this project's postgres processes.
  console.log("[db:local] pg_ctl could not stop the cluster; ending orphaned postgres processes started from this project");
  const binDir = path.dirname(binaries.pg_ctl);
  const fallback =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object { $_.CommandLine -like '*${binDir.replace(/\\/g, "/").replace(/'/g, "''")}*' -or $_.CommandLine -like '*${binDir.replace(/'/g, "''")}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`
          ],
          { stdio: "inherit", shell: false }
        )
      : spawnSync("pkill", ["-f", binDir], { stdio: "inherit", shell: false });
  await rm(path.join(dataDir, "postmaster.pid"), { force: true });
  process.exit(fallback.status ?? 1);
}

if (process.argv.includes("--reset") && existsSync(dataDir)) {
  if (!dataDir.startsWith(path.join(PROJECT_ROOT, ".local"))) throw new Error("Refusing to delete outside .local");
  await rm(dataDir, { recursive: true, force: true });
  console.log(`[db:local] removed ${path.relative(PROJECT_ROOT, dataDir)}`);
}

const server = new EmbeddedPostgres({
  databaseDir: dataDir,
  user,
  password,
  port,
  persistent: true,
  authMethod: "scram-sha-256",
  // Without these, Windows initdb inherits the console code page (e.g. WIN1252) and rejects non-Latin text.
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  onLog: () => undefined,
  onError: (e) => console.error("[postgres]", e instanceof Error ? e.message : String(e).trim())
});

const firstRun = !existsSync(path.join(dataDir, "PG_VERSION"));
if (firstRun) {
  console.log("[db:local] initialising cluster (first run)…");
  await server.initialise();
}
await server.start();

const admin = new pg.Client({ host: "127.0.0.1", port, user, password, database: "postgres" });
await admin.connect();
const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname='showcase'");
if (!exists.rowCount) await admin.query("CREATE DATABASE showcase ENCODING 'UTF8' TEMPLATE template0");
const enc = await admin.query("SELECT pg_encoding_to_char(encoding) AS e FROM pg_database WHERE datname='showcase'");
if (enc.rows[0].e !== "UTF8") console.warn(`[db:local] WARNING: database encoding is ${enc.rows[0].e}; run 'npm run db:local:reset' to recreate it as UTF8.`);
await admin.end();

console.log(`[db:local] PostgreSQL ready at postgres://${user}:***@127.0.0.1:${port}/showcase (schema is applied by the API on start)`);

const stop = async () => {
  console.log("\n[db:local] stopping…");
  await server.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => undefined, 1 << 30);
