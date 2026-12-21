// The art of the town view: one pack per people (`src/ui/art/town/<people>/`, cut by
// `scripts/tile-atlas.py pack <people>`) and the ground and prop atlases all of them share. Only the pictures of the
// settlement on screen are loaded. A new people is a new folder and one entry in PEOPLES.
import beastfolk from "@/ui/art/town/beastfolk/pack.json";
import beastfolkUrl from "@/ui/art/town/beastfolk/atlas.webp";
import demon from "@/ui/art/town/demon/pack.json";
import demonUrl from "@/ui/art/town/demon/atlas.webp";
import dwarf from "@/ui/art/town/dwarf/pack.json";
import dwarfUrl from "@/ui/art/town/dwarf/atlas.webp";
import elf from "@/ui/art/town/elf/pack.json";
import elfUrl from "@/ui/art/town/elf/atlas.webp";
import human from "@/ui/art/town/human/pack.json";
import humanUrl from "@/ui/art/town/human/atlas.webp";
import atlas from "@/ui/art/town-atlas.json";
import groundUrl from "@/ui/art/town-ground.webp";
import propsUrl from "@/ui/art/town-props.webp";
import { STAND_IN, spriteKey } from "@/shared/town.js";

export const PEOPLES: Record<string, { pack: any; url: string }> = {
  human: { pack: human, url: humanUrl },
  elf: { pack: elf, url: elfUrl },
  dwarf: { pack: dwarf, url: dwarfUrl },
  demon: { pack: demon, url: demonUrl },
  beastfolk: { pack: beastfolk, url: beastfolkUrl },
};
export const peopleOf = (race: unknown): string => (typeof race === "string" && PEOPLES[race] ? race : "human");

// the sprites in use: a people's own, and the human ones for whatever it cannot show with its own (mock, `usePeople`)
const packs = new Map<string, any>();
export function packOf(people: string): { people: string; name: Record<string, string>; gates: any; sprites: any[] } {
  const own = peopleOf(people);
  let pack = packs.get(own);
  if (pack) return pack;
  const mine = PEOPLES[own].pack;
  const drawn = new Set(mine.sprites.map((s: any) => s.kind));
  const covered = (kind: string) => drawn.has(kind) || ((STAND_IN as Record<string, string[]>)[kind] || []).some((k) => drawn.has(k));
  const borrowed = own === "human" ? [] : PEOPLES.human.pack.sprites.filter((s: any) => !covered(s.kind) && s.kind !== "bridge");
  pack = {
    people: own,
    name: mine.name,
    gates: mine.gates,
    sprites: [...mine.sprites.map((s: any) => ({ ...s, sheet: s.from, from: own })), ...borrowed.map((s: any) => ({ ...s, sheet: s.from, from: "human" }))],
  };
  packs.set(own, pack);
  return pack;
}

/** Whose figurine a person stands as: a people without its own townsfolk borrows the human ones, and their face follows. */
export function figurePeople(race: unknown, fig: string): string {
  const sprite = packOf(peopleOf(race)).sprites.find((s) => spriteKey(s) === fig);
  return sprite ? sprite.from : peopleOf(race);
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
function image(url: string): Promise<HTMLImageElement | null> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => {
        images.delete(url); // a failed load is tried again next time
        done(null);
      };
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}

export interface Art { pack: ReturnType<typeof packOf>; atlas: any; images: Record<string, HTMLImageElement>; ground: HTMLImageElement | null; props: HTMLImageElement | null }
/** Without pictures: the first frame, and what stays on screen if they cannot be loaded. */
export const bareArt = (people: string): Art => ({ pack: packOf(people), atlas, images: {}, ground: null, props: null });
export async function loadArt(people: string): Promise<Art> {
  const art = bareArt(people);
  const wanted = [...new Set(art.pack.sprites.map((s) => s.from as string))];
  const [ground, props, ...own] = await Promise.all([image(groundUrl), image(propsUrl), ...wanted.map((p) => image(PEOPLES[p].url))]);
  art.ground = ground;
  art.props = props;
  own.forEach((img, i) => {
    if (img) art.images[wanted[i]] = img;
  });
  return art;
}
