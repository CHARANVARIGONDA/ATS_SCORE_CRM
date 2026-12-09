import "dotenv/config";
import { initDatabase, getPool } from "./pool.js";

async function main() {
  try {
    await initDatabase();
    console.log("Database schema & seed initialized successfully.");
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await getPool().end();
  }
}

main();
