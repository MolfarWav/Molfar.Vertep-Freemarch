// A window of its own over the game: a person's sheet and the guild's board. Escape, a tap on the shade and the
// phone's back gesture close it, and focus goes back to the button that opened it. The shell's own Escape handlers
// stand aside while one is open (App.tsx).
import { useEffect, useRef, type ReactNode } from "react";
import { useBackClose } from "@/lib/use-back-close";

export function GameWindow({ label, className, onClose, children }: { label: string; className: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useBackClose(true, () => close.current());
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // something inside that takes Escape for itself (the card of one thing) stops it before it gets here
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="km-modal km-window" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={className} role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
