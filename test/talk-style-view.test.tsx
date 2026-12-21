// Settings > Talk style: the editor renders every tab with words for every label, shows the locked
// sections as locked, and offers no section editing for Classic. Rules are in test/talk-preset.test.ts.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stockTalk, TALK_SECTIONS, TALK_VARS } from "@/lib/talk-presets";
import { strings } from "@/lib/strings";
import { TalkStyle } from "@/ui/TalkStyle";

const presets = { active: "souls", presets: [stockTalk("souls"), stockTalk("classic")] };

describe("the talk style editor", () => {
  test("every key it uses has words in both languages", () => {
    const keys = [
      ...TALK_SECTIONS.map((s) => `talk.sec.${s.id}`),
      ...TALK_SECTIONS.filter((s) => !s.edit).map((s) => `talk.sec.${s.id}.hint`),
      ...TALK_VARS.flatMap((v) => [`talk.var.${v.id}`, ...v.choices.flatMap((c) => [`talk.var.${v.id}.${c.id}`, `talk.var.${v.id}.${c.id}.hint`])]),
      ...["system", "turns", "turn", "after"].map((a) => `talk.at.${a}`),
    ];
    for (const lang of ["en", "uk"] as const) for (const k of keys) expect(strings[lang][k], `${lang} ${k}`).toBeTruthy();
  });
  test("the simple tab draws the variables as buttons, the default picks pressed", () => {
    const html = renderToStaticMarkup(<TalkStyle initial={presets} />);
    expect(html).toContain("Talk style");
    expect(html).toContain("Freemarch Souls · stock");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Medium</);
    expect(html).toContain("Temperature");
    expect(html).not.toMatch(/>talk\.[a-z]/); // no raw key shows
  });
  test("the sections tab lists every section in order, the locked ones with a lock", () => {
    const html = renderToStaticMarkup(<TalkStyle initial={presets} startTab="sections" />);
    expect((html.match(/class="km-tsec /g) || []).length).toBe(TALK_SECTIONS.length);
    expect((html.match(/km-tlock"/g) || []).length).toBe(TALK_SECTIONS.filter((s) => s.locked).length);
    expect(html.indexOf("Who I am")).toBeLessThan(html.indexOf("Answer format"));
    expect(html).not.toMatch(/>talk\.[a-z]/);
  });
  test("Classic has nothing to set", () => {
    const html = renderToStaticMarkup(<TalkStyle initial={{ ...presets, active: "classic" }} startTab="sections" />);
    expect(html).toContain("Classic is the talk prompt as it was before presets");
    expect(html).not.toContain('class="km-tsec ');
  });
});
