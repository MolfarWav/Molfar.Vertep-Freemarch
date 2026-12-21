import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

test("guild training advances the clock and records its price", () => {
  const { state, grid } = L.newWorld({ seed: "training" });
  state.party.purse = 200;
  state.ledger.opening = 200;
  const out = L.trainSkill(state, grid, "scouting");
  expect(out.ok).toBe(true);
  expect(out.price).toBe(20);
  expect(out.minutes).toBe(2880);
  expect(state.clock.t).toBe(2880);
  expect(state.party.purse).toBe(180);
  expect(state.ledger.out.training).toBe(20);
  expect(state.party.sheet.skills.scouting.rank).toBe(1);
  expect(L.eventText(state, out.events.find((e: any) => e.k === "skillup"), "uk")).toContain("Розвідка");
  expect(L.trainSkill(state, grid, "scouting").ok).toBe(true);
  expect(state.party.sheet.skills.scouting.rank).toBe(2);
  expect(L.trainSkill(state, grid, "scouting").error).toBe("at max");
});

test("training refuses unavailable skills, pauses, movement, poor purses and other places", () => {
  const { state, grid } = L.newWorld({ seed: "training-refuse" });
  expect(L.trainSkill(state, grid, "cooking").error).toBe("bad skill");
  state.pause = { kind: "band", t: 0 };
  expect(L.trainSkill(state, grid, "blades").error).toBe("paused_by_event");
  state.pause = null;
  state.party.path = [[0, 0]];
  expect(L.trainSkill(state, grid, "blades").error).toBe("busy");
  state.party.path = [];
  expect(L.trainSkill(state, grid, "blades").error).toBe("no_coins");
  state.party.at = [0, 0];
  expect(L.trainSkill(state, grid, "blades").error).toBe("not_here");
});

test("training route records and returns the trained sheet", () => {
  const files = new Map<string, string>();
  const host = { fs: {
    read: (p: string) => { if (!files.has(p)) throw new Error("missing"); return files.get(p); },
    write: (p: string, v: string) => void files.set(p, v),
    remove: (p: string) => void files.delete(p),
    exists: (p: string) => files.has(p), list: () => [],
  } };
  const w = L.newWorld({ seed: "training-route" });
  w.state.id = "w1";
  files.set("saves/w1/state.json", JSON.stringify(w.state));
  files.set("saves/w1/grid.json", JSON.stringify(w.grid));
  const out = L.handleRoute({ method: "POST", path: "/land/saves/w1/train", body: { skill: "scouting" } }, host);
  expect(out.status).toBe(200);
  expect(out.json.state.party.sheet.skills.scouting.rank).toBe(1);
  expect(JSON.parse(files.get("saves/w1/state.json")!).ledger.out.training).toBe(20);
});
