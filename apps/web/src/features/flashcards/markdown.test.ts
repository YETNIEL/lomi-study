import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("escapes raw HTML instead of rendering it", () => {
    const html = renderMarkdown('<script>alert("x")</script> hello');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders headings, bold, italic and inline code", () => {
    const html = renderMarkdown("# Title\n\nSome **bold** and *italic* and `code`.");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>code</code>");
  });

  it("renders lists and only http/https links", () => {
    const html = renderMarkdown(
      "- one\n- two\n\n[ok](https://example.com) [bad](javascript:alert(1))",
    );
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain('<a href="https://example.com"');
    expect(html).not.toContain("javascript:");
  });
});
