import { describe, expect, it } from "vitest";
import { fuzzyMatch } from "./fuzzyMatch";

describe("fuzzyMatch", () => {
  it("matches a case-insensitive subsequence and reports its indices", () => {
    expect(fuzzyMatch("mtg", "Meeting")?.indices).toEqual([0, 3, 6]);
    expect(fuzzyMatch("xyz", "Meeting")).toBeNull();
  });

  it("ranks exact, prefix, word-start substring, substring, then scattered", () => {
    const score = (text: string) => fuzzyMatch("plan", text)?.score ?? -Infinity;
    expect(score("Plan")).toBeGreaterThan(score("Planning"));
    expect(score("Planning")).toBeGreaterThan(score("Q3 plan"));
    expect(score("Q3 plan")).toBeGreaterThan(score("Explanation"));
    expect(score("Explanation")).toBeGreaterThan(score("P-l-a-n"));
  });

  it("matches Korean by initial consonants and by mixed syllables", () => {
    expect(fuzzyMatch("ㅎㅇㄹ", "회의록")?.indices).toEqual([0, 1, 2]);
    expect(fuzzyMatch("회ㅇ", "주간 회의")?.indices).toEqual([3, 4]);
    expect(fuzzyMatch("ㅎㅇ", "회계")).toBeNull();
  });

  it("ignores whitespace in the query", () => {
    expect(fuzzyMatch("주간 회의", "주간회의")).not.toBeNull();
  });

  it("keeps indices aligned when lowercasing would change the length", () => {
    // `İ`.toLowerCase() is two code units; folding must not shift later indices.
    expect(fuzzyMatch("x", "İx")?.indices).toEqual([1]);
  });

  it("treats an empty query as a match with no highlight", () => {
    expect(fuzzyMatch("  ", "anything")).toEqual({ score: 0, indices: [] });
  });
});
