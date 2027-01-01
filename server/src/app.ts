import express from "express";
import type { Request, Response, NextFunction } from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import venueRoutes from "./routes/venueRoutes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

app.use((req, res, next) => {
  console.log(`[SERVER] Request received: ${req.method} ${req.originalUrl}`);
  next();
});

// Same-origin only unless CORS_ORIGIN lists allowed origins (comma-separated)
const corsOrigins = (process.env.CORS_ORIGIN ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
if (corsOrigins.length > 0) {
  app.use(cors({ origin: corsOrigins }));
}

app.use(express.json({ limit: "1mb" }));

// --- Serve Frontend Static Files ---
const frontendDistPath = path.resolve(__dirname, "../../public_html"); // Relative to server/src
app.use(express.static(frontendDistPath));

// --- API Routes ---
app.get("/api/health", (req: Request, res: Response) => {
  res.status(200).json({ status: "ok", message: "Server is healthy" });
});

app.use("/api/venues", venueRoutes);

// --- Fallback for SPA Routing ---
// Serve index.html for any non-API routes that don't match static files
app.get("/*fallback", (req: Request, res: Response) => {
  // Check if it looks like an API call gone wrong
  if (req.originalUrl.startsWith("/api/")) {
    res.status(404).json({ message: "API endpoint not found." });
    return;
  }
  // Otherwise, serve the frontend app
  res.sendFile(path.resolve(frontendDistPath, "index.html"));
});

const CLIENT_ERROR_MESSAGES: Record<number, string> = {
  400: "Malformed request.",
  404: "Not found.",
  413: "Request body is too large.",
  415: "Unsupported request encoding.",
};

// Global error handler: never expose internal error details to clients
app.use(
  (
    err: Error & { status?: number },
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = err.status ?? 500;
    const clientMessage = CLIENT_ERROR_MESSAGES[status];
    if (clientMessage) {
      res.status(status).json({ message: clientMessage });
      return;
    }
    // Only the stack: body-parser errors carry the raw body, which holds PINs
    console.error(err.stack);
    res.status(500).json({ message: "Something went wrong!" });
  },
);

export default app;
