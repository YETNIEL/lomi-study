/**
 * Games page: list of games with my best scores and a per-game
 * leaderboard, then the selected game itself. Games are fully offline
 * (local Dexie decks + local best scores); scores sync to the server
 * when online. Games never add focus minutes — the page says so
 * next to every score.
 */
import { useEffect, useState } from "react";
import { useLanguage } from "../../lib/i18n";
import { useAuth } from "../auth/AuthContext";
import { getAllBestScores, getGameSyncStatus, syncPendingScores } from "./bestScores";
import { CatchGame } from "./CatchGame";
import { fetchGameLeaderboard, type GameLeaderboardRow, type ShippedGameKind } from "./gamesApi";
import { MemoryMatch } from "./MemoryMatch";
import { SpeedQuiz } from "./SpeedQuiz";
import { useGameData } from "./useGameData";
import { WordScramble } from "./WordScramble";

const GAME_LIST: Array<{ id: ShippedGameKind; titleKey: string; descKey: string }> = [
  { id: "MEMORY_MATCH", titleKey: "games.memoryTitle", descKey: "games.memoryDesc" },
  { id: "WORD_SCRAMBLE", titleKey: "games.scrambleTitle", descKey: "games.scrambleDesc" },
  { id: "SPEED_QUIZ", titleKey: "games.quizTitle", descKey: "games.quizDesc" },
  { id: "ARCADE", titleKey: "games.catchTitle", descKey: "games.catchDesc" },
];

export function GamesPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const { loading, cards, questions, usingSample, loadError } = useGameData();
  const [selected, setSelected] = useState<ShippedGameKind | null>(null);
  const [bestScores, setBestScores] = useState(() => getAllBestScores());
  const [leaderboard, setLeaderboard] = useState<GameLeaderboardRow[]>([]);
  const [leaderboardError, setLeaderboardError] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  // Refresh the shown best scores whenever a game is closed / re-opened.
  useEffect(() => {
    setBestScores(getAllBestScores());
  }, [selected]);

  // Flush scores queued while offline: a page load is the first
  // reconnect moment, and the browser "online" event covers a
  // connection coming back while the page is already open. Without
  // this, a pending score would sit in localStorage forever — nothing
  // else in the app retries the queue.
  useEffect(() => {
    let cancelled = false;
    const flush = () => {
      void syncPendingScores().then(() => {
        if (!cancelled) setBestScores(getAllBestScores());
      });
    };
    flush();
    window.addEventListener("online", flush);
    return () => {
      cancelled = true;
      window.removeEventListener("online", flush);
    };
  }, []);

  const showLeaderboard = (game: ShippedGameKind) => {
    setLeaderboard([]);
    setLeaderboardError(false);
    setLeaderboardLoading(true);
    fetchGameLeaderboard(game)
      .then((entries) => setLeaderboard(entries))
      .catch(() => setLeaderboardError(true))
      .finally(() => setLeaderboardLoading(false));
  };

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p className="text-slate-600 dark:text-slate-300">{t("common.loading")}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("games.title")}
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("rooms.loginRequired")}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("games.title")}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">{t("games.subtitle")}</p>
      {usingSample && !loading ? (
        <p
          role="note"
          className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-sm font-semibold text-amber-900 dark:text-amber-200"
        >
          {t("games.sampleContent")}
        </p>
      ) : null}
      {loadError ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">
          {t("games.loadError")}
        </p>
      ) : null}

      {loading ? (
        <p className="mt-4 text-slate-600 dark:text-slate-300">{t("games.loading")}</p>
      ) : (
        <>
          <h2 className="mt-6 text-lg font-bold text-slate-900 dark:text-white">
            {t("games.chooseGame")}
          </h2>
          <ul className="mt-3 space-y-3">
            {GAME_LIST.map((game) => {
              const best = bestScores[game.id];
              const syncStatus = getGameSyncStatus(game.id);
              return (
                <li
                  key={game.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {t(game.titleKey)}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {t(game.descKey)}
                      </p>
                      <p className="mt-1 text-sm">
                        {t("games.myBest")}: <strong>{best ?? "—"}</strong>
                        {syncStatus === "pending" ? ` · ${t("games.syncPending")}` : ""}
                        {syncStatus === "rejected" ? ` · ${t("games.syncRejected")}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(game.id);
                          showLeaderboard(game.id);
                        }}
                        className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
                      >
                        {t("games.play")}
                      </button>
                    </div>
                  </div>
                  {selected === game.id ? (
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={() => showLeaderboard(game.id)}
                        className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100"
                      >
                        {t("games.leaderboard")}
                      </button>
                      {leaderboardLoading ? (
                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                          {t("common.loading")}
                        </p>
                      ) : leaderboardError ? (
                        <p
                          role="alert"
                          className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300"
                        >
                          {t("games.leaderboardError")}
                        </p>
                      ) : leaderboard.length === 0 ? (
                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                          {t("games.noLeaderboard")}
                        </p>
                      ) : (
                        <ol className="mt-2 space-y-1">
                          {leaderboard.map((entry) => (
                            <li
                              key={`${entry.rank}-${entry.displayName}`}
                              className="text-sm text-slate-800 dark:text-slate-100"
                            >
                              {entry.rank}. {entry.displayName} — <strong>{entry.score}</strong>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {selected !== null ? (
            <div className="mt-6 space-y-4">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
              >
                {t("games.backToGames")}
              </button>
              {selected === "MEMORY_MATCH" ? <MemoryMatch cards={cards} /> : null}
              {selected === "WORD_SCRAMBLE" ? <WordScramble cards={cards} /> : null}
              {selected === "SPEED_QUIZ" ? <SpeedQuiz questions={questions} /> : null}
              {selected === "ARCADE" ? <CatchGame /> : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
