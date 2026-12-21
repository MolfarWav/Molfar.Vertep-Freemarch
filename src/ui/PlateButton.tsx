// The painted wood button with an icon (.plate-btn in plates.css): the place card, the town's building window and the
// rows of people use it.
import { Icon, type IconName } from "@/ui/icons";

export function PlateButton({ icon, label, onClick, cta, disabled, title }: { icon: IconName; label: string; onClick: () => void; cta?: boolean; disabled?: boolean; title?: string }) {
  return (
    <button type="button" className={`btn plate-btn${cta ? " cta" : ""}`} disabled={disabled} title={title} onClick={onClick}>
      <Icon name={icon} size={18} line />
      <span>{label}</span>
    </button>
  );
}
