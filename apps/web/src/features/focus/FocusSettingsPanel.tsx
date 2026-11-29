/**
 * FocusSettingsPanel — timer settings form, leaderboard profile form, and
 * group management (create / join by invite code / leave, invite code with
 * copy button).
 *
 * Note: the Phase 2 contract has no GET profile endpoint, so the profile
 * form starts from the signed-in user's name with opt-in and anonymous
 * unchecked; saving persists via PUT /focus/profile.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../../lib/i18n";
import { createGroup, joinGroup, leaveGroup, updateProfile, updateSettings } from "./focusApi";
import { validateSettings } from "./types";
import type { FocusGroup, FocusSettings } from "./types";

const inputClass =
  "mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white";
const labelClass = "block text-sm font-semibold text-slate-700 dark:text-slate-200";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-50";

export function FocusSettingsPanel({
  settings,
  groups,
}: {
  settings: FocusSettings;
  groups: FocusGroup[];
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FocusSettings>(settings);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FocusSettings, string>>>({});
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [optIn, setOptIn] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  const [groupName, setGroupName] = useState("");
  const [groupType, setGroupType] = useState<"CLASS" | "DORM" | "CLUB">("CLASS");
  const [inviteCode, setInviteCode] = useState("");
  const [groupMessage, setGroupMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const refreshGroups = () => {
    void queryClient.invalidateQueries({ queryKey: ["focus-groups"] });
  };

  const settingsMutation = useMutation({
    mutationFn: updateSettings,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["focus-settings"] });
      setSettingsMessage(t("focus.settingsSaved"));
    },
    onError: () => setSettingsMessage(t("focus.settingsError")),
  });

  const profileMutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: () => setProfileMessage(t("focus.profileSaved")),
    onError: () => setProfileMessage(t("focus.profileError")),
  });

  const createMutation = useMutation({
    mutationFn: createGroup,
    onSuccess: () => {
      setGroupMessage(t("focus.groupCreated"));
      setGroupName("");
      refreshGroups();
    },
    onError: () => setGroupMessage(t("focus.groupError")),
  });

  const joinMutation = useMutation({
    mutationFn: joinGroup,
    onSuccess: () => {
      setGroupMessage(t("focus.joinedGroup"));
      setInviteCode("");
      refreshGroups();
    },
    onError: () => setGroupMessage(t("focus.groupError")),
  });

  const leaveMutation = useMutation({
    mutationFn: leaveGroup,
    onSuccess: () => {
      setGroupMessage(t("focus.leftGroup"));
      refreshGroups();
    },
    onError: () => setGroupMessage(t("focus.groupError")),
  });

  const handleSettingsSubmit = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateSettings(form);
    setFormErrors(validation.errors);
    if (!validation.valid) return;
    setSettingsMessage(null);
    settingsMutation.mutate(form);
  };

  const handleProfileSubmit = (event: FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    profileMutation.mutate({
      displayName: displayName.trim().length > 0 ? displayName.trim() : undefined,
      optIn,
      anonymous,
    });
  };

  const handleCreateGroup = (event: FormEvent) => {
    event.preventDefault();
    if (groupName.trim().length === 0) return;
    setGroupMessage(null);
    createMutation.mutate({ name: groupName.trim(), type: groupType });
  };

  const handleJoinGroup = (event: FormEvent) => {
    event.preventDefault();
    if (inviteCode.trim().length === 0) return;
    setGroupMessage(null);
    joinMutation.mutate(inviteCode.trim());
  };

  const handleCopyCode = (code: string) => {
    try {
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(code).then(() => setCopiedCode(code));
        return;
      }
    } catch {
      // Clipboard unavailable — fall through to the visible code.
    }
    setCopiedCode(code);
  };

  const numberField = (id: string, labelKey: string, value: number, field: keyof FocusSettings) => (
    <div>
      <label htmlFor={id} className={labelClass}>
        {t(labelKey)}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        value={value}
        onChange={(event) =>
          setForm({ ...form, [field]: Number.parseInt(event.target.value, 10) || 0 })
        }
        className={inputClass}
        aria-invalid={formErrors[field] !== undefined}
        aria-describedby={formErrors[field] !== undefined ? `${id}-error` : undefined}
      />
      {formErrors[field] !== undefined ? (
        <p
          id={`${id}-error`}
          className="mt-1 text-sm font-semibold text-red-700 dark:text-red-300"
          role="alert"
        >
          {t(formErrors[field] as string)}
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-6">
      <section
        aria-label={t("focus.settingsTitle")}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("focus.settingsTitle")}
        </h2>
        <form onSubmit={handleSettingsSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          {numberField(
            "focus-focus-minutes",
            "focus.focusMinutes",
            form.focusMinutes,
            "focusMinutes",
          )}
          {numberField(
            "focus-short-break",
            "focus.shortBreakMinutes",
            form.shortBreakMinutes,
            "shortBreakMinutes",
          )}
          {numberField(
            "focus-long-break",
            "focus.longBreakMinutes",
            form.longBreakMinutes,
            "longBreakMinutes",
          )}
          {numberField(
            "focus-cycles",
            "focus.cyclesBeforeLongBreak",
            form.cyclesBeforeLongBreak,
            "cyclesBeforeLongBreak",
          )}
          {numberField(
            "focus-threshold",
            "focus.streakThresholdMinutes",
            form.streakThresholdMinutes,
            "streakThresholdMinutes",
          )}
          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={settingsMutation.isPending}>
              {settingsMutation.isPending ? t("common.saving") : t("focus.saveSettings")}
            </button>
            {settingsMessage ? (
              <p
                className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
                role="status"
              >
                {settingsMessage}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <section
        aria-label={t("focus.profileTitle")}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("focus.profileTitle")}
        </h2>
        <form onSubmit={handleProfileSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="focus-display-name" className={labelClass}>
              {t("focus.displayName")}
            </label>
            <input
              id="focus-display-name"
              type="text"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder={t("focus.displayNamePlaceholder")}
              className={inputClass}
            />
          </div>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={optIn}
              onChange={(event) => setOptIn(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-slate-900"
            />
            <span>
              <span className="font-semibold">{t("focus.optIn")}</span>
              <span className="block text-slate-500 dark:text-slate-400">
                {t("focus.optInHint")}
              </span>
            </span>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-slate-900"
            />
            <span>
              <span className="font-semibold">{t("focus.anonymousLabel")}</span>
              <span className="block text-slate-500 dark:text-slate-400">
                {t("focus.anonymousHint")}
              </span>
            </span>
          </label>
          <button type="submit" className={buttonClass} disabled={profileMutation.isPending}>
            {profileMutation.isPending ? t("common.saving") : t("focus.saveProfile")}
          </button>
          {profileMessage ? (
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200" role="status">
              {profileMessage}
            </p>
          ) : null}
        </form>
      </section>

      <section
        aria-label={t("focus.groupsTitle")}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("focus.groupsTitle")}
        </h2>

        {groups.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("focus.noGroups")}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {groups.map((group) => (
              <li
                key={group.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
              >
                <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900 dark:text-white">
                  {group.name}
                  <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                    {t(
                      `focus.groupType${group.type.charAt(0) + group.type.slice(1).toLowerCase()}`,
                    )}
                    {" · "}
                    {t("focus.members").replace("{count}", String(group.memberCount))}
                    {group.isHost ? ` · ${t("focus.youAreHost")}` : ""}
                  </span>
                </span>
                <code className="rounded bg-slate-100 px-2 py-1 text-sm font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                  {group.inviteCode}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyCode(group.inviteCode)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:text-white"
                  aria-label={t("focus.copyInviteCode")}
                >
                  {copiedCode === group.inviteCode ? t("focus.copied") : t("focus.copyInviteCode")}
                </button>
                <button
                  type="button"
                  onClick={() => leaveMutation.mutate(group.id)}
                  className="min-h-[44px] rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:border-red-400 dark:border-red-800 dark:text-red-300"
                >
                  {t("focus.leave")}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={handleCreateGroup}
          className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t("focus.createGroup")}
          </h3>
          <div>
            <label htmlFor="focus-group-name" className={labelClass}>
              {t("focus.groupName")}
            </label>
            <input
              id="focus-group-name"
              type="text"
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder={t("focus.groupNamePlaceholder")}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="focus-group-type" className={labelClass}>
              {t("focus.groupType")}
            </label>
            <select
              id="focus-group-type"
              value={groupType}
              onChange={(event) => setGroupType(event.target.value as "CLASS" | "DORM" | "CLUB")}
              className={inputClass}
            >
              <option value="CLASS">{t("focus.groupTypeClass")}</option>
              <option value="DORM">{t("focus.groupTypeDorm")}</option>
              <option value="CLUB">{t("focus.groupTypeClub")}</option>
            </select>
          </div>
          <button type="submit" className={buttonClass} disabled={createMutation.isPending}>
            {t("focus.create")}
          </button>
        </form>

        <form
          onSubmit={handleJoinGroup}
          className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t("focus.joinGroup")}
          </h3>
          <div>
            <label htmlFor="focus-invite-code" className={labelClass}>
              {t("focus.inviteCode")}
            </label>
            <input
              id="focus-invite-code"
              type="text"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value)}
              placeholder={t("focus.inviteCodePlaceholder")}
              className={inputClass}
            />
          </div>
          <button type="submit" className={buttonClass} disabled={joinMutation.isPending}>
            {t("focus.join")}
          </button>
        </form>

        {groupMessage ? (
          <p
            className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200"
            role="status"
          >
            {groupMessage}
          </p>
        ) : null}
      </section>
    </div>
  );
}
