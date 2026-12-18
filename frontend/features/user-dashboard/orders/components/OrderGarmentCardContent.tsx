import {OrderImage} from "./OrderImage";

export function OrderGarmentCardContent({item, unit}: {
  item: {name: string; category?: string; color: string; size: string; imageURL?: string};
  unit?: number;
}) {
  return (
    <>
      <span className="relative block aspect-[4/3] bg-muted">
        <OrderImage src={item.imageURL} alt="" fill sizes="(max-width: 640px) 45vw, 240px"
          className="object-cover" />
      </span>
      <span className="grid gap-1 p-3 sm:p-4">
        <span className="break-words text-base font-semibold">{item.name}</span>
        {item.category && <span className="text-sm font-normal text-muted-foreground">{item.category}</span>}
        <span className="text-sm font-normal text-muted-foreground">Color: {item.color}</span>
        <span className="text-sm font-normal text-muted-foreground">Size: {item.size}</span>
        {unit !== undefined && <span className="text-sm font-medium">Item #{unit}</span>}
      </span>
    </>
  );
}
