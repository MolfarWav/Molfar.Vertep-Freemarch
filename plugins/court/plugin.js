// Freemarch, the court plugin: the words of a reign. The report that opens a turn, the chronicle that
// closes it (with rumours and a courtier's diary line), and scenes played with one person.
// It decides nothing: it reads what the realm plugin's rules wrote (`saves/<id>/realm.json`, the turn
// records) and asks a model to word it. Every call names the facts and forbids outcomes beyond them, and
// every call has a plain wording in code, so a turn reads through with no model at all.
// Borrowed shapes: the diary line and the rumours from Social (`plugins/life`, `plugins/forum` gossip:
// picked by code, worded by a model, no added facts); the event line from Roleplay's World DM.
// Sandbox rules: no imports, no Unicode property escapes. Model calls are two-phase.

const DOMAINS = ["force", "wealth", "sway", "intrigue", "lore"]; // copy of the realm plugin's list
const SAVE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_TALK = 4;

const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });
// JSON as models really send it: wrapped in prose or a code fence, the last brace forgotten, or cut off
// when the answer ran out of room. Whatever was complete is kept: a list loses only its unfinished item.
export function looseJson(raw) {
  const t = String(raw || "");
  const a = t.indexOf("{");
  if (a < 0) return null;
  const tryParse = (s) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === "object" ? v : null;
    } catch (e) {
      return null;
    }
  };
  const b = t.lastIndexOf("}");
  const whole = b > a ? tryParse(t.slice(a, b + 1)) : null;
  if (whole) return whole;
  // close what was left open, first as it stands, then after the last value that was finished
  const closers = (s) => {
    const stack = [];
    let inStr = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (c === "\\") i++;
        else if (c === "\"") inStr = false;
      } else if (c === "\"") inStr = true;
      else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
      else if (c === "}" || c === "]") stack.pop();
    }
    return inStr ? null : stack.reverse().join("");
  };
  const body = t.slice(a);
  for (let cut = body.length; cut > 1; cut = Math.max(body.lastIndexOf("}", cut - 2), body.lastIndexOf("]", cut - 2)) + 1) {
    const s = body.slice(0, cut).replace(/[,s]+$/, "");
    const end = closers(s);
    const v = end == null ? null : tryParse(s + end);
    if (v) return v;
    if (cut <= 1) break;
  }
  return null;
}
function parseAnswer(r) {
  if (!r || r.error || !r.text) return null;
  if (r.json && typeof r.json === "object") return r.json;
  return looseJson(r.text);
}

// ---------- facts in words (code): what the model may say, and the plain wording itself ----------
const person = (st, id) => st.people.find((p) => p.id === id);
const front = (st, id) => st.fronts.find((f) => f.id === id);
const holder = (st, domain) => {
  const o = st.offices.find((x) => x.domain === domain);
  return o && o.holder ? person(st, o.holder) : null;
};
const stage = (f) => (f.clock >= f.size - 1 ? "about to happen" : f.clock >= f.size / 2 ? "growing" : "far off");
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
// One applied effect as a short phrase with this world's names.
export function effectWords(st, e) {
  const [k, a, b, c] = e;
  if (k === "res") return `${st.res[a].name} ${signed(b)}`;
  if (k === "loy") return a === "all" ? `loyalty of everyone ${signed(b)}` : person(st, a) ? `loyalty of ${person(st, a).name} ${signed(b)}` : "";
  if (k === "stance") return front(st, a) ? `${front(st, a).name} thinks ${b > 0 ? "better" : "worse"} of the ruler` : "";
  if (k === "clock") return front(st, a) ? `${front(st, a).name}: its plan ${b < 0 ? "set back" : "moves on"}` : "";
  if (k === "income") return `${st.res[a].name} ${signed(b)} each ${st.world.period} for ${c} ${st.world.period}s`;
  if (k === "promise") return `a promise to pay ${a} ${st.res.wealth.name} within ${b} ${st.world.period}s`;
  if (k === "holding") return "a new holding";
  if (k === "unseat") return "dismissed from the court";
  if (k === "person") return "a newcomer joins";
  if (k === "wound") return `the ruler is wounded${a > 1 ? " badly" : ""}`;
  return "";
}
const effectList = (st, list) => (list || []).map((e) => effectWords(st, e)).filter(Boolean).join("; ");
// What a matter is, in one sentence of facts.
export function matterBrief(st, m) {
  const p = m.target && person(st, m.target);
  const p2 = m.target2 && person(st, m.target2);
  const f = m.target && front(st, m.target);
  const k = m.kind;
  if (k === "pay") return `The ${st.res.wealth.name} is running out: ${st.res.wealth.val} left.`;
  if (k === "hunger") return `The ${st.res.supply.name} is running out: ${st.res.supply.val} left.`;
  if (k === "disloyal") return `${p ? p.name : "Someone close"} can no longer be trusted.`;
  if (k === "front") return `${f ? f.name : "An enemy"} is close to its goal: ${f ? f.goal : ""}`;
  if (k === "offer") return `${f ? f.name : "A faction"} offers the ruler paid work or a deal.`;
  if (k === "claim") return "There is a chance to take a new holding.";
  if (k === "quarrel") return `${p ? p.name : "One"} and ${p2 ? p2.name : "another"} of the ruler's people have fallen out.`;
  if (k === "petition") return "Common people come to ask the ruler for something.";
  if (k === "secret") return `Something about the ruler may come out.${st.ruler.secret ? ` The ruler's secret: ${st.ruler.secret}` : ""}`;
  if (k === "recruit") return "A stranger offers their service.";
  if (k === "favor") return `There is a chance to win over ${f ? f.name : "a faction"}.`;
  return "";
}
// Who brings a matter before the ruler: picked by code, so the picture and the voice never depend on a model.
export function bringerOf(st, m) {
  const k = m.kind;
  const best = (skip) => st.people.filter((p) => p.id !== skip).sort((a, b) => b.loyalty - a.loyalty)[0] || null;
  const P = (p) => (p ? { kind: "person", id: p.id } : { kind: "none" });
  if (k === "pay" || k === "hunger") return P(holder(st, "wealth") || best());
  if (k === "disloyal") {
    const h = holder(st, "intrigue");
    return P(h && h.id !== m.target ? h : best(m.target));
  }
  if (k === "front" || k === "claim") return P(holder(st, "force") || best());
  if (k === "offer" || k === "favor") return m.target ? { kind: "front", id: m.target } : { kind: "none" };
  if (k === "quarrel") return P(person(st, m.target));
  if (k === "secret") return P(holder(st, "intrigue") || best());
  return { kind: "none" };
}
const OPTION_WORDS = {
  cut: "Cut the pay", promise: "Promise to pay later", levy: "Squeeze the holdings", raid: "Raid for what is needed", buy: "Buy it", ration: "Ration what is left", forage: "Send out foragers",
  watch: "Have them watched", gift: "Win them with a gift", dismiss: "Dismiss them", talk: "Talk to them yourself", envoy: "Send an envoy", strike: "Strike first", tribute: "Pay them off",
  accept: "Accept", bargain: "Bargain for more", refuse: "Refuse", seize: "Take it by force", pass: "Let it pass", "side-a": "Side with the first", "side-b": "Side with the second", mediate: "Make peace between them",
  grant: "Grant what they ask", judge: "Hear the case and judge", suppress: "Have it hushed", silence: "Pay for silence", own: "Say it openly yourself", hire: "Take them in", muster: "Hire blades instead", decline: "Decline",
};
const BAND_WORDS = { full: "a full success", yesbut: "a success, but at a cost", nobut: "nothing gained, nothing lost", miss: "a failure" };
const APPROACH_WORDS = { force: "Press them hard", wealth: "Put coin on the table", sway: "Speak to them openly", intrigue: "Let them talk and listen", lore: "Argue from law and custom" };
const who = (st, b) => (b.kind === "person" ? person(st, b.id) : b.kind === "front" ? front(st, b.id) : null);

function plainReport(st) {
  const matters = {};
  for (const m of st.matters) {
    const options = {};
    for (const o of m.options) options[o.id] = OPTION_WORDS[o.id] || o.id;
    matters[m.id] = { say: matterBrief(st, m), narr: "", options };
  }
  const late = st.fronts.filter((f) => f.clock >= f.size - 2).map((f) => `${f.name}: ${f.goal}`);
  return { report: [`Turn ${st.turn}.`, late.length ? `Close to happening: ${late.join("; ")}.` : "", `${st.matters.length} matters wait for the ruler.`].filter(Boolean).join(" "), matters };
}
function resultLine(st, rec, res, labels) {
  const m = rec.matters.find((x) => x.id === res.matter);
  const label = res.opt ? (labels[res.matter] && labels[res.matter][res.opt]) || OPTION_WORDS[res.opt] || res.opt : "left to the court";
  const how = res.mode === "deed" ? " (in person)" : res.mode === "scene" ? " (face to face)" : "";
  const band = res.band ? BAND_WORDS[res.band] : res.court ? "decided without the ruler" : "done";
  const fx = effectList(st, res.applied);
  return `${m ? matterBrief(st, m) : res.kind} The ruler's answer: ${label}${how}. Outcome: ${band}.${fx ? ` What changed: ${fx}.` : ""}`;
}
const FACT_WORDS = (st, f) => {
  const fr = f.front && front(st, f.front);
  const p = f.person && person(st, f.person);
  if (f.kind === "stirred") return fr ? `${fr.name} came a step closer to its goal (${fr.goal}); how is not known.` : "";
  if (f.kind === "front-struck") return fr ? `${fr.name} got what it wanted, at the ruler's cost.` : "";
  if (f.kind === "front-boon") return fr ? `${fr.name}, a friend, prospered and shared it.` : "";
  if (f.kind === "front-grew") return fr ? `${fr.name} grew stronger.` : "";
  if (f.kind === "unpaid") return "The people were not paid this turn.";
  if (f.kind === "hungry") return "There was not enough to eat this turn.";
  if (f.kind === "promise-kept") return "The ruler kept a promise.";
  if (f.kind === "promise-broken") return "The ruler broke a promise.";
  if (f.kind === "mark") return `People now call the ruler "${f.mark}".`;
  if (f.kind === "rose") return `The ruler rose to a new rank: ${st.titles[f.rank]}.`;
  if (f.kind === "coup") return `${p ? p.name : "An office holder"} turned on the ruler (${BAND_WORDS[f.band] || f.band} for the ruler).`;
  return "";
};
const FALL_WORDS = { killed: "The ruler died of wounds.", deposed: "The ruler lost all standing and was cast out.", defeated: "The ruler's force was broken.", coup: "The ruler was overthrown by one of their own." };

// ---------- prompts ----------
function system(st) {
  return [
    `You are the narrator of a story about ${st.ruler.name}, ${st.titles[st.rank]}, in ${st.world.name}. ${st.world.premise}`,
    "The game's rules have already decided what happens. You only put it into words: never add an outcome, a gain, a loss, a death or a new fact about numbers that is not in the facts you are given.",
    "Answer with one JSON object and nothing else: no prose around it, no code fence.",
    `Write every text value in ${st.world.lang || "the language of the world's premise"}. Keys and ids stay as given.`,
    "Plain, concrete prose: what is seen, said and done. No summaries of feelings, no morals.",
  ].join("\n");
}
const personLine = (p) => `${p.name} (${p.role || "of the court"}; loyalty ${p.loyalty}${p.note ? `; ${p.note}` : ""})`;
// What an option does, for the model: its price and what follows if it works. Never shown as is.
function optionFacts(st, o) {
  const cost = effectList(st, Object.keys(o.cost).map((k) => ["res", k, -o.cost[k]]));
  const win = effectList(st, o.win);
  return [cost ? `costs: ${cost}` : "", win ? `${o.check ? "if it works" : "gives"}: ${win}` : "changes nothing", o.check ? "may fail" : ""].filter(Boolean).join("; ");
}
function reportAsk(st) {
  const lines = [`Turn ${st.turn}. One turn is a ${st.world.period}.`, `Powers: ${st.fronts.map((f) => `${f.name} (${f.goal}; ${stage(f)})`).join("; ")}.`];
  const dawnFacts = (st.dawnFacts || []).map((f) => FACT_WORDS(st, f)).filter(Boolean);
  if (dawnFacts.length) lines.push(`Since last turn: ${dawnFacts.join(" ")}`);
  lines.push("Matters before the ruler this turn:");
  for (const m of st.matters) {
    const b = who(st, bringerOf(st, m));
    const seed = (st.seeds || []).filter((s) => s.kind === m.kind)[st.turn % Math.max(1, (st.seeds || []).filter((s) => s.kind === m.kind).length)];
    lines.push(`- id ${m.id}: ${matterBrief(st, m)} Brought by: ${b ? (b.loyalty == null ? `an envoy of ${b.name}` : personLine(b)) : "nobody of the court (petitioners, a stranger, or word that reached the ruler)"}.${seed ? ` A story seed you may use: ${seed.text}` : ""} Options: ${m.options.map((o) => `${o.id} = ${OPTION_WORDS[o.id] || o.id} [${optionFacts(st, o)}]`).join("; ")}.`);
  }
  lines.push(`JSON shape:
{"report": "110-160 words: what this ${st.world.period} was like in the ruler's camp or court and what is heard from outside. Describe events and people, not numbers.",
 "matters": {"<matter id>": {"say": "the bringer speaking to the ruler in first person, 1-3 sentences, in quotation marks", "narr": "one sentence of what the ruler sees", "options": {"<option id>": "the option as a short phrase in this world's words, up to 8 words"}}}}
Give every matter id and every option id listed above.
The text in square brackets is what an option really does. The bringer's words and the option phrases must fit it: nobody offers, asks or promises anything the brackets do not hold (no lands, titles, oaths or people unless they are there). Do not put numbers into the prose.
A matter brought by an envoy of a faction is about THAT faction: use its name and no other.`);
  return lines.join("\n");
}
function chronicleAsk(st, rec, labels, scenes) {
  const lines = [`Turn ${rec.turn} is over (one turn is a ${st.world.period}). What happened, and nothing else happened:`];
  for (const r of rec.results) lines.push(`- id ${r.matter}: ${resultLine(st, rec, r, labels)}${scenes[r.matter] ? ` It was played as a scene, and the outcome must match it: ${scenes[r.matter]}` : ""}`);
  const facts = rec.facts.map((f) => FACT_WORDS(st, f)).filter(Boolean);
  if (facts.length) lines.push(`Also: ${facts.join(" ")}`);
  if (rec.fallen) lines.push(`THE REIGN ENDED THIS TURN: ${FALL_WORDS[rec.fallen.how] || rec.fallen.how}`);
  const diarist = st.people.length ? st.people[rec.turn % st.people.length] : null;
  lines.push(`JSON shape:
{"title": "a title for this turn, up to 10 words",
 "outcomes": {"<matter id>": "1-2 sentences: how it went, as a scene"},
 "chronicle": "90-140 words: the turn as a chronicler would set it down, events first",
 "rumours": ["three things common people say about this turn; they may be skewed or unkind, but they add no new event"]${diarist ? `,\n "diary": "2-3 sentences from the private diary of ${personLine(diarist)}, in first person: what they saw and what they think of it. They did nothing new this turn"` : ""}${rec.fallen ? `,\n "epitaph": "2-3 sentences that close the reign"` : ""}}`);
  lines.push("Keep to the list above. A faction did only what the list says of it: do not invent what its people did, sent, recalled or decided. No numbers in the prose.");
  return { ask: lines.join("\n"), diarist };
}
function plainChronicle(st, rec, labels, diarist) {
  const outcomes = {};
  for (const r of rec.results) outcomes[r.matter] = resultLine(st, rec, r, labels);
  const facts = rec.facts.map((f) => FACT_WORDS(st, f)).filter(Boolean);
  return { title: `Turn ${rec.turn}`, outcomes, chronicle: facts.join(" "), rumours: [], diary: "", diarist: diarist ? diarist.id : null, epitaph: rec.fallen ? FALL_WORDS[rec.fallen.how] || "" : "" };
}
// The three ways a scene can be played: the option's own skill first, then the usual ways people are moved.
export function approachesOf(o) {
  const order = [o.check].concat(["sway", "intrigue", "force", "lore", "wealth"]);
  return order.filter((d, i) => DOMAINS.includes(d) && order.indexOf(d) === i).slice(0, 3);
}
function sceneFacts(st, sc, m, o) {
  const b = who(st, sc.with);
  return [
    `A scene. The matter: ${matterBrief(st, m)} The ruler chose: ${OPTION_WORDS[o.id] || o.id}, ${sc.mode === "deed" ? "going in person, at risk to themselves" : "face to face"}.`,
    b ? (b.loyalty == null ? `The other side: an envoy of ${b.name} (${b.goal}).` : `The other person: ${personLine(b)}.`) : "There is no single other person: the narrator carries the scene.",
    `What is at stake. If it goes fully well: ${effectList(st, o.win) || "the matter is settled"}. If it goes badly: ${effectList(st, o.lose) || "nothing is gained"}.`,
    "Nobody in the story speaks in the game's terms: no 'turns', no loyalty numbers, no counted sums; they speak of weeks, trust and money as people do.",
  ].join("\n");
}
const transcript = (sc) => sc.lines.map((l) => `${l.by === "me" ? "RULER" : l.by === "them" ? "THEM" : "NARRATOR"}: ${l.text}`).join("\n");

// ---------- routes ----------
export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (!path.startsWith("/court/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const [id, act, sid, sub] = path.split("/").slice(2);
  if (!SAVE_ID.test(id || "")) return bad(400, "bad save id");
  const st = readJson(host, `saves/${id}/realm.json`);
  if (!st) return bad(404, "no such reign");
  const proseFile = (turn) => `saves/${id}/prose/${st.reign}-${turn}.json`;
  if (req.method === "GET" && act === "prose") return { status: 200, json: readJson(host, proseFile(Number(req.query && req.query.turn) || st.turn)) || {} };
  if (req.method !== "POST") return bad(405, "method not allowed");
  const r = host.llm.results.words;
  const ask = (user, max) => {
    host.llm.request("words", { messages: [{ role: "system", content: system(st) }, { role: "user", content: st.world.lang ? `${user}
Language of every text value: ${st.world.lang}.` : user }], reasoning: "low", presetParams: { temperature: 0.9, max_tokens: max } });
    return { __llmPending: true, stash: {} };
  };

  if (act === "report") {
    if (st.phase !== "orders") return bad(409, "no turn is open");
    const prose = readJson(host, proseFile(st.turn)) || {};
    if (prose.report && !body.again) return { status: 200, json: prose.report };
    const plain = plainReport(st);
    if (!body.plain && !r) return ask(reportAsk(st), 4000);
    const j = body.plain ? null : parseAnswer(r);
    const out = { ...plain, plain: !j, failed: !j && !body.plain ? text((r && r.error) || "the answer could not be read", 200) : null, bringers: {} };
    for (const m of st.matters) out.bringers[m.id] = bringerOf(st, m);
    if (j) {
      out.report = text(j.report, 1800) || plain.report;
      for (const m of st.matters) {
        const w = (j.matters && j.matters[m.id]) || {};
        const base = plain.matters[m.id];
        const options = {};
        for (const o of m.options) options[o.id] = text(w.options && w.options[o.id], 90) || base.options[o.id];
        out.matters[m.id] = { say: text(w.say, 600) || base.say, narr: text(w.narr, 320), options };
      }
    }
    writeJson(host, proseFile(st.turn), { ...prose, report: out });
    return { status: 200, json: out };
  }

  if (act === "chronicle") {
    if (st.phase !== "dawn" || st.turn < 1) return bad(409, "the turn is not over");
    const rec = readJson(host, `saves/${id}/turns/${st.reign}-${st.turn}.json`);
    if (!rec) return bad(404, "no record of this turn");
    const prose = readJson(host, proseFile(st.turn)) || {};
    if (prose.chronicle && !body.again) return { status: 200, json: prose.chronicle };
    const labels = {};
    if (prose.report) for (const k of Object.keys(prose.report.matters)) labels[k] = prose.report.matters[k].options;
    // a matter played as a scene: the chronicle must not tell it another way
    const scenes = {};
    for (const res of rec.results) {
      const sc = res.mode === "scene" || res.mode === "deed" ? readJson(host, `saves/${id}/scenes/${st.reign}-${st.turn}-${res.matter}.json`) : null;
      if (sc && sc.state === "closed") scenes[res.matter] = text(`${sc.place ? `${sc.place}. ` : ""}${sc.lines.slice(-2).map((l) => l.text).join(" ")}`, 500);
    }
    const { ask: user, diarist } = chronicleAsk(st, rec, labels, scenes);
    const plain = plainChronicle(st, rec, labels, diarist);
    if (!body.plain && !r) return ask(user, 4000);
    const j = body.plain ? null : parseAnswer(r);
    const out = { ...plain, plain: !j, failed: !j && !body.plain ? text((r && r.error) || "the answer could not be read", 200) : null };
    if (j) {
      out.title = text(j.title, 120) || plain.title;
      out.chronicle = text(j.chronicle, 1600) || plain.chronicle;
      for (const k of Object.keys(plain.outcomes)) out.outcomes[k] = text(j.outcomes && j.outcomes[k], 500) || plain.outcomes[k];
      out.rumours = (Array.isArray(j.rumours) ? j.rumours : []).slice(0, 4).map((x) => text(x, 240)).filter(Boolean);
      out.diary = diarist ? text(j.diary, 500) : "";
      if (rec.fallen) out.epitaph = text(j.epitaph, 600) || plain.epitaph;
    }
    writeJson(host, proseFile(st.turn), { ...prose, chronicle: out });
    return { status: 200, json: out };
  }

  if (act === "scene") {
    const sceneFile = (s) => `saves/${id}/scenes/${st.reign}-${st.turn}-${s}.json`;
    if (!sid) {
      // open a scene on a matter's option that may be played face to face or in person
      if (st.phase !== "orders") return bad(409, "no turn is open");
      const m = st.matters.find((x) => x.id === body.matter);
      const o = m && m.options.find((x) => x.id === body.opt);
      const mode = body.mode === "deed" ? "deed" : "scene";
      if (!o || !o.check || !o.modes.includes(mode)) return bad(400, "this option is not played as a scene");
      const old = readJson(host, sceneFile(m.id));
      if (old) return { status: 200, json: old };
      const sc = { id: m.id, matter: m.id, opt: o.id, mode, with: bringerOf(st, { ...m, kind: m.kind === "disloyal" || m.kind === "quarrel" ? "quarrel" : m.kind }), state: "open", talk: 0,
        stake: { full: effectList(st, o.win), part: effectList(st, o.win.concat(o.part)), miss: effectList(st, o.lose) },
        approaches: (mode === "deed" ? [o.check] : approachesOf(o)).map((d) => ({ domain: d, label: APPROACH_WORDS[d] })), place: "", lines: [], plain: false };
      if (!body.plain && !r) {
        return ask(`${sceneFacts(st, sc, m, o)}\nOpen the scene: where it is, what the ruler sees, and what the other side says first. Then word the ways the ruler could go about it.\nJSON shape:\n{"place": "where and when, up to 8 words", "narr": "1-2 sentences", "say": "their first words, 1-2 sentences, in quotation marks (empty if nobody speaks)", "approaches": {${sc.approaches.map((a) => `"${a.domain}": "what the ruler does or says, up to 12 words (${APPROACH_WORDS[a.domain]})"`).join(", ")}}}\nDo not decide how it ends.`, 2500);
      }
      const j = body.plain ? null : parseAnswer(r);
      sc.plain = !j;
      sc.place = j ? text(j.place, 80) : "";
      sc.lines.push({ by: "n", text: (j && text(j.narr, 500)) || matterBrief(st, m) });
      if (j && text(j.say, 500)) sc.lines.push({ by: "them", text: text(j.say, 500) });
      if (j) for (const a of sc.approaches) a.label = text(j.approaches && j.approaches[a.domain], 120) || a.label;
      writeJson(host, sceneFile(m.id), sc);
      return { status: 200, json: sc };
    }
    const sc = /^[a-z0-9-]{1,40}$/.test(sid) ? readJson(host, sceneFile(sid)) : null;
    if (!sc) return bad(404, "no such scene");
    if (sc.state === "closed") return sub ? bad(409, "the scene is over") : { status: 200, json: sc };
    if (sub === "talk") {
      // free talk before the roll: colour only, it settles nothing
      const mine = text(body.text, 600);
      if (!mine) return bad(400, "say something");
      if (sc.talk >= MAX_TALK) return bad(409, "enough talk: choose how to settle it");
      const m = st.matters.find((x) => x.id === sc.matter);
      if (!m) return bad(409, "the matter is already settled");
      const o = m.options.find((x) => x.id === sc.opt);
      if (!body.plain && !r) return ask(`${sceneFacts(st, sc, m, o)}\nThe scene so far:\n${transcript(sc)}\nRULER: ${mine}\nAnswer as the other side, in character. They may reveal mood and manner, but the matter is NOT settled yet: nobody gives in, confesses, agrees or refuses for good.\nJSON shape: {"say": "1-3 sentences, in quotation marks", "narr": "one short sentence of what the ruler sees, or empty"}`, 2000);
      const j = body.plain ? null : parseAnswer(r);
      sc.lines.push({ by: "me", text: mine });
      if (j && text(j.narr, 300)) sc.lines.push({ by: "n", text: text(j.narr, 300) });
      sc.lines.push(j && text(j.say, 500) ? { by: "them", text: text(j.say, 500) } : { by: "n", text: "They give nothing away yet." });
      sc.talk += 1;
      writeJson(host, sceneFile(sid), sc);
      return { status: 200, json: sc };
    }
    if (sub === "close") {
      // the rules have rolled (the realm plugin's `act` route); word the ending the dice gave
      const res = (st.early || []).find((x) => x.matter === sc.matter);
      if (!res) return bad(409, "settle the matter first: the roll is the realm's");
      const o = res.asked.options.find((x) => x.id === res.opt);
      const approach = sc.approaches.find((a) => a.domain === res.check) || { label: APPROACH_WORDS[res.check] };
      const mine = text(body.text, 600) || approach.label;
      const fx = effectList(st, res.applied);
      if (!body.plain && !r) return ask(`${sceneFacts(st, sc, res.asked, o)}\nThe scene so far:\n${transcript(sc)}\nNow the ruler acts: ${mine}\nThe dice are cast. The result is ${BAND_WORDS[res.band]}.${fx ? ` What changes: ${fx}.` : ""}${res.wounds ? " The ruler is wounded." : ""}\nWrite the end of the scene so that it shows exactly this result.\nJSON shape: {"me": "the ruler's words or deed as it happens, 1-2 sentences", "say": "the other side's answer, 1-3 sentences, in quotation marks (empty if nobody speaks)", "after": "1-2 sentences: how the scene ends"}`, 2500);
      const j = body.plain ? null : parseAnswer(r);
      sc.lines.push({ by: "me", text: (j && text(j.me, 600)) || mine });
      if (j && text(j.say, 600)) sc.lines.push({ by: "them", text: text(j.say, 600) });
      sc.lines.push({ by: "n", text: (j && text(j.after, 500)) || `It ends in ${BAND_WORDS[res.band]}.${fx ? ` ${fx}.` : ""}` });
      sc.state = "closed";
      sc.result = { band: res.band, dice: res.dice, mod: res.mod, total: res.total, check: res.check, wounds: res.wounds, changed: fx };
      if (!j) sc.plain = true;
      writeJson(host, sceneFile(sid), sc);
      return { status: 200, json: sc };
    }
    return sub ? bad(404, "unknown action") : { status: 200, json: sc };
  }
  return bad(404, "unknown action");
}
