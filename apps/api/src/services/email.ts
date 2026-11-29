/**
 * Outbound email via nodemailer.
 *
 * When SMTP is not configured, nothing is sent: the link is logged
 * server-side with a "[DEV ONLY — SMTP not configured]" prefix so a
 * developer can complete the flow by hand. That log line must never be
 * enabled in production (see config.ts, which warns at boot when SMTP is
 * missing in production). The seed admin is pre-verified, so it never
 * needs an email.
 */
import nodemailer from "nodemailer";
import type { AppConfig } from "../config.js";

export interface Mailer {
  sendMail(options: { to: string; subject: string; text: string }): Promise<void>;
}

export function createMailer(config: AppConfig): Mailer {
  if (!config.smtpConfigured) {
    return {
      async sendMail(options) {
        console.log(
          `[DEV ONLY — SMTP not configured] Email to ${options.to} not sent.\n` +
            `Subject: ${options.subject}\n${options.text}`,
        );
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
  });
  return {
    async sendMail(options) {
      await transport.sendMail({
        from: config.SMTP_FROM ?? config.SMTP_USER,
        to: options.to,
        subject: options.subject,
        text: options.text,
      });
    },
  };
}

export function buildPasswordResetLink(appUrl: string, token: string): string {
  return `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
}

export function buildEmailVerificationLink(appUrl: string, token: string): string {
  return `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
}
