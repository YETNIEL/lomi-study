/**
 * Focus timer Web Worker.
 *
 * The worker owns nothing but the wall clock: given an `endAt` timestamp
 * it posts `{ type: "tick", remainingMs }` every 250 ms, where
 * `remainingMs = endAt - Date.now()`, and `{ type: "done" }` when the
 * deadline passes. It never counts ticks, so background tabs, throttling
 * and laptop sleep cannot drift the timer — the React side always
 * recomputes from the same wall-clock deadline.
 */

export type TimerWorkerIncoming = { type: "start"; endAt: number } | { type: "stop" };

export type TimerWorkerOutgoing = { type: "tick"; remainingMs: number } | { type: "done" };

let intervalId: ReturnType<typeof setInterval> | null = null;

function stop(): void {
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

self.onmessage = (event: MessageEvent<TimerWorkerIncoming>) => {
  const message = event.data;
  if (message.type === "stop") {
    stop();
    return;
  }
  if (message.type === "start") {
    stop();
    const endAt = message.endAt;
    const tick = () => {
      const remainingMs = endAt - Date.now();
      if (remainingMs <= 0) {
        stop();
        self.postMessage({ type: "done" } satisfies TimerWorkerOutgoing);
      } else {
        self.postMessage({ type: "tick", remainingMs } satisfies TimerWorkerOutgoing);
      }
    };
    tick();
    intervalId = setInterval(tick, 250);
  }
};
