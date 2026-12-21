// What a person's card shows besides the name: their face as a small avatar, and the facts as coloured chips with a
// picture where one exists (a weapon's emblem, a rank's wax seal), not as one small grey line.
import type { ReactNode } from "react";
import * as L from "@/shared/land.js";
import { useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";
import { sexOf } from "@/lib/portrait";
import { ICON_ATLAS, WEAPON_ICON, iconAt } from "@/ui/battle/icons";
import { Figurine } from "@/ui/Figurine";
import { SEALS } from "@/ui/guild/art";
import { Icon, type IconName } from "@/ui/icons";
import { portraitArt, setFor, useBoundFace } from "@/ui/talk/art";

export type Tone = "role" | "place" | "good" | "bad" | "mid" | "gold";

export function Chip({ tone, icon, children }: { tone: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`km-chip ${tone}`}>
      {icon && <Icon name={icon} size={14} line />}
      {children}
    </span>
  );
}

const TONES: Record<string, Tone> = { honest: "good", kind: "good", jovial: "good", curious: "good", devout: "good", greedy: "bad", bitter: "bad", cold: "bad", cunning: "bad", fearful: "bad", proud: "mid", stubborn: "mid" };
export const TraitChips = ({ traits }: { traits: string[] }) => <>{traits.map((x) => <Chip key={x} tone={TONES[x] || "mid"}>{L.traitName(x, currentLang())}</Chip>)}</>;

const ROLE_ICON: Record<string, IconName> = { guildmaster: "guild", lord: "hero", head: "people", bandit: "fight", traveller: "run", townsfolk: "people", fighter: "fight" };
export const roleIcon = (role: string): IconName => ROLE_ICON[role] || "people";

/** A fighter's way of fighting: the battle screen's painted emblem and its name. */
export function WeaponChip({ type }: { type: string }) {
  const [col, row] = iconAt(WEAPON_ICON[type]);
  const size = 18;
  const style = { width: size, height: size, backgroundImage: `url(${ICON_ATLAS.url})`, backgroundSize: `${ICON_ATLAS.cols * size}px ${ICON_ATLAS.rows * size}px`, backgroundPosition: `${-col * size}px ${-row * size}px` };
  return (
    <span className="km-chip role">
      <span className="km-weapon" style={style} aria-hidden="true" />
      {t(`battle.type.${type}` as "battle.type.line")}
    </span>
  );
}

/** A rank as the guild's wax seal; a rank without one is written out. */
export function RankSeal({ rank }: { rank: string }) {
  const label = t("guild.cRank", { rank });
  return SEALS[rank] ? <span className="km-seal" role="img" aria-label={label} title={label} style={{ backgroundImage: `url(${SEALS[rank]})` }} /> : <Chip tone="gold">{label}</Chip>;
}

/** The person's painted face, bound the first time it is seen, so the talk window shows the same one. Where the pool has
 *  none of their sex and people (it never shows somebody else's), their townsfolk figure stands in. */
export function Avatar({ person, name, people }: { person: any; name: string; people: string }) {
  const g = useGame();
  useBoundFace(g.st, person.id, () => people, () => name);
  const set = setFor({ ...person, name }, people);
  const fits = set && set.sex === sexOf({ ...person, name }) && set.people === people;
  const face = fits ? portraitArt(set, "warm") : null;
  return (
    <span className="km-ava">
      {face ? <img src={face} alt="" loading="lazy" draggable={false} /> : <Figurine person={person} name={name} people={people} height={50} bust />}
    </span>
  );
}
