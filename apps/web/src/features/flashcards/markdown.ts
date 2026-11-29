/**
 * Safe Markdown rendering for notes.
 *
 * No Markdown dependency is added: this renderer escapes ALL raw HTML
 * first, then converts a small, safe subset (headings, bold, italic,
 * inline code, links to http/https only, ordered/unordered lists,
 * paragraphs, line breaks) into HTML built only from tags this module
 * emits. Nothing the user typed can become a live element.
 */
function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  // Links to any other scheme are rendered as plain text, never as a link.
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  return out;
}

/** Render Markdown to a sanitized HTML string (only this module's tags). */
export function renderMarkdown(markdown: string): string {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const blocks: string[] = [];
  let list: Array<"ul" | "ol"> = [];
  let paragraph: string[] = [];

  const flushList = () => {
    if (list.length === 0) return;
    const tag = list[0];
    const items = blocks.splice(blocks.length - list.length, list.length);
    blocks.push(`<${tag}>${items.join("")}</${tag}>`);
    list = [];
  };
  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push(`<p>${paragraph.map(renderInline).join("<br />")}</p>`);
    paragraph = [];
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    const unordered = line.match(/^\s*[-*]\s+(.*)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1]?.length ?? 1;
      blocks.push(`<h${level}>${renderInline(heading[2] ?? "")}</h${level}>`);
    } else if (unordered) {
      flushParagraph();
      if (list[0] !== "ul") flushList();
      list.push("ul");
      blocks.push(`<li>${renderInline(unordered[1] ?? "")}</li>`);
    } else if (ordered) {
      flushParagraph();
      if (list[0] !== "ol") flushList();
      list.push("ol");
      blocks.push(`<li>${renderInline(ordered[1] ?? "")}</li>`);
    } else if (line.trim() === "") {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks.join("\n");
}
