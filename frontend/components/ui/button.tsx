import * as React from "react";
import {cva, type VariantProps} from "class-variance-authority";
import {Slot} from "radix-ui";
import {Loader2} from "lucide-react";

import {cn} from "@/lib/utils";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition duration-150 outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:active:translate-y-px motion-safe:active:scale-[0.97] active:duration-75 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-muted",
        field: "border-border bg-background text-foreground dark:border-input dark:bg-input/30",
        filter: "relative border-border bg-white text-[#40251F] hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input aria-expanded:after:pointer-events-none aria-expanded:after:absolute aria-expanded:after:top-full aria-expanded:after:right-0 aria-expanded:after:h-[calc(min(80dvh,24rem)_+_1rem)] aria-expanded:after:w-px",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary-hover aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-md px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-md px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-md in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-md in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  shape = "pill",
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    shape?: "pill" | "standard";
    /** Disables the button and displays its processing state. */
    loading?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";
  const usePillShape = shape === "pill" && !size?.startsWith("icon") && variant !== "field" && variant !== "filter";

  // The spinner is skipped for `asChild` so Slot still receives exactly one child.
  const content =
    loading && !asChild ? (
      <>
        <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
        <span className={size?.startsWith("icon") ? "sr-only" : undefined}>Processing</span>
      </>
    ) : (
      children
    );

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      className={cn(
        buttonVariants({variant, size}),
        usePillShape && "[&:not([data-slot$=menu-trigger],[data-slot=popover-trigger],[aria-pressed],[aria-expanded]:not([data-slot$=dialog-trigger]))]:rounded-full",
        className,
      )}
      disabled={loading || disabled}
      {...props}
    >
      {content}
    </Comp>
  );
}

export {Button, buttonVariants};
