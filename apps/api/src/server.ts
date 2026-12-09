import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { loadConfig } from "../../../src/config/index.js";
import { closePool, migrate, waitForDatabase } from "../../../src/framework/db/pool.js";
import { shopRouter } from "./routes/shop.js";
import { createStudioServices, studioRouter } from "./routes/studio.js";

export function allowedOrigins(webBaseUrl: string): string[] {
  const u = new URL(webBaseUrl);
  const port = u.port ? `:${u.port}` : "";
  return [`${u.protocol}//localhost${port}`, `${u.protocol}//127.0.0.1${port}`];
}

async function main() {
  const cfg = loadConfig();
  await waitForDatabase();
  await migrate();

  const services = createStudioServices();
  await services.jobs.recoverOrphans();

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: allowedOrigins(cfg.WEB_BASE_URL), allowedHeaders: ["Content-Type", "Authorization", "X-Test-Run-Id"] }));
  app.use(express.json({ limit: "1mb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(shopRouter());
  app.use("/api/studio", studioRouter(services));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string })?.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON body" });
    if ((err as { type?: string })?.type === "entity.too.large") return res.status(413).json({ error: "Request body too large" });
    console.error("[api] unhandled error:", (err as Error)?.message);
    return res.status(500).json({ error: "Internal error" });
  });

  const server = app.listen(cfg.PORT, cfg.API_HOST, () => console.log(`Studio API listening on http://${cfg.API_HOST}:${cfg.PORT}`));
  const shutdown = async () => {
    server.close();
    await services.recorder.shutdown();
    await closePool();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[api] failed to start:", (err as Error).message);
  process.exit(1);
});
