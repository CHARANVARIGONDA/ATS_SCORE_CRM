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

export default function handler(req, res) {
  return app(req, res);
}
