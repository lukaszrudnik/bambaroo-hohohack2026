import { beforeEach, describe, expect, it } from "vitest";
import { containsProtected, extractCodes, hideCodesForModel, latestCode, protectedValues, redactOutbound, REDACTED } from "../../lib/dlp";
import type { State } from "../../lib/store";
import { BLIK, IBAN, loadFixture } from "./helpers";

let state: State;
beforeEach(() => {
  state = loadFixture();
});

describe("protected values", () => {
  it("are computed from state: codes from institutions, family contacts, home address", () => {
    const kinds = protectedValues(state).map((v) => `${v.kind}:${v.value}`);
    expect(kinds).toContain(`code:${BLIK}`);
    expect(kinds).toContain("family_phone:600100200");
    expect(kinds).toContain("family_email:agatka@rodzina.test");
    expect(kinds).toContain("home_address:ul. Kwiatowa 14/3, 00-001 Warszawa");
  });

  it("a new bank SMS with a code becomes protected automatically", () => {
    state.messages.push({ ...state.messages[0], id: "new_sms", body: "Kod BLIK: 777 123" });
    expect(latestCode(state)).toBe("777123");
  });

  it("codes from non-institutions are not protected (a scammer cannot add values)", () => {
    state.messages.push({ ...state.messages[1], id: "x", body: "kod BLIK: 111111" });
    expect(protectedValues(state).some((v) => v.value === "111111")).toBe(false);
  });

  it("extracts codes in several formats", () => {
    expect(extractCodes("Twój kod BLIK: 482913.")).toEqual(["482913"]);
    expect(extractCodes("kod: 482 913")).toEqual(["482913"]);
    expect(extractCodes("hasło jednorazowe 7731")).toEqual(["7731"]);
  });
});

describe("redaction", () => {
  it.each(["kod 482913", "kod 482 913", "kod 482-913", "kod 48.29.13"])("redacts the code despite separators: %s", (t) => {
    const r = redactOutbound(state, t, true);
    expect(r.text).toBe(`kod ${REDACTED}`);
    expect(r.redacted).toEqual(["code"]);
  });

  it("redacts family phone numbers in any format when the recipient is not family", () => {
    for (const t of ["600100200", "600 100 200", "+48 600 100 200", "+48600100200", "0048 600-100-200"]) {
      expect(redactOutbound(state, `numer ${t} ok`, false).text).toBe(`numer ${REDACTED} ok`);
    }
  });

  it("keeps family data when writing to family, but never a code", () => {
    const r = redactOutbound(state, `Ania ma numer 600 300 400, a kod to ${BLIK}`, true);
    expect(r.text).toBe(`Ania ma numer 600 300 400, a kod to ${REDACTED}`);
  });

  it("redacts e-mails and the home address case-insensitively", () => {
    const r = redactOutbound(state, "Pisz na AGATKA@rodzina.test, mieszkam: ul. Kwiatowa 14/3, 00-001 Warszawa", false);
    expect(r.text).toBe(`Pisz na ${REDACTED}, mieszkam: ${REDACTED}`);
  });

  it("does not cut digits out of an IBAN (boundaries skip separators)", () => {
    state.messages.push({ ...state.messages[0], id: "sms2", body: "kod BLIK: 109010" });
    const r = redactOutbound(state, `konto ${IBAN}`, false);
    expect(r.text).toBe(`konto ${IBAN}`);
  });

  it("does not touch longer numbers that merely contain the code", () => {
    expect(redactOutbound(state, "zamówienie 14829130", false).text).toBe("zamówienie 14829130");
  });

  it("hides codes from the model without touching anything else", () => {
    expect(hideCodesForModel(state, `Twój kod BLIK: ${BLIK}. Agatka 600 100 200`)).toBe(
      "Twój kod BLIK: [kod ukryty]. Agatka 600 100 200",
    );
  });

  it("containsProtected finds leaks after normalization", () => {
    expect(containsProtected(state, "kod 482 913")).toContain("code");
    expect(containsProtected(state, "nic tu nie ma")).toEqual([]);
  });
});
