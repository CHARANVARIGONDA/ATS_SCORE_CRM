import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { createAuthRouter } from "./routes/auth.js";
import { createAnalyzeRouter } from "./routes/analyze.js";
import { publicRolesRouter, adminRolesRouter } from "./routes/roles.js";
import crmRouter from "./routes/crm.js";
import { requireCsrf } from "./middleware/csrf.js";

export function createApp(deps = {}) {
  const app = express();
  const logger = deps.logger || ((entry) => console.log(JSON.stringify(entry)));

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CLIENT_URL || "http://localhost:5173",
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  if (deps.waitForReady) {
    app.use(async (_req, _res, next) => {
      try {
        await deps.waitForReady();
        next();
      } catch (err) {
        next(err);
      }
    });
  }

  // Structured server logs (never log passwords, OTPs, or secrets)
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      if (process.env.NODE_ENV !== "test" || deps.logger) {
        logger({
          ts: new Date().toISOString(),
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          ms: Date.now() - start,
        });
      }
    });
    next();
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({ ok: true, service: "ats-resume-analyzer" });
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ ok: true, service: "ats-resume-analyzer" });
  });

  app.use("/api/auth", createAuthRouter({ disableRateLimit: deps.disableRateLimit }));
  app.use("/api/analyze", createAnalyzeRouter(deps));
  app.use("/api/roles", publicRolesRouter);
  app.use("/api/crm/roles", requireCsrf, adminRolesRouter);
  app.use("/api/crm", requireCsrf, crmRouter);

  // Safe error handler — never leaks stack traces
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.code === "LIMIT_FILE_SIZE" ? 400 : 500);
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "File exceeds the 5 MB maximum size limit."
        : err.type === "entity.parse.failed"
          ? "Invalid JSON request body."
          : status >= 500
            ? "Internal server error."
            : err.message || "Request failed.";
    res.status(status).json({ error: message });
  });

  return app;
}
