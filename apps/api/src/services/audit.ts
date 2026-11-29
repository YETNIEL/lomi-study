/**
 * Audit log writer.
 *
 * Action names use the dotted form from docs/RULES.md §7
 * (certificate.issue, certificate.revoke, user.register, ...), NOT the
 * SCREAMING_SNAKE names in the Phase 2 task brief — RULES.md is the binding
 * contract here. Rows are append-only: there is no update or delete path.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

export type AuditAction =
  | "user.register"
  | "auth.login"
  | "auth.password_change"
  | "auth.password_reset"
  | "certificate.issue"
  | "certificate.batch_issue"
  | "certificate.revoke"
  | "focus.session_start"
  | "focus.session_complete"
  | "focus.session_pause"
  | "focus.session_resume"
  | "focus.session_abandon"
  | "focus.settings_update"
  | "focus.profile_update"
  | "focus.group_create"
  | "focus.group_join"
  | "focus.group_leave"
  | "focus.leaderboard_recompute"
  | "admin.invite_issuer"
  | "auth.accept_invite"
  | "gpa.profile_update"
  | "gpa.course_create"
  | "gpa.course_update"
  | "gpa.course_delete"
  | "announcement.create"
  | "announcement.update"
  | "announcement.delete"
  | "deck.create"
  | "deck.update"
  | "deck.delete"
  | "card.create"
  | "card.update"
  | "card.delete"
  | "card.review"
  | "note.create"
  | "note.update"
  | "note.delete"
  | "sync.push"
  | "quiz.file_upload"
  | "quiz.generate"
  | "quiz.update"
  | "ai.draft_announcement"
  | "room.create"
  | "room.join"
  | "room.leave"
  | "room.member_mute"
  | "room.member_unmute"
  | "room.member_remove"
  | "room.message_send"
  | "room.message_report"
  | "room.timer_start"
  | "room.timer_pause"
  | "room.timer_resume"
  | "room.timer_stop"
  | "games.score_submit";

export async function writeAuditLog(
  db: PrismaClient | Prisma.TransactionClient,
  entry: {
    actorId: string | null;
    action: AuditAction;
    entityType: string;
    entityId?: string | null;
    detail?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      detail: entry.detail ?? undefined,
    },
  });
}
