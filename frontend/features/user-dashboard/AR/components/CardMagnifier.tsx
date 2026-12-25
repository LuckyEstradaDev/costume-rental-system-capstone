import type {MeasurementFrame} from "../lib/measurementFrame";

export type CardCorner = {
  cornerX: 0 | 1;
  cornerY: 0 | 1;
};

export function CardMagnifier({frame, outline, corner}: {
  frame: MeasurementFrame;
  outline: {x: number; y: number; width: number; height: number};
  corner: CardCorner;
}) {
  const crop = Math.min(frame.width, frame.height) / 5;
  const x = outline.x + outline.width * corner.cornerX - crop / 2;
  const y = outline.y + outline.height * corner.cornerY - crop / 2;

  return (
    <svg
      aria-hidden="true"
      viewBox={`${x} ${y} ${crop} ${crop}`}
      className="pointer-events-none absolute top-2 left-[max(0.5rem,env(safe-area-inset-left))] z-10 size-[min(28vw,28dvh,8rem)] max-h-[45%] max-w-[45%] rounded-lg border-2 border-white bg-black shadow-lg"
    >
      <image href={frame.image} width={frame.width} height={frame.height} />
      <rect {...outline} fill="none" stroke="#34d399" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
