// A line of the talk window with its *actions* in italics and the words said in quotes marked as speech
// (src/lib/authorship.ts). The speech takes its own colour only where the stylesheet gives it one (a person's line).
import { authorPieces, speechPieces } from "@/lib/authorship";

function Spoken({ text }: { text: string }) {
  const parts = speechPieces(text);
  if (parts.every((s) => !s.speech)) return <>{text}</>;
  return <>{parts.map((s, i) => (s.speech ? <span key={i} className="km-speech">{s.text}</span> : <span key={i}>{s.text}</span>))}</>;
}

export function Said({ text }: { text: string }) {
  const pieces = authorPieces(text);
  if (pieces.every((p) => !p.act)) return <Spoken text={text} />;
  return <>{pieces.map((p, i) => (p.act ? <em key={i} className="km-act">{p.text}</em> : <Spoken key={i} text={p.text} />))}</>;
}
