import express from "express";
import cookieParser from "cookie-parser";
import { z } from "zod";
import authRoutes from "./routes/auth.js";
import productsRoutes from "./routes/products.js";
import cartRoutes from "./routes/cart.js";
import checkoutRoutes from "./routes/checkout.js";
import adminRoutes from "./routes/admin.js";
import { getDb, initDb, getDbPath, closeDb } from "./db.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Environment configuration
const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3020),
  QA_PLAYGROUND_DB_PATH: z.string().optional()
});

const env = envSchema.parse(process.env);
const PORT = env.PORT;

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve static files for frontend
app.use(express.static(path.join(__dirname, "../../public")));

// Health check endpoint (required)
app.get("/health", async (_req, res) => {
  try {
    const db = await getDb();
    const tables = await db.all(`
      SELECT name FROM sqlite_master
      WHERE type='table' AND name IN ('users', 'products', 'orders', 'order_items', 'categories', 'addresses')
    `);

    const isConnected = tables.length === 6;

    res.json({
      status: isConnected ? "healthy" : "degraded",
      database: isConnected ? "connected" : "disconnected",
      tables: tables.map(t => t.name),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: "unhealthy",
      error: (error as Error).message,
      timestamp: new Date().toISOString()
    });
  }
});

// Root redirect
app.get("/", (_req, res) => {
  res.redirect("/login");
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/products", productsRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/checkout", checkoutRoutes);
app.use("/api/admin", adminRoutes);

// API proxy endpoint for Studio integration
app.use("/api", (req, res, next) => {
  // This handles the direct API access layer
  next();
});

// Frontend routes (for SPA)
app.get("/login", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/register", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/products", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/cart", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/checkout", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/orders", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/profile", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "../../public/index.html"));
});

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[server] Error:", err);
  res.status(500).json({ error: "Internal server error", message: err.message });
});

// Initialize database and start server
async function start() {
  console.log("[server] Initializing QA Playground application...");

  process.env.QA_PLAYGROUND_DB_PATH = env.QA_PLAYGROUND_DB_PATH || getDbPath();

  try {
    await initDb("schema");
    console.log("[server] Database schema initialized");
  } catch (error) {
    console.log("[server] Database may already exist or schema error:", (error as Error).message);
  }

  // Check if we need to seed
  const db = await getDb();
  const userCount = await db.get("SELECT COUNT(*) as count FROM users");

  if (userCount.count === 0) {
    console.log("[server] Seeding database...");
    await initDb("seed");
    console.log("[server] Database seeded");
  }

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`[server] QA Playground listening on http://127.0.0.1:${PORT}`);
    console.log(`[server] Health check: http://127.0.0.1:${PORT}/health`);
    console.log(`[server] API base: http://127.0.0.1:${PORT}/api`);
  });
}

start().catch(error => {
  console.error("[server] Failed to start:", error);
  process.exit(1);
});

export default app;