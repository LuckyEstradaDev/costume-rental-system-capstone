import {Button} from "@/components/ui/button";
import {OrderGarmentCardContent} from "./OrderGarmentCardContent";

export function GarmentSelectionCards<Key extends string | number>({cards, selected, onToggle, disabled}: {
  cards: {key: Key; unit: number; item: Parameters<typeof OrderGarmentCardContent>[0]["item"]}[];
  selected: Key[];
  onToggle: (key: Key) => void;
  disabled?: boolean;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {cards.map(({key, item, unit}) => (
        <li key={key} className="min-w-0">
          <Button type="button" variant="outline" shape="standard" aria-pressed={selected.includes(key)} disabled={disabled}
            className="h-full w-full flex-col items-stretch justify-start gap-0 overflow-hidden whitespace-normal p-0 text-left aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:ring-2 aria-pressed:ring-primary"
            onClick={() => onToggle(key)}>
            <OrderGarmentCardContent item={item} unit={unit} />
          </Button>
        </li>
      ))}
    </ul>
  );
}
