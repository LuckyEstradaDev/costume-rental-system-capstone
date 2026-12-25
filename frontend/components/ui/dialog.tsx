"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { motion, useReducedMotion } from "framer-motion"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { activateDialogPrimaryAction } from "./dialog-keyboard"
import { spring } from "@/components/motion/variants"
import { XIcon } from "lucide-react"
import * as styles from "./dialog-styles"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

const sidebarAnimation = "duration-400 [animation-timing-function:ease-in-out] data-open:animate-in motion-reduce:duration-150"

function DialogOverlay({
  className,
  sidebar = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & { sidebar?: boolean }) {
  const reduce = useReducedMotion()

  return (
    <DialogPrimitive.Overlay asChild {...props}>
      <motion.div
        data-slot="dialog-overlay"
        className={cn(
          styles.dialogOverlay,
          sidebar && cn(sidebarAnimation, "bg-black/50 data-open:fade-in-0 supports-backdrop-filter:backdrop-blur-none"),
          className
        )}
        initial={sidebar ? false : { opacity: 0 }}
        animate={sidebar ? undefined : { opacity: 1 }}
        transition={{ duration: reduce ? 0.15 : 0.25, ease: "easeOut" }}
      />
    </DialogPrimitive.Overlay>
  )
}

function DialogContent({
  className,
  children,
  overlayClassName,
  showCloseButton = true,
  placement = "center",
  onKeyDown,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  overlayClassName?: string
  showCloseButton?: boolean
  placement?: "center" | "right" | "fullscreen" | "viewport"
}) {
  const reduce = useReducedMotion()
  const isRight = placement === "right"
  const isViewport = placement === "viewport"
  const fullscreen = placement === "fullscreen" || isViewport

  return (
    <DialogPortal>
      <DialogOverlay sidebar={isRight} className={overlayClassName} />
      <DialogPrimitive.Content
        asChild
        onKeyDown={(event) => {
          onKeyDown?.(event)
          activateDialogPrimaryAction(event)
        }}
        {...props}
      >
        <motion.div
          data-slot="dialog-content"
          className={cn(
            styles.dialogSurface,
            isRight
              ? cn(sidebarAnimation, "inset-y-0 right-0 max-w-[40rem] overflow-y-auto rounded-l-xl border-l border-border p-5 shadow-lg overscroll-contain sm:p-6 motion-safe:data-open:slide-in-from-right motion-safe:data-closed:slide-out-to-right motion-reduce:data-open:fade-in-0 motion-reduce:data-closed:fade-out-0")
              : fullscreen
                ? isViewport ? styles.dialogViewport : styles.dialogLarge
                : styles.dialogCentered,
            className
          )}
          initial={isRight || fullscreen ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
          animate={isRight || fullscreen ? undefined : { opacity: 1, scale: 1, y: 0 }}
          transition={spring}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close data-slot="dialog-close" asChild>
              <Button
                variant="ghost"
                className={isViewport ? styles.dialogViewportClose : styles.dialogClose}
                size="icon-sm"
              >
                <XIcon
                />
                <span className="sr-only">Close</span>
              </Button>
            </DialogPrimitive.Close>
          )}
        </motion.div>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(styles.dialogHeader, className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        styles.dialogFooter,
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        styles.dialogTitle,
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        styles.dialogDescription,
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
