// The painted pictures of the guild's board (cut by scripts/guild-art.py). A kind of job has several notices, and a
// job keeps its own one: the pick comes from the job's id, so it does not change between visits.
import boardUrl from "@/ui/art/guild/board.webp";
import frameUrl from "@/ui/art/guild/frame.webp";
import carry1 from "@/ui/art/guild/note-carry-1.webp";
import carry2 from "@/ui/art/guild/note-carry-2.webp";
import carry3 from "@/ui/art/guild/note-carry-3.webp";
import clear1 from "@/ui/art/guild/note-clear-1.webp";
import clear2 from "@/ui/art/guild/note-clear-2.webp";
import clear3 from "@/ui/art/guild/note-clear-3.webp";
import scout1 from "@/ui/art/guild/note-scout-1.webp";
import scout2 from "@/ui/art/guild/note-scout-2.webp";
import scout3 from "@/ui/art/guild/note-scout-3.webp";
import remove1 from "@/ui/art/guild/note-remove-1.webp";
import remove2 from "@/ui/art/guild/note-remove-2.webp";
import remove3 from "@/ui/art/guild/note-remove-3.webp";
import quest1 from "@/ui/art/guild/note-quest-1.webp";
import quest2 from "@/ui/art/guild/note-quest-2.webp";
import quest3 from "@/ui/art/guild/note-quest-3.webp";
import hunt1 from "@/ui/art/guild/note-hunt-1.webp";
import hunt2 from "@/ui/art/guild/note-hunt-2.webp";
import hunt3 from "@/ui/art/guild/note-hunt-3.webp";
import survey1 from "@/ui/art/guild/note-survey-1.webp";
import survey2 from "@/ui/art/guild/note-survey-2.webp";
import survey3 from "@/ui/art/guild/note-survey-3.webp";
import delve1 from "@/ui/art/guild/note-delve-1.webp";
import delve2 from "@/ui/art/guild/note-delve-2.webp";
import delve3 from "@/ui/art/guild/note-delve-3.webp";
import goneScene1 from "@/ui/art/guild/scene-gone-1.webp";
import goneScene2 from "@/ui/art/guild/scene-gone-2.webp";
import goneScene3 from "@/ui/art/guild/scene-gone-3.webp";
import brokeScene1 from "@/ui/art/guild/scene-broke-1.webp";
import brokeScene2 from "@/ui/art/guild/scene-broke-2.webp";
import brokeScene3 from "@/ui/art/guild/scene-broke-3.webp";
import disputeScene1 from "@/ui/art/guild/scene-dispute-1.webp";
import disputeScene2 from "@/ui/art/guild/scene-dispute-2.webp";
import disputeScene3 from "@/ui/art/guild/scene-dispute-3.webp";
import scrollCarry from "@/ui/art/guild/scroll-carry.webp";
import scrollClear from "@/ui/art/guild/scroll-clear.webp";
import scrollRefused from "@/ui/art/guild/scroll-refused.webp";
import scrollScout from "@/ui/art/guild/scroll-scout.webp";
import sealB from "@/ui/art/guild/seal-B.webp";
import sealC from "@/ui/art/guild/seal-C.webp";
import sealD from "@/ui/art/guild/seal-D.webp";
import sealE from "@/ui/art/guild/seal-E.webp";
import sealF from "@/ui/art/guild/seal-F.webp";
import sealRefused from "@/ui/art/guild/seal-refused.webp";

export { boardUrl, frameUrl };

const NOTES: Record<string, string[]> = {
  carry: [carry1, carry2, carry3],
  scout: [scout1, scout2, scout3],
  clear: [clear1, clear2, clear3],
  remove: [remove1, remove2, remove3],
  quest: [quest1, quest2, quest3],
  hunt: [hunt1, hunt2, hunt3],
  survey: [survey1, survey2, survey3],
  delve: [delve1, delve2, delve3],
};
/** The scene on the scroll of a refused payment, one of three per reason (`c.refused`: gone, broke, dispute). */
const SCENES: Record<string, string[]> = {
  gone: [goneScene1, goneScene2, goneScene3],
  broke: [brokeScene1, brokeScene2, brokeScene3],
  dispute: [disputeScene1, disputeScene2, disputeScene3],
};
const SCROLLS: Record<string, string> = { carry: scrollCarry, scout: scrollScout, clear: scrollClear, remove: scrollClear, quest: scrollCarry, hunt: scrollClear, survey: scrollScout, delve: scrollClear, haul: scrollCarry, tax: scrollCarry, escort: scrollCarry };
/** By contract rank (`RULES.ranks`). A rank without a seal shows its letter. */
export const SEALS: Record<string, string> = { F: sealF, E: sealE, D: sealD, C: sealC, B: sealB };

/** The black seal of a job whose client will not pay. */
export const REFUSED_SEAL = sealRefused;

function pick(all: string[], id: string): string {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return all[n % all.length];
}
export const noteArt = (kind: string, id: string): string => pick(NOTES[kind] || NOTES.carry, id);
/** Empty for a reason without a picture. */
export const sceneArt = (why: string, id: string): string => (SCENES[why] ? pick(SCENES[why], id) : "");
export const scrollArt = (kind: string, refused = false): string => (refused ? scrollRefused : SCROLLS[kind] || SCROLLS.carry);
