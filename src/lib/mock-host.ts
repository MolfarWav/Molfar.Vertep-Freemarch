// A stand-in for the engine in a design preview: the real plugin routes (land, voice, dm, memory, battle, export) run in the page over
// files kept in memory, with the two-phase model call answered here. Not shipped in the engine's build path:
// `api.ts` loads it only for `?mock=`.
import * as B from "@/shared/battle.js";
import * as L from "@/shared/land.js";
import * as V from "@/shared/voice.js";
import * as D from "@/shared/dm.js";
import * as M from "@/shared/memory.js";
import * as X from "@/shared/export.js";
import { ApiError } from "@/lib/api";

const files = new Map<string, string>();
const host: any = {
  fs: {
    read: (p: string) => {
      if (!files.has(p)) throw new Error(`no file ${p}`);
      return files.get(p) as string;
    },
    write: (p: string, v: string) => void files.set(p, v),
    remove: (p: string) => {
      for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k);
    },
  },
  llm: { results: {} as any, pending: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
};
const slow = (ms: number) => new Promise((r) => setTimeout(r, ms));

function canned(user: string, st: any): unknown {
  if (user.includes("You sketch the land")) return { mountains: "some", mountainSide: "n", water: "lake", waterSide: "center", forest: "sparse", wetness: "wet", hills: "few" };
  if (user.includes("Places (id, kind")) {
    return {
      province: { name: "Marchland of Ash", blurb: "A border province of forests and slow rivers, poor and watchful." },
      places: Object.fromEntries(st.places.map((p: any, i: number) => [p.id, { name: `${["Elm", "Thorn", "Reed", "Gull", "Crow", "Moss", "Rowan", "Hale", "Wren", "Fen"][i % 10]}${p.kind === "village" ? "wick" : p.kind === "town" ? "ford" : "hold"}`, words: `A ${p.kind} where the wind carries woodsmoke and old stories.` }])),
      people: Object.fromEntries(st.people.map((n: any) => [n.id, { name: `${["Orin", "Maeve", "Tam", "Bryn", "Cade", "Isa", "Dov", "Lena"][Number(n.id.slice(1)) % 8]} ${["Hale", "Vane", "Marsh", "Rook"][Number(n.id.slice(1)) % 4]}`, line: "Watches everyone a moment too long." }])),
      band: { name: "The Ember Riders", line: "They speak little and count everything." },
    };
  }
  if (user.includes("What happened (id, day, what)")) {
    const ids = [...user.matchAll(/^(d\d+), day/gm)].map((m) => m[1]);
    return { lines: Object.fromEntries(ids.map((id) => [id, `(preview words) The chronicler notes ${id} in a careful hand.`])) };
  }
  if (user.includes("Write the journal's story")) {
    const head = /^(n\d+): /m.exec(user)?.[1];
    return {
      chapter: { label: "(preview) A week on the road", text: "(preview words) The party set out along the river roads with little coin and a long list of places to see. The raiders found them first, and the toll stung.\n\nBy the week's end the purse was light, the maps were longer, and somebody still owed somebody an answer." },
      notes: user.includes("talk with") && head ? [{ op: "add", text: "(preview) The person asked the party to come back with news.", about: head, knownBy: [head, "me"], kind: "promise", weight: "important" }] : [],
    };
  }
  // the field book's entry
  if (user.includes("An entry in the party's own field book")) return { text: "(preview words) We wrote this down by the fire, from what we saw ourselves and what was told to us on the road." };
  if (user.includes("travellers overhear talk")) return { lines: ["A carter swears the roads are worse than last year.", "Someone at the well says the guild is paying in good coin.", "The guard mutters that nights come early now."] };
  if (user.includes("overheard in passing")) return { lines: [{ who: "c1", text: "Hear that? Nothing. I hate nothing." }, { who: "c2", text: "You hate everything before breakfast." }] };
  if (user.includes("voice the player's companions")) {
    const first = /"who": "(c\d)"/.exec(user)?.[1] || "c1";
    return { lines: [{ who: first, text: "We follow you, but this road smells of an ambush. Let's cut through the fields." }, { who: first === "c1" ? "c2" : "c1", text: "And I'd like supper before any ambush." }], options: ["Who would ambush us here?", "Fields it is, then.", "Supper after the ambush, deal?"] };
  }
  if (user.includes("these fields of their card")) return { look: "Broad-shouldered, with flour on one sleeve.", manner: "Patient, and slow to anger.", wants: "To see the mill working again.", fears: "A dry summer and an empty granary.", speech: "slow, warm, a little hoarse", backstory: "Grew up by the river and learned the trade from a neighbour. Stayed when others left for the towns." };
  // a companion's temperament read from their story, and the hero's own draft
  if (user.includes("pick the one word a line")) return { dominance: "assertive", confidence: "self-assured", shyness: "bold", patience: "even", curiosity: "curious", introvert_extrovert: "quiet", cautious_reckless: "daring", reserved_emotional: "composed", lawful_rebellious: "wilful", suspicious_trusting: "suspicious", pessimist_optimist: "sober" };
  if (user.includes("Write the profile of the hero")) return { look: "(preview words) Lean, wind-burnt, with a mended sleeve.", manner: "(preview words) Listens first and answers short.", wants: "(preview words) A roof nobody can take away.", backstory: "(preview words) The youngest of a ferryman's five, who left the river the year it took the boat." };
  if (user.includes("card once")) return { look: "Weathered, with careful hands.", manner: "Speaks slowly and weighs each word.", wants: "To keep the peace until harvest.", secret: "Owes coin to the wrong people.", speech: "slow, dry, a little formal" };
  // a quest designed in layers: a fixed design the quest plugin builds for any size up to adventure
  if (user.includes("Part two, the game master")) {
    const opt = (label: string, approach: string, stake: string, more: any = {}) => ({ label: `(preview) ${label}`, approach, stake, gives: null, risks: null, needs: null, ...more });
    const layer = (n: number, more: any = {}) => ({ scene: `(preview words) Layer ${n}: a lane, a closed door and someone who watches.`, options: [opt("Look around", "scouting", "time", { gives: "clue", risks: "noticed" }), opt("Ask the neighbours", "none", "time", { gives: "lead" }), opt("Push on", "tactics", "wound")], ...more });
    return {
      title: "(preview) The cold forge", premise: "(preview words) Someone took what the giver needs, and the village keeps quiet about it.",
      layers: [layer(1), { ...layer(2), only_if: "noticed" }, { ...layer(3), otherwise: true }, layer(4), layer(5), layer(6), layer(7)],
      final: { scene: "(preview words) The last door. Now or never.", options: [{ label: "(preview) Go in", approach: "tactics", kind: "risk" }, { label: "(preview) Settle for less", kind: "safe" }] },
      endings: { win: "(preview words) It is done.", part: "(preview words) Half done.", fail: "(preview words) It slipped away." },
    };
  }
  if (user.includes("Narrate one step of a text quest")) return { text: "(preview words) What you chose has happened, and the lane goes on to the next door." };
  if (user.includes("Invent the premise of a short text quest")) {
    return { title: "(preview) The silent mill", asker: { name: "Hanna Vyshnia", who: "a miller's widow by the road" }, trouble: "(preview words) The mill wheel stopped overnight, and the village has no flour.", truth: "(preview words) Someone dammed the stream upstream.", people: [], place: "" };
  }
  if (user.includes("Write one scene of a text quest")) {
    // a quest told in steps: the scene's choices are the lines "- id [how]: what"
    const ids = [...user.matchAll(/^- (\w+) \[/gm)].map((m) => m[1]);
    const n = (user.match(/^- /gm) || []).length;
    return { text: `(preview words) A scene with ${n} ways on. Wind moves in the reeds, and somebody waits for an answer.`, labels: Object.fromEntries(ids.map((id) => [id, `(preview) ${id.replace(/^\w+?_/, "").replace(/_/g, " ")}`])), beat: "The party went on." };
  }
  if (user.includes("Write the endings of a text quest")) {
    const ids = [...user.matchAll(/^- (\w+): /gm)].map((m) => m[1]);
    return { endings: Object.fromEntries(ids.map((id) => [id, `(preview words) It ends: ${id}.`])), lines: {} };
  }
  if (user.includes("Write the words of a short text quest")) {
    // the words of a code graph: a new line for each scene and ending the prompt lists (ids read from the prompt)
    const scenes = [...user.matchAll(/^scene (\w+): /gm)].map((m) => m[1]);
    const endings = [...user.matchAll(/^ending (\w+) \(/gm)].map((m) => m[1]);
    return {
      scenes: Object.fromEntries(scenes.map((id, i) => [id, { text: `(preview words) Scene ${i + 1}: wind in the reeds, and a choice to make.` }])),
      endings: Object.fromEntries(endings.map((id) => [id, `(preview words) The road goes on after ${id.replace(/_/g, " ")}.`])),
    };
  }
  // an errand asked for in the talk: the first village the prompt offers
  const offered = user.includes("The player says") ? /one of: (\S+) \(/.exec(user) : null;
  if (offered) return { reply: "Since you ask: the passes close soon and my forges are cold. I need ore from the highland, if you will go.", options: ["Where is the ore?", "What is the pay?", "I will go."], job: { title: "Ore before the frost", trouble: "The passes close soon and the forges need ore from the highland.", truth: "The ore lies in an old shaft, and a hermit guards it.", task: "fetch", place: offered[1] } };
  if (user.includes("The player says")) return { reply: "Aye, there is work on the board for anyone who can carry a letter and keep quiet. Mind the forest roads.", options: ["What kind of letter?", "Why keep quiet?", "I can be very quiet."] };
  return { scene: "Riders step out of the trees ahead, bows low but ready. Their leader raises one gloved hand.", line: "A toll, friend, or a lesson. Choose." };
}

// `?stage=raid` (for looking at the raid encounter): the new world starts with the party asleep at a village inn and
// the band at that village's gate, raiding it. A preview helper only.
// `?stage=quest`: the new world starts at a text quest's invitation on the road.
function stage(st: any): void {
  if (new URLSearchParams(location.search).get("stage") === "quest") {
    st.questAt = st.clock.t;
    st.pause = { kind: "quest", t: st.clock.t, id: `q${st.clock.t}`, frame: "gen", entry: L.questEntry(st, `q${st.clock.t}`) };
    return void files.set(`saves/${st.id}/state.json`, JSON.stringify(st));
  }
  // `?stage=help`: the new world starts at a townsman's invitation: a quest assembled from blocks, told scene by scene
  if (new URLSearchParams(location.search).get("stage") === "help") {
    const v = L.placeAtCell(st, st.party.at[0], st.party.at[1]);
    L.meetFolk(st, v.id, "sheet:1", "bard");
    st.folk[0].bond.trust = 10;
    L.offerHelp(st, st.folk[0].id);
    return void files.set(`saves/${st.id}/state.json`, JSON.stringify(st));
  }
  if (new URLSearchParams(location.search).get("stage") !== "raid") return;
  const v = st.places.find((p: any) => p.kind === "village");
  st.party.at = [v.x, v.y];
  st.band.at = [v.x, v.y];
  st.band.path = [];
  st.band.goal = { kind: "raid", place: v.id, phase: "stay" };
  st.band.until = st.clock.t + 100000;
  st.band.cooldown = 0;
  st.party.hp = 2;
  L.lodge(st);
  files.set(`saves/${st.id}/state.json`, JSON.stringify(st));
}

export async function mockCall<T>(method: string, path: string, body: unknown, withWords: boolean): Promise<T> {
  await slow(40);
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out: any = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host) ?? M.handleRoute(req, host) ?? B.handleRoute(req, host) ?? X.handleRoute(req, host);
    if (!out) throw new ApiError("no such route", 404);
    if (!out.__llmPending) {
      if ((out.status ?? 200) >= 400) throw new ApiError(out.json?.error ?? `status ${out.status}`, out.status);
      if (method === "POST" && path === "/land/saves" && out.json?.state) stage(out.json.state);
      return JSON.parse(JSON.stringify(out.json)) as T;
    }
    const p = host.llm.pending;
    await slow(withWords ? 1500 : 600);
    const id = /^\/land\/saves\/([a-z][a-z0-9]{0,19})/.exec(path)?.[1] ?? (body as any)?.id ?? "w1";
    const st = JSON.parse(files.get(`saves/${id}/state.json`) || "{}");
    const user: string = p.req.messages[p.req.messages.length - 1].content;
    host.llm.results = { [p.key]: (withWords || p.key === "shape") ? { text: JSON.stringify(canned(user, st)), model: "mock" } : { text: "", model: "mock", error: "no model in the preview" } };
  }
  throw new ApiError("the route kept asking", 500);
}
