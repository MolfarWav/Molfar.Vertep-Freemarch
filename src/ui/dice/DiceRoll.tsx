// Two dice on a tray, over whatever is on screen. The numbers are the rules' own and already settled: this only shows
// them. A tap or Escape ends the tumble, a second one closes it; left alone it closes by itself.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { doneDice, useRoll, type Roll } from "@/game/dice";
import { useT } from "@/lib/i18n";
import { FACES, PIP, PIP_RED, TRAY } from "./art";
import { pickThrow } from "./throws";
import "./dice.css";

// the cells of a 3 by 3 grid that carry a pip, by the number
const SPOTS = [[5], [3, 7], [3, 5, 7], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
// where the faces 1 to 6 sit on a cube, and the turn of the cube that brings each to the front
const PLACES = ["rotateY(0deg)", "rotateX(-90deg)", "rotateY(90deg)", "rotateY(-90deg)", "rotateX(90deg)", "rotateY(180deg)"];
const FRONT: [number, number][] = [[0, 0], [90, 0], [0, -90], [0, 90], [-90, 0], [0, 180]];
/** How long the sum stays before the tray goes. */
const HOLD_MS = 1600;

export function DiceRoll() {
  const roll = useRoll();
  return roll ? <Tray key={roll.id} roll={roll} /> : null;
}

function Tray({ roll }: { roll: Roll }) {
  const t = useT();
  const [landed, setLanded] = useState(false);
  const veil = useRef<HTMLButtonElement>(null);
  const running = useRef<Animation[]>([]);
  // where each die comes to rest: a little off its place and a little askew, anew each time
  const [rest] = useState(() => roll.dice.map(() => ({ y: Math.random() * 0.5 - 0.25, turn: Math.random() * 50 - 25 })));
  const resting = (i: number) => `rotateX(${FRONT[roll.dice[i] - 1][0]}deg) rotateY(${FRONT[roll.dice[i] - 1][1]}deg)`;

  useLayoutEffect(() => {
    const el = veil.current!;
    // after the screen under the tray has taken its own focus, which the same step may do
    let before: HTMLElement | null = null;
    const focusing = setTimeout(() => {
      before = document.activeElement as HTMLElement | null;
      el.focus({ preventScroll: true });
    });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLanded(true);
    } else {
      const way = pickThrow();
      el.querySelectorAll<HTMLElement>(".die-slot").forEach((slot, i) => {
        const size = slot.offsetWidth;
        const side = i ? 1 : -1;
        const [x, y] = FRONT[roll.dice[i] - 1];
        const [turnsX, turnsY] = way.turns;
        const timing = { duration: way.ms, fill: "backwards" as const, delay: i * 60 };
        running.current.push(
          slot.querySelector(".die-hop")!.animate(way.path(size, side), timing),
          slot.querySelector(".die-turn")!.animate(
            [{ transform: `rotateZ(${rest[i].turn + side * 200}deg)` }, { transform: `rotateZ(${rest[i].turn}deg)` }],
            { ...timing, easing: "cubic-bezier(.2,.7,.3,1)" },
          ),
          slot.querySelector(".die-cube")!.animate(
            [{ transform: `rotateX(${x - 360 * turnsX - (turnsX ? 0 : 25)}deg) rotateY(${y - side * 360 * turnsY}deg)` }, { transform: resting(i) }],
            { ...timing, easing: "cubic-bezier(.25,.65,.3,1)" },
          ),
        );
      });
      Promise.all(running.current.map((a) => a.finished)).then(() => setLanded(true), () => {});
    }
    return () => {
      clearTimeout(focusing);
      running.current.forEach((a) => a.cancel());
      running.current = [];
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (!landed) return;
    const timer = setTimeout(doneDice, HOLD_MS);
    return () => clearTimeout(timer);
  }, [landed]);

  const skip = () => {
    if (landed) return doneDice();
    running.current.forEach((a) => a.finish());
    setLanded(true);
  };

  // Escape is the tray's while it is up: the windows under it must not close with it
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      skip();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  const [a, b] = roll.dice;
  const mod = roll.mod ? (roll.mod > 0 ? ` + ${roll.mod}` : ` − ${-roll.mod}`) : "";
  const verdict = roll.need
    ? `${t(roll.total >= roll.need ? "dice.ok" : "dice.no")} (${t("dice.need", { n: roll.need })})`
    : roll.band ? t(`quest.band.${roll.band}`) : "";
  const good = roll.need ? roll.total >= roll.need : roll.band === "full" || roll.band === "yesbut";

  return (
    <button type="button" className="dice-veil" ref={veil} onClick={skip}>
      <span className="dice-label">{t(`dice.${roll.what}`)}</span>
      <span className={`dice-tray${landed ? " landed" : ""}`} style={{ backgroundImage: `url(${TRAY})` }} aria-hidden="true">
        {roll.dice.map((n, i) => (
          <span key={i} className="die-slot" style={{ ["--side" as string]: i ? 1 : -1, ["--off" as string]: rest[i].y }}>
            <span className="die-hop">
              <span className="die-turn" style={{ transform: `rotateZ(${rest[i].turn}deg)` }}>
                <span className="die-view">
                  <span className="die-cube" style={{ transform: resting(i) }}>
                    {PLACES.map((place) => <span key={`core ${place}`} className="die-core" style={{ transform: `${place} translateZ(calc(var(--die) / 2 - 2px))` }} />)}
                    {PLACES.map((place, f) => (
                      <span key={place} className={`die-face${f + 1 === n ? " up" : ""}`} style={{ transform: `${place} translateZ(calc(var(--die) / 2))`, backgroundImage: `url(${FACES[f]})` }}>
                        {SPOTS[f].map((spot) => <img key={spot} alt="" src={f ? PIP : PIP_RED} className={f ? "pip" : "pip one"} style={{ gridArea: `${Math.ceil(spot / 3)} / ${((spot - 1) % 3) + 1}` }} />)}
                      </span>
                    ))}
                  </span>
                </span>
              </span>
            </span>
          </span>
        ))}
      </span>
      <span className="dice-result" aria-live="polite">
        {landed && (
          <>
            <strong>{`${a} + ${b}${mod} = ${roll.total}`}</strong>
            {verdict && <span className={good ? "good" : "bad"}>{verdict}</span>}
          </>
        )}
      </span>
      <span className="dice-hint">{t("dice.skip")}</span>
    </button>
  );
}
