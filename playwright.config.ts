import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
export const FAKE_CANVAS_PORT = 4010;
export const FAKE_LTI_PORT = 4020;
export const FAKE_CANVAS_TOKEN = "e2e-canvas-token-0001";
export const MAGIC_LINK_FILE = ".tmp/e2e-magic-link.txt";
export const E2E_INSTRUCTOR = "instructor@example.com";
const TEST_DB =
  process.env.TEST_DATABASE_URL ?? "postgresql://switchback:switchback@localhost:5432/switchback_test";

const env = {
  DATABASE_URL: TEST_DB,
  DIRECT_URL: TEST_DB,
  AUTH_URL: `http://localhost:${PORT}`,
  AUTH_TRUST_HOST: "true",
  AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else",
  INSTRUCTOR_EMAILS: E2E_INSTRUCTOR,
  EMAIL_SERVER: "",
  MAGIC_LINK_FILE,
  E2E_TEST_HOOKS: "1",
  ENCRYPTION_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
};

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // A stand-in Canvas for the "Send to Canvas" tests.
      command: `node e2e/support/fake-canvas.mjs`,
      url: `http://localhost:${FAKE_CANVAS_PORT}/_health`,
      reuseExistingServer: false,
      env: { FAKE_CANVAS_PORT: String(FAKE_CANVAS_PORT) },
    },
    {
      // A stand-in LMS for the LTI 1.3 tests.
      command: `node e2e/support/fake-lti.mjs`,
      url: `http://localhost:${FAKE_LTI_PORT}/_health`,
      reuseExistingServer: false,
      env: { FAKE_LTI_PORT: String(FAKE_LTI_PORT), FAKE_LTI_TOOL: `http://localhost:${PORT}` },
    },
    {
      // Applies migrations to the test database, reseeds the demo lesson, then serves the production build.
      command: `npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx prisma/seed-e2e.ts && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env,
    },
  ],
});
