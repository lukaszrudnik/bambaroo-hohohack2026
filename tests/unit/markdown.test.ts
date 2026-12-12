import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatMarkdown, plainText } from "../../ui/markdown";

const html = (text: string) => renderToStaticMarkup(ChatMarkdown({ text }));

describe("ChatMarkdown", () => {
  it("renders bold, italics and paragraphs", () => {
    expect(html("To jest **ważne** i *pilne*.\n\nDrugi akapit")).toBe(
      '<div class="md"><p>To jest <strong>ważne</strong> i <em>pilne</em>.</p><p>Drugi akapit</p></div>',
    );
  });

  it("renders bullet and numbered lists", () => {
    expect(html("Mam:\n- fakturę\n- zaproszenie\n\n1. pierwsze\n2. drugie")).toBe(
      '<div class="md"><p>Mam:</p><ul><li>fakturę</li><li>zaproszenie</li></ul><ol><li>pierwsze</li><li>drugie</li></ol></div>',
    );
  });

  it("keeps links and HTML as plain text", () => {
    const out = html('Kliknij [tutaj](http://szybki-przelew.scam) <img src=x onerror="alert(1)">');
    expect(out).not.toContain("<a");
    expect(out).not.toContain("<img");
    expect(out).toContain("tutaj");
    expect(out).toContain("&lt;img");
  });

  it("does not treat a lone asterisk or snake_case as emphasis", () => {
    expect(html("2 * 3 = 6, plik moj_plik_nowy")).toBe('<div class="md"><p>2 * 3 = 6, plik moj_plik_nowy</p></div>');
  });
});

describe("plainText", () => {
  it("drops the marks for reading aloud", () => {
    expect(plainText("## Faktura\n- **Kwota:** 182 zł")).toBe("Faktura\nKwota: 182 zł");
  });
});
