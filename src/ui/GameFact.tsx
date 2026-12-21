// What a building or a place offers, as a game shows it ("the info texts in all buildings should look
// like a real game's"): an inset strip with an icon, the facts as short chips, a flavour line and a warning when the
// party cannot do it now. The long sentence it replaces stays as the strip's hover text.
import type { IconName } from "@/ui/icons";
import { Icon } from "@/ui/icons";

export type Fact = { icon: IconName; text: string };

export function GameFact({ icon, facts = [], line, warn, title }: { icon: IconName; facts?: Fact[]; line?: string; warn?: string; title?: string }) {
  return (
    <div className="gf" title={title}>
      <span className="gf-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <div className="gf-body">
        {facts.length > 0 && (
          <ul className="gf-facts">
            {facts.map((f) => (
              <li key={f.text} className="gf-chip"><Icon name={f.icon} size={14} line /><span>{f.text}</span></li>
            ))}
          </ul>
        )}
        {line && <p className="gf-line">{line}</p>}
        {warn && <p className="gf-warn">{warn}</p>}
      </div>
    </div>
  );
}
