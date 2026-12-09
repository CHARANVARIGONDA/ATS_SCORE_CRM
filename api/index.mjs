import { createApp } from "../server/src/app.js";
import { initDatabase } from "../server/src/db/pool.js";

let readyPromise = null;

function ensureReady() {
  if (!readyPromise) {
    readyPromise = initDatabase().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

const app = createApp({
  waitForReady: ensureReady,
});

export default async function handler(req, res) {
  try {
    return await app(req, res);
  } catch (err) {
    console.error("Serverless handler error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || "Serverless function error" });
    }
  }
}
