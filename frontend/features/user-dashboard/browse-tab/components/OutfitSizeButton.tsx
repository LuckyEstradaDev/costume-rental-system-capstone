import {formatSizeLabel} from "@/lib/size";
import {cn} from "@/lib/utils";

export function OutfitSizeButton({size, selected, available, onSelect}: {
  size: string;
  selected: boolean;
  available: boolean;
  onSelect: () => void;
}) {
  const label = formatSizeLabel(size || "No size");
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!available}
      aria-label={`Size ${label}${available ? "" : ", sold out"}`}
      aria-pressed={selected && available}
      className={cn(
        "size-12 rounded-xl border text-sm font-semibold transition-all duration-200",
        available
          ? "cursor-pointer border-primary hover:bg-primary-hover hover:text-primary-foreground"
          : "cursor-not-allowed border-border bg-muted/50 text-muted-foreground",
        available && (selected ? "bg-primary text-primary-foreground" : "bg-background text-primary"),
      )}
    >
      {label}
    </button>
  );
}
