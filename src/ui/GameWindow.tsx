// A window of its own over the game: a talk, a person's sheet, the guild's board, the More menu. Escape, a tap on the shade
// and the phone's back gesture close it, Tab stays inside, and focus goes back to the button that opened it
// (src/lib/use-dialog.ts, which every other window over the game uses too).
import { useRef, type ReactNode } from "react";
import { useDialog } from "@/lib/use-dialog";

export function GameWindow({ label, className, shade = "km-window", onClose, children }: { label: string; className: string; shade?: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // something inside that takes Escape for itself (the card of one thing) stops it before it gets to the window
  useDialog(box, onClose);
  return (
    <div className={`km-modal ${shade}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={className} role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
