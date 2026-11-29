/**
 * Shared helpers for the repo Playwright e2e suites (tests/e2e/*.spec.mjs).
 *
 * Suites are plain Node scripts using the `playwright` package (1.65.1,
 * a devDependency of apps/api — resolved from that package.json, the
 * same way the Phase 5 script did). They are NOT @playwright/test specs:
 * @playwright/test is not installed in this repo, and `pnpm install`
 * must not be run here (it can wipe the manually-seeded Prisma engines),
 * so the runner (run.mjs) spawns each suite with `node` instead.
 *
 * Conventions (established in Phases 1–5, kept here):
 * - Register via the API, then log in explicitly (register creates no
 *   session), with Origin http://localhost:5173 so the API's CSRF
 *   Origin check passes; the session cookie is carried manually.
 * - UI logins go through /login in the browser.
 * - Every suite prints PASS/FAIL lines and exits 0 only when all its
 *   checks pass.
 */
import { createRequire } from "node:module";

const apiPackageJson = new URL("../../apps/api/package.json", import.meta.url).pathname;
const require = createRequire(apiPackageJson);
const { chromium } = require("playwright");

export const BASE = process.env.E2E_WEB_URL ?? "http://localhost:5173";
export const API = `${process.env.E2E_API_URL ?? "http://localhost:3001"}/api/v1`;

export function launchBrowser() {
  return chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
}

export function makeChecker(suiteName) {
  let pass = 0;
  let fail = 0;
  function check(name, ok, extra = "") {
    if (ok) {
      pass++;
      console.log(`PASS ${name}${extra ? " — " + extra : ""}`);
    } else {
      fail++;
      console.log(`FAIL ${name}${extra ? " — " + extra : ""}`);
    }
  }
  function summary() {
    console.log(`\n${suiteName}: ${pass} passed, ${fail} failed`);
    return fail === 0;
  }
  return {
    check,
    summary,
    get passed() {
      return pass;
    },
    get failed() {
      return fail;
    },
  };
}

export function makeUser(prefix) {
  const stamp = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  return {
    email: `e2e-${prefix}-${stamp}@test.example`,
    name: `E2E ${prefix}`,
    pass: "E2ePassword123!",
  };
}

/** Minimal API client (cookie jar + Origin so the CSRF check passes). */
export async function api(path, { method = "GET", body, cookie, form } = {}) {
  const headers = {};
  if (form) {
    // multipart: let fetch set the boundary
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (cookie) headers.cookie = cookie;
  headers.Origin = "http://localhost:5173";
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(form ? { body: form } : {}),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // no body
  }
  return { status: res.status, json, headers: res.headers };
}

export function cookieFromLogin(loginResponse) {
  const setCookie = loginResponse.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  if (!cookie) throw new Error("no session cookie in login response");
  return cookie;
}

export async function registerAndLogin(user) {
  const reg = await api("/auth/register", {
    method: "POST",
    body: { email: user.email, password: user.pass, name: user.name },
  });
  if (reg.status !== 201) {
    throw new Error(`register ${user.email} -> ${reg.status} ${JSON.stringify(reg.json)}`);
  }
  const login = await api("/auth/login", {
    method: "POST",
    body: { email: user.email, password: user.pass },
  });
  if (login.status !== 200) {
    throw new Error(`login ${user.email} -> ${login.status} ${JSON.stringify(login.json)}`);
  }
  return cookieFromLogin(login);
}

export async function loginAs(user) {
  const login = await api("/auth/login", {
    method: "POST",
    body: { email: user.email, password: user.pass },
  });
  if (login.status !== 200) {
    throw new Error(`login ${user.email} -> ${login.status} ${JSON.stringify(login.json)}`);
  }
  return cookieFromLogin(login);
}

export async function loginViaUI(page, user) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.pass);
  await page.getByRole("button", { name: /log in/i }).click();
  await page.waitForTimeout(1500);
  return !page.url().includes("/login");
}
