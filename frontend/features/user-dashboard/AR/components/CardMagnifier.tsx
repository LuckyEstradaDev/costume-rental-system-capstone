import type {FramePoint, MeasurementFrame} from "../lib/measurementFrame";

export function CardMagnifier({frame, point}: {frame: MeasurementFrame; point: FramePoint}) {
  const crop = Math.min(frame.width, frame.height) / 5;
  const x = point.x - crop / 2;
  const y = point.y - crop / 2;
  const crosshair = crop / 12;
  return (
    <svg
      aria-hidden="true"
      viewBox={`${x} ${y} ${crop} ${crop}`}
      className="pointer-events-none absolute top-2 left-[max(0.5rem,env(safe-area-inset-left))] z-10 size-[min(28vw,28dvh,8rem)] max-h-[45%] max-w-[45%] rounded-lg border-2 border-white bg-black shadow-lg"
    >
      <image href={frame.image} width={frame.width} height={frame.height} />
      <path d={`M ${point.x - crosshair} ${point.y} h ${crosshair * 2} M ${point.x} ${point.y - crosshair} v ${crosshair * 2}`}
        stroke="#34d399" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
