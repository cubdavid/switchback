import { describe, expect, it } from "vitest";
import { renderRichText } from "./richtext";

describe("rich text", () => {
  it("keeps basic formatting", () => {
    expect(renderRichText("<p>CO<sub>2</sub> is <strong>rising</strong></p>")).toBe(
      "<p>CO<sub>2</sub> is <strong>rising</strong></p>",
    );
  });

  it("removes scripts, event handlers and unsafe links", () => {
    const html = renderRichText(
      '<p onclick="x()">Hi<script>alert(1)</script><a href="javascript:alert(1)">a</a><img src="http://x/y.png" onerror="x()"><iframe src="https://x"></iframe></p>',
    );
    expect(html).not.toMatch(/script|onclick|onerror|javascript:|iframe|http:\/\//);
  });

  it("opens links in a new tab safely and keeps image alt text", () => {
    const html = renderRichText(
      '<a href="https://usu.edu">USU</a><img src="https://x.org/a.png" alt="A glacier">',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('alt="A glacier"');
  });

  it("renders inline and display math with MathML for screen readers", () => {
    const inline = renderRichText("<p>Flux is $F = k\\,(C_a - C_s)$ here</p>");
    expect(inline).toContain("katex");
    expect(inline).toContain("<math");
    expect(inline).not.toContain("$");
    expect(renderRichText("$$x^2$$")).toContain("katex-display");
    expect(renderRichText("\\(a < b\\)")).toContain("<math");
  });

  it("leaves prices alone", () => {
    expect(renderRichText("<p>It costs $5 and $10 per ton</p>")).toBe("<p>It costs $5 and $10 per ton</p>");
  });

  it("does not let math smuggle in markup", () => {
    const html = renderRichText("$\\href{javascript:alert(1)}{x}$ $\\text{<img src=x onerror=alert(1)>}$");
    expect(html).not.toMatch(/href="javascript|onerror/);
  });

  it("leaves math markers inside attributes and code alone", () => {
    const out = renderRichText(
      '<p><img src="https://example.org/a.png" alt="cost $x$ here"> <code>$y$</code></p>',
    );
    expect(out).toContain('alt="cost $x$ here"');
    expect(out).toContain("<code>$y$</code>");
    expect(out).not.toContain("katex");
  });

  it("drops protocol-relative links", () => {
    expect(renderRichText('<a href="//evil.example/x">x</a>')).not.toContain("evil.example");
  });
});
