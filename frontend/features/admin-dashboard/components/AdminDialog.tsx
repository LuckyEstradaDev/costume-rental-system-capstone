import type {ReactNode} from "react";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {cn} from "@/lib/utils";

/** One width ladder for every admin modal. */
export const ADMIN_DIALOG_WIDTHS = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-xl",
  "2xl": "sm:max-w-2xl",
  "3xl": "sm:max-w-3xl",
} as const;

export type AdminDialogWidth = keyof typeof ADMIN_DIALOG_WIDTHS;

interface AdminDialogContentProps
  extends React.ComponentProps<typeof DialogContent> {
  width?: AdminDialogWidth;
  fullscreen?: boolean;
}

/**
 * The shared admin modal shell. Every admin dialog uses this so the frame,
 * scroll behaviour and height cap are identical; only the width varies by how
 * much content the form holds.
 */
export function AdminDialogContent({
  width = "md",
  fullscreen = false,
  className,
  ...props
}: AdminDialogContentProps) {
  return (
    <DialogContent
      placement={fullscreen ? "fullscreen" : "center"}
      className={cn(
        "flex flex-col gap-0 overflow-hidden p-0 sm:p-0",
        fullscreen
          ? "[&_[data-slot=dialog-header]]:mx-auto [&_[data-slot=dialog-header]]:w-full [&_[data-slot=dialog-header]]:max-w-5xl [&_[data-slot=admin-dialog-body]]:mx-auto [&_[data-slot=admin-dialog-body]]:w-full [&_[data-slot=admin-dialog-body]]:max-w-5xl [&_[data-slot=dialog-footer]]:mx-auto [&_[data-slot=dialog-footer]]:w-full [&_[data-slot=dialog-footer]]:max-w-5xl"
          : ADMIN_DIALOG_WIDTHS[width],
        className,
      )}
      {...props}
    />
  );
}

interface AdminDialogHeaderProps {
  title: string;
  description?: string;
  className?: string;
  children?: ReactNode;
}

export function AdminDialogHeader({
  title,
  description,
  className,
  children,
}: AdminDialogHeaderProps) {
  return (
    <DialogHeader
      className={cn(
        "shrink-0 px-5 pb-3 pt-5 pr-14 sm:px-6 sm:pt-6 sm:pr-14",
        className,
      )}
    >
      <DialogTitle>{title}</DialogTitle>
      {description && <DialogDescription>{description}</DialogDescription>}
      {children}
    </DialogHeader>
  );
}

type AdminDialogBodyProps = React.ComponentProps<"div">;

/** Shared scrollable dialog body. */
export function AdminDialogBody({className, ...props}: AdminDialogBodyProps) {
  return (
    <div
      data-slot="admin-dialog-body"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3 sm:px-6", className)}
      {...props}
    />
  );
}

type AdminDialogFooterProps = React.ComponentProps<typeof DialogFooter>;

/** Shared dialog footer: full-bleed hairline rule with right-aligned actions. */
export function AdminDialogFooter({className, ...props}: AdminDialogFooterProps) {
  return (
    <DialogFooter
      className={cn(
        "shrink-0 px-5 pb-5 pt-3 sm:px-6 sm:pb-6",
        className,
      )}
      {...props}
    />
  );
}
