/**
 * Rooms list page: my rooms, create a room, join by invite code.
 * The invite code is shown for copying after creation (and on each
 * room card), so the host can share it.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { SkeletonList } from "../../components/Skeleton";
import { ApiError } from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { useAuth } from "../auth/AuthContext";
import { createRoom, joinRoom, listMyRooms } from "./roomsApi";
import type { RoomPublic } from "./types";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard unavailable (permissions, insecure context): the caller
    // shows the code itself, so nothing is lost.
    return false;
  }
}

export function RoomsPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    listMyRooms()
      .then((loaded) => {
        if (!cancelled) setRooms(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // user.id only: the auth object identity changes per render.
  }, [user?.id]);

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
          {t("rooms.title")}
        </h1>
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

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setCreateError(t("rooms.errorName"));
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const room = await createRoom(trimmed);
      setRooms((current) => [room, ...current]);
      setName("");
      navigate(`/rooms/${room.id}`);
    } catch (error) {
      setCreateError(error instanceof ApiError ? error.message : t("rooms.errorCreate"));
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (trimmed.length === 0) {
      setJoinError(t("rooms.errorCode"));
      return;
    }
    setJoinError(null);
    setJoining(true);
    try {
      const room = await joinRoom(trimmed);
      setRooms((current) =>
        current.some((entry) => entry.id === room.id) ? current : [room, ...current],
      );
      setCode("");
      navigate(`/rooms/${room.id}`);
    } catch (error) {
      setJoinError(error instanceof ApiError ? error.message : t("rooms.errorJoin"));
    } finally {
      setJoining(false);
    }
  };

  const handleCopy = async (inviteCode: string) => {
    const ok = await copyText(inviteCode);
    setCopiedCode(ok ? inviteCode : null);
    if (ok) {
      window.setTimeout(
        () => setCopiedCode((current) => (current === inviteCode ? null : current)),
        2000,
      );
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("rooms.title")}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">{t("rooms.subtitle")}</p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <form
          onSubmit={(event) => void handleCreate(event)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t("rooms.createRoom")}
          </h2>
          <label
            htmlFor="room-name"
            className="mt-3 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("rooms.roomName")}
          </label>
          <input
            id="room-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("rooms.roomNamePlaceholder")}
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
          {createError ? (
            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {createError}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={creating}
            className="mt-3 min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {creating ? t("common.saving") : t("rooms.create")}
          </button>
        </form>

        <form
          onSubmit={(event) => void handleJoin(event)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t("rooms.joinRoom")}
          </h2>
          <label
            htmlFor="invite-code"
            className="mt-3 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("rooms.inviteCode")}
          </label>
          <input
            id="invite-code"
            type="text"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t("rooms.inviteCodePlaceholder")}
            autoCapitalize="characters"
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 font-mono text-sm"
          />
          {joinError ? (
            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {joinError}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={joining}
            className="mt-3 min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {joining ? t("common.saving") : t("rooms.join")}
          </button>
        </form>
      </div>

      <h2 className="mt-8 text-lg font-bold text-slate-900 dark:text-white">
        {t("rooms.yourRooms")}
      </h2>
      {loading ? (
        <div className="mt-2">
          <SkeletonList rows={3} label={t("common.loading")} />
        </div>
      ) : loadError ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
          {t("rooms.errorLoad")}
        </p>
      ) : rooms.length === 0 ? (
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("rooms.noRooms")}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {rooms.map((room) => (
            <li
              key={room.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  to={`/rooms/${room.id}`}
                  className="text-base font-bold text-slate-900 dark:text-white underline-offset-2 hover:underline"
                >
                  {room.name}
                </Link>
                <span className="text-sm text-slate-600 dark:text-slate-300">
                  {t("rooms.memberCount").replace(
                    "{count}",
                    String(room.members.length > 0 ? room.members.length : room.memberCount),
                  )}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 font-mono text-sm text-slate-800 dark:text-slate-100">
                  {room.inviteCode}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(room.inviteCode)}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400"
                >
                  {copiedCode === room.inviteCode ? t("rooms.copied") : t("rooms.copyCode")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
