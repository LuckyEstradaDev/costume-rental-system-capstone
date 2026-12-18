import type {MeasurementFrame} from "../lib/measurementFrame";

export type MagnifierPosition = {
  cornerX: 0 | 1;
  cornerY: 0 | 1;
  left: boolean;
  top: boolean;
};

export function CardMagnifier({frame, outline, position}: {
  frame: MeasurementFrame;
  outline: {x: number; y: number; width: number; height: number};
  position: MagnifierPosition;
}) {
  const crop = Math.min(frame.width, frame.height) / 5;
  const x = outline.x + outline.width * position.cornerX - crop / 2;
  const y = outline.y + outline.height * position.cornerY - crop / 2;

  return (
    <svg
      aria-hidden="true"
      viewBox={`${x} ${y} ${crop} ${crop}`}
      className="pointer-events-none absolute z-10 m-2 size-[min(28vw,28dvh,8rem)] max-h-[45%] max-w-[45%] rounded-lg border-2 border-white bg-black shadow-lg"
      style={{left: position.left ? 0 : "auto", right: position.left ? "auto" : 0,
        top: position.top ? 0 : "auto", bottom: position.top ? "auto" : 0}}
    >
      <image href={frame.image} width={frame.width} height={frame.height} />
      <rect {...outline} fill="none" stroke="#34d399" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
