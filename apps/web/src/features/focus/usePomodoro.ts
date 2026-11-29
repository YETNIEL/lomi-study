/**
 * usePomodoro — the Focus Suite timer hook.
 *
 * Timing is wall-clock based: the hook holds an `endAt` timestamp and the
 * Web Worker (or a 250 ms interval fallback when Workers are unavailable)
 * only reports `endAt - Date.now()`. Pausing freezes the remaining
 * milliseconds locally; resuming computes a fresh `endAt` from the frozen
 * remainder. The timer therefore keeps working offline and survives
 * background tabs and laptop sleep; only the server record needs the
 * network, and a failed completion is queued in the Dexie sync queue and
 * shown as "pending sync" until the API confirms it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { enqueueSync } from "../../lib/db";
import { ApiError } from "../../lib/api";
import {
  abandonSession,
  completeSession,
  listMySessions,
  pauseSession,
  resumeSession,
  startSession,
} from "./focusApi";
import { playSessionEndSound, showSessionEndNotification } from "./sound";
import { nextKindAfterBreak, nextKindAfterFocus, remainingMs } from "./types";
import type { FocusSession, SessionKind } from "./types";
import type { TimerWorkerOutgoing } from "./timer.worker";

const CYCLES_KEY = "lomi-focus-cycles-completed";

function loadCycles(): number {
  try {
    const raw = window.localStorage.getItem(CYCLES_KEY);
    const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveCycles(value: number): void {
  try {
    window.localStorage.setItem(CYCLES_KEY, String(value));
  } catch {
    // Non-fatal: cycles restart from the in-memory count.
  }
}

export type PomodoroPhase = "idle" | "running" | "paused";

export interface UsePomodoroOptions {
  cyclesBeforeLongBreak: number;
  /** Called after a session is completed (server-confirmed or queued). */
  onSessionCompleted?: (session: FocusSession) => void;
}

export interface UsePomodoroResult {
  phase: PomodoroPhase;
  session: FocusSession | null;
  /** Kind of the next session to start (or the kind currently running). */
  kind: SessionKind;
  remainingMs: number;
  plannedMs: number;
  cyclesCompleted: number;
  cyclesBeforeLongBreak: number;
  pendingSync: boolean;
  lastCompleted: FocusSession | null;
  errorKey: string | null;
  noticeKey: string | null;
  start: (kind: SessionKind, plannedMinutes: number, taskLabel?: string) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  abandon: () => Promise<void>;
  dismissNotice: () => void;
}

export function usePomodoro(options: UsePomodoroOptions): UsePomodoroResult {
  const { cyclesBeforeLongBreak } = options;
  const [phase, setPhase] = useState<PomodoroPhase>("idle");
  const [session, setSession] = useState<FocusSession | null>(null);
  const [kind, setKind] = useState<SessionKind>("FOCUS");
  const [remaining, setRemaining] = useState(0);
  const [plannedMs, setPlannedMs] = useState(0);
  const [cyclesCompleted, setCyclesCompleted] = useState(loadCycles);
  const [pendingSync, setPendingSync] = useState(false);
  const [lastCompleted, setLastCompleted] = useState<FocusSession | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const endAtRef = useRef(0);
  /** Remaining ms frozen at pause time; resume builds a fresh endAt from it. */
  const frozenRemainingRef = useRef(0);
  const sessionRef = useRef<FocusSession | null>(null);
  const onCompletedRef = useRef(options.onSessionCompleted);
  onCompletedRef.current = options.onSessionCompleted;
  const cyclesRef = useRef(cyclesCompleted);
  cyclesRef.current = cyclesCompleted;

  const stopTicker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.postMessage({ type: "stop" });
      workerRef.current.terminate();
      workerRef.current = null;
    }
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => stopTicker, [stopTicker]);

  const handleComplete = useCallback(async () => {
    stopTicker();
    const active = sessionRef.current;
    if (!active) return;
    playSessionEndSound();
    const wasFocus = active.kind === "FOCUS";
    const title = wasFocus ? "Focus session finished" : "Break finished";
    const body = wasFocus ? "Time for a break — well done." : "Break over — ready to focus again.";
    showSessionEndNotification(title, body);
    const endedAt = new Date().toISOString();
    const completedLocally: FocusSession = {
      ...active,
      status: "COMPLETED",
      endedAt,
      focusedMinutes: active.kind === "FOCUS" ? active.plannedMinutes : active.focusedMinutes,
    };
    let completedSession = completedLocally;
    let confirmed = false;
    try {
      completedSession = await completeSession(active.id, endedAt);
      setLastCompleted(completedSession);
      confirmed = true;
    } catch {
      // Offline or unreachable: queue the completion for later sync and
      // show the session as pending sync, never as server-confirmed.
      // The queue write is fire-and-forget: a slow or unavailable local
      // store must not block the timer UI.
      void enqueueSync({
        entityType: "focus-session-complete",
        entityId: active.id,
        operation: "update",
        payload: { sessionId: active.id, endedAt },
      }).catch(() => undefined);
      setLastCompleted(completedLocally);
      setPendingSync(true);
    }
    setSession(null);
    sessionRef.current = null;
    setPhase("idle");
    setRemaining(0);
    setPlannedMs(0);
    if (wasFocus) {
      const nextCount = cyclesRef.current + 1;
      setCyclesCompleted(nextCount);
      saveCycles(nextCount);
      setKind(nextKindAfterFocus(nextCount, cyclesBeforeLongBreak));
    } else {
      // A completed long break closes the cycle: the dot count resets.
      if (active.kind === "LONG_BREAK") {
        setCyclesCompleted(0);
        saveCycles(0);
      }
      setKind(nextKindAfterBreak());
    }
    setNoticeKey(confirmed ? "focus.sessionSaved" : "focus.offlineComplete");
    onCompletedRef.current?.(completedSession);
  }, [cyclesBeforeLongBreak, stopTicker]);

  const handleCompleteRef = useRef(handleComplete);
  handleCompleteRef.current = handleComplete;

  const startTicker = useCallback(
    (endAt: number) => {
      endAtRef.current = endAt;
      stopTicker();
      const onTick = (remainingValue: number) => {
        setRemaining(remainingValue);
        if (remainingValue <= 0) {
          void handleCompleteRef.current();
        }
      };
      try {
        if (typeof Worker !== "undefined") {
          const worker = new Worker(new URL("./timer.worker.ts", import.meta.url), {
            type: "module",
          });
          worker.onmessage = (event: MessageEvent<TimerWorkerOutgoing>) => {
            if (event.data.type === "tick") {
              onTick(event.data.remainingMs);
            } else {
              onTick(0);
            }
          };
          worker.onerror = () => {
            // Worker failed (e.g. CSP): fall back to an interval ticker.
            worker.terminate();
            workerRef.current = null;
            intervalRef.current = setInterval(() => {
              onTick(remainingMs(endAtRef.current, Date.now()));
            }, 250);
          };
          workerRef.current = worker;
          worker.postMessage({ type: "start", endAt });
          return;
        }
      } catch {
        // Worker construction failed — fall through to the interval ticker.
      }
      intervalRef.current = setInterval(() => {
        onTick(remainingMs(endAtRef.current, Date.now()));
      }, 250);
    },
    [stopTicker],
  );

  const start = useCallback(
    async (nextKind: SessionKind, plannedMinutes: number, taskLabel?: string) => {
      setErrorKey(null);
      setNoticeKey(null);
      setPendingSync(false);
      let created: FocusSession;
      try {
        created = await startSession({
          kind: nextKind,
          taskLabel: taskLabel && taskLabel.trim().length > 0 ? taskLabel.trim() : undefined,
          plannedMinutes,
        });
      } catch (error) {
        // A 409 means an ACTIVE session already exists on the server —
        // adopt it instead of failing.
        if (error instanceof ApiError && error.status === 409) {
          try {
            const existing = await listMySessions(20);
            const active = existing.find((item) => item.status === "ACTIVE");
            if (active) {
              created = active;
            } else {
              setErrorKey("focus.errorStart");
              return;
            }
          } catch {
            setErrorKey("focus.errorStart");
            return;
          }
        } else {
          setErrorKey("focus.errorStart");
          return;
        }
      }
      const endAt = Date.now() + created.plannedMinutes * 60_000;
      setSession(created);
      sessionRef.current = created;
      setKind(created.kind);
      setPlannedMs(created.plannedMinutes * 60_000);
      setRemaining(created.plannedMinutes * 60_000);
      setPhase("running");
      startTicker(endAt);
    },
    [startTicker],
  );

  const pause = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    const frozen = remainingMs(endAtRef.current, Date.now());
    try {
      const updated = await pauseSession(active.id);
      setSession(updated);
      sessionRef.current = updated;
    } catch {
      setErrorKey("focus.errorPause");
      return;
    }
    stopTicker();
    frozenRemainingRef.current = frozen;
    setRemaining(frozen);
    setPhase("paused");
  }, [stopTicker]);

  const resume = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    try {
      const updated = await resumeSession(active.id);
      setSession(updated);
      sessionRef.current = updated;
    } catch {
      setErrorKey("focus.errorResume");
      return;
    }
    // Fresh deadline from the frozen remainder — never from tick counts,
    // and never from the old endAt (time spent paused must not be lost).
    const endAt = Date.now() + frozenRemainingRef.current;
    setPhase("running");
    startTicker(endAt);
  }, [startTicker]);

  const abandon = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    try {
      await abandonSession(active.id);
    } catch {
      setErrorKey("focus.errorAbandon");
      return;
    }
    stopTicker();
    setSession(null);
    sessionRef.current = null;
    setPhase("idle");
    setRemaining(0);
    setPlannedMs(0);
    setKind("FOCUS");
    setNoticeKey("focus.abandonedNotice");
  }, [stopTicker]);

  return {
    phase,
    session,
    kind,
    remainingMs: remaining,
    plannedMs,
    cyclesCompleted,
    cyclesBeforeLongBreak,
    pendingSync,
    lastCompleted,
    errorKey,
    noticeKey,
    start,
    pause,
    resume,
    abandon,
    dismissNotice: () => setNoticeKey(null),
  };
}
