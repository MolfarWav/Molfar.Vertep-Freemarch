// The spell book of the figure whose turn it is: it lies over the battle, a bookmark per school, and
// a spell picked from it is aimed on the board (or cast at once, when it needs no target).
import { useState } from "react";
import { active, closeBook, myTurn, nameOf, orderSkill, perkName, spellDamage, spellLine, spellTargets, type BattleUi } from "@/game/battle";
import { spellPages } from "@/game/spellbook";
import { currentLang, translate as t } from "@/lib/i18n";
import * as L from "@/shared/land.js";
import { SheetIcon } from "@/ui/hero/art";

const schoolName = (id: string): string => (L.SKILL_NAMES as any)[id][currentLang()];

export function SpellBook({ ui }: { ui: BattleUi }) {
  const [school, setSchool] = useState<string | null>(null);
  const a = active();
  if (!ui.book || !myTurn() || !a?.skills) return null;
  const pages = spellPages(Object.keys(a.skills));
  if (!pages.length) return null;
  const page = pages.find((p) => p.school === school) || pages[0];
  return (
    <div className="bookveil" onClick={closeBook}>
      <section className="sbook" role="dialog" aria-label={t("battle.book")} onClick={(e) => e.stopPropagation()}>
        <header>
          <SheetIcon id="lore" size={34} />
          <h2>{t("battle.book")}<small>{nameOf(a)}</small></h2>
          <button className="hbtn" onClick={closeBook} aria-label={t("plate.close")}>✕</button>
        </header>
        <nav aria-label={t("battle.book.schools")}>
          {pages.map((p) => (
            <button key={p.school} className={`mark ${p.school}${p === page ? " on" : ""}`} onClick={() => setSchool(p.school)} aria-pressed={p === page}>
              <SheetIcon id={p.school} size={30} /><span>{schoolName(p.school)}</span>
            </button>
          ))}
        </nav>
        <ul>
          {page.spells.map((s) => {
            const left: number = a.skills[s.id];
            const targets = spellTargets(s.id);
            const dmg = spellDamage(s.id);
            const off = left <= 0 || targets === 0;
            return (
              <li key={s.id}>
                <button className="spell" onClick={() => orderSkill(s.id)} disabled={off}>
                  <SheetIcon id={s.id} size={48} />
                  <span className="txt">
                    <b>{perkName(s.id)}</b>
                    <span>{spellLine(s.id)}</span>
                    {dmg && <span className="dmg">{t("battle.book.damage", { lo: dmg.lo, hi: dmg.hi })}</span>}
                    {off && <em>{t(left <= 0 ? "battle.book.spent" : "battle.book.noTarget")}</em>}
                  </span>
                  <span className="uses" title={t("battle.book.uses", { n: left })} aria-label={t("battle.book.uses", { n: left })}>×{left}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
