/**
 * Memory Match: flip tiles to match each deck term with its definition.
 * Fully offline. Start / pause / restart, moves + elapsed time, win
 * state, and the score is saved locally then synced (see ScorePanel).
 */
import { useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/Confetti";
import { useLanguage } from "../../lib/i18n";
import type { CardPublic } from "../flashcards/types";
import { getBestScore, recordGameScore, type GameSyncStatus } from "./bestScores";
import { buildMemoryTiles, memoryScore, tilesMatch, type MemoryTile } from "./gameLogic";
import { SAMPLE_DECK_ID } from "./sampleContent";
import { ScorePanel } from "./ScorePanel";
import "./games.css";

type Phase = "ready" | "playing" | "paused" | "won";

export function MemoryMatch({ cards }: { cards: CardPublic[] }) {
  const { t } = useLanguage();
  const [tiles, setTiles] = useState<MemoryTile[]>([]);
  const [flipped, setFlipped] = useState<string[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [moves, setMoves] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [score, setScore] = useState<number | null>(null);
  const [best, setBest] = useState<number | null>(() => getBestScore("MEMORY_MATCH"));
  const [syncStatus, setSyncStatus] = useState<GameSyncStatus>("none");
  const [syncReason, setSyncReason] = useState<string | undefined>(undefined);
  const lockRef = useRef(false);

  const deckCards = cards.slice(0, 8);

  const start = () => {
    setTiles(buildMemoryTiles(deckCards));
    setFlipped([]);
    setMatched(new Set());
    setMoves(0);
    setSeconds(0);
    setScore(null);
    setSyncStatus("none");
    setSyncReason(undefined);
    lockRef.current = false;
    setPhase("playing");
  };

  useEffect(() => {
    if (phase !== "playing") return;
    const interval = window.setInterval(() => setSeconds((current) => current + 1), 1000);
    return () => window.clearInterval(interval);
  }, [phase]);

  const finish = (finalMoves: number, finalSeconds: number) => {
    const finalScore = memoryScore(finalMoves, finalSeconds);
    setScore(finalScore);
    setPhase("won");
    void recordGameScore("MEMORY_MATCH", finalScore, {
      durationSeconds: finalSeconds,
      // Sample cards carry the local SAMPLE_DECK_ID sentinel, not a real
      // deck — sending it would 404 and the score could never sync.
      deckId: deckCards[0]?.deckId === SAMPLE_DECK_ID ? undefined : deckCards[0]?.deckId,
    }).then((result) => {
      setBest(getBestScore("MEMORY_MATCH"));
      setSyncStatus(result.status);
      setSyncReason(result.reason);
    });
  };

  const flip = (tile: MemoryTile) => {
    if (phase !== "playing" || lockRef.current) return;
    if (flipped.includes(tile.key) || matched.has(tile.cardId)) return;
    const nextFlipped = [...flipped, tile.key];
    setFlipped(nextFlipped);
    if (nextFlipped.length !== 2) return;
    const first = tiles.find((entry) => entry.key === nextFlipped[0]);
    const second = tiles.find((entry) => entry.key === nextFlipped[1]);
    if (!first || !second) return;
    const nextMoves = moves + 1;
    setMoves(nextMoves);
    if (tilesMatch(first, second)) {
      const nextMatched = new Set(matched);
      nextMatched.add(first.cardId);
      setMatched(nextMatched);
      setFlipped([]);
      if (nextMatched.size === deckCards.length) {
        finish(nextMoves, seconds);
      }
    } else {
      lockRef.current = true;
      window.setTimeout(() => {
        setFlipped([]);
        lockRef.current = false;
      }, 800);
    }
  };

  return (
    <section
      aria-label={t("games.memoryTitle")}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
    >
      <h3 className="text-base font-bold text-slate-900 dark:text-white">
        {t("games.memoryTitle")}
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("games.memoryDesc")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span>
          {t("games.moves")}: <strong>{moves}</strong>
        </span>
        <span>
          {t("games.time")}: <strong>{seconds}s</strong>
        </span>
        <span>
          {t("games.matched")}:{" "}
          <strong>
            {matched.size} / {deckCards.length}
          </strong>
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {phase === "ready" || phase === "won" ? (
          <button
            type="button"
            onClick={start}
            className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {phase === "won" ? t("games.restart") : t("games.start")}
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
      {phase === "won" ? (
        <>
          <Confetti show={phase === "won"} />
          <p
            role="status"
            className="mt-3 text-sm font-bold text-emerald-800 dark:text-emerald-200"
          >
            {t("games.win")}
          </p>
        </>
      ) : null}
      {tiles.length > 0 && phase !== "ready" ? (
        <div
          className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
          role="group"
          aria-label={t("games.memoryTitle")}
        >
          {tiles.map((tile) => {
            const faceUp = flipped.includes(tile.key) || matched.has(tile.cardId);
            const dimmed = phase === "paused";
            return (
              <button
                key={tile.key}
                type="button"
                onClick={() => flip(tile)}
                disabled={phase !== "playing"}
                aria-label={`${t("games.flipCard")}: ${faceUp ? tile.text : ""}`}
                aria-pressed={faceUp}
                className={`memory-tile min-h-11 rounded-lg border px-2 py-3 text-sm font-semibold ${
                  faceUp
                    ? matched.has(tile.cardId)
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900 "
                      : "border-slate-900 bg-white text-slate-900 "
                    : "border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                } ${dimmed ? "opacity-40" : ""}`}
              >
                {faceUp && !dimmed ? tile.text : "?"}
              </button>
            );
          })}
        </div>
      ) : null}
      <ScorePanel score={score} best={best} syncStatus={syncStatus} syncReason={syncReason} />
    </section>
  );
}
