/**
 * Room detail page: member list + presence, the shared Pomodoro timer,
 * shared decks/notes, and chat.
 *
 * The timer shown here is the SERVER's state: the initial load comes
 * from GET /rooms/:id and every change arrives over SSE. The remaining
 * time is derived from the server's endsAt and re-rendered once a
 * second; the page never runs its own countdown and never invents a
 * timer state while disconnected — it shows "reconnecting…" instead.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ROOM_MESSAGE_MAX_CHARS } from "@lomi-study/shared";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { useAuth } from "../auth/AuthContext";
import {
  controlTimer,
  getRoom,
  getRoomTimer,
  leaveRoom,
  listMessages,
  listSharedContent,
  muteMember,
  removeMember,
  reportMessage,
  sendMessage,
  unmuteMember,
} from "./roomsApi";
import type {
  RoomMember,
  RoomMessage,
  RoomPublic,
  RoomTimer,
  SharedDeck,
  SharedNote,
} from "./types";
import { displayRemainingSeconds, formatRemaining } from "./types";
import { useRoomEvents } from "./useRoomEvents";

const MESSAGE_MAX = ROOM_MESSAGE_MAX_CHARS;

function timerStateKey(state: RoomTimer["state"]): string {
  if (state === "FOCUS") return "rooms.timerFocus";
  if (state === "BREAK") return "rooms.timerBreak";
  return "rooms.timerIdle";
}

export function RoomPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [room, setRoom] = useState<RoomPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [timerError, setTimerError] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [shared, setShared] = useState<{ decks: SharedDeck[]; notes: SharedNote[] }>({
    decks: [],
    notes: [],
  });
  const [leaving, setLeaving] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const applyRoom = useCallback((next: RoomPublic) => {
    setRoom(next);
  }, []);

  const handlers = {
    onTimer: useCallback((timer: RoomTimer) => {
      setRoom((current) => (current ? { ...current, timer } : current));
    }, []),
    onMembers: useCallback((incoming: RoomMember[]) => {
      // Presence entries carry userId/displayName/online AND the mute
      // state (mutedUntil), so merge them into the known members
      // (keeping role) and append anyone genuinely new instead of
      // replacing the list.
      setRoom((current) => {
        if (!current) return current;
        const merged = current.members.map((member) => {
          const update = incoming.find((entry) => entry.userId === member.userId);
          return update
            ? { ...member, name: update.name, online: update.online, muted: update.muted }
            : member;
        });
        for (const entry of incoming) {
          if (!merged.some((member) => member.userId === entry.userId)) {
            merged.push(entry);
          }
        }
        return { ...current, members: merged };
      });
    }, []),
    onMessage: useCallback((message: RoomMessage) => {
      setMessages((current) =>
        current.some((entry) => entry.id === message.id) ? current : [...current, message],
      );
    }, []),
    onRoom: applyRoom,
  };

  const { connection } = useRoomEvents(id ?? "", handlers);

  useEffect(() => {
    if (!id || !user) return;
    let cancelled = false;
    setLoading(true);
    getRoom(id)
      .then((loaded) => {
        if (!cancelled) setRoom(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    listMessages(id)
      .then((loaded) => {
        if (!cancelled) setMessages(loaded);
      })
      .catch(() => {
        // Chat loads best-effort; the room itself is the primary load.
      });
    // The detail response carries no timer, so fetch it directly too —
    // the SSE snapshot normally delivers it first, this is the fallback.
    getRoomTimer(id)
      .then((timer) => {
        if (!cancelled) setRoom((current) => (current ? { ...current, timer } : current));
      })
      .catch(() => {
        // Timer loads best-effort; the SSE snapshot is the primary path.
      });
    listSharedContent(id)
      .then((loaded) => {
        if (!cancelled) setShared(loaded);
      })
      .catch(() => {
        // Shared decks load best-effort; the section stays empty on failure.
      });
    return () => {
      cancelled = true;
    };
    // user.id only: the auth object identity changes per render.
  }, [id, user?.id]);

  // Re-render the remaining time once a second from the server's endsAt.
  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    // jsdom has no scrollIntoView; guard so tests (and any environment
    // without it) do not crash on new messages.
    messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages.length]);

  if (authLoading || loading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p className="text-slate-600 dark:text-slate-300">{t("common.loading")}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("rooms.loginRequired")}</p>
        <Link
          to="/login"
          className="mt-4 inline-block min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
        >
          {t("nav.login")}
        </Link>
      </div>
    );
  }

  if (loadError || !room) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t("rooms.roomNotFound")}
        </p>
        <Link
          to="/rooms"
          className="mt-4 inline-block text-sm font-semibold text-slate-800 dark:text-slate-100 underline"
        >
          {t("rooms.backToRooms")}
        </Link>
      </div>
    );
  }

  const myMember = room.members.find((member) => member.userId === user.id);
  const isHost = room.hostId === user.id;
  const isMuted = myMember?.muted === true;
  const timer = room.timer;
  const remainingSeconds = displayRemainingSeconds(timer, nowMs);

  const handleTimer = async (
    action: "start" | "pause" | "resume" | "stop",
    kind?: "FOCUS" | "BREAK",
  ) => {
    setTimerError(null);
    try {
      const updated = await controlTimer(room.id, action, {
        kind,
        durationMinutes: action === "start" ? durationMinutes : undefined,
      });
      // controlTimer returns the timer only — merge it into the room,
      // never replace the room with it.
      setRoom((current) => (current ? { ...current, timer: updated } : current));
    } catch (error) {
      setTimerError(error instanceof ApiError ? error.message : t("rooms.timerError"));
    }
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (body.length === 0 || body.length > MESSAGE_MAX || isMuted) return;
    setSendError(null);
    setSending(true);
    try {
      const sent = await sendMessage(room.id, body);
      setMessages((current) =>
        current.some((entry) => entry.id === sent.id) ? current : [...current, sent],
      );
      setDraft("");
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setSendError(t("rooms.chatRateLimited"));
      } else {
        setSendError(error instanceof ApiError ? error.message : t("rooms.chatError"));
      }
    } finally {
      setSending(false);
    }
  };

  const handleReport = async (messageId: string) => {
    try {
      await reportMessage(room.id, messageId);
      setReportedIds((current) => new Set(current).add(messageId));
    } catch {
      setMemberError(t("rooms.reportError"));
    }
  };

  const handleMuteToggle = async (member: RoomMember) => {
    setMemberError(null);
    try {
      if (member.muted) {
        await unmuteMember(room.id, member.userId);
      } else {
        await muteMember(room.id, member.userId);
      }
      setRoom((current) =>
        current
          ? {
              ...current,
              members: current.members.map((entry) =>
                entry.userId === member.userId ? { ...entry, muted: !entry.muted } : entry,
              ),
            }
          : current,
      );
    } catch {
      setMemberError(t("rooms.memberError"));
    }
  };

  const handleRemove = async (member: RoomMember) => {
    if (!window.confirm(t("rooms.removeConfirm"))) return;
    setMemberError(null);
    try {
      await removeMember(room.id, member.userId);
      setRoom((current) =>
        current
          ? {
              ...current,
              members: current.members.filter((entry) => entry.userId !== member.userId),
            }
          : current,
      );
    } catch {
      setMemberError(t("rooms.memberError"));
    }
  };

  const handleLeave = async () => {
    setLeaving(true);
    try {
      await leaveRoom(room.id);
      navigate("/rooms");
    } catch {
      setMemberError(t("rooms.errorLeave"));
      setLeaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <Link
        to="/rooms"
        className="text-sm font-semibold text-slate-800 dark:text-slate-100 underline"
      >
        {t("rooms.backToRooms")}
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{room.name}</h1>
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            connection === "connected"
              ? "bg-emerald-100 text-emerald-800 "
              : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connection === "connected" ? "bg-emerald-600" : "bg-amber-600"
            }`}
          />
          {connection === "connected" ? t("rooms.live") : t("rooms.reconnecting")}
        </span>
      </div>
      <p className="mt-1 font-mono text-sm text-slate-600 dark:text-slate-300">
        {t("rooms.inviteCode")}: {room.inviteCode}
      </p>

      {/* Shared timer — server state only */}
      <section
        aria-label={t("rooms.timerTitle")}
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t("rooms.timerTitle")}
        </h2>
        <p
          className="mt-2 text-center text-5xl font-extrabold tabular-nums text-slate-900 dark:text-white"
          aria-live="off"
        >
          {timer.state === "IDLE" ? "--:--" : formatRemaining(remainingSeconds)}
        </p>
        <p
          className="mt-1 text-center text-sm font-semibold text-slate-700 dark:text-slate-200"
          aria-live="polite"
        >
          {t(timerStateKey(timer.state))}
          {timer.paused ? ` · ${t("rooms.timerPaused")}` : ""}
        </p>
        {timerError ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
            {timerError}
          </p>
        ) : null}
        {isHost ? (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <label
              htmlFor="timer-minutes"
              className="text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("rooms.timerDuration")}
            </label>
            <input
              id="timer-minutes"
              type="number"
              min={1}
              max={240}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
              className="min-h-11 w-20 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            />
            {timer.state === "IDLE" ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleTimer("start", "FOCUS")}
                  className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
                >
                  {t("rooms.timerStartFocus")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTimer("start", "BREAK")}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  {t("rooms.timerStartBreak")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleTimer("pause")}
                  className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
                >
                  {t("rooms.timerPause")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTimer("resume")}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  {t("rooms.timerResume")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTimer("stop")}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  {t("rooms.timerStop")}
                </button>
              </>
            )}
          </div>
        ) : (
          <p className="mt-3 text-center text-sm text-slate-600 dark:text-slate-300">
            {t("rooms.timerHostOnly")}
          </p>
        )}
      </section>

      {/* Members + presence */}
      <section
        aria-label={t("rooms.members")}
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t("rooms.members")} ·{" "}
          {t("rooms.memberCount").replace(
            "{count}",
            String(room.members.length > 0 ? room.members.length : room.memberCount),
          )}
        </h2>
        {memberError ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
            {memberError}
          </p>
        ) : null}
        <ul className="mt-3 space-y-2">
          {room.members.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${member.online ? "bg-emerald-600" : "bg-slate-400"}`}
                aria-hidden="true"
              />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {member.name}
                {member.userId === user.id ? ` (${t("rooms.you")})` : ""}
              </span>
              {member.role === "HOST" ? (
                <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                  {t("rooms.host")}
                </span>
              ) : null}
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {member.online ? t("rooms.online") : t("rooms.offline")}
              </span>
              {member.muted ? (
                <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  {t("rooms.muted")}
                </span>
              ) : null}
              {isHost && member.userId !== user.id ? (
                <span className="ml-auto flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleMuteToggle(member)}
                    className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {member.muted ? t("rooms.unmute") : t("rooms.mute")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemove(member)}
                    className="min-h-11 rounded-lg border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-red-700 dark:text-red-300"
                  >
                    {t("rooms.remove")}
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => void handleLeave()}
          disabled={leaving}
          className="mt-4 min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
        >
          {t("rooms.leave")}
        </button>
      </section>

      {/* Shared decks & notes (read-only, from GET /rooms/:id/decks) */}
      <section
        aria-label={t("rooms.sharedDecks")}
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t("rooms.sharedDecks")}
        </h2>
        {shared.decks.length === 0 && shared.notes.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {t("rooms.sharedDecksEmpty")}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shared.decks.map((deck) => (
              <li key={deck.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-slate-900 dark:text-white">{deck.name}</span>
                {deck.userId ? (
                  <span className="text-slate-600 dark:text-slate-300">
                    {room.members.find((member) => member.userId === deck.userId)?.name ?? ""}
                  </span>
                ) : null}
                {deck.cardCount !== undefined ? (
                  <span className="text-slate-600 dark:text-slate-300">
                    {t("rooms.sharedDeckCards").replace("{count}", String(deck.cardCount))}
                  </span>
                ) : null}
                <Link
                  to="/flashcards"
                  className="font-semibold text-slate-800 dark:text-slate-100 underline"
                >
                  {t("rooms.openDeck")}
                </Link>
              </li>
            ))}
            {shared.notes.map((note) => (
              <li key={note.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-slate-900 dark:text-white">{note.title}</span>
                {note.userId ? (
                  <span className="text-slate-600 dark:text-slate-300">
                    {room.members.find((member) => member.userId === note.userId)?.name ?? ""}
                  </span>
                ) : null}
                <Link
                  to="/flashcards"
                  className="font-semibold text-slate-800 dark:text-slate-100 underline"
                >
                  {t("rooms.openDeck")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Chat */}
      <section
        aria-label={t("rooms.chatTitle")}
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t("rooms.chatTitle")}
        </h2>
        <ul className="mt-3 max-h-80 space-y-3 overflow-y-auto" aria-live="polite">
          {messages.length === 0 ? (
            <li className="text-sm text-slate-600 dark:text-slate-300">{t("rooms.chatEmpty")}</li>
          ) : (
            messages.map((message) => (
              <li key={message.id} className="rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {message.authorName}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {message.createdAt ? new Date(message.createdAt).toLocaleTimeString() : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleReport(message.id)}
                    disabled={reportedIds.has(message.id)}
                    className="ml-auto min-h-11 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 underline disabled:opacity-50"
                  >
                    {reportedIds.has(message.id) ? t("rooms.reported") : t("rooms.report")}
                  </button>
                </div>
                <p className="mt-1 text-sm text-slate-800 dark:text-slate-100">{message.body}</p>
              </li>
            ))
          )}
          <div ref={messagesEndRef} />
        </ul>
        {isMuted ? (
          <p role="alert" className="mt-3 text-sm font-semibold text-amber-800 dark:text-amber-200">
            {t("rooms.chatMuted")}
          </p>
        ) : null}
        <form onSubmit={(event) => void handleSend(event)} className="mt-3">
          <label htmlFor="chat-draft" className="sr-only">
            {t("rooms.chatTitle")}
          </label>
          <textarea
            id="chat-draft"
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, MESSAGE_MAX))}
            placeholder={t("rooms.chatPlaceholder")}
            rows={2}
            maxLength={MESSAGE_MAX}
            disabled={isMuted}
            className="min-h-11 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm disabled:opacity-50"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
              {t("rooms.charCount").replace("{count}", String(draft.length))}
            </span>
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0 || isMuted}
              className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {t("rooms.chatSend")}
            </button>
          </div>
          {sendError ? (
            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {sendError}
            </p>
          ) : null}
        </form>
      </section>
    </div>
  );
}
