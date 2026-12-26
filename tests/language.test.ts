import { expect, test } from "vitest";
import { chooseLanguage } from "../src/preferences";

test.each([
  [null, ["fi-FI", "en-US"], "fi"],
  [null, ["FI"], "fi"],
  [null, ["en-GB", "fi"], "en"],
  // The first one that the app has, not the first one.
  [null, ["sv-FI", "fi", "en"], "fi"],
  [null, ["sv-SE"], "en"],
  // Filipino is another language.
  [null, ["fil-PH"], "en"],
  [null, [], "en"],
  // A saved choice wins, unless the app does not have it.
  ["en", ["fi"], "en"],
  ["fi", ["en"], "fi"],
  ["sv", ["fi"], "fi"],
] as const)("chooseLanguage(%j, %j) is %s", (saved, wanted, language) => {
  expect(chooseLanguage(saved, wanted)).toBe(language);
});
