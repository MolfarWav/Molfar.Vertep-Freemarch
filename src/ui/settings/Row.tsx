// One row of the settings window: what it is and what it does on the left, the control on the right (under it when narrow).
import type { ReactNode } from "react";

export function Row({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-what"><strong>{title}</strong>{note && <span className="km-sub">{note}</span>}</div>
      {children}
    </div>
  );
}

export function Seg<T extends string | number>({ label, value, options, disabled, onPick }: { label: string; value: T | null; options: { id: T; text: string }[]; disabled?: boolean; onPick: (v: T) => void }) {
  return (
    <div className="km-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className={`btn${value === o.id ? " on" : ""}`} aria-pressed={value === o.id} disabled={disabled} onClick={() => onPick(o.id)}>
          {o.text}
        </button>
      ))}
    </div>
  );
}
