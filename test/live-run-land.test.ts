import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

describe("land live run", () => {
  test("fake model runs all routes and records successful and plain answers", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "freemarch-live-"));
    try {
      const ask = path.join(dir, "ask.mjs"), out = path.join(dir, "out");
      const quest = pathToFileURL(path.resolve("plugins/quest/plugin.js")).href;
      // the toll quest is answered with its plain graph (it passes the check); the ford quest's graph is an empty object,
      // then its words call renames two pieces of the plain graph
      fs.writeFileSync(ask, `import fs from 'node:fs';import * as Q from '${quest}';
const args=process.argv.slice(2);const p=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');
let j;if(p.includes('Write the words of a short text quest'))j={scenes:{bank:{text:'Brown water roars over the ford.',labels:{to_hut:'Climb to the smoking hut'}}},endings:{nowhere:'x'}};
else if(p.includes('Write a short text quest'))j=p.includes('toll on a bridge')?Q.plainQuest(Q.makeManifest('toll','trifle',{M:20,purse:20,hp:6,hpMax:6,xpRef:25}),'en'):{};
else if(p.includes('You sketch the land'))j={mountains:'some',mountainSide:'n',water:'lake',waterSide:'center',forest:'sparse',wetness:'wet',hills:'few'};
else if(p.includes('Places (id, kind')) {const ids=[...p.matchAll(/^(p\\d+),/gm)].map(x=>x[1]);const people=[...p.matchAll(/^(n\\d+),/gm)].map(x=>x[1]);j={province:{name:'The March',blurb:'A small province.'},places:Object.fromEntries(ids.map(id=>[id,{name:'Place '+id,words:'Quiet.'}])),people:Object.fromEntries(people.map(id=>[id,{name:'Person '+id,line:'Waiting.'}])),band:{name:'The Band',line:'They wait.'}};}
else if(p.includes('What happened (id, day, what)')){const ids=[...p.matchAll(/^(d\\d+), day/gm)].map(x=>x[1]);j={lines:Object.fromEntries(ids.map(id=>[id,'The chronicler notes '+id+'.']))};}
else if(p.includes("Write the journal's story")){const n=(/^(n\\d+): /m.exec(p)||[])[1];j={chapter:{label:'The road',text:'The party kept to the road and talked with the people it met.'},notes:p.includes('talk with')&&n?[{op:'add',text:'A promise was made at the gate.',about:n,knownBy:[n,'me'],kind:'promise',weight:'important'}]:[]};}
else if(p.includes('these fields of their card'))j={fears:'Fire.',backstory:'A ferryman child.'};
else if(p.includes('Write this companion'))j={look:'Lean.',manner:'Dry.',wants:'Coin.',secret:'Debt.',speech:'Short'};
else if(p.includes('overheard in passing'))j={lines:[{who:'c1',text:'Quiet.'},{who:'c2',text:'Too quiet.'}]};
else if(p.includes("voice the player's companions")){const f=(/"who": "(c\\d)"/.exec(p)||[])[1]||'c1';j={lines:[{who:f,text:'We go on.'}],options:['Why?','Fine.']};}
else if(p.includes('Write this person'))j={look:'Tall.',manner:'Calm.',wants:'Peace.',secret:'A letter.',speech:'Quiet words'};
else if(p.includes('Write the moment'))j={scene:'They arrive.',line:'Stand.'};
else if(p.includes('roads?'))j={reply:''};else j={reply:'Good day.'};console.log(JSON.stringify(j));`);
      const result = Bun.spawnSync([process.execPath, "scripts/live-run-land.ts", ask, "fake", "test", out, "en"], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode).toBe(0);
      const verdict = JSON.parse(fs.readFileSync(path.join(out, "verdict.json"), "utf8"));
      const calls = JSON.parse(fs.readFileSync(path.join(out, "calls.json"), "utf8"));
      const text = fs.readFileSync(path.join(out, "turn.md"), "utf8");
      expect(verdict.shape.usable).toBe(true);
      expect(verdict.world).toMatchObject({ usable: true, placesWorded: 10, peopleWorded: 8 });
      expect(verdict.card.usable).toBe(true);
      expect(verdict.fill).toEqual({ plain: false, usable: true, fields: ["fears", "backstory"] });
      expect(verdict.talks[2]).toEqual({ plain: true, usable: false });
      expect(verdict.encounters.map((e: any) => e.kind)).toEqual(["band", "raid", "beasts", "traveller"]);
      for (const e of verdict.encounters) expect(e).toMatchObject({ usable: true, setup: "snapshot" });
      expect(verdict.quests[0]).toMatchObject({ frame: "toll", tier: "linked", usable: true, plain: false, errors: [] });
      expect(verdict.quests[0].paths).toBeGreaterThan(0);
      expect(verdict.quests[1]).toMatchObject({ frame: "ford", tier: "worded", usable: false, plain: false, worded: 2 });
      expect(verdict.quests[1].errors.length).toBeGreaterThan(0);
      // the DM (the design notes): one to three chronicles of thirty days' facts, then a village head's news
      expect(verdict.dm.facts).toBeGreaterThan(0);
      expect(verdict.chronicles.length).toBeGreaterThan(0);
      for (const c of verdict.chronicles) expect(c).toMatchObject({ plain: false, usable: true });
      expect(verdict.news).toMatchObject({ plain: false, usable: true });
      expect(verdict.news.lore).toBeGreaterThan(0);
      // the memory (the design notes): chapters of those days, the first with the talks' notes, then a party recall
      expect(verdict.memories.length).toBeGreaterThan(0);
      for (const x of verdict.memories) expect(x).toMatchObject({ plain: false, usable: true });
      expect(verdict.memory.deeds).toBeGreaterThan(0);
      expect(verdict.memory.notes).toBeGreaterThan(0);
      expect(verdict.memory.recalled).toBeGreaterThan(0);
      expect(verdict.recall).toMatchObject({ plain: false, usable: true });
      expect(calls.find((c: any) => c.label === "party recall").prompt).toContain("What the party remembers");
      expect(text).toContain("## The party's chronicle");
      expect(calls).toHaveLength(25 + verdict.chronicles.length + verdict.memories.length + 1);
      expect(calls.at(-1).label).toBe("talk news");
      expect(calls.at(-1).prompt).toContain("[What I remember: "); // the Souls preset's note
      expect(text).toContain("## The world book after thirty days");
      expect(text).toContain("The chronicler notes d");
      expect(calls[11]).toMatchObject({ label: "quest toll", usable: true, overLimit: false });
      expect(calls[12]).toMatchObject({ label: "quest ford", usable: false });
      expect(calls[13]).toMatchObject({ label: "quest ford words", usable: true });
      expect(verdict.mates).toEqual([{ plain: false, usable: true }, { plain: false, usable: true }]);
      expect(verdict.party.map((x: any) => x.usable)).toEqual([true, true]);
      expect(verdict.party[1].who).toEqual(["c2"]);
      expect(verdict.banter.every((x: any) => x.usable && x.lines === 2)).toBe(true);
      expect(text).toContain("## The party");
      expect(calls.every((c: any) => c.promptChars > 0 && c.answerChars > 0 && c.ms >= 0)).toBe(true);
      expect(text).toContain("Talk fallback: true");
      expect(text).toContain("## Quest: toll (trifle)\nQuest tier: linked");
      expect(text).toContain("## Quest: ford (adventure)\nQuest tier: worded");
      expect(text).toContain("Brown water roars over the ford.");
      expect(text).toContain("Climb to the smoking hut (to_hut)");
      expect(text).toContain("Wade in and test the depth (test_depth)");
      expect(fs.existsSync(path.join(out, "_prompt.txt"))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 30000);
});
