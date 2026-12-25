"use client";

import Link from "next/link";
import {memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import type {Chart, ChartType, TooltipItem, TooltipModel} from "chart.js";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {canAccessAdminPath} from "@/features/admin-dashboard/permissions";
import {buildAdminOrderPath} from "@/lib/reference-path";

type ChartReferences = readonly (readonly (readonly string[])[])[];

type TooltipOptions = {
  enabled: false;
  external: (context: {
    chart: Pick<Chart, "height" | "width">;
    tooltip: Pick<TooltipModel<ChartType>, "opacity" | "body" | "title" | "caretX" | "caretY"> & {
      dataPoints: Pick<TooltipItem<ChartType>, "datasetIndex" | "dataIndex" | "formattedValue">[];
    };
  }) => void;
};

const ReferenceChart = memo(function ReferenceChart({render, tooltip}: {
  render: (options: TooltipOptions) => ReactNode;
  tooltip: TooltipOptions;
}) {
  return render(tooltip);
});

interface HoveredPoint {
  source: ChartReferences;
  key: string;
  title: string;
  groups: {label: string; references: readonly string[]}[];
  left: number;
  top: number;
  width: number;
  above: boolean;
}

export function ChartReferenceTooltip({
  references,
  children,
}: {
  references: ChartReferences;
  children: (options: TooltipOptions) => ReactNode;
}) {
  const {user} = useAuth();
  const canOpenDetails = canAccessAdminPath(user?.role, "/admin/orders");
  const [hovered, setHovered] = useState<HoveredPoint | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const pointer = useRef<{x: number; y: number} | null>(null);
  const overPopup = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);

  const cancelHide = useCallback(() => {
    window.clearTimeout(hideTimer.current);
  }, []);

  useEffect(() => cancelHide, [cancelHide]);

  const scheduleHide = useCallback(() => {
    cancelHide();
    if ((popup.current && overPopup.current) || popup.current?.contains(document.activeElement)) return;

    hideTimer.current = window.setTimeout(() => setHovered(null), 200);
  }, [cancelHide]);

  const external = useCallback<TooltipOptions["external"]>(({chart, tooltip}) => {
    if (!tooltip.opacity || !tooltip.dataPoints?.length) {
      scheduleHide();
      return;
    }

    cancelHide();
    if ((popup.current && overPopup.current) || popup.current?.contains(document.activeElement)) return;

    const key = tooltip.dataPoints.map(({datasetIndex, dataIndex}) => datasetIndex + ":" + dataIndex).join(",");
    const groups = tooltip.dataPoints.map(({datasetIndex, dataIndex, formattedValue}, i) => ({
      label: tooltip.body[i]?.lines.join(" ") || formattedValue,
      references: references[datasetIndex]?.[dataIndex] ?? [],
    }));

    const {x, y} = pointer.current ?? {x: tooltip.caretX, y: tooltip.caretY};
    const width = Math.min(256, chart.width);
    const left = x + width + 4 <= chart.width ? x + 4 : Math.max(0, x - width - 4);
    const above = y > chart.height / 2;

    setHovered((current) => current?.key === key && current.source === references
      ? current
      : {source: references, key, title: tooltip.title.join(" "), groups, left, top: y + (above ? 8 : -8), width, above},
    );
  }, [references, cancelHide, scheduleHide]);

  const tooltip = useMemo<TooltipOptions>(() => ({enabled: false, external}), [external]);

  return (
    <div
      className="relative h-full w-full"
      onPointerMoveCapture={(event) => {
        if (!(event.target instanceof HTMLCanvasElement)) return;
        overPopup.current = false;
        const bounds = event.target.getBoundingClientRect();
        pointer.current = {x: event.clientX - bounds.left, y: event.clientY - bounds.top};
      }}
      onPointerLeave={() => {
        pointer.current = null;
        overPopup.current = false;
        scheduleHide();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          overPopup.current = false;
          setHovered(null);
        }
      }}
    >
      <ReferenceChart render={children} tooltip={tooltip} />
      {hovered?.source === references && (
        <div
          ref={popup}
          role="group"
          aria-label={hovered.title || "Chart values"}
          className="absolute z-20 max-h-48 space-y-2 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-2 text-sm text-popover-foreground shadow-md"
          style={{
            left: hovered.left,
            top: hovered.top,
            width: hovered.width,
            transform: hovered.above ? "translateY(-100%)" : undefined,
          }}
          onPointerEnter={() => {
            overPopup.current = true;
            cancelHide();
          }}
          onPointerLeave={() => {
            overPopup.current = false;
            scheduleHide();
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget) && !overPopup.current) setHovered(null);
          }}
        >
          {hovered.title && <p className="font-semibold">{hovered.title}</p>}
          {hovered.groups.map((group, i) => (
            <div key={i}>
              <p className="font-medium">{group.label}</p>
              {group.references.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {group.references.map((reference) => {
                    const href = canOpenDetails ? buildAdminOrderPath(reference) : "";
                    return (
                      <li key={reference}>
                        {href ? (
                          <Link href={href} prefetch={false} className="block rounded px-1 py-0.5 text-primary underline hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
                            {reference}
                          </Link>
                        ) : <span className="block px-1 py-0.5">{reference}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
