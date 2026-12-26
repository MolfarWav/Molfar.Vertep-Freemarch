// An item against what is worn in its place now (src/game/compare.ts): one line in a trader's list, a
// table on the Hero screen's card. An arrow says up or down, its colour whether that is good: a heavier piece is worse.
import * as L from "@/shared/land.js";
import type { Compared, Diff } from "@/game/compare";
import type { Item } from "@/game/hero";
import { currentLang, translate as t } from "@/lib/i18n";
import { ItemArt } from "@/ui/hero/art";
import { itemTitle } from "@/ui/hero/Doll";

const num = (d: Diff, n: number): string => (d.k === "atk" ? n.toFixed(2) : String(Math.round(n * 100) / 100));
const skill = (id: string): string => (L.SKILL_NAMES as any)[id]?.[currentLang()] || id;
const label = (d: Diff): string => (d.k === "attr" ? t(`hero.attr.${d.id}`) : t(`cmp.${d.k}`));
const arrow = (d: Diff): string => (d.next > d.now ? "▲" : "▼");
const tone = (d: Diff): string | undefined => (d.good === null ? undefined : d.good ? "cmp-up" : "cmp-down");

const ranked = (id: string, n: number): string => (n ? `${skill(id)} ${n}` : t("cmp.noRank", { skill: skill(id) }));
const text = (d: Diff): string =>
  d.k === "atk" ? t("hero.fx.atk", { n: num(d, d.next) })
    : d.k === "armour" ? t("hero.fx.armour", { n: num(d, d.next) })
    : d.k === "weight" ? t("hero.fx.weight", { w: num(d, d.next) })
    : d.k === "skill" ? ranked(d.id, d.next)
    : t("hero.fx.attr", { attr: label(d), n: num(d, d.next) });

/** The numbers with what they gain or lose, and under them what comes off. */
export function DiffLine({ c }: { c: Compared }) {
  const bare = !c.worn.length;
  return (
    <>
      {c.diffs.map((d, i) => (
        <span key={`${d.k}${d.id}`}>
          {i > 0 && " · "}
          {/* into an empty place everything is a gain, so the number itself says it; its weight is no loss of anything */}
          {bare ? <span className={d.k === "weight" ? undefined : tone(d)}>{d.k === "weight" ? "" : `${arrow(d)} `}{text(d)}</span>
            : <>{d.next || d.k === "skill" ? text(d) : label(d)}{d.good !== null && <> <span className={tone(d)}>{arrow(d)}{d.k === "skill" ? "" : ` ${num(d, Math.abs(d.next - d.now))}`}</span></>}</>}
        </span>
      ))}
      <span className="cmp-was">
        {c.blocked ? t("hero.offhandBlocked") : bare ? t("cmp.empty", { slot: t(`hero.slot.${c.slot}`) }) : t("cmp.nowWorn", { what: c.worn.map(itemTitle).join(", ") })}
      </span>
    </>
  );
}

export function VsTable({ item, c }: { item: Item; c: Compared }) {
  const cell = (d: Diff, n: number, name?: string): string => (d.k === "skill" ? ranked(name!, n) : n ? (d.k === "atk" ? `×${num(d, n)}` : num(d, n)) : "–");
  return (
    <table className="cmp" aria-label={t("cmp.label")}>
      <thead>
        <tr>
          <td />
          <th scope="col"><span className="cmp-pics">{c.worn.map((x) => <ItemArt key={x.id} item={x} />)}</span><small>{t("cmp.now")}</small>{c.worn.map(itemTitle).join(", ")}</th>
          <th scope="col"><span className="cmp-pics"><ItemArt item={item} /></span><small>{t("cmp.next")}</small>{itemTitle(item)}</th>
        </tr>
      </thead>
      <tbody>
        {c.diffs.map((d) => (
          <tr key={`${d.k}${d.id}`}>
            <th scope="row">{label(d)}</th>
            <td>{cell(d, d.now, d.was)}</td>
            <td className={tone(d)}>{cell(d, d.next, d.id)}{d.good !== null && ` ${arrow(d)}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
