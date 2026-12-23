import { expect, test } from "bun:test";
import { ATTRS, SKILLS, SKILL_ATTR, SKILL_KIND, SKILL_READY, cleanSheet } from "../plugins/land/plugin.js";

test("the full skill list keeps future ranks without enabling them", () => {
  expect(SKILLS.length).toBe(41);
  expect(new Set(SKILLS).size).toBe(41);
  expect(SKILLS.filter((id: string) => SKILL_KIND[id] === "combat").length).toBe(21);
  expect(SKILLS.filter((id: string) => SKILL_KIND[id] === "world").length).toBe(20);
  expect(SKILLS.filter((id: string) => SKILL_READY[id]).length).toBe(30);
  for (const id of SKILLS) expect(ATTRS).toContain(SKILL_ATTR[id]);
  expect(cleanSheet({ skills: { cooking: { rank: 3, marks: 0 } } }).skills.cooking.rank).toBe(3);
  expect(SKILL_READY.cooking).toBe(false);
});
