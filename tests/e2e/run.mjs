/**
 * Repo e2e runner: health-checks both dev servers, then runs each
 * suite in tests/e2e/*.spec.mjs with `node` and reports pass/fail
 * per suite.
 *
 * Suites are plain Node scripts (see helpers.mjs): @playwright/test
 * is not installed, and `pnpm install` must not be run in this repo
 * (it can wipe the manually-seeded Prisma engines), so there is no
 * `playwright test` runner here. playwright.config.ts exists for the
 * standard runner once @playwright/test is added in a later install.
 *
 * Usage (from the repo root, with both servers up):
 *   node tests/e2e/run.mjs [suite ...]
 * With no args, runs all suites in dependency order. Exit code 0 only
 * when every suite passes.
 *
 * Servers (from the Phase 6 brief):
 *   API: DATABASE_URL=postgresql://lomi:lomi-dev-only@localhost:5432/lomi_study_verify \
 *        APP_URL=http://localhost:5173 PORT=3001 SESSION_SECRET=dev-only-test-secret-0123456789abcdef \
 *        ADMIN_EMAIL=admin@lomi-study.local ADMIN_PASSWORD='Admin1234567!' COOKIE_SECURE=false \
 *        AI_PROVIDER=stub PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome \
 *        node apps/api/dist/index.js
 *   Web: pnpm --filter @lomi-study/web dev --port 5173 --host 127.0.0.1
 */
import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const WEB = process.env.E2E_WEB_URL ?? "http://localhost:5173";
const API = process.env.E2E_API_URL ?? "http://localhost:3001";

async function up(url) {
  try {
    const res = await fetch(url, { method: "GET" });
    return res.status < 500;
  } catch {
    return false;
  }
}

function runSuite(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(dir, file)], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

const webUp = await up(WEB);
const apiUp = await up(`${API}/api/v1/auth/me`);
if (!webUp || !apiUp) {
  console.log("E2E servers are not up:");
  console.log(`  web ${WEB}: ${webUp ? "up" : "DOWN"}`);
  console.log(`  api ${API}: ${apiUp ? "up" : "DOWN"}`);
  console.log("Start both dev servers first (see the header of run.mjs).");
  process.exit(2);
}

const requested = process.argv.slice(2);
const all = (await readdir(dir)).filter((name) => name.endsWith(".spec.mjs")).sort();
const suites =
  requested.length > 0
    ? requested.map((name) => (name.endsWith(".spec.mjs") ? name : `${name}.spec.mjs`))
    : all;
const order = [
  "certificates.spec.mjs",
  "pomodoro.spec.mjs",
  "upload-quiz.spec.mjs",
  "rooms.spec.mjs",
];
suites.sort((a, b) => order.indexOf(a) - order.indexOf(b));

console.log(`Running e2e suites: ${suites.join(", ")}`);
const results = [];
for (const suite of suites) {
  console.log(`\n===== ${suite} =====`);
  const code = await runSuite(suite);
  results.push({ suite, code });
}

console.log("\n===== e2e summary =====");
let allOk = true;
for (const { suite, code } of results) {
  console.log(`${code === 0 ? "PASS" : "FAIL"} ${suite} (exit ${code})`);
  if (code !== 0) allOk = false;
}
process.exit(allOk ? 0 : 1);
