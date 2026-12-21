// The talk's vibe as a thin bar of eleven steps, -5 to 5, over the portrait: the steps from the middle to
// the vibe's level are lit in its colour, and a small mark slides to the exact value, so a line that moved it by a
// fraction still shows. No number is drawn; the word is in the tooltip and for screen readers.
import type { CSSProperties } from "react";
import * as L from "@/shared/land.js";
import { translate as t } from "@/lib/i18n";

const STEPS = Array.from({ length: 11 }, (_, i) => i - 5);

export function VibeBar({ vibe }: { vibe: number }) {
  const v = L.vibeOf(vibe);
  const level = L.vibeLevel(v);
  const word = L.vibeWord(v);
  const label = t("talk.vibe", { what: t(`talk.vibe.${word}` as "talk.vibe.cold") });
  const lit = (s: number) => (level > 0 ? s > 0 && s <= level : level < 0 ? s < 0 && s >= level : false);
  // the mark's place: the middle of step -5 to the middle of step 5
  const at = { "--tk-vibe-at": String(Math.round(((v + 5.5) / 11) * 1000) / 1000) } as CSSProperties;
  return (
    <div className={`tk-vibebar v-${word}`} role="meter" aria-valuemin={-5} aria-valuemax={5} aria-valuenow={level} aria-valuetext={label} aria-label={t("talk.vibe.bar")} title={label} style={at}>
      {STEPS.map((s) => (
        <span key={s} className={`tk-vibe-step${s === 0 ? " mid" : ""}${lit(s) ? " on" : ""}`} />
      ))}
      <span className="tk-vibe-mark" aria-hidden="true" />
    </div>
  );
}
