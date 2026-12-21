// A text quest inside the encounter dialog: the invitation with its terms, the short wait for the model's
// words (with a way past it that shows up after a few seconds, so a second press of "take it on" does not fall on it),
// then one scene at a time. Code shows every cost, the odds of a
// roll and why a choice is locked beside the label; the words are the model's or the plain ones. The window is the
// encounter's own plate (src/ui/enc/enc.css): a sketch on the left, the words on parchment, plate buttons with an icon.
import { useEffect, useState, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import { chooseEncounter, useGame } from "@/game/store";
import { chooseQuest, inviteOf, questKind, questPick, lossWords, questScene, rollWord, skipWords } from "@/game/quest";
import { translate as t } from "@/lib/i18n";
import { QuestScene } from "@/ui/enc/QuestScene";
import { Icon, type IconName } from "@/ui/icons";

const SKIP_AFTER_MS = 8_000;
/** The storyteller has not answered yet. */
function Waiting() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLate(true), SKIP_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <>
      <section className="en-words" aria-label={t("enc.scene")}>
        <span className="en-label"><Icon name="quill" size={16} line />{t("enc.scene")}</span>
        <p aria-live="polite">{t("quest.writing")}</p>
      </section>
      {late && (
        <div className="en-choices">
          <button className="btn" onClick={skipWords}>
            <Icon name="quill" size={20} line />
            <span>{t("quest.skipWords")}</span>
          </button>
        </div>
      )}
    </>
  );
}

// what a choice looks like it is: why it is shut first, then a roll, a payment, a way out
const choiceIcon = (c: any): IconName => (c.locked ? "lock" : c.mode === "roll" ? "dice" : c.cost.coins ? "coin" : c.optOut ? "run" : "next");

export function QuestView() {
  const g = useGame();
  const enc = g.encounter!;
  const st = g.st;
  const ps = st.pause;
  if (!ps || ps.kind !== "quest") return null;
  const invite = inviteOf(ps);
  const sheet = (body: ReactNode) => (
    <div className="en-body qv">
      <QuestScene t={enc.t} />
      <div className="en-main">
        <h2 className="en-title"><span>{invite.title}</span></h2>
        {body}
      </div>
    </div>
  );
  const words = (text: string) => (
    <section className="en-words" aria-label={t("enc.scene")}>
      <span className="en-label"><Icon name="quill" size={16} line />{t("enc.scene")}</span>
      <p>{text}</p>
    </section>
  );
  const plate = (icon: IconName, label: string, onClick: () => void, cta = false) => (
    <button className={`btn${cta ? " cta" : ""}`} onClick={onClick}>
      <Icon name={icon} size={20} line />
      <span>{label}</span>
    </button>
  );
  if (enc.phase === "choose") {
    const { size } = questPick(ps);
    return sheet(
      <>
        {words(invite.text)}
        <p className="qv-size"><Icon name="quests" size={16} line /><span>{t(`quest.size.${size}`)}</span></p>
        <div className="en-choices">
          {plate("quests", t("quest.accept"), () => chooseEncounter("accept"), true)}
          {plate("run", t("enc.pass"), () => chooseEncounter("pass"))}
        </div>
      </>,
    );
  }
  if (enc.phase === "wait") return sheet(<Waiting />);
  const scene = questScene();
  if (!scene) return null;
  if (scene.waiting) return sheet(<Waiting key={scene.node} />);
  const rolled = !!ps.run.log.at(-1)?.dice;
  // which way this quest was made: a model's design, or blocks, also when a design was asked for and failed
  const kind = questKind(ps);
  return sheet(
    <>
      {!!enc.receipt?.length && (
        <p className="qv-receipt" aria-live="polite"><Icon name={rolled ? "dice" : "quill"} size={18} line /><span>{enc.receipt.join(" · ")}</span></p>
      )}
      {words(scene.text)}
      <p className={`qv-kind qv-kind-${kind}`}><Icon name={kind === "layered" ? "quill" : "quests"} size={14} line /><span>{t(`quest.kind.${kind}`)}</span></p>
      {scene.plain && <p className="qv-plain">{t("quest.plain")}{scene.why ? ` (${scene.why})` : ""}</p>}
      <div className="en-choices">
        {scene.choices.map((c: any) => {
          const meta: [IconName, string][] = [];
          if (c.cost.coins) meta.push(["coin", t("quest.cost", { n: c.cost.coins })]);
          if (c.cost.minutes) meta.push(["clock", L.durationWords(c.cost.minutes, st.lang)]);
          if (c.mode === "roll") meta.push(["dice", t("quest.roll", { word: rollWord(c.odds || 0) })]);
          if (c.locked) meta.push(["lock", t(`quest.lock.${c.locked}`)]);
          // what going badly would take
          const risks = (["miss", "nobut", "done"] as const).filter((k) => c.stakes?.[k]).map((k) => t(`quest.risk.${k}`, { what: lossWords(c.stakes[k], st.lang) }));
          return (
            <button key={c.action} className="btn qv-choice" disabled={!!c.locked} onClick={() => chooseQuest(c.action)}>
              <Icon name={choiceIcon(c)} size={20} line />
              <span>
                <b>{c.label}</b>
                {!!meta.length && <small>{meta.map(([icon, text]) => <i key={icon}><Icon name={icon} size={13} line />{text}</i>)}</small>}
                {!!risks.length && <small>{risks.map((text) => <i key={text}><Icon name="heart" size={13} line />{text}</i>)}</small>}
              </span>
            </button>
          );
        })}
      </div>
      {/* the run's own count until land settles it */}
      <div className="qv-state">
        <span><Icon name="heart" size={15} line />{t("enc.hp", { a: ps.run.st.hp, b: st.party.hpMax })}</span>
        <span><Icon name="coin" size={15} line />{t("enc.coins", { n: Math.max(0, ps.entry.purse + ps.run.st.gain - ps.run.st.loss - ps.run.st.spent) })}</span>
      </div>
    </>,
  );
}
