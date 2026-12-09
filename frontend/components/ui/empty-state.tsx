"use client";

import {useLayoutEffect, useRef} from "react";
import type {LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  className?: string;
};

export function EmptyState({icon: Icon, title, className}: EmptyStateProps) {
  const stateRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const state = stateRef.current;
    if (!state) return;

    const main = state.closest("main");
    const measure = () => {
      let bottomPadding = 0;
      for (let parent = state.parentElement; parent && main?.contains(parent); parent = parent.parentElement) {
        bottomPadding += Number.parseFloat(getComputedStyle(parent).paddingBottom) || 0;
      }
      const offset = state.getBoundingClientRect().top + window.scrollY + bottomPadding;
      state.style.setProperty("--empty-state-offset", `${Math.max(0, offset)}px`);
    };

    measure();
    const observer = new ResizeObserver(measure);
    if (main) observer.observe(main);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <div
      ref={stateRef}
      role="status"
      className={cn(
        "flex min-h-[max(0px,calc(100dvh-var(--empty-state-offset,50dvh)))] w-full flex-col items-center justify-center gap-3 px-4 py-12 text-center",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-8 text-muted-foreground/70" strokeWidth={1.5} />
      <p className="text-[1.375rem] font-semibold text-muted-foreground">{title}</p>
    </div>
  );
}
