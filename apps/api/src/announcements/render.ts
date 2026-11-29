/**
 * Server-side announcement poster rendering (PNG 1080x1350 + A4 PDF)
 * with Playwright Chromium, reusing the certificate render module's
 * browser launcher (getBrowser). If Chromium is missing the route answers
 * 503 RenderUnavailable — never fake output.
 */
import { ApiError } from "../errors.js";
import { getBrowser, type RenderOptions } from "../certificates/render.js";
import type { Announcement } from "@prisma/client";
import { formatAnnouncementDate } from "../services/announcements.js";

export const ANNOUNCEMENT_WIDTH = 1080;
export const ANNOUNCEMENT_HEIGHT = 1350;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildAnnouncementHtml(row: Announcement): string {
  const dateLine = row.dateTime
    ? (() => {
        const { gregorian, ethiopian } = formatAnnouncementDate(row.dateTime as Date);
        return `<div class="meta">${escapeHtml(gregorian)}</div><div class="meta">${escapeHtml(ethiopian)}</div>`;
      })()
    : "";
  const meta = [row.place, row.audience, row.contact]
    .filter((v): v is string => v !== null)
    .map((v) => `<div class="meta">${escapeHtml(v)}</div>`)
    .join("");
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: ${ANNOUNCEMENT_WIDTH}px; height: ${ANNOUNCEMENT_HEIGHT}px; overflow: hidden; }
  .poster { position: relative; width: ${ANNOUNCEMENT_WIDTH}px; height: ${ANNOUNCEMENT_HEIGHT}px; background: #f8f7f2; color: #1a2e22; font-family: 'Public Sans', system-ui, sans-serif; padding: 96px 84px; }
  .template { font-size: 22px; letter-spacing: 6px; font-weight: 700; color: #0f766e; text-transform: uppercase; }
  .title { margin-top: 28px; font-size: 64px; line-height: 1.15; font-weight: 700; }
  .rule { width: 140px; height: 5px; background: #0f766e; margin: 36px 0; }
  .body { font-size: 30px; line-height: 1.55; white-space: pre-wrap; }
  .meta { margin-top: 18px; font-size: 26px; color: #334155; }
  .cta { position: absolute; left: 84px; right: 84px; bottom: 88px; font-size: 30px; font-weight: 700; color: #0f766e; }
  .brand { position: absolute; left: 84px; bottom: 40px; font-size: 20px; letter-spacing: 2px; color: #64748b; }
</style></head>
<body>
<div class="poster">
  <div class="template">${escapeHtml(row.template.replace(/_/g, " "))}</div>
  <div class="title">${escapeHtml(row.title)}</div>
  <div class="rule"></div>
  <div class="body">${escapeHtml(row.body)}</div>
  ${dateLine}
  ${meta}
  ${row.callToAction ? `<div class="cta">${escapeHtml(row.callToAction)}</div>` : ""}
  <div class="brand">LOMI-STUDY &middot; AASTU</div>
</div>
</body></html>`;
}

export async function renderAnnouncementPng(
  row: Announcement,
  options: RenderOptions,
): Promise<Buffer> {
  try {
    const browser = await getBrowser(options);
    const page = await browser.newPage({
      viewport: { width: ANNOUNCEMENT_WIDTH, height: ANNOUNCEMENT_HEIGHT },
      deviceScaleFactor: 1,
    });
    try {
      await page.setContent(buildAnnouncementHtml(row), {
        waitUntil: "domcontentloaded",
        timeout: 15_000,
      });
      const element = page.locator(".poster");
      await element.waitFor({ state: "attached", timeout: 5_000 });
      // `return await`: the finally below closes the page, so the
      // screenshot must finish before it runs (same pattern as the
      // certificate renderer's renderWithPage).
      return await element.screenshot({ type: "png" });
    } finally {
      await page.close().catch(() => undefined);
    }
  } catch (error) {
    throw new ApiError(
      503,
      "RENDER_UNAVAILABLE",
      `Announcement PNG could not be rendered: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function renderAnnouncementPdf(
  row: Announcement,
  options: RenderOptions,
): Promise<Buffer> {
  try {
    const browser = await getBrowser(options);
    const page = await browser.newPage({
      viewport: { width: ANNOUNCEMENT_WIDTH, height: ANNOUNCEMENT_HEIGHT },
      deviceScaleFactor: 1,
    });
    try {
      await page.setContent(buildAnnouncementHtml(row), {
        waitUntil: "domcontentloaded",
        timeout: 15_000,
      });
      // `return await`: see the PNG function — the page must stay open
      // until the PDF bytes are produced.
      return await page.pdf({ format: "A4", landscape: false, printBackground: true });
    } finally {
      await page.close().catch(() => undefined);
    }
  } catch (error) {
    throw new ApiError(
      503,
      "RENDER_UNAVAILABLE",
      `Announcement PDF could not be rendered: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
