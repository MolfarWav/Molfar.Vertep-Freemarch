// A small popup over the screen, opened from a button: a portal into the body (a card with a filter would trap a fixed
// layer inside itself), closed by its button, a tap beside it or Escape, which closes only the popup.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { translate as t } from "@/lib/i18n";

export function InfoPopup({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return createPortal(
    <div className="km-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div className={`km-dialog info-popup${className ? ` ${className}` : ""}`} ref={box} tabIndex={-1}>
        <h3 className="info-popup-head">{title}<button type="button" className="link" onClick={onClose}>{t("plate.close")}</button></h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}
