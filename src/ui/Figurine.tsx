// A person as their figurine: one of their people's townsfolk from the town packs. Someone met in a street keeps the
// figurine they wore there (folk.fig); anyone else gets one by sex and calling, the same one every time.
import { sexOf } from "@/lib/portrait";
import { spriteKey } from "@/ui/town/iso.js";
import { PEOPLES, packOf } from "@/ui/town/packs";

// the trade a person of this rank stands as; anyone else as a townsman or townswoman
const CALLING: Record<string, string> = { lord: "noble", guildmaster: "merchant", head: "elder", bandit: "traveller", traveller: "traveller", fighter: "soldier" };

export function figurineOf(p: any, name: string, people: string): { sprite: any; url: string } | null {
  const folk = packOf(people).sprites.filter((s: any) => s.kind.startsWith("folk-"));
  let sprite: any = p.folk?.fig ? folk.find((s: any) => spriteKey(s) === p.folk.fig) : null;
  if (!sprite) {
    const sex = sexOf({ ...p, name });
    const fits = folk.filter((f: any) => f.sexes?.includes(sex));
    const kind = p.folk?.kind || CALLING[p.role] || (sex === "f" ? "woman" : "man");
    const list = fits.filter((f: any) => f.kind === `folk-${kind}`);
    const pool = list.length ? list : fits.length ? fits : folk;
    sprite = pool[[...String(p.id)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7) % pool.length];
  }
  return sprite ? { sprite, url: PEOPLES[sprite.from].url } : null;
}

/** `bust`: only the upper part, for an avatar. */
export function Figurine({ person, name, people, height = 56, bust }: { person: any; name: string; people: string; height?: number; bust?: boolean }) {
  const got = figurineOf(person, name, people);
  if (!got) return null;
  const { x, y, w } = got.sprite;
  const h = bust ? Math.round(got.sprite.h * 0.7) : got.sprite.h;
  // the box has the sprite's own shape, so nothing of the sheet around it shows
  return (
    <svg className="km-fig" width={(height * w) / h} height={height} viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true">
      <image href={got.url} />
    </svg>
  );
}
