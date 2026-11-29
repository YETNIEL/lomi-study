// Rooms e2e (Phase 5 flow, ported into the repo): two clients in one
// room (same timer state via SSE), chat + mute/unmute/remove + report,
// shared decks, chat limits (API), games offline (Memory Match win while
// offline, pending sync) -> back online (flush on /games load, score on
// server), Speed Quiz, score validation, zero focus minutes from games.
// Run: node tests/e2e/rooms.spec.mjs (API on 3001, web on 5173)
import {
  BASE,
  api,
  launchBrowser,
  loginViaUI,
  makeChecker,
  makeUser,
  registerAndLogin,
} from "./helpers.mjs";

const { check, summary } = makeChecker("rooms e2e");
const HOST = makeUser("room-host");
const MEMBER = makeUser("room-member");
HOST.name = "Phase5 Host";
MEMBER.name = "Phase5 Member";

// Known sample pairs (apps/web/src/features/games/sampleContent.ts).
const SAMPLE_PAIRS = new Map([
  ["Pomodoro", "A focus method: 25 minutes of work, then a 5-minute break."],
  ["Spaced repetition", "Reviewing material at growing intervals so it sticks."],
  ["Binary", "A number system that uses only 0 and 1."],
  ["Algorithm", "A step-by-step set of instructions to solve a problem."],
  ["Variable", "A named place in memory that holds a value."],
  ["Function", "A reusable block of code that takes inputs and returns a result."],
  ["CPU", "The central processing unit — the part of a computer that runs instructions."],
  ["Bit", "The smallest unit of data: a single 0 or 1."],
]);
const SAMPLE_QUIZ_ANSWERS = new Map([
  ["How many minutes is one Pomodoro focus session?", "25"],
  ["What does CPU stand for?", "Central Processing Unit"],
  ["Which number system uses only 0 and 1?", "Binary"],
  ["What is 2 to the power of 3?", "8"],
  ["Which of these is a programming language?", "Python"],
  ["How many bits are in one byte?", "8"],
]);

function parseRemaining(text) {
  const m = (text ?? "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

const browser = await launchBrowser();
const hostCtx = await browser.newContext();
const memberCtx = await browser.newContext();
const hostPage = await hostCtx.newPage();
const memberPage = await memberCtx.newPage();
hostPage.on("pageerror", (e) => console.log("HOST PAGEERROR:", String(e).slice(0, 200)));
memberPage.on("pageerror", (e) => console.log("MEMBER PAGEERROR:", String(e).slice(0, 200)));
// window.confirm() on member removal: accept it.
hostPage.on("dialog", (d) => void d.accept());

let fail = 0;
let roomId = "";
let inviteCode = "";
let hostCookie = "";
let memberCookie = "";

try {
  // 1. API register + login for both users.
  hostCookie = await registerAndLogin(HOST);
  memberCookie = await registerAndLogin(MEMBER);
  check("API register+login x2", true);

  // 2. Host creates a deck (for the shared-decks section).
  const deck = await api("/decks", {
    method: "POST",
    body: { name: "Phase5 E2E Deck", tags: [] },
    cookie: hostCookie,
  });
  check("host creates deck via API", deck.status === 201, `status ${deck.status}`);

  // 3. Host creates the room via the UI.
  check("host UI login", await loginViaUI(hostPage, HOST), hostPage.url());
  await hostPage.goto(`${BASE}/rooms`);
  await hostPage.getByLabel("Room name").fill("Phase5 E2E Room");
  await hostPage.getByRole("button", { name: "Create", exact: true }).click();
  await hostPage.waitForURL(/\/rooms\/[a-z0-9-]+$/i, { timeout: 15000 });
  roomId = new URL(hostPage.url()).pathname.split("/")[2];
  const codeText = await hostPage
    .locator("code")
    .first()
    .textContent()
    .catch(() => null);
  inviteCode =
    (await hostPage
      .getByText("Invite code:")
      .first()
      .textContent()
      .catch(() => "")) ?? "";
  const codeMatch = inviteCode.match(/([0-9A-F]{8})/);
  inviteCode = codeMatch ? codeMatch[1] : (codeText ?? "").trim();
  check(
    "host creates room via UI",
    roomId.length > 0 && /^[0-9A-F]{8}$/.test(inviteCode),
    `room ${roomId} code ${inviteCode}`,
  );

  // 4. Member joins via the UI with the invite code.
  check("member UI login", await loginViaUI(memberPage, MEMBER), memberPage.url());
  await memberPage.goto(`${BASE}/rooms`);
  await memberPage.getByLabel("Invite code").fill(inviteCode);
  await memberPage.getByRole("button", { name: "Join", exact: true }).click();
  await memberPage.waitForURL(new RegExp(`/rooms/${roomId}$`), { timeout: 15000 });
  check(
    "member joins via UI invite code",
    memberPage.url().endsWith(`/rooms/${roomId}`),
    memberPage.url(),
  );
  await memberPage.waitForTimeout(2000);
  const memberTimerBefore = await memberPage.textContent("body");
  check("member sees room (shared decks section)", /Shared decks/.test(memberTimerBefore ?? ""));
  check(
    "shared deck listed for member",
    /Phase5 E2E Deck/.test(memberTimerBefore ?? "") && /0 cards/.test(memberTimerBefore ?? ""),
    "deck from GET /rooms/:id/decks",
  );

  // 5. Host starts a 25-minute FOCUS timer; both clients must agree.
  await hostPage.getByRole("button", { name: "Start focus" }).click();
  await hostPage.waitForTimeout(2500);
  const hostBody = await hostPage.textContent("body");
  const memberBody = await memberPage.textContent("body");
  const hostRemaining = parseRemaining(hostBody);
  const memberRemaining = parseRemaining(memberBody);
  check(
    "host timer shows Focus ~25:00",
    /Focus/.test(hostBody ?? "") &&
      hostRemaining !== null &&
      hostRemaining > 1400 &&
      hostRemaining <= 1500,
    `host ${hostRemaining}s`,
  );
  check(
    "member sees the SAME timer state (SSE)",
    /Focus/.test(memberBody ?? "") &&
      memberRemaining !== null &&
      hostRemaining !== null &&
      Math.abs(memberRemaining - hostRemaining) <= 3,
    `member ${memberRemaining}s vs host ${hostRemaining}s`,
  );

  // 6. Chat: member sends, host sees it live (SSE message event).
  await memberPage.getByPlaceholder("Write a message…").fill("hello from member");
  await memberPage.getByRole("button", { name: "Send", exact: true }).click();
  await hostPage.waitForTimeout(2000);
  const hostAfterChat = await hostPage.textContent("body");
  check("live chat message arrives on host page", /hello from member/.test(hostAfterChat ?? ""));

  // 7. Report: host sends a message, member reports it (exercises POST /rooms/:id/report).
  await hostPage.getByPlaceholder("Write a message…").fill("host message to report");
  await hostPage.getByRole("button", { name: "Send", exact: true }).click();
  await memberPage.waitForTimeout(2000);
  // Report the HOST's message specifically (not the first Report button,
  // which belongs to the member's own earlier message).
  const reportBtn = memberPage
    .locator("li", { hasText: "host message to report" })
    .getByRole("button", { name: "Report" });
  await reportBtn.click();
  await memberPage.waitForTimeout(1500);
  const memberAfterReport = await memberPage.textContent("body");
  check("member reports a message (button -> Reported)", /Reported/.test(memberAfterReport ?? ""));
  const listed = await api(`/rooms/${roomId}/messages?limit=50`, { cookie: hostCookie });
  const flagged = (listed.json?.messages ?? []).find((m) => m.body === "host message to report");
  check("reported message is flagged server-side", flagged?.flagged === true);

  // 8. Mute: host mutes member; member cannot send (UI disabled + API 403).
  await hostPage.getByRole("button", { name: "Mute" }).first().click();
  await hostPage.waitForTimeout(1500);
  const hostAfterMute = await hostPage.textContent("body");
  check("host mute shows Muted badge", /Muted/.test(hostAfterMute ?? ""));
  await memberPage.waitForTimeout(1500);
  const memberMutedBody = await memberPage.textContent("body");
  check("muted member sees muted notice", /You are muted in this room/.test(memberMutedBody ?? ""));
  const mutedSend = await api(`/rooms/${roomId}/messages`, {
    method: "POST",
    body: { body: "muted try" },
    cookie: memberCookie,
  });
  check("muted member API send -> 403", mutedSend.status === 403, `status ${mutedSend.status}`);

  // 9. Unmute: host unmutes; member can send again (API 201).
  await hostPage.getByRole("button", { name: "Unmute" }).first().click();
  await hostPage.waitForTimeout(1500);
  const unmutedSend = await api(`/rooms/${roomId}/messages`, {
    method: "POST",
    body: { body: "I am back" },
    cookie: memberCookie,
  });
  check(
    "unmuted member API send -> 201",
    unmutedSend.status === 201,
    `status ${unmutedSend.status}`,
  );

  // 10. Chat limits via API on a fresh room (no interference from the UI flow).
  const rateRoom = await api("/rooms", {
    method: "POST",
    body: { name: "Rate Room" },
    cookie: hostCookie,
  });
  const rateRoomId = rateRoom.json?.id;
  let rateOk = rateRoom.status === 201;
  if (rateOk) {
    for (let i = 1; i <= 10; i += 1) {
      const sent = await api(`/rooms/${rateRoomId}/messages`, {
        method: "POST",
        body: { body: `message ${i}` },
        cookie: hostCookie,
      });
      if (sent.status !== 201) rateOk = false;
    }
    const eleventh = await api(`/rooms/${rateRoomId}/messages`, {
      method: "POST",
      body: { body: "message 11" },
      cookie: hostCookie,
    });
    check(
      "chat rate limit: 10 pass, 11th -> 429",
      rateOk && eleventh.status === 429,
      `11th ${eleventh.status}`,
    );
    const tooLong = await api(`/rooms/${rateRoomId}/messages`, {
      method: "POST",
      body: { body: "x".repeat(501) },
      cookie: hostCookie,
    });
    check("chat size limit: 501 chars -> 422", tooLong.status === 422, `status ${tooLong.status}`);
  } else {
    check("chat rate-limit room created", false, `status ${rateRoom.status}`);
    check("chat size limit: 501 chars -> 422", false, "no room");
  }

  // 11. Games offline: member plays Memory Match with the network off.
  await memberPage.goto(`${BASE}/games`);
  await memberPage.waitForTimeout(1500);
  check(
    "games page lists Memory Match",
    /Memory Match/.test((await memberPage.textContent("body")) ?? ""),
  );
  const playButtons = memberPage.getByRole("button", { name: "Play" });
  await playButtons.first().click();
  await memberPage.waitForTimeout(1000);
  await memberCtx.setOffline(true);
  await memberPage.getByRole("button", { name: "Start", exact: true }).click();
  await memberPage.waitForTimeout(500);
  // Learn every tile's text by flipping pairs, then match by the known sample pairs.
  const tileText = new Map(); // button index -> text
  const tiles = memberPage.getByRole("button", { name: /^Flip card:/ });
  const tileCount = await tiles.count();
  check("memory tiles render offline", tileCount === 16, `${tileCount} tiles`);
  const readTile = async (index) => {
    const label = await tiles.nth(index).getAttribute("aria-label");
    return (label ?? "").replace(/^Flip card:\s*/, "");
  };
  for (let i = 0; i < tileCount; i += 2) {
    await tiles.nth(i).click();
    await memberPage.waitForTimeout(150);
    tileText.set(i, await readTile(i));
    await tiles.nth(i + 1).click();
    await memberPage.waitForTimeout(150);
    tileText.set(i + 1, await readTile(i + 1));
    await memberPage.waitForTimeout(900); // mismatched pair flips back
  }
  check(
    "learned all tile texts offline",
    [...tileText.values()].every((t) => t.length > 0),
    `${tileText.size} texts`,
  );
  // Match every pair from the learned positions.
  const matched = new Set();
  for (let i = 0; i < tileCount; i += 1) {
    if (matched.has(i)) continue;
    const text = tileText.get(i);
    const partnerText =
      SAMPLE_PAIRS.get(text) ?? [...SAMPLE_PAIRS.entries()].find(([, v]) => v === text)?.[0];
    const j = [...tileText.entries()].find(([idx, t]) => idx !== i && t === partnerText)?.[0];
    if (j === undefined) continue;
    await tiles.nth(i).click();
    await memberPage.waitForTimeout(300);
    await tiles.nth(j).click();
    // 800 ms covers the game's mismatch flip-back window, so a slow
    // render under load cannot swallow the next pair's first click.
    await memberPage.waitForTimeout(800);
    matched.add(i);
    matched.add(j);
  }
  const winText = await memberPage.textContent("body");
  check("Memory Match winnable fully offline", /You matched them all/.test(winText ?? ""));
  check(
    "offline score shows pending sync (not faked as synced)",
    /will sync when you are back online/.test(winText ?? ""),
    "ScorePanel pending state",
  );

  // 12. Back online: reload /games (mount flush) and the score must reach the server.
  await memberCtx.setOffline(false);
  await memberPage.goto(`${BASE}/games`);
  await memberPage.waitForTimeout(2500);
  const myScores = await api("/games/scores/me?game=MEMORY_MATCH", { cookie: memberCookie });
  check(
    "pending score syncs on reconnect (server has it)",
    myScores.status === 200 && (myScores.json?.total ?? 0) >= 1,
    `total ${myScores.json?.total}`,
  );

  // 13. Speed Quiz online: answer the sample questions correctly.
  await memberPage.getByRole("button", { name: "Play" }).nth(2).click();
  await memberPage.waitForTimeout(1000);
  await memberPage.getByRole("button", { name: "Start", exact: true }).click();
  await memberPage.waitForTimeout(1000);
  for (let q = 0; q < 6; q += 1) {
    const body = await memberPage.textContent("body");
    if (/Quiz finished/.test(body ?? "")) break;
    const question = [...SAMPLE_QUIZ_ANSWERS.keys()].find((text) => body?.includes(text));
    if (!question) break;
    await memberPage
      .getByRole("button", { name: SAMPLE_QUIZ_ANSWERS.get(question), exact: true })
      .click();
    await memberPage.waitForTimeout(1200);
  }
  const quizDone = await memberPage.textContent("body");
  check("Speed Quiz finishes with a score", /Quiz finished/.test(quizDone ?? ""));
  await memberPage.waitForTimeout(1500);
  const quizScores = await api("/games/scores/me?game=SPEED_QUIZ", { cookie: memberCookie });
  check(
    "Speed Quiz score synced to server",
    quizScores.status === 200 && (quizScores.json?.total ?? 0) >= 1,
    `total ${quizScores.json?.total}`,
  );

  // 14. Score validation via API.
  const overMax = await api("/games/scores", {
    method: "POST",
    body: { game: "SPEED_QUIZ", score: 1001, durationSeconds: 300 },
    cookie: memberCookie,
  });
  check("over-max game score -> 422", overMax.status === 422, `status ${overMax.status}`);
  const badGame = await api("/games/scores", {
    method: "POST",
    body: { game: "CHESS", score: 10, durationSeconds: 60 },
    cookie: memberCookie,
  });
  check("unknown game -> 400", badGame.status === 400, `status ${badGame.status}`);

  // 15. Zero focus minutes from games.
  const streak = await api("/focus/streak/me", { cookie: memberCookie });
  const streakBody = streak.json ?? {};
  check(
    "games grant ZERO focus minutes",
    streak.status === 200 && streakBody.currentStreak === 0 && (streakBody.todayMinutes ?? 0) === 0,
    `streak ${streakBody.currentStreak}, today ${streakBody.todayMinutes}`,
  );

  // 16. Host removes the member; the member's room access is gone (404).
  await hostPage.getByRole("button", { name: "Remove" }).first().click();
  await hostPage.waitForTimeout(1500);
  const removedGet = await api(`/rooms/${roomId}`, { cookie: memberCookie });
  check(
    "removed member gets 404 on the room",
    removedGet.status === 404,
    `status ${removedGet.status}`,
  );
} catch (error) {
  console.log("E2E ERROR:", String(error).slice(0, 500));
  fail++;
} finally {
  await browser.close();
}

const ok = summary();
process.exit(ok && fail === 0 ? 0 : 1);
