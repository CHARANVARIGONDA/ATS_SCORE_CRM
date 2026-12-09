import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60000,
  use: {
    baseURL: "http://localhost:5174",
    headless: true,
  },
  webServer: [
    {
      command: "npm --prefix server run start",
      port: 5001,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        PORT: "5001",
        NODE_ENV: "test",
        CLIENT_URL: "http://localhost:5174",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: "2525",
        SMTP_SECURE: "false",
        SMTP_USER: "",
        SMTP_PASS: "",
      },
    },
    {
      command: "npm --prefix client run dev",
      port: 5174,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        CLIENT_PORT: "5174",
        API_PROXY_TARGET: "http://localhost:5001",
      },
    },
  ],
});
