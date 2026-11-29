/**
 * Catch the Falling Items: a basket moves across 5 columns (arrow keys
 * or on-screen buttons) and catches items as they fall. Catching an
 * item scores 10 points; letting one hit the floor costs a life.
 * Three lives, then game over. Fully offline and self-contained.
 */
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../lib/i18n";
import { getBestScore, recordGameScore, type GameSyncStatus } from "./bestScores";
import {
  advanceCatchItems,
  CATCH_COLUMNS,
  CATCH_LIVES,
  CATCH_POINTS,
  type CatchItem,
} from "./gameLogic";
import { ScorePanel } from "./ScorePanel";

const ROWS = 6;
const TICK_MS = 450;

type Phase = "ready" | "playing" | "paused" | "over";

export function CatchGame() {
  const { t } = useLanguage();
  const [basket, setBasket] = useState(2);
  const [items, setItems] = useState<CatchItem[]>([]);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(CATCH_LIVES);
  const [caught, setCaught] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [best, setBest] = useState<number | null>(() => getBestScore("ARCADE"));
  const [syncStatus, setSyncStatus] = useState<GameSyncStatus>("none");
  const [syncReason, setSyncReason] = useState<string | undefined>(undefined);
  const idRef = useRef(0);
  const startedAtRef = useRef<number | null>(null);
  const basketRef = useRef(basket);
  basketRef.current = basket;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const scoreRef = useRef(score);
  scoreRef.current = score;
  const livesRef = useRef(lives);
  livesRef.current = lives;

  const finish = (finalScore: number) => {
    setPhase("over");
    const durationSeconds =
      startedAtRef.current === null
        ? 1
        : Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000));
    void recordGameScore("ARCADE", finalScore, { durationSeconds }).then((result) => {
      setBest(getBestScore("ARCADE"));
      setSyncStatus(result.status);
      setSyncReason(result.reason);
    });
  };

  const start = () => {
    startedAtRef.current = Date.now();
    setBasket(2);
    setItems([]);
    setScore(0);
    setLives(CATCH_LIVES);
    setCaught(0);
    setSyncStatus("none");
    setSyncReason(undefined);
    setPhase("playing");
  };

  const move = (delta: -1 | 1) => {
    if (phase !== "playing") return;
    setBasket((current) => Math.min(CATCH_COLUMNS - 1, Math.max(0, current + delta)));
  };

  // Keyboard: arrows move the basket, Space pauses/resumes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        move(1);
      } else if (event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        setPhase((current) =>
          current === "playing" ? "paused" : current === "paused" ? "playing" : current,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // move reads phase through closure; re-subscribe when phase changes.
  }, [phase]);

  // Falling-item tick. Reads the current board from refs and applies
  // the next state in plain set calls (updaters stay pure).
  useEffect(() => {
    if (phase !== "playing") return;
    const interval = window.setInterval(() => {
      const current = itemsRef.current;
      const advanced = advanceCatchItems(current, ROWS);
      const landed = current.filter((item) => item.row + 1 >= ROWS);
      let caughtCount = 0;
      let missedCount = 0;
      for (const item of landed) {
        if (item.column === basketRef.current) caughtCount += 1;
        else missedCount += 1;
      }
      const next = [...advanced];
      // Spawn a new item roughly every other tick.
      if (Math.random() < 0.5) {
        idRef.current += 1;
        next.push({
          id: idRef.current,
          column: Math.floor(Math.random() * CATCH_COLUMNS),
          row: 0,
        });
      }
      setItems(next);
      if (caughtCount > 0) {
        setCaught((value) => value + caughtCount);
        setScore((value) => value + caughtCount * CATCH_POINTS);
      }
      if (missedCount > 0) {
        const nextLives = Math.max(0, livesRef.current - missedCount);
        livesRef.current = nextLives;
        setLives(nextLives);
        if (nextLives <= 0) {
          finish(scoreRef.current + caughtCount * CATCH_POINTS);
        }
      }
    }, TICK_MS);
    return () => window.clearInterval(interval);
    // finish/score are read through refs at tick time.
  }, [phase]);

  return (
    <section
      aria-label={t("games.catchTitle")}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
    >
      <h3 className="text-base font-bold text-slate-900 dark:text-white">
        {t("games.catchTitle")}
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("games.catchDesc")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span>
          {t("games.score")}: <strong>{score}</strong>
        </span>
        <span>
          {t("games.lives")}: <strong>{"♥".repeat(lives) || "—"}</strong>
        </span>
        <span>
          {t("games.caught")}: <strong>{caught}</strong>
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {phase === "ready" || phase === "over" ? (
          <button
            type="button"
            onClick={start}
            className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {phase === "over" ? t("games.restart") : t("games.start")}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setPhase(phase === "playing" ? "paused" : "playing")}
              className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {phase === "playing" ? t("games.pause") : t("games.resume")}
            </button>
            <button
              type="button"
              onClick={start}
              className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
            >
              {t("games.restart")}
            </button>
          </>
        )}
      </div>
      {phase === "over" ? (
        <p role="status" className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
          {t("games.gameOver")} — {score}
        </p>
      ) : null}
      <div
        className="catch-board mt-4 grid gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
        style={{ gridTemplateColumns: `repeat(${CATCH_COLUMNS}, minmax(0, 1fr))` }}
        role="group"
        aria-label={t("games.catchTitle")}
      >
        {Array.from({ length: ROWS * CATCH_COLUMNS }, (_, cell) => {
          const row = Math.floor(cell / CATCH_COLUMNS);
          const column = cell % CATCH_COLUMNS;
          const item = items.find((entry) => entry.row === row && entry.column === column);
          const isBasket = row === ROWS - 1 && column === basket;
          return (
            <div
              key={cell}
              className={`flex min-h-11 items-center justify-center rounded-lg text-lg ${
                isBasket
                  ? "bg-slate-900 text-white dark:text-slate-900"
                  : item
                    ? "bg-amber-200"
                    : "bg-white dark:bg-slate-900"
              }`}
              aria-hidden="true"
            >
              {isBasket ? "▣" : item ? "●" : ""}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-between gap-2">
        <button
          type="button"
          onClick={() => move(-1)}
          disabled={phase !== "playing"}
          aria-label={t("games.moveLeft")}
          className="min-h-11 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
        >
          ← {t("games.moveLeft")}
        </button>
        <button
          type="button"
          onClick={() => move(1)}
          disabled={phase !== "playing"}
          aria-label={t("games.moveRight")}
          className="min-h-11 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
        >
          {t("games.moveRight")} →
        </button>
      </div>
      <ScorePanel
        score={phase === "over" ? score : null}
        best={best}
        syncStatus={syncStatus}
        syncReason={syncReason}
      />
    </section>
  );
}
