// The card of one thing on the Hero screen: an item, a slot, an attribute, a derived number, a skill, a perk, the
// avatar or the miniature. On a phone it comes up from the bottom, on a wide screen it stands in a corner. Actions
// that cannot be undone (throwing away, spending a point, picking a perk) ask for a second tap.
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as B from "@/shared/battle.js";
import * as L from "@/shared/land.js";
import { attrRows, companionOf, derivedOf, findItem, itemFacts, kitOf, perkById, perkTiles, rankOf, sheetOf, skillRows, woundsOf, type Item, type Kind, type Kit } from "@/game/hero";
import { hasOwnPicture, pickAvatarFile, pickMiniFile, putPicture, usePictures } from "@/game/pictures";
import { SAVE_ID, addPoint, applyWorldActive, chooseFace, kitMove, learnSkill, personName, pickPerk, placeName, toast, useGame } from "@/game/store";
import { faceChoices } from "@/ui/faces";
import { BACKDROP, usePortraitStyle } from "@/ui/talk/art";
import { currentLang, useT } from "@/lib/i18n";
import { miniChoices } from "@/ui/battle/art";
import { Icon } from "@/ui/icons";
import { ItemArt, SheetIcon, Glyph, SLOT_GLYPH } from "@/ui/hero/art";
import { itemTitle, type Sel } from "@/ui/hero/Doll";
import { compareItem } from "@/game/compare";
import { VsTable } from "@/ui/hero/Compare";

interface Action { label: string; run: () => void; tone?: "cta" | "danger"; sure?: string; stay?: boolean }
interface Content { pic: ReactNode; title: string; sub?: string; lines: { text: string; tone?: "good" | "warn" | "faint" }[]; actions: Action[]; body?: ReactNode; table?: ReactNode }

function useContent(sel: Sel, who: string, kind: Kind, close: () => void): Content | null {
  const t = useT();
  const g = useGame();
  const pictures = usePictures();
  const style = usePortraitStyle();
  const st = g.st;
  const lang = currentLang();
  const kit: Kit | null = kind === "person" ? null : kitOf(st, who);
  const mate = kind === "companion";
  const failed = () => toast(t("battle.picture.failed"));
  const save = (change: { data?: string | null; mini?: string | null }) => void putPicture(SAVE_ID, who, change).catch(failed);

  // `beside`: the numbers stand in the table with the worn piece, so the lines keep only the rest
  const itemRow = (item: Item, beside = false): Content["lines"] => {
    const f = itemFacts(item);
    // the condition shows even before the piece is known: a notch on a blade is plain to see
    const cond: Content["lines"] = !L.wears(item.base) ? []
      : f.broken ? [{ text: t("hero.fx.broken"), tone: "warn" }]
      : f.cond < 100 ? [{ text: t("hero.fx.cond", { n: f.cond }), tone: f.cond <= L.RULES.items.wear.warn ? "warn" : undefined }]
      : [{ text: t("hero.fx.whole") }];
    if (!item.known) return [{ text: t("hero.item.unknownHint") }, ...cond, { text: t("hero.fx.weight", { w: f.weight }), tone: "faint" }];
    const out: Content["lines"] = [];
    if (f.atk && !beside) out.push({ text: t("hero.fx.atk", { n: f.atk.toFixed(2) }), tone: "good" });
    if (f.hands === 2) out.push({ text: t("hero.fx.hands") });
    else if (f.slot === "weapon") out.push({ text: t("hero.fx.offhand"), tone: "faint" });
    if (f.skill && !beside) out.push({ text: t("hero.fx.skill", { skill: (L.SKILL_NAMES as any)[f.skill][lang] }) });
    if (f.armour !== null && !beside) out.push({ text: t("hero.fx.armour", { n: f.armour }), tone: "good" });
    if (f.cls) out.push({ text: (L.ARMOUR_CLASS as any)[f.cls][lang] });
    if (!beside) for (const a of f.attrs) out.push({ text: t("hero.fx.attr", { attr: t(`hero.attr.${a.attr}`), n: a.n }), tone: "good" });
    if (f.heal !== null) out.push({ text: t("hero.fx.heal", { n: f.heal }), tone: "good" });
    out.push(...cond);
    out.push({ text: t("hero.fx.cost", { w: f.weight, v: f.value }), tone: "faint" });
    return out;
  };
  const art = (item: Item) => <ItemArt item={item} />;

  if (sel.k === "item") {
    const found = kit && findItem(kit, sel.id);
    if (!found) return null;
    const { item } = found;
    const facts = itemFacts(item);
    const actions: Action[] = [];
    const consumable = item.known && facts.slot === "belt";
    const forSale = facts.slot === "goods";
    if (found.where === "worn") actions.push({ label: t("hero.act.unequip"), tone: "cta", run: () => kitMove({ kind: "unequip", slot: found.at }, who) });
    else {
      if (consumable && facts.heal !== null) actions.push({ label: t("hero.act.use"), tone: "cta", run: () => kitMove({ kind: "use", item: item.id }, who) });
      if (found.where === "belt") actions.push({ label: t("hero.act.toBag"), run: () => kitMove({ kind: "belt", item: item.id, at: null }, who) });
      else if (!forSale) actions.push({ label: t(consumable ? "hero.act.toBelt" : mate ? "hero.act.wear" : "hero.act.equip"), tone: consumable ? undefined : "cta", run: () => kitMove({ kind: "equip", item: item.id }, who) });
      if (found.where === "bag") actions.push({ label: t("hero.act.discard"), tone: "danger", sure: t("hero.act.discardSure"), run: () => kitMove({ kind: "discard", item: item.id }) });
    }
    const extra: Content["lines"] = forSale ? [{ text: t("hero.sellHint"), tone: "faint" }] : [];
    // beside what is worn in its place now; an empty place is only named
    const c = found.where === "bag" ? compareItem(st, who, item) : null;
    const beside = !!c && c.worn.length > 0 && !c.hidden;
    if (c?.blocked) extra.push({ text: t("hero.offhandBlocked"), tone: "warn" });
    else if (c && !c.worn.length) extra.push({ text: t("cmp.empty", { slot: t(`hero.slot.${c.slot}`) }), tone: "faint" });
    return { table: beside ? <VsTable item={item} c={c!} /> : undefined, pic: art(item), title: itemTitle(item), sub: item.known ? t(`hero.q.${item.q}`) : t("hero.item.notYet"), lines: [...itemRow(item, beside), ...extra], actions };
  }

  if (sel.k === "slot") {
    // a slot of another weapon set is named with its set
    const own = L.slotKind(sel.slot), n = L.slotSet(sel.slot);
    const name = n > 1 ? `${t(`hero.slot.${own}`)} · ${t("hero.set", { n })}` : t(`hero.slot.${own}`);
    const pic = <Glyph id={SLOT_GLYPH[own]} />;
    if (kind === "person" || !kit) return { pic, title: name, lines: [{ text: t("hero.unseenText") }], actions: [] };
    const main = kit.worn[L.setSlot("weapon", n)];
    const two = !!main && itemFacts(main).hands === 2;
    if (own === "offhand" && two) return { pic, title: name, lines: [{ text: t("hero.offhandBlocked") }], actions: [] };
    const fits = kit.bag.filter((i) => i.known && (L.slotsOf(i.base) as string[]).includes(own));
    return {
      pic,
      title: name,
      sub: t("hero.empty"),
      lines: [{ text: t(fits.length ? "hero.slotPick" : "hero.slotNone"), tone: "faint" }, ...(mate ? [{ text: t("hero.wearHint"), tone: "faint" as const }] : [])],
      actions: fits.map((i) => ({ label: itemTitle(i), run: () => kitMove({ kind: "equip", item: i.id, slot: sel.slot }, who) })),
    };
  }

  if (sel.k === "beltSlot") {
    if (!kit) return null;
    const fits = kit.bag.filter((i) => i.known && itemFacts(i).slot === "belt");
    return {
      pic: <Glyph id="flask" />,
      title: t("hero.belt"),
      sub: t("hero.empty"),
      lines: [{ text: t(fits.length ? "hero.slotPick" : "hero.slotNone"), tone: "faint" }],
      actions: fits.map((i) => ({ label: itemTitle(i), run: () => kitMove({ kind: "belt", item: i.id, at: sel.at }, who) })),
    };
  }

  if (sel.k === "attr") {
    const row = attrRows(st, who).find((r) => r.id === sel.id)!;
    const lines: Content["lines"] = [{ text: t(`hero.attrWhat.${sel.id}`) }];
    if (row.value === null) lines.push({ text: t("hero.unknownText"), tone: "faint" });
    else {
      lines.push({ text: t("hero.attr.base", { n: row.base }) });
      if (row.bonus) lines.push({ text: t("hero.attr.gear", { n: row.bonus > 0 ? `+${row.bonus}` : String(row.bonus) }), tone: row.bonus > 0 ? "good" : "warn" });
      // what injuries and scars take off this attribute, each with when it heals (CHARACTER-SHEET section 4)
      const w = woundsOf(st, who);
      for (const x of w.injuries.filter((i) => i.attr === sel.id)) {
        const what = t(`hero.injury.${x.sev}`);
        lines.push({ text: x.left == null ? t("hero.injury.untreated", { what, n: x.n }) : t("hero.injury.heals", { what, n: x.n, d: Math.max(1, Math.ceil(x.left)) }) + (x.treated ? t("hero.injury.treated") : ""), tone: "warn" });
      }
      const scars = w.scars.filter((x) => x.attr === sel.id).length;
      if (scars) lines.push({ text: t("hero.scar", { n: scars }), tone: "warn" });
    }
    const free: number = kind === "person" ? 0 : sheetOf(st, who)?.free || 0;
    const actions: Action[] = free > 0 && row.base < L.RULES.sheet.attrMax
      ? [{ label: t("hero.act.point", { n: free }), tone: "cta", sure: t("hero.act.pointSure"), run: () => addPoint(sel.id, who) }]
      : [];
    return { pic: <SheetIcon id={sel.id} />, title: t(`hero.attr.${sel.id}`), sub: row.value === null ? "?" : String(row.value), lines, actions };
  }

  // every injury and scar at once, from the sheet's chip
  if (sel.k === "wounds") {
    const w = woundsOf(st, who);
    const lines: Content["lines"] = w.injuries.map((x) => {
      const what = `${t(`hero.attr.${x.attr}`)}. ${t(`hero.injury.${x.sev}`)}`;
      return { text: x.left == null ? t("hero.injury.untreated", { what, n: x.n }) : t("hero.injury.heals", { what, n: x.n, d: Math.max(1, Math.ceil(x.left)) }) + (x.treated ? t("hero.injury.treated") : ""), tone: "warn" as const };
    });
    if (w.scars.length) lines.push({ text: `${w.scars.map((x) => t(`hero.attr.${x.attr}`)).join(", ")}. ${t("hero.scar", { n: 1 })}`, tone: "warn" });
    lines.push({ text: t("hero.wounds.help"), tone: "faint" });
    return { pic: <SheetIcon id="healing" />, title: t("hero.wounds"), lines, actions: [] };
  }

  if (sel.k === "derived") {
    const d = derivedOf(st, who);
    const lines: Content["lines"] = [{ text: t(`hero.derWhat.${sel.id}`) }];
    if (sel.id === "armour" && d.armour) lines.push({ text: t("hero.cut", { n: d.cut }), tone: "good" });
    return { pic: <SheetIcon id={sel.id === "fight" ? "hp" : sel.id} />, title: t(`hero.der.${sel.id}`), lines, actions: [] };
  }

  if (sel.k === "skill") {
    const row = skillRows(st, who).shown.find((r) => r.id === sel.id);
    const attr = (L.SKILL_ATTR as any)[sel.id];
    const rank = row?.rank || 0;
    const marks = row?.marks || 0;
    const next = rank < L.RULES.sheet.skillMax ? (L.SKILL_THRESHOLDS as number[])[rank] : null;
    const lines: Content["lines"] = [{ text: next === null ? t("hero.skill.top") : t("hero.skill.next", { a: marks, b: next }) }];
    if (kind !== "person") lines.push({ text: t("hero.skill.cap", { rank: rankOf(st, who), n: L.skillCap(rankOf(st, who)) }), tone: "faint" });
    lines.push({ text: t("hero.skill.how"), tone: "faint" });
    // the guild's trainer: a lesson costs coins and days
    const offer = kind === "person" ? null : (L.trainOffer(st, sel.id, who) as { price: number; days: number; here: boolean } | null);
    if (offer && !offer.here) lines.push({ text: t("hero.trainAway"), tone: "faint" });
    return {
      pic: <SheetIcon id={sel.id} />,
      title: (L.SKILL_NAMES as any)[sel.id][lang],
      sub: `${t(`hero.rank.${rank}`)} · ${t(`hero.attr.${attr}`)}`,
      lines,
      actions: offer?.here ? [{ label: t("hero.act.train", { n: offer.price, d: offer.days }), tone: "cta", sure: t("hero.act.trainSure", { d: offer.days }), run: () => void learnSkill(sel.id, who) }] : [],
    };
  }

  if (sel.k === "perk") {
    const p = perkById(sel.id);
    const tile = perkTiles(st, who).find((x) => x.kind !== "pick" && x.id === sel.id);
    if (!p) return null;
    const lines: Content["lines"] = [{ text: p.line[lang] }];
    if (p.kind === "active" && !p.ready) lines.push({ text: t("hero.perk.noHook"), tone: "warn" });
    if (tile && tile.kind !== "pick" && tile.resting) lines.push({ text: t("hero.perk.resting"), tone: "warn" });
    // a spell works with any magic school's item in hand, the staff included
    if ((L.MAGIC_SCHOOLS as string[]).includes(p.skill) && p.where === "battle") lines.push({ text: t("hero.perk.spell"), tone: "faint" });
    else if (p.skill in B.GEAR_TYPES && p.where === "battle") lines.push({ text: t("hero.perk.weapon", { skill: (L.SKILL_NAMES as any)[p.skill][lang] }), tone: "faint" });
    // a world active: used from here, for the whole party; a used one says when it is ready again
    const wa = kind === "person" ? null : (L.worldActives(st) as { id: string; ready: boolean; readyAt?: number; by: string; until?: number }[]).find((a) => a.id === p.id);
    const actions: Action[] = [];
    let body: ReactNode;
    if (wa) {
      const now: number = st.clock.t;
      if (wa.ready) {
        lines.push({ text: t("hero.perk.readyNow"), tone: "good" });
        actions.push({ label: t("hero.act.useActive"), tone: "cta", stay: true, run: () => applyWorldActive(p.id) });
      } else lines.push({ text: t("hero.perk.readyIn", { d: L.durationWords(wa.readyAt! - now, lang) }), tone: "faint" });
      if (wa.until) lines.push({ text: t("hero.perk.lasts", { d: L.durationWords(wa.until - now, lang) }), tone: "good" });
      if (wa.by !== who) lines.push({ text: t("hero.perk.by", { who: wa.by === "hero" ? st.party.name || t("battle.hero") : companionOf(st, wa.by)?.name || "?" }), tone: "faint" });
      if (p.id === "read_the_land") body = <ReadLand st={st} />;
      if (p.id === "recall") body = <Recalled st={st} />;
    }
    return {
      pic: <SheetIcon id={p.id} />,
      title: p.name[lang],
      sub: `${t(p.kind === "active" ? "hero.perk.active" : "hero.perk.passive")} · ${(L.SKILL_NAMES as any)[p.skill][lang]} ${p.rank}`,
      lines,
      actions,
      body,
    };
  }

  if (sel.k === "pick") {
    const tile = perkTiles(st, who).find((x) => x.kind === "pick" && x.skill === sel.skill && x.rank === sel.rank);
    if (!tile || tile.kind !== "pick") return null;
    return {
      pic: <span className="hs-q">?</span>,
      title: t("hero.perk.pick"),
      sub: `${(L.SKILL_NAMES as any)[sel.skill][lang]} ${sel.rank}`,
      lines: [{ text: t("hero.perk.forever"), tone: "warn" }],
      body: (
        <ul className="hs-picks">
          {tile.options.map((id) => {
            const p = perkById(id);
            return (
              <li key={id}>
                <SheetIcon id={id} />
                <span><strong>{p.name[lang]}</strong>{p.line[lang]}</span>
              </li>
            );
          })}
        </ul>
      ),
      actions: tile.options.map((id) => ({ label: perkById(id).name[lang], sure: t("hero.act.pickSure", { name: perkById(id).name[lang] }), run: () => void pickPerk(id, who) })),
    };
  }

  if (sel.k === "ava") {
    const url = pictures[who];
    const own = hasOwnPicture(who);
    const person = mate ? companionOf(st, who) : null;
    const faces = person ? faceChoices(st, person.id, style) : [];
    // a painted face chosen takes the place of an own picture, so that the choice shows
    const pick = (key: string) => void chooseFace(person!.id, key).then((ok) => { if (ok && own) save({ data: "" }); });
    return {
      pic: url ? <img src={url} alt="" /> : <Icon name="people" />,
      title: t("hero.avatar"),
      lines: [{ text: t("hero.avatarWhat") }, ...(faces.length > 1 ? [{ text: t("hero.facePick"), tone: "faint" as const }] : [])],
      body: faces.length > 1 ? (
        <div className="hs-faces">
          {faces.map((f, i) => (
            <button key={f.key} type="button" className={f.on && !own ? "on" : ""} aria-pressed={f.on && !own} aria-label={t("hero.face", { n: i + 1 })} style={BACKDROP ? { backgroundImage: `url(${BACKDROP})` } : undefined} onClick={() => pick(f.key)}>
              <img src={f.art} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      ) : undefined,
      actions: [
        { label: t("hero.act.pickPicture"), tone: "cta", stay: true, run: () => pickAvatarFile((data) => save({ data }), failed) },
        // a companion's painted face stays underneath: only a picture of the player's own comes off
        ...(own ? [{ label: t("hero.act.remove"), run: () => save({ data: "" }) }] : []),
      ],
    };
  }

  // the miniature
  const chosen = pictures[`mini:${who}`] || "";
  return {
    pic: <Icon name="hero" />,
    title: t("hero.mini"),
    sub: companionOf(st, who)?.name,
    lines: [{ text: t("hero.miniWhat") }],
    body: (
      <div className="hs-minis">
        {miniChoices().map((m) => (
          <button key={m.id} type="button" className={chosen === m.id ? "on" : ""} aria-pressed={chosen === m.id} aria-label={`${t("hero.mini")} ${m.id}`} onClick={() => { save({ mini: m.id }); close(); }} dangerouslySetInnerHTML={{ __html: m.svg }} />
        ))}
      </div>
    ),
    actions: [
      { label: t("battle.mini.upload"), stay: true, run: () => pickMiniFile((mini) => save({ mini }), failed) },
      { label: t("battle.mini.default"), run: () => save({ mini: null }) },
    ],
  };
}

// Read the land's report while it holds: the level of danger and what it is made of.
function ReadLand({ st }: { st: any }) {
  const t = useT();
  const r = st.party.readLand;
  if (!r || r.until <= st.clock.t) return null;
  return (
    <ul className="hs-lines hs-wa">
      <li className={r.level >= 2 ? "warn" : r.level === 0 ? "good" : ""}>{t(`hero.read.level.${r.level}`)}</li>
      <li className="faint">{r.route ? t("hero.read.route", { n: r.cells }) : t("hero.read.around")}</li>
      {r.notes.length ? r.notes.map((n: { k: string; n?: number }) => <li key={n.k}>{t(`hero.read.${n.k}`, { n: n.n ?? 0 })}</li>) : <li>{t("hero.read.clear")}</li>}
      <li className="faint">{t("hero.read.until", { d: L.durationWords(r.until - st.clock.t, currentLang()) })}</li>
    </ul>
  );
}
// Recall's last fact, as words.
function Recalled({ st }: { st: any }) {
  const t = useT();
  const f = st.party.recalled;
  if (!f) return null;
  const where = f.a ? (f.k === "site" ? L.siteById(st, f.a)?.name : f.k === "lair" || f.k === "hideout" ? "" : placeName(f.a)) || "?" : "?";
  const text = t(`hero.recall.${f.k}`, { dir: f.dir ? t(`hero.dir.${f.dir}`) : "", n: f.d ?? 0, place: where, good: f.good ? t(`hero.good.${f.good}`) : "", who: f.who ? personName(f.who) : "" });
  return <p className="km-note hs-wa">{text}</p>;
}

export function Card({ sel, who, kind, onClose }: { sel: Sel; who: string; kind: Kind; onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [sure, setSure] = useState<string | null>(null);
  const content = useContent(sel, who, kind, onClose);
  const key = JSON.stringify(sel);
  useEffect(() => {
    setSure(null);
    box.current?.focus({ preventScroll: true });
  }, [key]);
  // the thing is gone (thrown away, used up, sheet changed): nothing to show
  useEffect(() => {
    if (!content) onClose();
  }, [content, onClose]);
  if (!content) return null;
  return (
    <div
      ref={box}
      className="hs-card"
      role="dialog"
      aria-label={content.title}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <button type="button" className="km-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
      <div className="hs-cardhead">
        <span className="hs-pic">{content.pic}</span>
        <span>
          <strong>{content.title}</strong>
          {content.sub && <span className="km-sub">{content.sub}</span>}
        </span>
      </div>
      {content.table}
      <ul className="hs-lines">
        {content.lines.map((l, i) => <li key={i} className={l.tone || ""}>{l.text}</li>)}
      </ul>
      {content.body}
      {content.actions.length > 0 && (
        <div className="km-actions">
          {content.actions.map((a) => (
            <button
              key={a.label}
              type="button"
              className={`btn${a.tone ? ` ${a.tone}` : ""}`}
              onClick={() => {
                if (a.sure && sure !== a.label) return setSure(a.label);
                a.run();
                if (!a.stay) onClose();
              }}
            >
              {sure === a.label ? a.sure : a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
