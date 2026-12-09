import "dotenv/config";
import { createApp } from "./app.js";
import { initDatabase } from "./db/pool.js";

const PORT = Number(process.env.PORT || 5000);

const dbReady = initDatabase().catch((err) => {
  console.error("Failed to initialize database:", err.message);
  process.exit(1);
});

const app = createApp({
  waitForReady: () => dbReady,
});

app.listen(PORT, () => {
  console.log(`ATS Resume Analyzer & CRM server running on http://localhost:${PORT}`);
});
