// Exercise the land and voice routes with the engine's external ask script; no provider credentials live here.
// Records a world, a card and Fill empty's draft for its blank fields, three talks, one scene of each pause kind (band, raid, beasts, traveller), two text
// quests (a toll at trifle size and a ford at adventure size) as the chain of variant C (the model links
// the slots itself; when the check refuses that, it words the plain graph; when that fails too, the plain quest
// stays), the party: the companions' cards, two lines to the party and four barks, and the DM
// (the design notes): thirty world days, the chronicle of their facts, and a talk that knows what reached the village;
// the memory (the design notes): those days' deeds and talks as chapters and notes, and the party asked what it
// remembers.
// Run: bun scripts/live-run-land.ts <ask.mjs> <provider> <model> <out dir> [language]
import fs from "node:fs";
import path from "node:path";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as D from "../plugins/dm/plugin.js";
import * as M from "../plugins/memory/plugin.js";

const [ASK, PROVIDER, MODEL, OUT, LANGUAGE = "Ukrainian"] = process.argv.slice(2);
if (!ASK || !PROVIDER || !MODEL || !OUT) throw new Error("usage: live-run-land.ts <ask.mjs> <provider> <model> <out dir> [language]");
const lang = /^(uk|ukrainian)$/i.test(LANGUAGE) ? "uk" : "en";
fs.mkdirSync(OUT, { recursive: true });
const files = new Map<string, string>();
const calls: any[] = [];
const host: any = {
  fs: {
    read: (p: string) => { if (!files.has(p)) throw new Error("file missing"); return files.get(p); },
    write: (p: string, v: string) => { files.set(p, v); },
    remove: (p: string) => { for (const k of files.keys()) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
  },
  llm: { results: {}, pending: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
};
function call(label: string, method: string, url: string, body: any = {}) {
  let request: any = { method, path: url, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out: any = L.handleRoute(request, host) ?? V.handleRoute(request, host) ?? D.handleRoute(request, host) ?? M.handleRoute(request, host);
    if (!out || !out.__llmPending) {
      if (!out || out.status !== 200 && out.status !== 201) throw new Error(`${label}: route failed (${out?.status})`);
      return out.json;
    }
    const { key, req } = host.llm.pending;
    const system = path.join(OUT, "_system.txt"), prompt = path.join(OUT, "_prompt.txt");
    fs.writeFileSync(system, req.messages[0].content);
    // the ask script takes one system text and one prompt: a talk preset's turns go in as a marked transcript
    const flat = req.messages.length === 2 ? req.messages[1].content : req.messages.slice(1).map((m: any) => `[${m.role}]\n${m.content}`).join("\n\n");
    fs.writeFileSync(prompt, flat);
    const started = performance.now();
    const result = Bun.spawnSync(["node", ASK, "-p", PROVIDER, "-m", MODEL, "--no-fallback", "--system-file", system, "--prompt-file", prompt, "--max-tokens", String(req.presetParams?.max_tokens ?? 1000), "-t", String(req.presetParams?.temperature ?? 0.9), "--timeout", "180"], { stdout: "pipe", stderr: "pipe" });
    const answer = result.stdout.toString().trim();
    const error = result.exitCode === 0 && answer ? undefined : "model call failed or returned no text";
    calls.push({ label, ms: Math.round(performance.now() - started), promptChars: req.messages.reduce((n: number, m: any) => n + m.content.length, 0), answerChars: answer.length, prompt: flat, answer, error: error || null });
    host.llm.results = { [key]: { text: answer, model: MODEL, error } };
    request = { ...request, stash: out.stash };
  }
  throw new Error(`${label}: too many model passes`);
}
try {
  const direction = lang === "uk" ? "Північне прикордоння, невеликі села і неспокійні дороги." : "A northern borderland with small villages and uneasy roads.";
  const shape = call("shape", "POST", "/voice/w1/shape", { direction });
  const { state, grid } = call("new world", "POST", "/land/saves", { seed: "live-land", lang, shape: shape.shape });
  const world = call("world", "POST", "/voice/w1/world", { direction });
  const person = state.people.find((p: any) => p.role === "guildmaster") || state.people[0];
  const card = call("card", "POST", "/voice/w1/card", { person: person.id });
  const fill = call("fill", "POST", "/voice/w1/fill", { person: person.id }); // the card has the five card fields, so fears and backstory are blank
  const questions = lang === "uk" ? ["Що тут відбувається?", "Яка робота є для новачка?", "Що чути про дороги?"] : ["What is happening here?", "What work is there for a newcomer?", "What have you heard about the roads?"];
  const topics = ["hello", "work", "road"];
  const talks = questions.map((text, i) => call(`talk ${i + 1}`, "POST", "/voice/w1/talk", { person: person.id, text, topic: topics[i] }));
  // Use the public snapshot route to set up repeatable encounters, rather than modifying the host's saved files.
  // Every kind of pause: the band, a night raid at a village, beasts, and another person on the road.
  const village = state.places.find((p: any) => p.kind === "village") || state.places[0];
  const stranger = state.people.find((p: any) => p.id !== person.id && p.role !== "bandit") || state.people[0];
  const pauses: any[] = [{ kind: "band" }, { kind: "raid", place: village.id }, { kind: "beasts" }, { kind: "traveller", person: stranger.id }];
  const encounters = pauses.map((pause) => {
    state.pause = { ...pause, t: state.clock.t };
    call(`${pause.kind} setup`, "PUT", "/land/saves/w1/state", { state });
    return { kind: pause.kind, pause: state.pause, out: call(`encounter ${pause.kind}`, "POST", "/voice/w1/encounter", {}) };
  });
  // Two text quests. M comes from the board's median contract reward until land owns the invitation.
  const rewards = (state.guild?.board || []).map((c: any) => Number(c.reward) || 0).filter((n: number) => n > 0).sort((a: number, b: number) => a - b);
  const benchmark = rewards.length ? rewards[Math.floor(rewards.length / 2)] : 20;
  const quests = [["toll", "trifle"], ["ford", "adventure"]].map(([frame, size]) => {
    const entry = { seed: "live-land", id: `${frame}1`, lang, purse: state.party.purse, reserve: 0, hp: state.party.hp, hpMax: state.party.hpMax, M: Q.rewardRef({ benchmark, purse: state.party.purse }), xpRef: L.RULES.xpContract.carry };
    const manifest = Q.makeManifest(frame, size, entry)!;
    const out = call(`quest ${frame}`, "POST", "/voice/w1/quest", { manifest, place: village.id });
    const checked = out.plain ? null : Q.acceptQuest(out.raw, manifest, entry);
    if (checked?.ok) return { frame, size, out, checked, tier: "linked", shown: checked.quest };
    const skeleton = Q.plainQuest(manifest, lang);
    const wordsOut = call(`quest ${frame} words`, "POST", "/voice/w1/quest", { manifest, brief: Q.wordsBrief(manifest), place: village.id });
    const worded = wordsOut.plain ? null : Q.applyWords(skeleton, wordsOut.raw);
    const wordedCheck = worded ? Q.checkQuest(worded.quest, manifest, entry) : null;
    const tier = wordedCheck?.ok && worded!.worded > 0 ? "worded" : "plain";
    return { frame, size, out, checked, wordsOut, worded, tier, shown: tier === "worded" ? wordedCheck!.quest : skeleton };
  });
  state.pause = null;
  call("party setup", "PUT", "/land/saves/w1/state", { state });
  const mates = L.companionsOf(state);
  const mateCards = mates.map((m: any) => call(`mate ${m.who}`, "POST", "/voice/w1/mate", { mate: m }));
  // one companion apart from the others (the person talk, with their party card)
  const mateQs = lang === "uk" ? ["Як ти, тримаєшся після дороги?", "Розкажи щось про себе."] : ["How are you holding up after the road?", "Tell me something about yourself."];
  const mateTalks = mateQs.map((text, i) => call(`talk mate ${i + 1}`, "POST", "/voice/w1/talk", { person: mates[0].id, text, topic: "" }));
  const partyQs = lang === "uk" ? ["Що думаєте про наш план іти на північ?", "Магу, що ти знаєш про старі руїни?"] : ["What do you make of our plan to head north?", "Mage, what do you know about the old ruins?"];
  const partyTalks = partyQs.map((text, i) => call(`party ${i + 1}`, "POST", "/voice/w1/party", { text, mates, recent: [] }));
  const causes = ["walk", "found", "fight", "camp"];
  const banters = causes.map((cause) => call(`banter ${cause}`, "POST", "/voice/w1/banter", { cause, mates, about: cause === "found" ? `Found: ${village.name}.` : "", recent: [] }));
  // The DM: thirty world days by code, then the chronicle of the facts (at most three calls), then a village head is
  // asked for news and the talk gets what reached the village.
  // the party walks from settlement to settlement, so the days have deeds for the memory below
  const stops = state.places.filter((p: any) => p.kind === "village" || p.kind === "town");
  for (let d = 0; d < 30; d++) {
    const now = JSON.parse(files.get("saves/w1/state.json") as string);
    if (!now.party.path || !now.party.path.length) {
      const to = stops[d % stops.length];
      try { call(`walk ${d + 1}`, "POST", "/land/saves/w1/travel", { x: to.x, y: to.y }); } catch { /* there already, or no way */ }
    }
    const a = call(`day ${d + 1}`, "POST", "/land/saves/w1/advance", { minutes: 1440 });
    const k = a.pause && a.pause.kind;
    if (k) call(`day ${d + 1} pause`, "POST", "/land/saves/w1/resolve", { choice: k === "traveller" ? "talk" : k === "quest" || k === "site" || k === "guest" ? "pass" : k === "raid" ? "hide" : "fight" });
  }
  const chronicles: any[] = [];
  for (let i = 0; i < 3; i++) {
    const c = call(`chronicle ${i + 1}`, "POST", "/dm/w1/chronicle", {});
    if (!c.filed) break;
    chronicles.push(c);
  }
  const later = JSON.parse(files.get("saves/w1/state.json") as string);
  const book = JSON.parse(files.get("saves/w1/book.json") || "null");
  const heads = later.people.filter((p: any) => p.role === "head");
  const head = heads.map((h: any) => ({ h, n: V.loreFor(later, book, h, "").length })).sort((a: any, b: any) => b.n - a.n)[0].h;
  const lore = V.loreFor(later, book, head, "");
  // The memory: the closed spans of those days, oldest first (at most four model calls; a quiet span takes none),
  // then the party is asked what it remembers.
  const memories: any[] = [];
  for (let i = 0; i < 40 && memories.filter((x) => x.asked).length < 4; i++) {
    const before = calls.length;
    const r = call(`memory ${i + 1}`, "POST", "/memory/w1/sync", {});
    if (r.chapter) memories.push({ ...r, asked: calls.length > before });
    if (!r.waiting) break;
  }
  const mem = JSON.parse(files.get("saves/w1/memory.json") || "null");
  const recallQ = lang === "uk" ? "Пам'ятаєте, що було в ці дні?" : "Do you remember what happened these days?";
  const remembered = V.memoryFor(later, world.words, mem, null, null, { kind: "party" }, recallQ, V.RECALL.party);
  const recallTalk = call("party recall", "POST", "/voice/w1/party", { text: recallQ, mates, first: "c1", recent: [] });
  const newsQ = lang === "uk" ? "Що нового останнім часом?" : "What news lately?";
  const newsTalk = call("talk news", "POST", "/voice/w1/talk", { person: head.id, text: newsQ, topic: "hello" });
  const words = world.words;
  const allPlaceIds = state.places.map((p: any) => p.id), allPersonIds = state.people.map((p: any) => p.id);
  const verdict: any = {
    model: `${PROVIDER}/${MODEL}`, language: lang,
    shape: { plain: !!shape.plain, usable: !!shape.shape },
    world: { plain: !!world.plain, usable: !!words, placesWorded: allPlaceIds.filter((id: string) => words?.places?.[id]?.name).length, placesTotal: allPlaceIds.length, peopleWorded: allPersonIds.filter((id: string) => words?.people?.[id]?.name).length, peopleTotal: allPersonIds.length },
    card: { plain: !!card.plain, usable: !!card.card },
    fill: { plain: !!fill.plain, usable: !!fill.draft, fields: Object.keys(fill.draft?.fields || {}) },
    talks: talks.map((t: any) => ({ plain: !!t.plain, usable: !!t.reply })),
    encounters: encounters.map((e) => ({ kind: e.kind, plain: !!e.out.plain, usable: !!e.out.scene, setup: "snapshot" })),
    quests: quests.map((q) => ({ frame: q.frame, size: q.size, tier: q.tier, plain: !!q.out.plain, usable: !!q.checked?.ok, paths: q.checked?.paths ?? 0, errors: q.out.plain ? [q.out.failed || "plain"] : (q.checked?.errors || []).slice(0, 8), ...(q.tier === "linked" ? {} : { worded: q.worded?.worded ?? 0, wordable: q.worded?.total ?? 0 }) })),
    mates: mateCards.map((c: any) => ({ plain: !!c.plain, usable: !!c.card })),
    mateTalks: mateTalks.map((t: any) => ({ plain: !!t.plain, usable: !!t.reply })),
    party: partyTalks.map((t: any) => ({ plain: !!t.plain, usable: !!t.lines, who: (t.lines || []).map((l: any) => l.who) })),
    banter: banters.map((b: any, i: number) => ({ cause: causes[i], plain: !!b.plain, usable: !!b.lines, lines: (b.lines || []).length })),
    dm: { facts: later.dm.facts.length, fronts: later.dm.fronts.length + later.dm.done.length },
    chronicles: chronicles.map((c: any) => ({ filed: c.filed, plain: !!c.plain, usable: !c.plain, failed: c.failed || null })),
    memory: { deeds: mem ? mem.deeds.length : 0, chapters: mem ? mem.chapters.length : 0, notes: mem ? mem.notes.length : 0, recalled: remembered.length },
    memories: memories.filter((x) => x.asked).map((x) => ({ plain: !!x.plain, usable: !x.plain, notes: x.notes || 0, failed: x.failed || null })),
    recall: { plain: !!recallTalk.plain, usable: !!recallTalk.lines },
    news: { lore: lore.length, plain: !!newsTalk.plain, usable: !!newsTalk.reply },
    calls: calls.length, totalMs: calls.reduce((n, c) => n + c.ms, 0),
  };
  // one status per model call, in call order: a quest that fell to words made a second call
  const statuses = [verdict.shape, verdict.world, verdict.card, verdict.fill, ...verdict.talks, ...verdict.encounters, ...verdict.quests.flatMap((q: any) => (q.tier === "linked" ? [q] : [q, { usable: q.tier === "worded", plain: q.tier === "plain" }])), ...verdict.mates, ...verdict.mateTalks, ...verdict.party, ...verdict.banter, ...verdict.chronicles, ...verdict.memories, verdict.recall, verdict.news];
  calls.forEach((entry, i) => {
    const raw = V.parseAnswer({ text: entry.answer });
    entry.parsed = !!raw;
    const limits: Record<string, number> = entry.label === "world" ? { name: 60, blurb: 320, words: 300, line: 200 } : entry.label === "card" || entry.label === "fill" || entry.label.startsWith("mate") ? { look: 240, manner: 240, wants: 240, secret: 240, speech: 80, fears: 240, backstory: 600 } : entry.label.startsWith("talk") ? { reply: 400 } : entry.label.endsWith("words") ? { text: 280 } : entry.label.startsWith("quest") ? { text: 280, label: 72 } : entry.label.startsWith("party") ? { text: 400 } : entry.label.startsWith("banter") ? { text: 120 } : entry.label.startsWith("memory") ? { label: 60, text: 1800 } : { scene: 500, line: 200 };
    const exceeds = (value: any): boolean => !!value && typeof value === "object" && Object.entries(value).some(([key, v]) => typeof v === "string" ? !!limits[key] && v.length > limits[key] : exceeds(v));
    entry.overLimit = exceeds(raw);
    entry.usable = !!statuses[i]?.usable;
    entry.plain = !!statuses[i]?.plain;
  });
  verdict.world.allIdsWorded = verdict.world.placesWorded === verdict.world.placesTotal && verdict.world.peopleWorded === verdict.world.peopleTotal;
  const plainCard = L.plainCard(state, person, lang);
  const text = [
    `# ${words?.province?.name || state.province.name}`, `Shape fallback: ${!!shape.plain}`, words?.province?.blurb || "", `World fallback: ${!!world.plain}`, "",
    ...state.places.flatMap((p: any) => [`## ${words?.places?.[p.id]?.name || p.name}`, words?.places?.[p.id]?.words || L.plainPlaceWords(state, grid, p, lang), ""]),
    `## ${words?.people?.[person.id]?.name || person.name}`, JSON.stringify(card.card || plainCard), `Card fallback: ${!!card.plain}`, `Fill draft: ${JSON.stringify(fill.draft?.fields || {})}`, `Fill fallback: ${!!fill.plain}`, "",
    ...talks.flatMap((t: any, i: number) => [`**Player:** ${questions[i]}`, `**${words?.people?.[person.id]?.name || person.name}:** ${t.reply || L.plainTalk(state, person, topics[i], lang)}`, `Talk fallback: ${!!t.plain}`, ""]),
    ...encounters.flatMap((e) => [`## Encounter: ${e.kind}`, e.out.scene || L.plainEncounter({ ...state, pause: e.pause }, lang), e.out.line || "", `Encounter fallback: ${!!e.out.plain}`, ""]),
    ...quests.flatMap((q) => [
      `## Quest: ${q.frame} (${q.size})`, `Quest tier: ${q.tier}`, ...(q.checked?.ok ? [] : (q.checked?.errors || [q.out.failed || "plain"]).slice(0, 8).map((e: string) => `- refused: ${e}`)), ...(q.worded ? [`- worded ${q.worded.worded} of ${q.worded.total} pieces`] : []), "",
      ...q.shown.scenes.flatMap((s: any) => [`### ${s.id}`, s.text, ...s.choices.map((c: any) => `- ${c.label} (${c.action}) → ${Object.entries(c.next).map(([k, v]) => (k === "done" ? v : `${k}: ${v}`)).join(", ")}`), ""]),
      ...q.shown.endings.flatMap((e: any) => [`### ${e.id} (${e.finish})`, e.text, ""]),
    ]),
    "## The party", ...mates.map((m: any, i: number) => `${m.name} (${m.type}): ${JSON.stringify(mateCards[i].card || V.plainMate(m.type, lang))}`), "",
    ...mateTalks.flatMap((t: any, i: number) => [`**Leader, apart:** ${mateQs[i]}`, `**${mates[0].name}:** ${t.reply || "(plain)"}`, `Talk fallback: ${!!t.plain}`, ""]),
    ...partyTalks.flatMap((t: any, i: number) => [`**Leader:** ${partyQs[i]}`, ...(t.lines || V.plainParty(V.firstSpeaker(partyQs[i], mates, []), mates, lang, i)).map((l: any) => `**${mates.find((m: any) => m.who === l.who)?.name}:** ${l.text}`), `Party fallback: ${!!t.plain}`, ""]),
    ...banters.flatMap((b: any, i: number) => [`### Barks: ${causes[i]}`, ...(b.lines || V.plainBanter(causes[i], mates, lang, i)).map((l: any) => `- ${mates.find((m: any) => m.who === l.who)?.name}: ${l.text}`), `Banter fallback: ${!!b.plain}`, ""]),
    "## The world book after thirty days", ...chronicles.map((c: any, i: number) => `Chronicle ${i + 1}: ${c.filed} facts${c.plain ? " (plain)" : ""}`), "",
    ...Object.values<any>(book?.records || {}).filter((r) => r.lines.length).flatMap((r) => [`### ${r.name}`, ...r.lines.map((l: any) => `- day ${l.day}: ${l.text}`), ""]),
    "## The party's chronicle", ...(mem?.chapters || []).flatMap((c: any) => [`### Week ${c.week} (days ${c.day}-${c.last})${c.label ? `: ${c.label}` : ""}${c.plain ? " [plain]" : ""}`, c.text, ""]), "### Notes", ...(mem?.notes || []).map((n: any) => `- ${n.kind}/${n.weight} about ${n.about}, known by ${n.knownBy.join(", ")}: ${n.text}`), "",
    "## What the party remembers", ...remembered.map((l: string) => `> ${l}`), `**Leader:** ${recallQ}`, ...(recallTalk.lines || []).map((l: any) => `**${mates.find((m: any) => m.who === l.who)?.name}:** ${l.text}`), `Party fallback: ${!!recallTalk.plain}`, "",
    `## News from ${words?.people?.[head.id]?.name || head.name}`, ...lore.map((l: string) => `> ${l}`), `**Player:** ${newsQ}`, `**${words?.people?.[head.id]?.name || head.name}:** ${newsTalk.reply || L.plainTalk(later, head, "hello", lang)}`, `Talk fallback: ${!!newsTalk.plain}`, "",
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "calls.json"), JSON.stringify(calls, null, 2));
  fs.writeFileSync(path.join(OUT, "verdict.json"), JSON.stringify(verdict, null, 2));
  fs.writeFileSync(path.join(OUT, "turn.md"), text);
  console.log(JSON.stringify(verdict, null, 2));
} finally {
  for (const file of ["_system.txt", "_prompt.txt"]) fs.rmSync(path.join(OUT, file), { force: true });
}

