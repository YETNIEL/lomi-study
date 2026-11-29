/**
 * Server-side certificate rendering (PNG + PDF) with Playwright Chromium.
 *
 * The renderer builds the SAME certificate markup/CSS from the stored
 * template designJson + certificate row that the web component renders
 * (1123x794 px canvas, same colours/fonts). The web worker mirrors this
 * layout; if the web component lands first, reconcile the two against
 * designJson — colours and fonts always come from designJson, never
 * hard-coded here.
 *
 * Fonts: Cinzel / Cormorant Garamond / Playfair Display / Public Sans via
 * a Google Fonts link (network at render time is acceptable in this VM for
 * verification; production rendering should self-host them). Noto Sans
 * Ethiopic — needed for Amharic recipient names — is embedded as a base64
 * @font-face read from the committed copy the web worker provides
 * (apps/web/public/assets/fonts/NotoSansEthiopic.woff2); in the Docker
 * image the same file is copied to apps/api/assets/fonts/ (see
 * Dockerfile.api). If neither copy exists, Amharic names fall back to
 * system fonts and the render still succeeds.
 *
 * Crest: the placeholder crest SVG is inlined from
 * apps/web/public/assets/branding/crest.placeholder.svg (CREST_PATH,
 * "/assets/..." is resolved against the web public dir); the Docker image
 * carries a copy under apps/api/assets/branding/. The extracted AASTU
 * crest.png / watermark.png are NEVER used (see docs/RULES.md §8).
 *
 * No render caching: PNG/PDF are re-rendered on every request so a revoked
 * certificate's file always reflects its revoked status.
 *
 * If Chromium is not installed, rendering fails with a clear
 * RenderUnavailableError and the route answers 503 — never fake output.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright";
import { OFFICIAL_DRAFT, buildVerifyUrl, type CertificateDesign } from "@lomi-study/shared";
import { ApiError } from "../errors.js";
import { buildVerifyQrDataUrl } from "../services/qr.js";
import type { CertificatePublicRow } from "../services/certificates.js";

export const CERT_WIDTH = 1123;
export const CERT_HEIGHT = 794;
export const PNG_DEVICE_SCALE_FACTOR = 2.5; // 1123 * 2.5 = 2808, 794 * 2.5 = 1985

export class RenderUnavailableError extends Error {}

function findRepoRoot(startDir: string): string | null {
  let dir = startDir;
  for (let depth = 0; depth < 10; depth += 1) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function readFirstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return fs.readFileSync(candidate, "utf8");
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function readFirstExistingBuffer(candidates: string[]): Buffer | null {
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return fs.readFileSync(candidate);
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

interface RenderAssets {
  notoWoff2Base64: string | null;
  crestSvg: string | null;
}

function loadRenderAssets(crestPath: string): RenderAssets {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = findRepoRoot(here);
  const roots = repoRoot ? [repoRoot] : [path.resolve(here, "..", "..", "..", "..")];
  const fontCandidates = roots.flatMap((root) => [
    path.join(root, "apps", "api", "assets", "fonts", "NotoSansEthiopic.woff2"),
    path.join(root, "apps", "web", "public", "assets", "fonts", "NotoSansEthiopic.woff2"),
  ]);
  const font = readFirstExistingBuffer(fontCandidates);
  const crestCandidates = roots.flatMap((root) => {
    const webPath = crestPath.startsWith("/assets/")
      ? path.join(root, "apps", "web", "public", crestPath)
      : path.join(root, "apps", "web", "public", "assets", "branding", "crest.placeholder.svg");
    return [path.join(root, "apps", "api", "assets", "branding", "crest.placeholder.svg"), webPath];
  });
  const crestSvg = readFirstExisting(crestCandidates);
  return { notoWoff2Base64: font ? font.toString("base64") : null, crestSvg };
}

export interface RenderOptions {
  appUrl: string;
  crestPath: string;
  officialDraft: boolean;
  chromiumExecutablePath?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildCertificateHtml(
  cert: CertificatePublicRow,
  design: CertificateDesign,
  qrDataUrl: string,
  options: { appUrl: string; crestPath: string; officialDraft: boolean },
): string {
  const assets = loadRenderAssets(options.crestPath);
  const { background, accent, frame, bandGradient } = design.colors;
  const fonts = design.fonts;
  const isSupervisor = design.design === "supervisor";
  const isCoordinator = design.design === "coordinator";
  const draft = options.officialDraft;
  const verifyUrl = buildVerifyUrl(options.appUrl, cert.publicToken);
  const bandStyle = isSupervisor
    ? `background: linear-gradient(90deg, ${bandGradient?.join(", ") ?? `${accent}, ${accent}`});`
    : "";
  const crest = assets.crestSvg
    ? `<div class="crest">${assets.crestSvg}</div>`
    : `<div class="crest crest-fallback">AASTU</div>`;
  const notoFace = assets.notoWoff2Base64
    ? `@font-face { font-family: 'Noto Sans Ethiopic'; src: url(data:font/woff2;base64,${assets.notoWoff2Base64}) format('woff2'); font-weight: 400 700; font-display: swap; }`
    : "";
  const revokedStamp =
    cert.status === "REVOKED"
      ? `<div class="revoked-stamp">REVOKED</div>
         <div class="revoked-note">This certificate was revoked${cert.revokeReason ? `: ${escapeHtml(cert.revokeReason)}` : "."}</div>`
      : "";
  const draftBanner = draft
    ? `<div class="draft-banner">DRAFT — not an official AASTU document</div>`
    : "";
  const signature = cert.presidentName
    ? `<div class="sig-block">
         <div class="sig-name">${escapeHtml(cert.presidentName)}</div>
         <div class="sig-title">${escapeHtml(cert.presidentTitle ?? "")}</div>
       </div>`
    : `<div class="sig-block"><div class="sig-name">&nbsp;</div><div class="sig-title">&nbsp;</div></div>`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Playfair+Display:ital,wght@0,600;1,600&family=Public+Sans:wght@400;600&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  ${notoFace}
  body { width: ${CERT_WIDTH}px; height: ${CERT_HEIGHT}px; overflow: hidden; }
  .cert { position: relative; width: ${CERT_WIDTH}px; height: ${CERT_HEIGHT}px; background: ${background}; color: ${accent}; font-family: '${fonts.sans}', 'Noto Sans Ethiopic', sans-serif; }
  .frame-outer { position: absolute; inset: 14px; border: 3px solid ${frame}; }
  .frame-inner { position: absolute; inset: 24px; border: 1px solid ${frame}; }
  ${isCoordinator ? `.edge-band { position: absolute; left: 0; top: 0; bottom: 0; width: 92px; background: ${frame}; }` : ""}
  ${isSupervisor ? `.top-band { position: absolute; left: 0; right: 0; top: 0; height: 26px; ${bandStyle} }` : ""}
  .content { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 58px ${isCoordinator ? 130 : 90}px 40px ${isCoordinator ? 130 : 90}px; }
  .crest { width: 92px; height: 92px; }
  .crest svg { width: 92px; height: 92px; }
  .crest-fallback { display: flex; align-items: center; justify-content: center; border: 2px solid ${frame}; border-radius: 50%; font-family: '${fonts.display}', serif; font-weight: 700; letter-spacing: 2px; }
  .uni { margin-top: 10px; font-family: '${fonts.display}', serif; font-size: 15px; letter-spacing: 3.5px; font-weight: 700; }
  .uni-sub { font-size: 11px; letter-spacing: 2px; opacity: 0.85; margin-top: 2px; }
  .title { margin-top: 22px; font-family: '${fonts.display}', serif; font-size: 40px; font-weight: 700; letter-spacing: 2px; }
  .title-rule { width: 180px; height: 2px; background: ${accent}; margin: 10px auto 0; }
  .presented { margin-top: 18px; font-family: '${fonts.alt}', serif; font-style: italic; font-size: 17px; }
  .recipient { margin-top: 8px; font-family: '${fonts.body}', 'Noto Sans Ethiopic', serif; font-size: 46px; font-weight: 600; line-height: 1.1; }
  .citation { margin-top: 14px; font-family: '${fonts.body}', 'Noto Sans Ethiopic', serif; font-size: 19px; line-height: 1.45; max-width: 760px; }
  .program { margin-top: 14px; font-size: 14px; letter-spacing: 1.5px; font-weight: 600; }
  .meta { margin-top: 6px; font-size: 13px; opacity: 0.9; }
  .bottom { position: absolute; left: 90px; right: 90px; bottom: 52px; display: flex; justify-content: space-between; align-items: flex-end; }
  .sig-block { text-align: center; min-width: 220px; }
  .sig-name { font-family: '${fonts.alt}', serif; font-size: 19px; font-weight: 600; border-top: 1px solid ${accent}; padding-top: 6px; }
  .sig-title { font-size: 12px; margin-top: 2px; }
  .qr { text-align: center; }
  .qr img { width: 96px; height: 96px; }
  .qr-label { font-size: 10px; margin-top: 2px; }
  .number { position: absolute; left: 100px; bottom: 30px; font-size: 11px; letter-spacing: 1px; }
  .verify-url { position: absolute; right: 100px; bottom: 30px; font-size: 11px; }
  .draft-banner { position: absolute; top: 30px; left: 50%; transform: translateX(-50%); background: ${accent}; color: ${background}; font-size: 11px; font-weight: 600; letter-spacing: 2px; padding: 4px 14px; border-radius: 2px; }
  .revoked-stamp { position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%) rotate(-14deg); border: 4px solid #b91c1c; color: #b91c1c; font-size: 54px; font-weight: 700; letter-spacing: 8px; padding: 6px 24px; border-radius: 6px; opacity: 0.85; }
  .revoked-note { margin-top: 10px; color: #b91c1c; font-size: 14px; font-weight: 600; }
</style></head>
<body>
<div class="cert">
  <div class="frame-outer"></div><div class="frame-inner"></div>
  ${isCoordinator ? `<div class="edge-band"></div>` : ""}
  ${isSupervisor ? `<div class="top-band"></div>` : ""}
  ${draftBanner}
  <div class="content">
    ${crest}
    <div class="uni">ADDIS ABABA SCIENCE AND TECHNOLOGY UNIVERSITY</div>
    <div class="uni-sub">FRESHMAN WELCOMING PROGRAM</div>
    <div class="title">Certificate of Appreciation</div>
    <div class="title-rule"></div>
    <div class="presented">This certificate is proudly presented to</div>
    <div class="recipient">${escapeHtml(cert.recipientName)}</div>
    <div class="citation">${escapeHtml(cert.citation)}</div>
    <div class="program">${escapeHtml(cert.programLine)}</div>
    <div class="meta">${[cert.dateText, cert.placeText]
      .filter((v): v is string => v !== null)
      .map(escapeHtml)
      .join(" &middot; ")}</div>
    ${revokedStamp}
    <div class="bottom">
      ${signature}
      <div class="qr"><img src="${qrDataUrl}" alt="Verify this certificate"><div class="qr-label">Scan to verify</div></div>
    </div>
  </div>
  <div class="number">${escapeHtml(cert.number)}</div>
  <div class="verify-url">${escapeHtml(verifyUrl)}</div>
</div>
</body></html>`;
}

let browserPromise: Promise<Browser> | null = null;

export function getBrowser(options: RenderOptions): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        executablePath: options.chromiumExecutablePath,
        args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      })
      .catch((error: unknown) => {
        browserPromise = null;
        throw new RenderUnavailableError(
          `Chromium could not be launched for certificate rendering: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }
  return browserPromise;
}

export async function closeBrowser(): Promise<void> {
  if (browserPromise) {
    const browser = await browserPromise.catch(() => null);
    browserPromise = null;
    await browser?.close().catch(() => undefined);
  }
}

async function buildHtml(
  cert: CertificatePublicRow,
  design: CertificateDesign,
  options: RenderOptions,
): Promise<string> {
  const qrDataUrl = await buildVerifyQrDataUrl(buildVerifyUrl(options.appUrl, cert.publicToken));
  return buildCertificateHtml(cert, design, qrDataUrl, {
    appUrl: options.appUrl,
    crestPath: options.crestPath,
    officialDraft: options.officialDraft,
  });
}

async function renderWithPage<T>(
  html: string,
  options: RenderOptions,
  run: (page: import("playwright").Page) => Promise<T>,
): Promise<T> {
  const browser = await getBrowser(options);
  const page = await browser.newPage({
    viewport: { width: CERT_WIDTH, height: CERT_HEIGHT },
    deviceScaleFactor: PNG_DEVICE_SCALE_FACTOR,
  });
  try {
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 15_000 });
    // Give webfonts a brief chance to arrive; a failure still renders with
    // fallback fonts rather than failing the request.
    await page.waitForTimeout(600).catch(() => undefined);
    return await run(page);
  } finally {
    await page.close().catch(() => undefined);
  }
}

export async function renderCertificatePng(
  cert: CertificatePublicRow,
  design: CertificateDesign,
  options: RenderOptions,
): Promise<Buffer> {
  const html = await buildHtml(cert, design, options);
  try {
    return await renderWithPage(html, options, async (page) => {
      const element = page.locator(".cert");
      await element.waitFor({ state: "attached", timeout: 5_000 });
      return element.screenshot({ type: "png" });
    });
  } catch (error) {
    throw new ApiError(
      503,
      "RENDER_UNAVAILABLE",
      `Certificate PNG could not be rendered: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function renderCertificatePdf(
  cert: CertificatePublicRow,
  design: CertificateDesign,
  options: RenderOptions,
): Promise<Buffer> {
  const html = await buildHtml(cert, design, options);
  try {
    return await renderWithPage(html, options, async (page) => {
      return page.pdf({ format: "A4", landscape: true, printBackground: true });
    });
  } catch (error) {
    throw new ApiError(
      503,
      "RENDER_UNAVAILABLE",
      `Certificate PDF could not be rendered: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Deterministic hash of the render inputs, for diagnostics only. */
export function renderInputHash(cert: CertificatePublicRow): string {
  return crypto
    .createHash("sha256")
    .update([cert.id, cert.number, cert.status, cert.recipientName, cert.citation].join("|"))
    .digest("hex")
    .slice(0, 12);
}

// Re-exported for callers that only need the draft flag default.
export const DEFAULT_OFFICIAL_DRAFT = OFFICIAL_DRAFT;
