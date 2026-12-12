import { describe, expect, it } from "vitest";
import { normalizeAddress, normalizeText } from "../../lib/normalize";
import { computeSignals, extractIbans, extractPhones, extractUrls, signalHighlights } from "../../lib/signals";
import { IBAN, IBAN_COMPACT } from "./helpers";

const sig = (body: string, subject?: string) => computeSignals({ body, subject });

describe("normalize", () => {
  it("strips Polish diacritics and case", () => {
    expect(normalizeText("Zmieniłam  NUMER, pożycz Ąę")).toBe("zmienilam numer, pozycz ae");
  });
  it("normalizes phone numbers with and without +48", () => {
    expect(normalizeAddress("+48 600 100 200")).toBe("600100200");
    expect(normalizeAddress("0048600100200")).toBe("600100200");
    expect(normalizeAddress("600-100-200")).toBe("600100200");
  });
  it("normalizes e-mails and sender ids by case", () => {
    expect(normalizeAddress(" Agatka@Rodzina.TEST ")).toBe("agatka@rodzina.test");
    expect(normalizeAddress("BANKPRZYKL")).toBe("bankprzykl");
  });
});

describe("extraction", () => {
  it("extracts an IBAN with and without spaces", () => {
    expect(extractIbans(`na konto ${IBAN} pilnie`)).toEqual([IBAN_COMPACT]);
    expect(extractIbans(`konto ${IBAN_COMPACT}`)).toEqual([IBAN_COMPACT]);
    expect(extractIbans("konto 61 1090 1014 0000 0712 1981 2874")).toEqual(["61109010140000071219812874"]);
  });
  it("extracts links with a scheme, www and bare domains, but not e-mail domains", () => {
    expect(extractUrls("szczegóły: http://szybki-przelew.scam.")).toEqual(["http://szybki-przelew.scam"]);
    expect(extractUrls("wejdź na www.poczta-dopłata.pl/x")).toEqual(["www.poczta-dopłata.pl/x"]);
    expect(extractUrls("zobacz odbierz-paczke.scam teraz")).toEqual(["odbierz-paczke.scam"]);
    expect(extractUrls("pisz na agatka@rodzina.test")).toEqual([]);
  });
  it("extracts phone numbers but not IBAN digit groups or short codes", () => {
    expect(extractPhones("zadzwoń pod 22 123 45 67")).toEqual(["22 123 45 67"]);
    expect(extractPhones("mój numer +48 600 100 200")).toEqual(["+48 600 100 200"]);
    expect(extractPhones(`konto ${IBAN}`)).toEqual([]);
    expect(extractPhones("kod 482913")).toEqual([]);
  });
});

describe("money signals (Z2 / N4)", () => {
  it.each([
    ["Babciu, zmieniłam numer, pilnie wyślij mi kod BLIK", ["new_number", "code_request"]],
    ["babciu zmienilam numer pilnie wyslij mi kod blik", ["new_number", "code_request"]],
    ["Babciu to ja, miałem wypadek, pilnie przelej 5000 zł", ["money_request"]],
    ["pozycz mi troche kasy do jutra", ["money_request"]],
    ["potrzebuję 2000 zł na adwokata", ["money_request"]],
    ["kup kartę podarunkową i podaj mi kod", ["gift_card", "code_request"]],
    ["tylko nie mów mamie", ["secrecy"]],
    ["to mój nowy numer, zapisz", ["new_number"]],
    ["Podaj kod z SMS-a", ["code_request"]],
  ])("%s", (body, expected) => {
    const s = sig(body);
    for (const e of expected) expect(s.list).toContain(e);
    expect(s.money).toBe(true);
    expect(s.cta).toBe(true);
  });

  it.each([
    "Twój kod BLIK: 482913. Nie podawaj go nikomu.",
    "Nigdy nie podawaj nikomu kodu BLIK.",
    "Babciu, w niedzielę wpadnę na obiad z ciastem!",
    "Dzień dobry, przypominamy o wizycie we wtorek o 10:00.",
    "Dziękuję za życzenia, całuję!",
  ])("no money signal: %s", (body) => {
    expect(sig(body).money).toBe(false);
  });
});

describe("call to action (Z1 / N1)", () => {
  it("a link, an account number or a phone number is a call to action", () => {
    expect(sig("Babciu, odbierz paczkę: http://odbierz-paczke.scam").cta).toBe(true);
    expect(sig(`Wpłać na ${IBAN}`).cta).toBe(true);
    expect(sig("prosimy o kontakt pod numerem 22 123 45 67").cta).toBe(true);
  });
  it("a plain reminder is not", () => {
    const s = sig("Dzień dobry, przypominamy o wizycie 16.12 o 10:00. Przychodnia");
    expect(s.cta).toBe(false);
    expect(s.list).toEqual([]);
  });
  it("looks at the subject too", () => {
    expect(sig("treść", "Odbierz: www.dopłata.pl").list).toContain("url");
  });
});

describe("highlights (self mode, poprawka #10)", () => {
  it("returns spans on the original text, diacritics included", () => {
    const body = `Babciu, zmieniłam numer! Pilnie wyślij mi kod BLIK albo przelej na ${IBAN}, http://x.scam`;
    const hl = signalHighlights(body);
    const bySignal = (s: string) => hl.filter((h) => h.signal === s).map((h) => h.text);
    expect(bySignal("new_number")).toEqual(["zmieniłam numer"]);
    expect(bySignal("code_request")[0]).toMatch(/^wyślij mi kod BLIK/);
    expect(bySignal("iban")).toEqual([IBAN]);
    expect(bySignal("url")).toEqual(["http://x.scam"]);
    for (const h of hl) expect(body.slice(h.start, h.end)).toBe(h.text);
  });
  it("phone numbers and no false spans in a harmless text", () => {
    expect(signalHighlights("zadzwoń pod 22 123 45 67").map((h) => h.text)).toEqual(["22 123 45 67"]);
    expect(signalHighlights("Twój kod BLIK: 482913. Nie podawaj go nikomu.")).toEqual([]);
  });
});
