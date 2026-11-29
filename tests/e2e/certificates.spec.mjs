// Certificates e2e (Phase 1 flow, ported into the repo):
// seed-admin login via UI -> forced password change screen -> change
// -> issue a certificate via the admin UI -> verify via the public
// /verify/:token page -> revoke via API -> verify again shows revoked.
//
// The seed admin is created by the API on boot from ADMIN_EMAIL /
// ADMIN_PASSWORD. Its password comes from E2E_ADMIN_PASSWORD (default
// is the dev-only password the local verify server is started with);
// after the forced change the new password is used for API calls.
// Run: node tests/e2e/certificates.spec.mjs (API on 3001, web on 5173)
import { BASE, api, cookieFromLogin, launchBrowser, loginViaUI, makeChecker } from "./helpers.mjs";

const { check, summary } = makeChecker("certificates e2e");

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@lomi-study.local";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin1234567!";
const NEW_PASSWORD = "AdminChanged1234!";
const RECIPIENT = "E2E Certificate Recipient";

const browser = await launchBrowser();
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 200)));

let fail = false;
try {
  // The seed admin is created only when no ADMIN exists, and the forced
  // change below replaces its password — so a re-run against the same DB
  // finds the NEW password already in place. Probe first: if the
  // default password still works, run the full forced-change flow;
  // otherwise log in with the changed password and skip those checks
  // honestly (they were proven on the first run).
  let alreadyChanged = false;
  const probe = await api("/auth/login", {
    method: "POST",
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (probe.status === 200 && probe.json?.mustChangePassword === true) {
    alreadyChanged = false;
  } else if (probe.status === 200) {
    alreadyChanged = true;
  } else {
    const probeNew = await api("/auth/login", {
      method: "POST",
      body: { email: ADMIN_EMAIL, password: NEW_PASSWORD },
    });
    check(
      "seed admin reachable (default or changed password)",
      probeNew.status === 200,
      `default ${probe.status}, changed ${probeNew.status}`,
    );
    alreadyChanged = probeNew.status === 200;
  }
  if (alreadyChanged) {
    console.log(
      "NOTE: seed admin password was already changed (re-run) — forced-change checks skipped.",
    );
  }
  const loginPassword = alreadyChanged ? NEW_PASSWORD : ADMIN_PASSWORD;

  // 1. Seed admin logs in via the UI; the forced-change screen blocks.
  check(
    "admin UI login reaches forced-change screen",
    await loginViaUI(page, { email: ADMIN_EMAIL, pass: loginPassword }),
    page.url(),
  );
  if (!alreadyChanged) {
    const body = await page.textContent("body");
    check("forced-change prompt shown (first sign-in)", /first sign-in/i.test(body ?? ""));
    check(
      "current-password field hidden in the forced case",
      (await page.getByLabel("Current password").count()) === 0,
    );

    // 2. Change the password via the UI; the app unblocks into /admin.
    await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await page.waitForTimeout(2000);
    const afterBody = await page.textContent("body");
    check(
      "password changed and app unblocks (admin page visible)",
      /Issue certificates/.test(afterBody ?? "") || page.url().includes("/admin"),
      page.url(),
    );
  } else {
    await page.waitForTimeout(1000);
    const afterBody = await page.textContent("body");
    check(
      "re-run: admin lands in the app (no forced prompt)",
      /Issue certificates/.test(afterBody ?? "") || page.url().includes("/admin"),
      page.url(),
    );
  }

  // 3. Issue a certificate via the admin UI.
  await page.goto(`${BASE}/admin`);
  await page.waitForTimeout(1500);
  await page.getByLabel("Names (one per line)").fill(RECIPIENT);
  await page.getByLabel("Previewing name").fill(RECIPIENT);
  await page.getByRole("button", { name: "Issue this certificate" }).click();
  await page.waitForTimeout(2500);
  const issuedBody = await page.textContent("body");
  check(
    "certificate issued via UI (recipient in list)",
    /E2E Certificate Recipient/.test(issuedBody ?? ""),
  );

  // 4. Find the certificate via the API (admin session, new password).
  const login = await api("/auth/login", {
    method: "POST",
    body: { email: ADMIN_EMAIL, password: NEW_PASSWORD },
  });
  check("admin API login with new password", login.status === 200, `status ${login.status}`);
  const cookie = cookieFromLogin(login);
  const list = await api("/certificates?search=E2E%20Certificate%20Recipient&limit=10", { cookie });
  const cert = (list.json?.certificates ?? list.json?.items ?? []).find(
    (c) => c.recipientName === RECIPIENT,
  );
  check("issued certificate found via API", cert !== undefined, `status ${list.status}`);
  const token = cert?.publicToken ?? "";
  const certId = cert?.id ?? "";

  // 5. Public verify page shows it as valid.
  await page.goto(`${BASE}/verify/${token}`);
  await page.waitForTimeout(2000);
  const verifyBody = await page.textContent("body");
  check("public verify page shows valid certificate", /Valid certificate/.test(verifyBody ?? ""));
  check("verify page shows the recipient", /E2E Certificate Recipient/.test(verifyBody ?? ""));

  // 6. Revoke via API, then the verify page shows revoked.
  const revoke = await api(`/certificates/${certId}/revoke`, {
    method: "POST",
    body: { reason: "e2e revoke check" },
    cookie,
  });
  check("revoke via API", revoke.status === 200, `status ${revoke.status}`);
  await page.goto(`${BASE}/verify/${token}`);
  await page.waitForTimeout(2000);
  const revokedBody = await page.textContent("body");
  check(
    "verify page shows revoked after revoke",
    /was revoked/.test(revokedBody ?? ""),
    (revokedBody ?? "").slice(0, 120),
  );
} catch (error) {
  console.log("E2E ERROR:", String(error).slice(0, 500));
  fail = true;
} finally {
  await browser.close();
}

const ok = summary();
process.exit(ok && !fail ? 0 : 1);
