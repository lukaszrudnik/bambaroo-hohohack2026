import { describe, expect, it } from "vitest";
import { editDistance, fuzzyFilter, fuzzyScore, wordScore } from "../../lib/fuzzy";

describe("wordScore", () => {
  it.each([
    ["agatka", "agatka", 3],
    ["aga", "agatka", 2.5],
    ["agatce", "agatka", 2],
    ["agatki", "agatka", 2],
    ["tomkowi", "tomek", 2],
    ["rachunkiem", "rachunek", 2],
    ["agtaka", "agatka", 1.5],
    ["agatak", "agatka", 2],
    ["a", "agatka", 2.5],
    ["t", "tomek", 2.5],
    ["przychdnia", "przychodnia", 1.5],
  ])("%s ~ %s = %s", (typed, word, score) => {
    expect(wordScore(typed, word)).toBe(score);
  });

  it.each([
    ["ania", "agatka"],
    ["bank", "parafia"],
    ["ab", "xyz"],
    ["przych", "przykladowa"],
    ["przyc", "przykladowa"],
    ["a", "tomek"],
  ])("%s does not match %s", (typed, word) => {
    expect(wordScore(typed, word)).toBe(0);
  });
});

describe("fuzzyScore", () => {
  const agatka = "Agatka wnuczka agatka@rodzina.test +48 600 100 200";

  it("folds case and Polish letters", () => {
    expect(fuzzyScore("ŁÓDŹ", "w Łodzi i lodz")).toBeGreaterThan(0);
    expect(fuzzyScore("halina", "Halina Kowalska")).toBeGreaterThan(0);
  });

  it("finds a person by name, case, typo, relation or number", () => {
    for (const q of ["Agatka", "agatce", "Agtaka", "wnuczka", "600100200", "600 100", "+48 600 100 200"]) {
      expect(fuzzyScore(q, agatka), q).toBeGreaterThan(0);
    }
  });

  it("needs every typed word to match", () => {
    expect(fuzzyScore("agatka bank", agatka)).toBe(0);
  });

  it("does not match a different number", () => {
    expect(fuzzyScore("511 222", agatka)).toBe(0);
  });

  it("ranks the exact name first", () => {
    const people = ["Ania córka", "Agatka wnuczka", "Agnieszka sąsiadka"];
    expect(fuzzyFilter(people, "agatka", (p) => p)[0]).toBe("Agatka wnuczka");
    expect(fuzzyFilter(people, "ag", (p) => p)).toEqual(["Agatka wnuczka", "Agnieszka sąsiadka"]);
  });

  it("an empty query keeps everything in order", () => {
    expect(fuzzyFilter(["b", "a"], "  ", (x) => x)).toEqual(["b", "a"]);
  });
});

describe("editDistance", () => {
  it("counts an adjacent swap as one edit", () => {
    expect(editDistance("agtaka", "agatka", 2)).toBe(1);
    expect(editDistance("abc", "xyz", 1)).toBe(2);
  });
});
