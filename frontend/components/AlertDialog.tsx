import {useId, useRef, useState} from "react";
import {Checkbox} from "@/components/ui/checkbox";
import {Loader2} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function AlertDialogComponent({
  children,
  action,
  isLoading,
  title = "Are you absolutely sure?",
  description = "This action cannot be undone.",
  actionLabel = "Continue",
  content,
  confirmationLabel,
  cancelLabel = "Cancel",
  fullscreen = false,
  actionDisabled = false,
}: {
  children: React.ReactNode;
  action: () => void | Promise<void>;
  isLoading?: boolean;
  title?: string;
  description?: string;
  actionLabel?: string;
  content?: React.ReactNode;
  confirmationLabel?: string;
  cancelLabel?: string;
  fullscreen?: boolean;
  actionDisabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const confirmationId = useId();
  const actionInFlight = useRef(false);
  const busy = Boolean(isLoading) || isWorking;
  const cannotConfirm = busy || actionDisabled || Boolean(confirmationLabel && !accepted);

  const handleAction = async (event: React.MouseEvent<HTMLButtonElement>) => {
    // Radix auto-closes the dialog from a composed click handler that bails out
    // when default is prevented. Keeping it open makes the working state visible
    // and, together with `busy`, guarantees the action can only run once.
    event.preventDefault();
    if (cannotConfirm || actionInFlight.current) return;

    actionInFlight.current = true;
    setIsWorking(true);
    try {
      await action();
      setOpen(false);
    } catch (error) {
      // Stay open: the caller surfaces an error toast and the user can retry.
      console.error(error);
    } finally {
      actionInFlight.current = false;
      setIsWorking(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    // Blocks every close request (Cancel, Esc, outside click) while working.
    if (!nextOpen && (busy || actionInFlight.current)) return;
    setAccepted(false);
    setOpen(nextOpen);
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent fullscreen={fullscreen} showCloseButton={!busy}
        className={fullscreen ? "overflow-hidden" : content ? "sm:max-w-3xl" : undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {fullscreen && content ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{content}</div>
        ) : content}
        <AlertDialogFooter className={confirmationLabel ? "items-center border-t border-border pt-4" : undefined}>
          {confirmationLabel && (
            <div className="flex min-w-0 basis-full items-start gap-3 pb-2 sm:basis-0 sm:flex-1 sm:pb-0 sm:pr-3">
              <Checkbox
                id={confirmationId}
                checked={accepted}
                disabled={busy}
                onCheckedChange={(checked) => setAccepted(checked === true)}
                className="mt-0.5"
              />
              <label htmlFor={confirmationId} className="cursor-pointer text-sm font-medium leading-relaxed text-foreground">
                {confirmationLabel}
              </label>
            </div>
          )}
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction onClick={handleAction} disabled={cannotConfirm}>
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Processing
              </>
            ) : (
              actionLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
