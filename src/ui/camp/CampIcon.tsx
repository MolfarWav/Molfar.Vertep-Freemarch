// A painted camp icon (the atlas `src/ui/art/camp/icons.webp`, cut by scripts/camp-art.py from sheet C4 of
// the art notes). An id with no picture draws nothing, so a missing icon never breaks a button.
import atlas from "@/ui/art/camp/icons.json";
import url from "@/ui/art/camp/icons.webp";

export function CampIcon({ id, size = 24 }: { id: string; size?: number }) {
  const at = (atlas.icons as Record<string, number[]>)[id];
  if (!at) return null;
  const k = size / atlas.cell, sheet = atlas.cell * 4 * k;
  return (
    <span
      className="camp-icon"
      aria-hidden="true"
      style={{ width: size, height: size, backgroundImage: `url(${url})`, backgroundSize: `${sheet}px ${sheet}px`, backgroundPosition: `-${at[0] * k}px -${at[1] * k}px` }}
    />
  );
}
