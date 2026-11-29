// Upload -> quiz e2e (stub AI provider):
// register -> login via UI -> upload the 1-page fixture PDF
// (tests/e2e/fixtures/photosynthesis.pdf, containing the two verbatim
// sentences the stub quotes) -> generate with the stub -> review shows
// the verbatim excerpts -> mark ready -> take in Practice mode,
// answering both questions WRONG -> submit -> turn the missed
// questions into flashcards.
//
// The API must be started with AI_PROVIDER=stub (see run.mjs / README).
// Run: node tests/e2e/upload-quiz.spec.mjs (API on 3001, web on 5173)
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BASE, launchBrowser, loginViaUI, makeChecker, makeUser } from "./helpers.mjs";

const { check, summary } = makeChecker("upload->quiz e2e");
const user = makeUser("quiz");
const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "photosynthesis.pdf");

const EXCERPT_1 = "Photosynthesis is the process by which green plants make food using sunlight.";
const EXCERPT_2 = "The leaves of a plant capture sunlight for photosynthesis.";

const browser = await launchBrowser();
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 200)));

let fail = false;
try {
  // Register via the UI first (register creates no session), then log in.
  await page.goto(`${BASE}/register`);
  await page.getByLabel("Full name").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.pass);
  await page.getByRole("button", { name: /create account/i }).click();
  await page.waitForTimeout(1500);
  check("UI register then login", await loginViaUI(page, user), page.url());

  // 1. Upload the fixture PDF.
  await page.goto(`${BASE}/quizzes`);
  await page.waitForTimeout(2000);
  await page.locator("#quiz-file-input").setInputFiles(fixture);
  await page.waitForTimeout(3000);
  const uploadBody = await page.textContent("body");
  check(
    "PDF uploaded (file name shown)",
    /photosynthesis\.pdf/.test(uploadBody ?? ""),
    (uploadBody ?? "").slice(0, 200),
  );
  check("upload extracted text (1 page)", /1 page/.test(uploadBody ?? ""));

  // 2. Generate with the stub provider.
  await page.getByRole("button", { name: "Generate quiz" }).click();
  await page.waitForTimeout(5000);
  const genBody = await page.textContent("body");
  check("quiz generated (result shown)", /Generated/.test(genBody ?? ""));

  // 3. Review: both verbatim excerpts are shown.
  await page.getByRole("link", { name: "Review questions" }).first().click();
  await page.waitForTimeout(2500);
  const reviewBody = await page.textContent("body");
  check("review shows verbatim excerpt 1", reviewBody?.includes(EXCERPT_1) ?? false);
  check("review shows verbatim excerpt 2", reviewBody?.includes(EXCERPT_2) ?? false);
  check("review shows 2 questions", /2 questions/.test(reviewBody ?? ""));

  // 4. Mark ready, then take in Practice mode.
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.waitForTimeout(2000);
  const readyBody = await page.textContent("body");
  check("quiz marked ready", /READY/.test(readyBody ?? ""));
  await page.getByRole("link", { name: "Take quiz" }).click();
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "Start quiz" }).click();
  await page.waitForTimeout(2000);

  // Q1 (MCQ): answer WRONG on purpose ("Respiration"). Options are
  // radio inputs inside <label>s, not buttons.
  let takeBody = await page.textContent("body");
  check("first question shown (MCQ)", /What process do green plants use/.test(takeBody ?? ""));
  await page.getByLabel("Respiration", { exact: true }).check();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.waitForTimeout(1500);

  // Q2 (TRUE_FALSE): answer WRONG on purpose ("False").
  takeBody = await page.textContent("body");
  check(
    "second question shown (true/false)",
    /capture sunlight for photosynthesis/.test(takeBody ?? ""),
  );
  await page.getByLabel("False", { exact: true }).check();
  await page.waitForTimeout(1500);

  // 5. Submit, then turn the missed questions into flashcards.
  await page.getByRole("button", { name: "Submit quiz" }).click();
  await page.waitForTimeout(2500);
  const resultBody = await page.textContent("body");
  check("results shown after submit", /Your results/.test(resultBody ?? ""));
  check("score is 0 / 2 (both wrong)", /Score: 0 \/ 2/.test(resultBody ?? ""));
  await page.getByRole("button", { name: "Turn missed questions into flashcards" }).click();
  await page.waitForTimeout(2500);
  const flashBody = await page.textContent("body");
  check(
    "missed questions became flashcards",
    /2 flashcards created/.test(flashBody ?? ""),
    (flashBody ?? "").slice(0, 300),
  );
} catch (error) {
  console.log("E2E ERROR:", String(error).slice(0, 500));
  fail = true;
} finally {
  await browser.close();
}

const ok = summary();
process.exit(ok && !fail ? 0 : 1);
