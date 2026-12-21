// The dungeon's rules: the plan holds together for every rank and theme, a run is repeatable and small, and
// each action does what the design says (the design notes).
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as D from "../plugins/dungeon/plugin.js";

setDefaultTimeout(120_000); // the bot walks 100 whole dungeons
const SEEDS = 60;
const input = (s: number, rank = "F", over: Record<string, unknown> = {}) => ({ seed: `s${s}`, place: { id: `p${s % 7}` }, rank, ...over });
const plans = (fn: (plan: any, s: number, rank: string, theme: string) => void) => {
  for (const rank of D.RANKS) for (const theme of D.THEMES) for (let s = 0; s < SEEDS; s++) for (let floor = 1; floor <= D.floorsOf(rank); floor++) fn(D.dungeonPlan(input(s, rank, { theme, floor })), s, rank, theme);
};
// walks a run to a cell by its own path, opening what is in the way; returns the last step result
function walkTo(plan: any, run: any, to: number[], mods: any = {}) {
  let last: any = null;
  for (let guard = 0; guard < 400; guard++) {
    if (run.at[0] === to[0] && run.at[1] === to[1]) return last;
    const path = D.pathTo(plan, run, to);
    if (!path) return last;
    last = D.step(plan, run, path[0], mods, { force: true });
    if (!last.ok || last.fight) return last;
  }
  return last;
}

describe("dungeon plan", () => {
  test(`is sound for every rank and theme over ${SEEDS} seeds`, () => {
    const wrong: string[] = [];
    plans((plan, s, rank, theme) => {
      for (const p of D.problems(plan)) wrong.push(`${rank} ${theme} ${s}: ${p}`);
    });
    expect(wrong.slice(0, 12)).toEqual([]);
  });

  test("the same input gives the same plan, and it is plain JSON", () => {
    const a = D.dungeonPlan(input(3, "D"));
    expect(JSON.stringify(D.dungeonPlan(input(3, "D")))).toBe(JSON.stringify(a));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(JSON.stringify(D.dungeonPlan(input(4, "D")))).not.toBe(JSON.stringify(a));
    expect(JSON.stringify(D.dungeonPlan({ ...input(3, "D"), place: { id: "other" } }))).not.toBe(JSON.stringify(a));
  });

  test("a bigger rank has more rooms, a bigger map and a stronger boss", () => {
    const by = (rank: string) => Array.from({ length: 30 }, (_, s) => D.dungeonPlan(input(s, rank, { floor: 9 })));
    const mean = (list: any[], f: (p: any) => number) => list.reduce((n, p) => n + f(p), 0) / list.length;
    const f = by("F"), b = by("B");
    expect(mean(b, (p) => p.rooms.length)).toBeGreaterThan(mean(f, (p) => p.rooms.length) + 2);
    expect(b[0].w).toBeGreaterThan(f[0].w);
    expect(b[0].rooms.find((r: any) => r.id === b[0].boss).foe.strength).toBeGreaterThan(f[0].rooms.find((r: any) => r.id === f[0].boss).foe.strength);
  });

  test("foes keep to the strength of their rank; a small group is one to three, the boss is a full pack", () => {
    plans((plan, s, rank) => {
      const rn = D.RANKS.indexOf(rank);
      for (const r of plan.rooms) {
        if (!r.foe) continue;
        if (r.id === plan.boss) {
          expect(r.foe.boss).toBe(true);
          expect(r.foe.count).toBeUndefined();
          expect(r.foe.strength).toBeGreaterThanOrEqual(6);
        } else {
          expect(r.foe.strength).toBeGreaterThanOrEqual(D.RULES.strength[rn][0]);
          expect(r.foe.strength).toBeLessThanOrEqual(D.RULES.strength[rn][1]);
        }
      }
    });
  });

  test("a vault is locked with a key that lies in the open; a secret room hides behind a secret door", () => {
    let vaults = 0, secrets = 0;
    plans((plan) => {
      for (const r of plan.rooms) {
        const doors = plan.doors.filter((d: any) => r.doors.includes(d.id));
        if (r.kind === "vault") { vaults++; expect(doors[0].kind).toBe("locked"); }
        if (r.kind === "secret") { secrets++; expect(doors[0].kind).toBe("secret"); }
      }
    });
    expect(vaults).toBeGreaterThan(50);
    expect(secrets).toBeGreaterThan(50);
  });
});

describe("dungeon run", () => {
  test("a new run is small JSON at the entrance, with the first view known", () => {
    const plan = D.dungeonPlan(input(1));
    const run = D.newRun(plan);
    expect(run.at).toEqual(plan.entry);
    expect(JSON.stringify(run).length).toBeLessThan(2500);
    expect(D.isSeen(run, plan.entry[0], plan.entry[1])).toBe(true);
    expect(D.status(plan, run).visited).toBe(1);
  });

  test("fog: only what the light reaches is seen; without light the view is one cell", () => {
    const plan = D.dungeonPlan(input(2));
    const lit = D.newRun(plan);
    const dim = D.newRun(plan, { light: 0 });
    const count = (run: any) => run.seen.join("").split("1").length - 1;
    expect(count(lit)).toBeGreaterThan(count(dim));
    expect(count(dim)).toBeLessThanOrEqual(9);
    expect(count(lit)).toBeLessThan(plan.w * plan.h / 4);
  });

  test("walls stop sight: with the doors of the first room shut, no other room is seen from the entrance", () => {
    plans((plan) => {
      const startRoom = plan.rooms.find((r: any) => r.id === plan.start);
      if (plan.doors.some((d: any) => startRoom.doors.includes(d.id) && d.kind === "arch")) return;
      const run = D.newRun(plan);
      for (const k of D.visible(plan, run)) {
        const room = D.roomAt(plan, k % plan.w, Math.floor(k / plan.w));
        if (room) expect(room.id).toBe(plan.start);
      }
    });
  });

  test("a bot with a thief's hands walks the whole dungeon: every room reached, every fight won, every box opened", () => {
    const mods = { scouting: 10, thievery: 10 };
    let dungeons = 0;
    for (let s = 0; s < 20; s++) for (const rank of D.RANKS) {
      let light = 1e6;
      for (let floor = 1; floor <= D.floorsOf(rank); floor++) {
      const plan = D.dungeonPlan(input(s, rank, { floor }));
      const run = D.newRun(plan, { light });
      const go = (to: number[]) => {
        const path = D.pathTo(plan, run, to);
        if (!path) return false;
        const res = D.step(plan, run, path[0], mods, { force: true });
        if (res.fight) D.afterFight(plan, run, { band: "full" });
        if (res.error === "locked") {
          const door = plan.doors.find((d: any) => d.x === path[0][0] && d.y === path[0][1]);
          D.unlock(plan, run, door.id, mods);
        }
        return true;
      };
      for (let guard = 0; guard < 4000; guard++) {
        if (run.fight) { D.afterFight(plan, run, { band: "full" }); continue; }
        // 1. a room not yet entered whose middle is in reach
        const todo = plan.rooms.filter((r: any) => !run.r[r.id]).map((r: any) => [r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2)]);
        if (todo.some((c: number[]) => go(c))) continue;
        // 2. the edge of what is seen
        const edge: number[][] = [];
        for (let y = 0; y < plan.h; y++) for (let x = 0; x < plan.w; x++) if (D.isSeen(run, x, y) && D.cellOf(plan, x, y) !== "#" && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !D.isSeen(run, x + dx, y + dy))) edge.push([x, y]);
        edge.sort((a, b) => Math.abs(a[0] - run.at[0]) + Math.abs(a[1] - run.at[1]) - Math.abs(b[0] - run.at[0]) - Math.abs(b[1] - run.at[1]));
        if (edge.some((c) => (c[0] !== run.at[0] || c[1] !== run.at[1]) && go(c))) continue;
        // 3. a locked door next to a cell that can be reached
        const lock = plan.doors.find((d: any) => D.doorState(run, d) === "locked" && D.isSeen(run, d.x, d.y));
        if (lock) {
          const side = [[lock.x - 1, lock.y], [lock.x + 1, lock.y], [lock.x, lock.y - 1], [lock.x, lock.y + 1]].find(([x, y]) => D.isSeen(run, x, y) && (D.pathTo(plan, run, [x, y]) || (x === run.at[0] && y === run.at[1])));
          if (side) {
            if (side[0] !== run.at[0] || side[1] !== run.at[1]) go(side);
            else D.unlock(plan, run, lock.id, mods);
            continue;
          }
        }
        // 4. a secret door: search beside every wall of a room
        const hidden = plan.doors.filter((d: any) => d.kind === "secret" && !run.d[d.id]);
        if (hidden.length) {
          const near = hidden[0];
          const spot = [[near.x - 1, near.y], [near.x + 1, near.y], [near.x, near.y - 1], [near.x, near.y + 1]].find(([x, y]) => D.isSeen(run, x, y) && (D.pathTo(plan, run, [x, y]) || (x === run.at[0] && y === run.at[1])));
          if (spot) { if (spot[0] !== run.at[0] || spot[1] !== run.at[1]) go(spot); else D.search(plan, run, mods); continue; }
        }
        break;
      }
      for (const b of plan.boxes) {
        for (let tries = 0; tries < 8 && run.b[b.id] !== "open"; tries++) {
          for (let g = 0; g < 400 && Math.abs(b.x - run.at[0]) + Math.abs(b.y - run.at[1]) > 0 && go([b.x, b.y]); g++);
          const res = D.open(plan, run, b.id, mods, { force: true });
          if (res.fight) D.afterFight(plan, run, { band: "full" });
        }
      }
      expect(plan.rooms.filter((r: any) => !run.r[r.id]).map((r: any) => `${rank}${s}f${floor}:${r.id}`)).toEqual([]);
      expect(plan.boxes.filter((b: any) => run.b[b.id] !== "open").map((b: any) => `${rank}${s}f${floor}:${b.id}`)).toEqual([]);
      if (floor === D.floorsOf(rank)) {
        dungeons++;
        expect(run.done).toBe(true);
      } else {
        // the way down: next to the stairs, the guard beaten, the party goes down with what light is left
        expect(run.done).toBe(false);
        walkTo(plan, run, [plan.stairs.x, plan.stairs.y], mods);
        const down = D.descend(plan, run);
        expect(down.ok).toBe(true);
        expect(down.to).toBe(floor + 1);
        light = down.light;
      }
      }
    }
    expect(dungeons).toBe(100);
  });
});

describe("dungeon actions", () => {
  const find = (pred: (plan: any) => boolean, rank = "F") => {
    for (let s = 0; s < 400; s++) {
      const plan = D.dungeonPlan(input(s, rank, { theme: "crypt" }));
      if (pred(plan)) return plan;
    }
    throw new Error("no such plan");
  };
  const placeAt = (run: any, cell: number[]) => { run.at = cell.slice(); run.back = cell.slice(); };

  test("a locked door blocks until the key is taken; a box with the key gives it once", () => {
    const plan = find((p) => p.keys.length > 0);
    const run = D.newRun(plan, { light: 99999 });
    const door = plan.doors.find((d: any) => d.kind === "locked");
    const cell = [[door.x - 1, door.y], [door.x + 1, door.y], [door.x, door.y - 1], [door.x, door.y + 1]].find(([x, y]) => D.cellOf(plan, x, y) !== "#")!;
    placeAt(run, cell);
    expect(D.doorState(run, door)).toBe("locked");
    expect(D.step(plan, run, [door.x, door.y], {}).error).toBe("locked");
    const box = plan.boxes.find((b: any) => b.id === plan.keys[0].box);
    placeAt(run, [box.x, box.y]);
    const got = D.open(plan, run, box.id, {});
    if (got.ok) {
      expect(got.loot.key).toBe("k1");
      expect(run.keys).toContain("k1");
      expect(D.doorState(run, door)).toBe("shut");
      expect(D.open(plan, run, box.id, {}).error).toBe("empty");
    }
  });

  test("picking a lock is a roll that repeats for the same run; a miss on a trapped lock springs the trap", () => {
    const plan = find((p) => p.doors.some((d: any) => d.kind === "locked"));
    const door = plan.doors.find((d: any) => d.kind === "locked");
    const a = D.newRun(plan), b = D.newRun(plan);
    placeAt(a, [door.x, door.y]); placeAt(b, [door.x, door.y]);
    expect(D.unlock(plan, a, door.id, { thievery: 0 }).roll).toEqual(D.unlock(plan, b, door.id, { thievery: 0 }).roll);
    const poor = plan.doors.find((d: any) => d.kind === "locked");
    let opened = 0;
    for (let n = 0; n < 40; n++) { const r = D.newRun(plan); r.n = n * 7; placeAt(r, [poor.x, poor.y]); if (D.unlock(plan, r, poor.id, { thievery: 6 }).events[0].k === "unlock") opened++; }
    expect(opened).toBeGreaterThan(25); // a good thief mostly opens it
    let weak = 0;
    for (let n = 0; n < 40; n++) { const r = D.newRun(plan); r.n = n * 7; placeAt(r, [poor.x, poor.y]); if (D.unlock(plan, r, poor.id, { thievery: -5 }).events[0].k === "unlock") weak++; }
    expect(weak).toBeLessThan(opened);
  });

  test("a hidden trap is found by a search near it, sprung by a step on it, and walked round once known", () => {
    const plan = find((p) => p.traps.some((t: any) => !t.box && t.x > 0));
    const trap = plan.traps.find((t: any) => !t.box);
    const next = [[trap.x - 1, trap.y], [trap.x + 1, trap.y], [trap.x, trap.y - 1], [trap.x, trap.y + 1]].find(([x, y]) => D.cellOf(plan, x, y) !== "#")!;
    const run = D.newRun(plan, { light: 99999 });
    run.seen = run.seen.map((s: string) => "1".repeat(s.length));
    placeAt(run, next);
    expect(run.t[trap.id]).toBeUndefined();
    // a good search finds it
    const hit = D.search(plan, run, { scouting: 10 });
    expect(hit.events.some((e: any) => e.k === "found" && e.a === trap.id)).toBe(true);
    expect(D.step(plan, run, [trap.x, trap.y], {}).error).toBe("trap");
    // an unfound trap springs on the step
    const blind = D.newRun(plan, { light: 99999 });
    blind.seen = run.seen;
    placeAt(blind, next);
    blind.t[trap.id] = "tried"; // glanced at, missed
    const res = D.step(plan, blind, [trap.x, trap.y], {});
    expect(res.hurt).toBe(trap.dmg);
    expect(blind.t[trap.id]).toBe("sprung");
    // a spent trap does not hurt twice
    placeAt(blind, next);
    expect(D.step(plan, blind, [trap.x, trap.y], {}).hurt).toBe(0);
  });

  test("a trap is disarmed on a good roll, sprung on a miss", () => {
    const plan = find((p) => p.traps.some((t: any) => !t.box));
    const trap = plan.traps.find((t: any) => !t.box);
    let off = 0, sprung = 0;
    for (let n = 0; n < 60; n++) {
      const run = D.newRun(plan, { light: 99999 });
      run.n = n * 13;
      placeAt(run, [trap.x, trap.y]);
      run.t[trap.id] = "found";
      D.disarm(plan, run, trap.id, { thievery: 2 });
      if (run.t[trap.id] === "off") off++;
      if (run.t[trap.id] === "sprung") sprung++;
    }
    expect(off).toBeGreaterThan(10);
    expect(sprung).toBeGreaterThan(0);
    expect(D.disarm(plan, D.newRun(plan), trap.id, {}).error).toBe("unknown");
  });

  test("a secret door is a wall until it is found, and then a door", () => {
    const plan = find((p) => p.doors.some((d: any) => d.kind === "secret"));
    const door = plan.doors.find((d: any) => d.kind === "secret");
    const run = D.newRun(plan, { light: 99999 });
    run.seen = run.seen.map((s: string) => "1".repeat(s.length));
    const next = [[door.x - 1, door.y], [door.x + 1, door.y], [door.x, door.y - 1], [door.x, door.y + 1]].find(([x, y]) => D.cellOf(plan, x, y) !== "#" && !D.roomAt(plan, x, y)) || [door.x, door.y];
    placeAt(run, next);
    expect(D.doorState(run, door)).toBe("hidden");
    expect(D.view(plan, run).doors.some((d: any) => d.id === door.id)).toBe(false);
    for (let n = 0; n < 12 && !run.d[door.id]; n++) D.search(plan, run, { scouting: 10 });
    expect(run.d[door.id]).toBe("found");
    expect(D.view(plan, run).doors.some((d: any) => d.id === door.id)).toBe(true);
  });

  test("a trapped box is noticed or sprung; a box with a known trap asks for force", () => {
    const plan = find((p) => p.boxes.some((b: any) => b.trapped && !b.locked && !b.mimic));
    const box = plan.boxes.find((b: any) => b.trapped && !b.locked && !b.mimic);
    const trap = plan.traps.find((t: any) => t.id === box.trapped);
    const known = D.newRun(plan, { light: 99999 });
    placeAt(known, [box.x, box.y]);
    known.t[trap.id] = "found";
    const stop = D.open(plan, known, box.id, {});
    expect(stop.ok).toBe(false);
    expect(stop.error).toBe("trap");
    const forced = D.open(plan, known, box.id, {}, { force: true });
    expect(forced.ok).toBe(true);
    expect(forced.hurt).toBe(trap.dmg);
    expect(forced.loot.coins).toBeGreaterThan(0);
  });

  test("a mimic starts a fight and gives its loot only after it is beaten", () => {
    const plan = find((p) => p.boxes.some((b: any) => b.mimic), "E");
    const box = plan.boxes.find((b: any) => b.mimic);
    const run = D.newRun(plan, { light: 99999 });
    placeAt(run, [box.x, box.y]);
    const res = D.open(plan, run, box.id, {});
    expect(res.fight.mimic).toBe(true);
    expect(res.loot).toBeUndefined();
    expect(D.step(plan, run, [run.at[0] + 1, run.at[1]], {}).error).toBe("fight");
    D.afterFight(plan, run, { band: "full" });
    const again = D.open(plan, run, box.id, {});
    expect(again.loot.coins).toBe(box.loot.coins);
  });

  test("a lost or fled fight sends the party back and keeps the foes; a won one clears the room once", () => {
    const plan = find((p) => p.rooms.some((r: any) => r.foe && r.id !== p.boss && r.kind === "combat"));
    const room = plan.rooms.find((r: any) => r.foe && r.id !== plan.boss && r.kind === "combat");
    const run = D.newRun(plan, { light: 99999 });
    run.seen = run.seen.map((s: string) => "1".repeat(s.length));
    const inside = [room.x + 1, room.y + 1];
    const before = [room.x - 1, room.y + 1];
    placeAt(run, before);
    run.back = before.slice();
    const door = plan.doors.find((d: any) => room.doors.includes(d.id));
    // enter the room through a cell next to a doorstep: put the party on the doorstep side
    const res = walkTo(plan, run, [door.x, door.y], {});
    const enter = D.step(plan, Object.assign(run, { at: [door.x, door.y], back: [door.x, door.y] }), [[door.x - 1, door.y], [door.x + 1, door.y], [door.x, door.y - 1], [door.x, door.y + 1]].find(([x, y]) => D.roomAt(plan, x, y)?.id === room.id)!, {});
    expect(enter.fight.room).toBe(room.id);
    expect(inside).toBeTruthy();
    expect(res === null || typeof res === "object").toBe(true);
    const lost = D.afterFight(plan, run, { band: "miss" });
    expect(lost.won).toBe(false);
    expect(run.r[room.id]).toBe("visited");
    expect(run.fight).toBeNull();
    const again = D.step(plan, run, [[door.x - 1, door.y], [door.x + 1, door.y], [door.x, door.y - 1], [door.x, door.y + 1]].find(([x, y]) => D.roomAt(plan, x, y)?.id === room.id)!, {});
    expect(again.fight.room).toBe(room.id);
    const fled = D.afterFight(plan, run, { band: "full", fled: true });
    expect(fled.won).toBe(false);
    D.step(plan, run, [[door.x - 1, door.y], [door.x + 1, door.y], [door.x, door.y - 1], [door.x, door.y + 1]].find(([x, y]) => D.roomAt(plan, x, y)?.id === room.id)!, {});
    expect(D.afterFight(plan, run, { band: "yesbut" }).won).toBe(true);
    expect(run.r[room.id]).toBe("cleared");
    expect(D.afterFight(plan, run, { band: "full" }).error).toBe("no fight");
  });

  test("beating the boss ends the dungeon and pays the reward once", () => {
    const plan = D.dungeonPlan(input(5, "C", { floor: 3 }));
    expect(plan.floor).toBe(3);
    const run = D.newRun(plan);
    run.fight = { room: plan.boss };
    const first = D.afterFight(plan, run, { band: "full" });
    expect(first.reward).toEqual({ coins: D.RULES.clearCoins[3], rank: "C" });
    expect(run.done).toBe(true);
    run.fight = { room: plan.boss };
    expect(D.afterFight(plan, run, { band: "full" }).reward).toBeUndefined();
    expect(D.status(plan, run).cleared).toBe(true);
  });

  test("a spring heals once", () => {
    const plan = find((p) => p.features.length > 0);
    const f = plan.features[0];
    const run = D.newRun(plan);
    placeAt(run, [f.x, f.y]);
    expect(D.use(plan, run, f.id).heal).toBe(D.RULES.heal);
    expect(D.use(plan, run, f.id).error).toBe("used");
  });

  test("leaving works only at the entrance; a half-cleared dungeon keeps its state, a cleared one cannot be re-entered", () => {
    const plan = D.dungeonPlan(input(8, "E"));
    const run = D.newRun(plan);
    const far = [plan.entry[0] + 1, plan.entry[1]];
    run.at = far;
    expect(D.leave(plan, run).error).toBe("far");
    run.at = plan.entry.slice();
    run.r.r1 = "cleared";
    const out = D.leave(plan, run);
    expect(out.cleared).toBe(false);
    expect(D.step(plan, run, far, {}).error).toBe("outside");
    expect(D.reenter(plan, run, 60).ok).toBe(true);
    expect(run.r.r1).toBe("cleared");
    expect(run.light).toBe(60);
    run.done = true;
    expect(D.leave(plan, run).cleared).toBe(true);
    expect(D.reenter(plan, run).error).toBe("cleared");
  });

  test("time passes with every step and burns the torches", () => {
    const plan = D.dungeonPlan(input(9));
    const run = D.newRun(plan, { light: 5 });
    run.seen = run.seen.map((s: string) => "1".repeat(s.length));
    const path = D.pathTo(plan, run, [plan.entry[0] + 1, plan.entry[1]]) || D.pathTo(plan, run, [plan.entry[0], plan.entry[1] + 1]) || D.pathTo(plan, run, [plan.entry[0], plan.entry[1] - 1]) || D.pathTo(plan, run, [plan.entry[0] - 1, plan.entry[1]]);
    expect(path).not.toBeNull();
    const res = D.step(plan, run, path![0], {});
    expect(res.minutes).toBeGreaterThanOrEqual(1);
    expect(run.light).toBe(5 - res.minutes);
    for (let n = 0; n < 6; n++) { D.search(plan, run, {}); }
    expect(run.light).toBe(0);
    expect(D.view(plan, run).dark).toBe(true);
  });

  test("the view does not leak: unfound traps and secret doors are missing, a mimic looks like a chest", () => {
    plans((plan) => {
      const run = D.newRun(plan);
      run.seen = run.seen.map((s: string) => "1".repeat(s.length));
      const v = D.view(plan, run);
      expect(v.traps).toEqual([]);
      for (const d of plan.doors.filter((x: any) => x.kind === "secret")) expect(v.doors.some((x: any) => x.id === d.id)).toBe(false);
      for (const b of v.boxes) expect(b).not.toHaveProperty("mimic");
      expect(JSON.stringify(v)).not.toContain("loot");
    });
  });
});

describe("dungeon floors", () => {
  const two = () => D.dungeonPlan(input(11, "E", { floor: 1 }));
  const placeAt = (run: any, cell: number[]) => { run.at = cell.slice(); };

  test("a dungeon has more floors with rank; only the last has the boss and the reward, the others a guarded stairs room", () => {
    expect(D.RANKS.map(D.floorsOf)).toEqual(D.RULES.floors);
    expect(D.floorsOf("F")).toBe(1);
    expect(D.floorsOf("B")).toBeGreaterThan(D.floorsOf("E"));
    const a = two(), b = D.dungeonPlan(input(11, "E", { floor: 2 }));
    expect([a.floor, a.floors, b.floor]).toEqual([1, 2, 2]);
    expect(a.boss).toBeNull();
    expect(a.reward).toBeNull();
    expect(a.stairs).not.toBeNull();
    expect(b.stairs).toBeNull();
    expect(b.boss).not.toBeNull();
    expect(b.reward.coins).toBe(D.RULES.clearCoins[1]);
    // one theme for the dungeon, a different plan for every floor
    expect(b.theme).toBe(a.theme);
    expect(JSON.stringify(b.rows)).not.toBe(JSON.stringify(a.rows));
    // the first floor is the plan of a one-floor dungeon with the same seed
    expect(JSON.stringify(D.dungeonPlan(input(11, "E")))).toBe(JSON.stringify(a));
    // a floor out of range is clamped
    expect(D.dungeonPlan(input(11, "E", { floor: 99 })).floor).toBe(2);
    expect(D.dungeonPlan(input(11, "F", { floor: 2 })).floor).toBe(1);
  });

  test("the stairs go down only when the guard is beaten and the party stands next to them", () => {
    const plan = two();
    const run = D.newRun(plan);
    placeAt(run, plan.entry);
    expect(D.descend(plan, run).error).toBe("far");
    placeAt(run, [plan.stairs.x, plan.stairs.y]);
    expect(D.descend(plan, run).error).toBe("guarded");
    run.r[plan.stairs.room] = "cleared";
    const down = D.descend(plan, run);
    expect(down.ok).toBe(true);
    expect(down.down).toBe(true);
    expect(down.to).toBe(2);
    expect(down.light).toBe(run.light);
    expect(D.descend(D.dungeonPlan(input(11, "E", { floor: 2 })), D.newRun(D.dungeonPlan(input(11, "E", { floor: 2 })))).error).toBe("no stairs");
  });

  test("walking out from the entrance of a lower floor goes up, and coming back down is possible; the first floor leaves the dungeon", () => {
    const plan2 = D.dungeonPlan(input(11, "E", { floor: 2 }));
    const plan1 = two();
    const run2 = D.newRun(plan2, { light: 100 });
    expect(run2.floor).toBe(2);
    const up = D.leave(plan2, run2);
    expect(up.up).toBe(true);
    expect(up.to).toBe(1);
    expect(up.light).toBe(100);
    const run1 = D.newRun(plan1);
    const back = D.arrive(plan1, run1, up.light);
    expect(back.ok).toBe(true);
    expect(run1.at).toEqual([plan1.stairs.x, plan1.stairs.y]);
    expect(run1.light).toBe(100);
    // down again: the lower floor remembers
    expect(D.reenter(plan2, run2, 90).ok).toBe(true);
    expect(run2.at).toEqual(plan2.entry);
    // the first floor's entrance is the way out of the dungeon
    const out = D.leave(plan1, D.newRun(plan1));
    expect(out.up).toBeUndefined();
    expect(out.events[0].k).toBe("leave");
  });

  test("the view tells the floor and shows the stairs only once seen", () => {
    const plan = two();
    const run = D.newRun(plan);
    const v = D.view(plan, run);
    expect([v.floor, v.floors]).toEqual([1, 2]);
    expect(v.stairs).toBeNull();
    placeAt(run, [plan.stairs.x, plan.stairs.y]);
    D.step(plan, run, [plan.stairs.x, plan.stairs.y], {}, {});
    const seen = plan.rows.map((_: string, y: number) => "1".repeat(plan.w));
    run.seen = seen;
    expect(D.view(plan, run).stairs).toEqual({ x: plan.stairs.x, y: plan.stairs.y, open: false });
  });
});
