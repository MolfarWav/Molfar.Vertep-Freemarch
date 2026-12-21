// A line the player writes may carry an action between paired asterisks: `*bows* Good day.` (P01 of).
// The model still gets the line as written (the asterisk is the usual way a roleplay line says "this is an action");
// the page shows each action in italics so the player sees what they wrote. An unpaired asterisk stays as it is.
export interface Piece { act: boolean; text: string }

/** The line cut into its spoken and acted pieces, in order. Empty pieces are dropped. */
export function authorPieces(text: string): Piece[] {
  const out: Piece[] = [];
  for (const part of String(text).split(/(\*[^*\n]+\*)/)) {
    if (!part) continue;
    out.push(/^\*[^*\n]+\*$/.test(part) ? { act: true, text: part.slice(1, -1).trim() } : { act: false, text: part });
  }
  return out.filter((p) => p.text);
}

// A person's reply is roleplay prose: narration and *actions* around the words said aloud in quotes. The page shows
// those words in their own colour so the speech stands out of the prose. Straight, curly, angle
// and low-high quotes count; a quote left open, or one that runs across a line break, stays plain.
export interface Spoken { speech: boolean; text: string }
const QUOTE = /("[^"\n]+"|“[^”\n]+”|«[^»\n]+»|„[^“”\n]+[“”])/;

/** A piece cut into the words said in quotes (quote marks kept) and the rest, in order. Empty pieces are dropped. */
export function speechPieces(text: string): Spoken[] {
  // split() with one capture group puts the quoted parts at the odd places
  return String(text).split(QUOTE).map((part, i) => ({ speech: i % 2 === 1, text: part })).filter((s) => s.text);
}
