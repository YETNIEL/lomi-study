/**
 * File upload + text extraction (Phase 4).
 *
 * Uploaded files are UNTRUSTED data: they are never executed, never
 * served publicly, and never interpolated into a system prompt outside
 * a delimited <source> block. Extraction is best-effort text recovery
 * only:
 * - PDF via pdfjs-dist (page numbers preserved).
 * - DOCX via mammoth (raw text; no page numbers — one page).
 * - PPTX via jszip + slide XML <a:t> text (slide numbers as pages).
 * - TXT as-is.
 * - Images: OCR is NOT available in this build (tesseract.js was not
 *   installed — it did not run reliably in this VM), so images are
 *   accepted and stored but extractedText is null and the caller is told
 *   ocrAvailable: false. OCR output is never faked.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import mammoth from "mammoth";
import JSZip from "jszip";

const SERVICE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_DAILY_UPLOAD_BYTES = 50 * 1024 * 1024;
/**
 * Upload storage directory.
 *
 * Default `apps/api/uploads/` (gitignored, never served publicly). The
 * file is only needed transiently: extraction runs at upload time and
 * quiz generation reads the extracted text from the database, never the
 * file again — so on a read-only serverless filesystem (Vercel) point
 * this at a writable temp dir instead, e.g. `UPLOAD_DIR=/tmp/lomi-study-uploads`.
 * The stored `storagePath` in the database then points at an ephemeral
 * path; nothing re-reads it, so that is harmless.
 */
export const UPLOAD_DIR = (() => {
  const fromEnv = process.env.UPLOAD_DIR?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.resolve(SERVICE_DIR, "../../uploads");
})();

export const ACCEPTED_MIME_TYPES: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
  "text/plain": [".txt"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
};

export function isAcceptedUpload(fileName: string, mimeType: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  const allowed = ACCEPTED_MIME_TYPES[mimeType];
  if (!allowed) return false;
  return allowed.includes(ext);
}

export function sanitiseFileName(fileName: string): string {
  const base = path
    .basename(fileName)
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 100);
  return base || "file";
}

export interface ExtractedPage {
  page: number;
  text: string;
}

export interface ExtractionResult {
  /** Null for images (no OCR in this build) and for empty documents. */
  text: string | null;
  pages: ExtractedPage[];
  pageCount: number | null;
  ocrAvailable: boolean;
}

function joinPages(pages: ExtractedPage[]): string | null {
  const text = pages
    .map((p) => p.text.trim())
    .filter((t) => t.length > 0)
    .join("\n");
  return text.length > 0 ? text : null;
}

async function extractPdf(buffer: Buffer): Promise<ExtractionResult> {
  const standardFontsDir = path.resolve(
    SERVICE_DIR,
    "../../node_modules/pdfjs-dist/standard_fonts",
  );
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    ...(fs.existsSync(standardFontsDir)
      ? { standardFontDataUrl: pathToFileURL(standardFontsDir + path.sep).href }
      : {}),
  }).promise;
  const pages: ExtractedPage[] = [];
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? (item.str as string) : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    pages.push({ page: pageNum, text });
  }
  return { text: joinPages(pages), pages, pageCount: doc.numPages, ocrAvailable: true };
}

async function extractDocx(buffer: Buffer): Promise<ExtractionResult> {
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value.replace(/\s+/g, " ").trim();
  const pages = text ? [{ page: 1, text }] : [];
  return { text: text || null, pages, pageCount: text ? 1 : null, ocrAvailable: true };
}

async function extractPptx(buffer: Buffer): Promise<ExtractionResult> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      return na - nb;
    });
  const pages: ExtractedPage[] = [];
  for (const [index, name] of slideNames.entries()) {
    const xml = await zip.files[name]?.async("string");
    if (!xml) continue;
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1] ?? "");
    const text = texts.join(" ").replace(/\s+/g, " ").trim();
    pages.push({ page: index + 1, text });
  }
  return {
    text: joinPages(pages),
    pages,
    pageCount: pages.length > 0 ? pages.length : null,
    ocrAvailable: true,
  };
}

export async function extractText(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
): Promise<ExtractionResult> {
  if (mimeType === "application/pdf") return extractPdf(buffer);
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return extractDocx(buffer);
  }
  if (mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation") {
    return extractPptx(buffer);
  }
  if (mimeType === "text/plain") {
    const text = buffer.toString("utf8").replace(/\s+/g, " ").trim();
    return {
      text: text || null,
      pages: text ? [{ page: 1, text }] : [],
      pageCount: text ? 1 : null,
      ocrAvailable: true,
    };
  }
  if (mimeType.startsWith("image/")) {
    // OCR is not available in this build; never fake OCR output.
    return { text: null, pages: [], pageCount: null, ocrAvailable: false };
  }
  throw new Error(`Unsupported file type for extraction: ${fileName} (${mimeType}).`);
}

/** Split extracted text into ~6000-char chunks, keeping page refs. */
export function chunkSourceText(
  pages: ExtractedPage[],
  maxChars = 6000,
): Array<{ page: number; text: string }> {
  const chunks: Array<{ page: number; text: string }> = [];
  for (const page of pages) {
    if (!page.text) continue;
    if (page.text.length <= maxChars) {
      chunks.push({ page: page.page, text: page.text });
      continue;
    }
    // Split long pages on sentence boundaries where possible.
    const sentences = page.text.split(/(?<=[.!?])\s+/);
    let current = "";
    for (const sentence of sentences) {
      if (current.length + sentence.length + 1 > maxChars && current) {
        chunks.push({ page: page.page, text: current });
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) chunks.push({ page: page.page, text: current });
  }
  return chunks;
}

/** Case-insensitive verbatim-substring check for excerpt grounding. */
export function excerptAppearsInSource(excerpt: string, sourceText: string): boolean {
  const needle = excerpt.trim().toLowerCase();
  if (!needle) return false;
  const haystack = sourceText.toLowerCase();
  if (haystack.includes(needle)) return true;
  // pdfjs joins text runs with spaces; tolerate whitespace differences.
  const normalisedNeedle = needle.replace(/\s+/g, " ");
  const normalisedHaystack = haystack.replace(/\s+/g, " ");
  return normalisedHaystack.includes(normalisedNeedle);
}
