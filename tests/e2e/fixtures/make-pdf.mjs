/**
 * Generates tests/e2e/fixtures/photosynthesis.pdf — a minimal hand-built
 * 1-page PDF (no dependencies, correct xref offsets computed here).
 *
 * It contains exactly the two verbatim sentences the stub AI provider
 * quotes (apps/api/src/ai/stub.ts STUB_QUIZ_FIXTURE); the quiz service
 * drops any question whose excerpt is not verbatim in the source, so
 * these sentences must stay byte-identical to the fixture:
 *
 *   "Photosynthesis is the process by which green plants make food using sunlight."
 *   "The leaves of a plant capture sunlight for photosynthesis."
 *
 * Run: node tests/e2e/fixtures/make-pdf.mjs
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const outPath = join(dir, "photosynthesis.pdf");

const LINES = [
  "Photosynthesis",
  "",
  "Photosynthesis is the process by which green plants make food using sunlight.",
  "The leaves of a plant capture sunlight for photosynthesis.",
  "",
  "Green plants use sunlight, water, and carbon dioxide to grow.",
];

function pdfEscape(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildPdf() {
  const contentLines = LINES.map((line, i) => {
    const y = 720 - i * 24;
    const size = i === 0 ? 18 : 12;
    return `BT /F1 ${size} Tf 72 ${y} Td (${pdfEscape(line)}) Tj ET`;
  }).join("\n");
  const stream = contentLines + "\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return pdf;
}

writeFileSync(outPath, buildPdf());
console.log(`wrote ${outPath}`);
