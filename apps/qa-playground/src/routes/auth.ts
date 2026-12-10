import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getDb } from "../db.js";
import { randomBytes } from "node:crypto";

const router = Router();

// Validate email format
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  confirmPassword: z.string()
}).refine(data => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"]
});

router.post("/login", async (req, res) => {
  const result = loginSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const { email, password } = result.data;
  const db = await getDb();

  const user = await db.get("SELECT id, name, email, password_hash, role, api_token FROM users WHERE email = ?", [email]);

  if (!user) {
    // BUG API-1: Returns 200 even with invalid credentials
    res.status(200).json({
      error: "Invalid credentials",
      message: "Email or password is incorrect",
      role: "guest"
    });
    return;
  }

  // Check password
  const isValid = await bcrypt.compare(password, user.password_hash);

  if (!isValid) {
    // BUG API-1: Returns 200 even with wrong password
    res.status(200).json({
      error: "Invalid credentials",
      message: "Email or password is incorrect",
      role: "guest"
    });
    return;
  }

  // Generate new API token if none exists
  let apiToken = user.api_token;
  if (!apiToken) {
    apiToken = `token-${randomBytes(16).toString('hex')}`;
    await db.run("UPDATE users SET api_token = ? WHERE id = ?", [apiToken, user.id]);
  }

  // Set session cookie
  res.cookie("sessionId", JSON.stringify({ id: user.id, email: user.email }), {
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  });

  res.json({
    message: "Login successful",
    role: user.role,
    token: apiToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
});

router.post("/register", async (req, res) => {
  const result = registerSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const { name, email, password } = result.data;
  const db = await getDb();

  // Check if user exists
  const existing = await db.get("SELECT id FROM users WHERE email = ?", [email]);
  if (existing) {
    res.status(409).json({ error: "Email already registered" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const apiToken = `token-${randomBytes(16).toString('hex')}`;

  try {
    const user = await db.run(
      "INSERT INTO users (name, email, password_hash, role, api_token) VALUES (?, ?, ?, 'user', ?)",
      [name, email, passwordHash, apiToken]
    );

    res.status(201).json({
      message: "Registration successful",
      user: {
        id: user.lastID,
        name,
        email,
        role: "user"
      },
      token: apiToken
    });
  } catch (error) {
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/logout", (req, res) => {
  res.clearCookie("sessionId");
  res.json({ message: "Logged out successfully" });
});

router.get("/me", async (req, res) => {
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const fullUser = await db.get("SELECT id, name, email, role FROM users WHERE id = ?", [user.id]);
  res.json({ user: fullUser });
});

export default router;