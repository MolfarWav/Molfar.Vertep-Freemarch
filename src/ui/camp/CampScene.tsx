// The camp scene (reworked): a large picture of the campsite, and a tap on a place opens
// a small menu of what to do there. Every person of the party (the hero and the companions) does at most one job, and a
// hero alone picks one of four: keep the watch, pitch the tent, cook at the pot, or go hunting. The fire is where the
// party sits and talks. The night is chosen right under the picture, with its cost in view. The clock stands still while the
// scene is open (store.ts `campOpen`). The picture is a 2:1 isometric diorama in the town's look (CampBoard.tsx); the places
// are buttons laid over it. The whetstone is a fifth job once the party has bought one from a smith;
// before that it stands as a faint place that says where to buy it. Two more are kept free for later (a field alchemy kit,
// a repair bench).
import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { assignJob, campPreview, closeCamp, isNight, openParty, startCamp, useGame, type CampPlan } from "@/game/store";
import { usePictures } from "@/game/pictures";
import { translate as t, refusal } from "@/lib/i18n";
import { GameWindow } from "@/ui/GameWindow";
import { Face } from "@/ui/Hud";
import { CELLS, CampBoard, LIFT, VIEW, crewAt, pct } from "@/ui/camp/CampBoard";
import { partyLooks } from "@/ui/town/party";
import { CampIcon } from "@/ui/camp/CampIcon";
import backdrop from "@/ui/art/camp/backdrop-night.webp";

const two = (n: number) => String(n).padStart(2, "0");
const clock = (m: number) => {
  const c = L.clockOf(m);
  return `${two(c.hour)}:${two(c.minute)}`;
};
/** The places a person can be sent to (a job each), the fire (where the party talks) and the ones kept free for later. */
const JOBS: string[] = L.CAMP_JOBS;
const ICON: Record<string, string> = { watch: "watch", tent: "tent", pot: "pot", hunt: "hunt", fire: "fire", whetstone: "whetstone" };
interface Person { who: string; name: string }

export function CampScene() {
  const g = useGame();
  const st = g.st;
  const pictures = usePictures();
  const R = L.RULES;
  const jobs = L.campJobs(st.party) as Record<string, string>;
  // the whetstone is a place to send someone only once the party owns one
  const whet = !!st.party.whetstone;
  const SPOTS = [...JOBS.filter((j) => j !== "whetstone" || whet), "fire"];
  const RESERVED = ["alchemy", "bench", ...(whet ? [] : ["whetstone"])];
  const people: Person[] = useMemo(
    () => [{ who: "hero", name: st.party.name || t("camp.you") }, ...(L.companionsOf(st) as Person[]).slice(0, 3).map((m) => ({ who: m.who, name: m.name }))],
    [st],
  );
  const person = (who: string | undefined) => people.find((p) => p.who === who);
  const jobOf = (who: string) => JOBS.find((j) => jobs[j] === who);
  // the party's rations and the Provisions items of the bag (one each); a supper eats one a person
  const rations = L.rationsOf(st) + L.carried(st.party.kit).filter((i: { base: string }) => i.base === "provisions").length;
  const heads = L.partyHeads(st);
  const danger = L.dangerAt(st, g.grid, st.party.at[0], st.party.at[1]);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [, bump] = useState(0);
  // the painted picture of the camp opens the scene and dissolves into the live one (not for those who ask for less motion)
  const [splash, setSplash] = useState(() => !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches));
  useEffect(() => {
    if (!splash) return;
    const id = setTimeout(() => setSplash(false), 2200);
    return () => clearTimeout(id);
  }, [splash]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(null); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);
  const crew = partyLooks(st, pictures, () => bump((n) => n + 1), 3);
  const S = R.camp.jobs;
  const hint: Record<string, string> = {
    fire: t("camp.fireHint"),
    tent: t("camp.tentHint", { n: Math.round((S.tent.hp - 1) * 100) }),
    pot: t("camp.potHint", { n: S.pot.stew }),
    watch: t("camp.watchHint", { n: Math.round((1 - S.watch.danger) * 100), m: Math.round((1 - S.watch.sta) * 100) }),
    hunt: t("camp.huntHint"),
    whetstone: t("camp.whetstoneHint", { n: S.whetstone.perHour, cap: S.whetstone.cap }),
  };
  const choose = (job: string, who: string | null) => {
    const err = assignJob(job, who);
    const p = person(who ?? jobs[job]);
    setNote(err ? refusal("camp.err", err) : who ? t("camp.assigned", { name: p?.name || "", job: t(`camp.job.${job}`) }) : t("camp.freed", { where: t(`camp.${job}`) }));
    setOpen(null);
  };
  // what tonight's supper will be, in the order the rules take it (`supper` in plugins/land: a hunter, else a ration, else none)
  const hunter = jobs.hunt;
  const meal: "hunt" | "provisions" | "skip" = hunter ? "hunt" : rations > 0 ? "provisions" : "skip";
  const supperLine = hunter
    ? t(rations > 0 ? "camp.meal.huntRation" : "camp.meal.hunt", { name: person(hunter)?.name || "", n: Math.round(L.huntChance(st, g.grid, hunter) * 100), r: rations })
    : rations >= heads ? t("camp.meal.ration", { r: rations, h: heads }) : rations > 0 ? t("camp.meal.short", { r: rations, h: heads }) : t("camp.meal.none");
  const plan = (hours: number | null, fast: boolean): CampPlan => ({ hours, meal: "auto", fast });
  const options: { key: string; label: string; plan: CampPlan; hint?: string; icon: string }[] = [
    { key: "dawn", label: t("camp.sleepDawn"), plan: plan(null, true), hint: t("camp.dawnHint"), icon: "sleep" },
    { key: "4", label: t("camp.rest4"), plan: plan(4, false), icon: "tent" },
    { key: "8", label: t("camp.rest8"), plan: plan(8, false), icon: "bedroll" },
  ];
  const jobsKey = JSON.stringify(jobs);
  const previews = useMemo(() => options.map((o) => campPreview(o.plan)), [jobsKey, rations, st.clock.t]); // eslint-disable-line react-hooks/exhaustive-deps
  const cue = (slot: string): string => (slot === "watch" && !jobs.watch && danger >= 2 ? t("camp.cue.watch", { n: t(`camp.danger.${danger}`) }) : "");
  const sta = st.party.stamina ?? R.stamina.max;
  const hungryMate = st.party.hungry ? people[1] : null;
  const tiredMate = sta <= R.stamina.warn ? people[hungryMate && people.length > 2 ? 2 : 1] : null;
  const menu = open && SPOTS.includes(open) ? open : null;
  const at = menu ? pct(CELLS[menu], LIFT[menu]) : null;
  const upper = at ? parseFloat(at.top) > 52 : false;
  const shift = at ? (parseFloat(at.left) < 28 ? "-8%" : parseFloat(at.left) > 72 ? "-92%" : "-50%") : "-50%";
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (menu) first.current?.focus(); }, [menu]);
  return (
    <GameWindow label={t("camp.title")} className="camp-win wood" onClose={closeCamp}>
      <div className="camp-head">
        <h2>{t("camp.title")}</h2>
        <span className="camp-sub">{t("camp.where", { n: t(`camp.danger.${danger}`) })}</span>
        <button className="btn" onClick={closeCamp}>{t("camp.close")}</button>
      </div>
      <div className="camp-scene" role="group" aria-label={t("camp.title")} style={{ aspectRatio: `${VIEW.w} / ${VIEW.h}`, "--r": VIEW.w / VIEW.h } as React.CSSProperties}>
        {splash && <img className="camp-splash" src={backdrop} alt="" aria-hidden="true" />}
        <CampBoard state={{ filled: Object.fromEntries(JOBS.map((j) => [j, !!jobs[j]])), night: isNight(st.clock.t), terrain: L.terrainAt(g.grid, st.party.at[0], st.party.at[1]), crew, meal, whet }} />
        {SPOTS.map((slot) => {
          const p = person(jobs[slot]);
          const words = cue(slot);
          return (
            <div key={slot} data-slot={slot} className="camp-spotbox" style={pct(CELLS[slot], LIFT[slot])}>
              {words && <span className="camp-cue" role="status">{words}</span>}
              <button
                type="button"
                className={`camp-spot${p ? " filled" : ""}${menu === slot ? " on" : ""}${slot === "hunt" ? " token" : ""}`}
                aria-label={`${t(`camp.${slot}`)}${slot === "fire" ? "" : p ? `: ${p.name}` : `: ${t("camp.empty")}`}`}
                aria-haspopup="dialog"
                aria-expanded={menu === slot}
                title={hint[slot]}
                onClick={() => setOpen(menu === slot ? null : slot)}
              >
                {slot === "hunt" && <CampIcon id="hunt" size={30} />}
                <span className="camp-label">{t(`camp.${slot}`)}{p ? ` · ${p.name.split(" ")[0]}` : ""}</span>
                {p && <span className="camp-badge"><Face who={p.who} name={p.name} pictures={pictures} /></span>}
              </button>
            </div>
          );
        })}
        {RESERVED.map((slot) => {
          const words = slot === "whetstone" ? t("camp.whetBuy", { n: S.whetstone.price }) : t("camp.soon", { name: t(`camp.${slot}`) });
          return (
          <div key={slot} className="camp-reserved" style={pct(CELLS[slot], LIFT[slot])} title={words} role="img" aria-label={words}>
            <span>{t(`camp.${slot}`)}</span>
          </div>
          );
        })}
        {people.map((m, k) => {
          const words = m === hungryMate ? t("camp.cue.hungry", { name: m.name }) : m === tiredMate ? t("camp.cue.tired", { name: m.name }) : "";
          return (
            <span key={m.who} className="camp-mate" style={pct(crewAt(k), 0)}>
              {words && <span className="camp-cue" role="status">{words}</span>}
              {m.name && <span className="camp-name">{m.name}</span>}
            </span>
          );
        })}
        {menu && at && (
          <>
            <div className="camp-veil" onClick={() => setOpen(null)} />
            <div className="camp-menu" role="dialog" aria-label={t(`camp.${menu}`)} style={{ left: at.left, top: at.top, transform: `translate(${shift}, ${upper ? "calc(-100% - 26px)" : "26px"})` }}>
              <h3><CampIcon id={ICON[menu]} size={22} />{t(`camp.${menu}`)}</h3>
              <p className="camp-sub">{hint[menu]}</p>
              {menu === "fire" ? (
                <button ref={first} type="button" className="btn" disabled={people.length < 2} onClick={() => { closeCamp(); openParty(); }}><CampIcon id="talk" size={22} />{t("camp.talk")}</button>
              ) : (
                <ul className="camp-people">
                  {people.map((p, i) => {
                    const on = jobs[menu] === p.who, elsewhere = jobOf(p.who);
                    return (
                      <li key={p.who}>
                        <button ref={i === 0 ? first : undefined} type="button" className={`camp-person${on ? " on" : ""}`} aria-pressed={on} onClick={() => choose(menu, on ? null : p.who)}>
                          <Face who={p.who} name={p.name} pictures={pictures} />
                          <span className="camp-pname">{p.name}</span>
                          <span className="camp-pjob">
                            {menu === "hunt" ? `${Math.round(L.huntChance(st, g.grid, p.who) * 100)}%` : ""}
                            {elsewhere && elsewhere !== menu ? ` ${t("camp.busy", { job: t(`camp.job.${elsewhere}`) })}` : ""}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {jobs[menu] && <li><button type="button" className="camp-person" onClick={() => choose(menu, null)}>{t("camp.nobody")}</button></li>}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
      <div className="camp-status">
        <CampIcon id="stamina" size={22} />
        <span className={`camp-barframe${sta < 0 ? " over" : sta <= R.stamina.warn ? " warn" : ""}`} role="img" aria-label={t("top.sta", { a: Math.round(sta), b: R.stamina.max })}>
          <i style={{ "--p": Math.min(1, Math.abs(sta) / R.stamina.max) } as React.CSSProperties} />
        </span>
        <span className="camp-sub">{t("camp.state", { a: Math.round(sta), b: R.stamina.max, c: st.party.hp, d: st.party.hpMax, fed: st.party.hungry ? t("camp.hungry") : t("camp.fed") })}</span>
      </div>
      <p className={`camp-note${meal === "skip" ? " warn" : ""}`} role="status" aria-live="polite">
        <CampIcon id={meal === "hunt" ? "hunt" : meal === "provisions" ? "provisions" : "hunger"} size={22} />
        {note ? `${note} ` : ""}{supperLine}
      </p>
      <div className="camp-sleep">
        {options.map((o, k) => {
          const p = previews[k];
          return (
            <button key={o.key} type="button" className={`btn${o.key === "dawn" ? " cta" : ""}`} title={o.hint} onClick={() => startCamp(o.plan)}>
              <strong><CampIcon id={o.icon} size={24} />{o.label}</strong>
              {p && <span className="camp-cost">{t("camp.cost", { h: clock(p.until), a: Math.round(sta), b: p.stamina, c: st.party.hp, d: p.hp })}</span>}
            </button>
          );
        })}
      </div>
    </GameWindow>
  );
}
