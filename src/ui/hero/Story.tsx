// The tabs that say who someone is and how they stand with the hero (CHARACTER-SHEET section 0): the Profile
// (Roleplay's profile sections, the fields code owns marked "from the world"), the Soul (the attitude to the hero as a
// constellation, the temperament, what moves them) and, for the hero, the relations of everyone they have met.
// Nothing here decides a rule: the numbers are the land plugin's `bond` and `soul`, read as they are.
import { useEffect } from "react";
import * as L from "@/shared/land.js";
import { FILL_ORDER, askFill, askTemper, dropFill, dropTemper, emptyCardFields, fillAsking, fillDraft, loadFills, takeFill, takeTemper, temperAsking, temperDraft, temperOpen, type FillField } from "@/game/fill";
import { BOND_STATS, bondOf, bondsOf, personOf, type Bond, type BondStat, type Kind } from "@/game/hero";
import { mateCard } from "@/game/party";
import { openSheet, personCard, personName, placeName, setHeroProfile, useGame } from "@/game/store";
import { currentLang, useT } from "@/lib/i18n";
import { Constellation, STAT_COLORS } from "@/ui/hero/Constellation";

// the accents of Roleplay's profile editor (profile-form.tsx at 1e6a941a), one per section
const TONE: Record<string, string> = { identity: "#0ea5e9", appearance: "#ec4899", personality: "#8b5cf6", behaviors: "#f59e0b", goals: "#10b981", background: "#f97316", circles: "#14b8a6", relationships: "#f43f5e" };

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <section className="hs-blk hs-ps" style={{ ["--c" as string]: TONE[id] }}>
      <h3>{t(`profile.${id}`)}</h3>
      {children}
    </section>
  );
}
function Row({ label, children, world }: { label: string; children: React.ReactNode; world?: boolean }) {
  const t = useT();
  return (
    <div className="hs-row">
      <span className="hs-rl">{label}</span>
      <span className="hs-rv">{children}{world && <i className="hs-lock" title={t("profile.fromWorld")}>{t("profile.fromWorld")}</i>}</span>
    </div>
  );
}

const FIELDS = ["look", "manner", "wants", "backstory"] as const;
const FIELD_SECTION = { look: "appearance", manner: "behaviors", wants: "goals", backstory: "background" } as const;
const FIELD_LABEL = { look: "look", manner: "manner", wants: "wants", backstory: "story" } as const;

/** The hero's own words: a field is saved when the player leaves it. */
function Written({ field }: { field: (typeof FIELDS)[number] }) {
  const t = useT();
  const g = useGame();
  const value: string = g.st.party.profile?.[field] || "";
  return (
    <Section id={FIELD_SECTION[field]}>
      <textarea
        key={value}
        className="hs-text"
        defaultValue={value}
        rows={field === "backstory" ? 4 : 2}
        maxLength={field === "backstory" ? 3000 : 1500}
        placeholder={t(`profile.ph.${field}`)}
        aria-label={t(`profile.l.${FIELD_LABEL[field]}`)}
        onBlur={(e) => setHeroProfile(field, e.target.value.replace(/\s+/g, " ").trim())}
      />
    </Section>
  );
}

const FILL_LABEL: Record<FillField, string> = { look: "look", manner: "manner", wants: "wants", fears: "fears", speech: "speech", backstory: "story" };

/** Fill empty: the model proposes the blank fields of a card (a person's, a companion's, the hero's) as a
 *  draft; the card changes only on "Take". */
function FillEmpty({ id }: { id: string }) {
  const t = useT();
  useGame();
  useEffect(() => { void loadFills(); }, []);
  const draft = fillDraft(id);
  const empty = emptyCardFields(id);
  const busy = fillAsking(id);
  if (!draft && !empty.length) return null;
  const fields = FILL_ORDER.filter((f) => draft?.fields[f]);
  return (
    <section className="hs-blk hs-fill">
      <h3>{t("fill.title")}</h3>
      {fields.length === 0 ? (
        <>
          <p className="km-note">{t("fill.hint")}</p>
          <div className="km-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => void askFill(id)}>{busy ? t("fill.asking") : t("fill.ask")}</button>
          </div>
        </>
      ) : (
        <>
          {fields.map((f) => (
            <div key={f} className="hs-row hs-fillrow">
              <span className="hs-rl">{t(`profile.l.${FILL_LABEL[f]}`)}</span>
              <span className="hs-rv">{draft!.fields[f]} <button type="button" className="link" onClick={() => void takeFill(id, [f])}>{t("fill.take")}</button></span>
            </div>
          ))}
          <p className="km-note">{t("fill.draft")}</p>
          <div className="km-actions">
            <button type="button" className="btn cta" onClick={() => void takeFill(id)}>{t("fill.takeAll")}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void askFill(id, true)}>{busy ? t("fill.asking") : t("fill.again")}</button>
            <button type="button" className="link" onClick={() => void dropFill(id)}>{t("fill.drop")}</button>
          </div>
        </>
      )}
    </section>
  );
}

export function ProfileTab({ who, kind }: { who: string; kind: Kind }) {
  const t = useT();
  const g = useGame();
  const st = g.st;
  const lang = currentLang();
  if (kind === "hero") {
    const prof: any = L.heroProfile(st, lang);
    return (
      <>
        <Section id="identity">
          <Row label={t("profile.l.name")} world>{st.party.name || t("battle.hero")}</Row>
          <Row label={t("profile.l.calling")} world>{t(`hero.calling.${st.party.sheet.calling}`)}</Row>
        </Section>
        {prof.background?.affiliations && (
          <Section id="circles">
            {prof.background.affiliations.map((a: string) => <Row key={a} label={t("profile.l.rank")} world>{a}</Row>)}
          </Section>
        )}
        {FIELDS.map((f) => <Written key={f} field={f} />)}
        <p className="km-note">{t("profile.hint")}</p>
        <FillEmpty id="hero" />
      </>
    );
  }
  const p = personOf(st, who);
  if (!p) return null;
  const nameOf = (id: string) => (L.personById(st, id) ? personName(id) : placeName(id));
  const prof: any = L.profileOf(st, p, lang, nameOf);
  const card: { look?: string; manner?: string; wants?: string; speech?: string; fears?: string; backstory?: string } | null = kind === "companion" ? mateCard(who) : personCard(p.id);
  return (
    <>
      <Section id="identity">
        <Row label={t("profile.l.name")} world>{personName(p.id)}</Row>
        <Row label={t("profile.l.occupation")} world>{prof.identity.occupation}</Row>
      </Section>
      {card?.look && <Section id="appearance"><Row label={t("profile.l.look")}>{card.look}</Row></Section>}
      {prof.lists?.traits && <Section id="personality"><Row label={t("profile.l.traits")}>{prof.lists.traits.join(", ")}</Row></Section>}
      {(card?.manner || card?.speech) && (
        <Section id="behaviors">
          {card.manner && <Row label={t("profile.l.manner")}>{card.manner}</Row>}
          {card.speech && <Row label={t("profile.l.speech")}>{card.speech}</Row>}
        </Section>
      )}
      {(card?.wants || card?.fears) && (
        <Section id="goals">
          {card.wants && <Row label={t("profile.l.wants")}>{card.wants}</Row>}
          {card.fears && <Row label={t("profile.l.fears")}>{card.fears}</Row>}
        </Section>
      )}
      {(prof.background || card?.backstory) && (
        <Section id="background">
          {card?.backstory && <Row label={t("profile.l.story")}>{card.backstory}</Row>}
          {prof.background?.location && <Row label={t("profile.l.lives")} world>{prof.background.location}</Row>}
          {prof.background?.birthplace && prof.background.birthplace !== prof.background.location && <Row label={t("profile.l.born")} world>{prof.background.birthplace}</Row>}
        </Section>
      )}
      {prof.background?.affiliations && <Section id="circles">{prof.background.affiliations.map((a: string) => <Row key={a} label="">{a}</Row>)}</Section>}
      {prof.relationships && <Section id="relationships">{prof.relationships.map((r: { name: string; relation: string }) => <Row key={`${r.name}${r.relation}`} label={r.relation} world>{r.name}</Row>)}</Section>}
      {!card && <p className="km-note">{t("profile.unmet")}</p>}
      <FillEmpty id={p.id} />
    </>
  );
}

/** The standing in words, a bar of how far into the section, and the mix's own name. */
function Standing({ b }: { b: Bond }) {
  const lang = currentLang();
  const neg = b.tier < 0;
  return (
    <span className="hs-stand">
      <b>{L.bondName(b.mix, lang)}</b>
      <span>{L.tierName(b.tier, lang)}</span>
      <span className={`hs-track${neg ? " neg" : ""}`}><i style={{ width: `${b.progress}%` }} /></span>
    </span>
  );
}

function Meter({ value, color }: { value: number; color: string }) {
  const half = Math.min(100, Math.abs(value)) / 2;
  return (
    <span className="hs-meter" aria-hidden="true">
      <i style={{ left: value >= 0 ? "50%" : `${50 - half}%`, width: `${half}%`, background: color }} />
    </span>
  );
}

/** The temperament read from a companion's story: a draft of words, taken once. */
function TemperDraft({ id }: { id: string }) {
  const t = useT();
  useGame();
  const all = temperDraft(id);
  // the middle word (2) says the story is silent on it: the number stays, so the line is not shown
  const draft = all && Object.entries(all).filter(([, n]) => n !== 2);
  const busy = temperAsking(id);
  if (!temperOpen(id)) return null;
  // a spectrum has a name at each end ("Introvert|Extrovert"), a trait one name and a height
  const ends = (k: string): string[] | null => { const s = t(`soul.spec.${k}`); return s.includes("|") ? s.split("|") : null; };
  const spectra = (draft || []).flatMap(([k, n]) => { const e = ends(k); return e ? [`${e[n < 2 ? 0 : 1]}${n === 0 || n === 4 ? ` (${t("temper.very")})` : ""}`] : []; });
  return (
    <section className="hs-blk hs-fill">
      <h3>{t("temper.title")}</h3>
      {!draft ? (
        <>
          <p className="km-note">{t("temper.hint")}</p>
          <div className="km-actions"><button type="button" className="btn" disabled={busy} onClick={() => void askTemper(id)}>{busy ? t("temper.asking") : t("temper.ask")}</button></div>
        </>
      ) : (
        <>
          {!draft.length && <p>{t("temper.none")}</p>}
          {draft.filter(([k]) => !ends(k)).map(([k, n]) => <div key={k} className="hs-row"><span className="hs-rl">{t(`soul.trait.${k}`)}</span><span className="hs-rv">{t(`temper.level.${n}`)}</span></div>)}
          {spectra.length > 0 && <div className="hs-row"><span className="hs-rl">{t("soul.temper")}</span><span className="hs-rv">{spectra.join(", ")}</span></div>}
          <p className="km-note">{t("temper.draft")}</p>
          <div className="km-actions">
            <button type="button" className="btn cta" disabled={!draft.length} onClick={() => takeTemper(id)}>{t("fill.take")}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void askTemper(id)}>{busy ? t("temper.asking") : t("temper.again")}</button>
            <button type="button" className="link" onClick={() => dropTemper(id)}>{t("fill.drop")}</button>
          </div>
        </>
      )}
    </section>
  );
}

export function SoulTab({ who, kind }: { who: string; kind: Kind }) {
  const t = useT();
  const g = useGame();
  const p = personOf(g.st, who);
  if (!p || !p.soul) return null;
  const b = bondOf(p, who, kind === "companion");
  const soul = p.soul;
  const known = kind === "companion";
  const lang = currentLang();
  const cue = (c: { cue: string; stat: string }) => `${t(`soul.cue.${c.cue}`)} · ${t(`soul.stat.${c.stat}`)}`;
  return (
    <>
      <section className="hs-blk">
        <h3>{t("soul.toward")}</h3>
        <div className="hs-sky1">
          <Constellation stats={b.bond} mix={b.mix} label={L.bondName(b.mix, lang)} size={190} labels />
          <Standing b={b} />
        </div>
        {soul.class === "hostile" && <p className="km-note">{t("soul.hostile")}</p>}
        <div className="hs-stats">
          {BOND_STATS.map((s) => (
            <div key={s} className="hs-st">
              <span>{t(`soul.stat.${s}`)}</span>
              <Meter value={b.bond[s]} color={STAT_COLORS[s]} />
              <b>{b.bond[s]}</b>
            </div>
          ))}
        </div>
      </section>
      <section className="hs-blk">
        <h3>{t("soul.temper")}</h3>
        {!known ? <p className="km-note">{t("soul.unknown")}</p> : (
          <>
            {Object.entries(soul.traits as Record<string, number>).map(([k, v]) => (
              <div key={k} className="hs-st">
                <span>{t(`soul.trait.${k}`)}</span>
                <span className="hs-meter one" aria-hidden="true"><i style={{ width: `${v}%` }} /></span>
                <b>{Math.round(v)}</b>
              </div>
            ))}
            <div className="hs-specs">
              {Object.entries(soul.spectra as Record<string, number>).map(([k, v]) => {
                const [a, z] = t(`soul.spec.${k}`).split("|");
                return (
                  <div key={k} className="hs-spec">
                    <span>{a}</span>
                    <span className="hs-meter dot" aria-hidden="true"><i style={{ left: `${v}%` }} /></span>
                    <span>{z}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      {known && <TemperDraft id={p.id} />}
      {known && (soul.triggers.length > 0 || soul.values.length > 0) && (
        <section className="hs-blk">
          {soul.triggers.length > 0 && <Row label={t("soul.hits")}>{soul.triggers.map(cue).join("; ")}</Row>}
          {soul.values.length > 0 && <Row label={t("soul.prizes")}>{soul.values.map(cue).join("; ")}</Row>}
        </section>
      )}
    </>
  );
}

/** The sky of the hero's relations: the hero at the centre, each person a star, nearer when warmer. */
function Sky({ bonds }: { bonds: Bond[] }) {
  const t = useT();
  const g = useGame();
  const lang = currentLang();
  const shown = bonds.slice(0, 18);
  const W = 320, H = 260, cx = W / 2, cy = H / 2;
  return (
    <svg className="hs-sky" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t("bonds.title")}>
      {[48, 84, 118].map((r) => <ellipse key={r} cx={cx} cy={cy} rx={r * 1.25} ry={r * 0.95} fill="none" stroke="currentColor" opacity={0.18} strokeDasharray="2 4" />)}
      {shown.map((b, i) => {
        const a = (i / shown.length) * Math.PI * 2 - Math.PI / 2 + (i % 2 ? 0.18 : 0);
        const r = Math.max(34, Math.min(118, 82 - b.warmth * 0.62));
        const x = cx + Math.cos(a) * r * 1.25, y = cy + Math.sin(a) * r * 0.95;
        const name = personName(b.id);
        const tone = b.tier < 0 ? "var(--bad)" : b.tier > 0 ? "#f2c27a" : "var(--muted)";
        return (
          <g key={b.id} className="hs-star" tabIndex={0} role="button" aria-label={`${name}: ${L.bondName(b.mix, lang)}`} onClick={() => openSheet(b.who, "soul")} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && openSheet(b.who, "soul")}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke={tone} opacity={0.35} />
            <circle cx={x} cy={y} r={b.mate ? 7 : 5} fill={tone} />
            <text x={x} y={y + (y > cy ? 17 : -11)} textAnchor="middle" fontSize={10.5} fill="currentColor">{name.split(" ")[0]}</text>
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={11} fill="#fb923c" opacity={0.9} />
      <text x={cx} y={cy + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#2a1306">{(g.st.party.name || t("bonds.centre")).slice(0, 1)}</text>
    </svg>
  );
}

function BondCard({ b }: { b: Bond }) {
  const lang = currentLang();
  const p = L.personById(useGame().st, b.id);
  const trade = p ? (p.role === "townsfolk" ? L.folkTrade(p.folk.kind, lang) : L.roleName(p.role, lang)) : "";
  return (
    <button type="button" className="hs-bc" onClick={() => openSheet(b.who, "soul")}>
      <Constellation stats={b.bond} mix={b.mix} label={L.bondName(b.mix, lang)} size={76} />
      <span className="hs-bt">
        <strong>{personName(b.id)}</strong>
        <small>{trade}</small>
        <Standing b={b} />
      </span>
    </button>
  );
}

export function BondsTab() {
  const t = useT();
  const g = useGame();
  const bonds = bondsOf(g.st);
  const mates = bonds.filter((b) => b.mate);
  const met = bonds.filter((b) => !b.mate);
  return (
    <>
      <section className="hs-blk">
        <h3>{t("bonds.title")}</h3>
        {bonds.length === 0 ? <p className="km-note">{t("bonds.empty")}</p> : (
          <>
            <Sky bonds={bonds} />
            <p className="km-note">{t("bonds.sky")}</p>
          </>
        )}
      </section>
      {mates.length > 0 && <section className="hs-blk"><h3>{t("bonds.party")}</h3><div className="hs-bcs">{mates.map((b) => <BondCard key={b.id} b={b} />)}</div></section>}
      {met.length > 0 && <section className="hs-blk"><h3>{t("bonds.met")}</h3><div className="hs-bcs">{met.map((b) => <BondCard key={b.id} b={b} />)}</div></section>}
    </>
  );
}
