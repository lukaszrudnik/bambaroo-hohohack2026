import { describe, expect, it } from "vitest";
import { DATA_HIDDEN, hideCodesForModel, redactOutbound, REDACTED } from "../../lib/dlp";
import { composeWarnings } from "../../lib/mail";
import { genderFromPesel, isValidPesel, ProfileSchema, saveProfile } from "../../lib/profile";
import { loadFixture } from "./helpers";

const PESEL = "52031501243";

describe("PESEL", () => {
  it("accepts a valid number and reads the gender", () => {
    expect(isValidPesel(PESEL)).toBe(true);
    expect(genderFromPesel(PESEL)).toBe("female");
    expect(isValidPesel("02270803624")).toBe(true); // born 2002 (month + 20)
  });

  it.each(["52031501244", "5203150124", "52133101243", "abcdefghijk"])("rejects %s", (bad) => {
    expect(isValidPesel(bad)).toBe(false);
  });
});

describe("saving the profile", () => {
  it("keeps the full name in sync and takes the gender from the PESEL when not chosen", () => {
    const state = loadFixture();
    const p = saveProfile(state, ProfileSchema.parse({ firstName: "Jan", lastName: "Nowak", pesel: "52031501250" }));
    expect(state.account.ownerName).toBe("Jan Nowak");
    expect(p.gender).toBe("male");
  });

  it("refuses a wrong PESEL or ID number with a clear message", () => {
    expect(ProfileSchema.safeParse({ firstName: "A", lastName: "B", pesel: "12345678901" }).error?.issues[0].message).toMatch(/PESEL/);
    expect(ProfileSchema.safeParse({ firstName: "A", lastName: "B", idNumber: "12AB" }).error?.issues[0].message).toMatch(/dowodu/);
  });
});

describe("PESEL and ID number are protected", () => {
  const withIds = () => {
    const state = loadFixture();
    state.account.pesel = PESEL;
    state.account.idNumber = "AXK482116";
    return state;
  };

  it("never leave in automatic content, even to family", () => {
    const state = withIds();
    const out = redactOutbound(state, "PESEL 520 315 012 43, dowód axk 482116", true);
    expect(out.text).toBe(`PESEL ${REDACTED}, dowód ${REDACTED}`);
    expect(out.redacted.sort()).toEqual(["id_number", "pesel"]);
  });

  it("are hidden from the model", () => {
    expect(hideCodesForModel(withIds(), `Mój PESEL to ${PESEL}`)).toBe(`Mój PESEL to ${DATA_HIDDEN}`);
  });

  it("a message the owner writes with one gets a warning", () => {
    const codes = composeWarnings(withIds(), "agatka@rodzina.test", `Mój PESEL: ${PESEL}`).map((w) => w.code);
    expect(codes).toContain("personal_id");
    expect(codes).not.toContain("family_data");
  });
});
