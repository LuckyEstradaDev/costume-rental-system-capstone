import type {ReactNode} from "react";

type CheckoutInstruction = {
  title: string;
  description: ReactNode;
};

export function CheckoutInstructions({
  title,
  instructions,
}: {
  title: string;
  instructions: CheckoutInstruction[];
}) {
  return (
    <section className="min-w-0 space-y-4 rounded-lg border border-amber-400 bg-amber-100 p-4 text-amber-950 sm:p-5">
      <h2 className="text-xl font-semibold">{title}</h2>
      <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed">
        {instructions.map(({title: itemTitle, description}) => (
          <li key={itemTitle}>{description}</li>
        ))}
      </ul>
    </section>
  );
}
