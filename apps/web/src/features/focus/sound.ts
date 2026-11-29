/**
 * Session-end sound: a short WebAudio beep sequence, no audio file needed.
 * Mute preference persists in localStorage. Every failure (no AudioContext,
 * autoplay block, missing API) is swallowed — sound must never crash the
 * timer.
 */

const MUTE_KEY = "lomi-focus-muted";

export function isMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "true" : "false");
  } catch {
    // Storage unavailable — the toggle still works for this page load.
  }
}

/** Play three short beeps (880 Hz). Does nothing when muted or unsupported. */
export function playSessionEndSound(): void {
  if (isMuted()) return;
  try {
    const AudioContextClass =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const now = context.currentTime;
    [0, 0.35, 0.7].forEach((offset, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = index === 2 ? 1174.66 : 880;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.3);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.32);
    });
    window.setTimeout(() => {
      void context.close().catch(() => undefined);
    }, 1500);
  } catch {
    // Sound is best-effort; a blocked AudioContext must not break the timer.
  }
}

/**
 * Show a session-end notification when permission is granted. Returns true
 * when a notification was shown, false otherwise (not granted, blocked, or
 * the Notification API is missing).
 */
export function showSessionEndNotification(title: string, body: string): boolean {
  try {
    if (!("Notification" in window)) return false;
    if (Notification.permission !== "granted") return false;
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}

/** Ask for notification permission. Resolves to the resulting permission. */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  try {
    if (!("Notification" in window)) return "denied";
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}
