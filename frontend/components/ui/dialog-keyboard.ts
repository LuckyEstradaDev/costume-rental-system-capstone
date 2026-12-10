import type {KeyboardEvent} from "react";

const dialogContent = '[data-slot="dialog-content"], [data-slot="alert-dialog-content"]';
const primaryAction =
  '[data-slot="alert-dialog-action"], [data-slot="dialog-footer"] button:is([type="submit"], [data-variant="default"])';
const interactiveControl =
  'button, a[href], textarea, select, [contenteditable], [role="button"], [role="combobox"], [role="checkbox"], [role="radio"], [role="slider"], input[type="checkbox"], input[type="radio"], input[type="range"], input[type="file"]';

export function activateDialogPrimaryAction(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.key !== "Enter" || event.defaultPrevented || event.nativeEvent.isComposing ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    !(event.target instanceof HTMLElement)
  ) return;

  const {currentTarget, target} = event;
  if (target.closest(dialogContent) !== currentTarget) return;

  const action = Array.from(currentTarget.querySelectorAll<HTMLElement>(primaryAction))
    .find((element) => element.closest(dialogContent) === currentTarget);
  if (!action) return;

  if (target.closest(interactiveControl)) {
    if (event.repeat && action.contains(target)) event.preventDefault();
    return;
  }

  event.preventDefault();
  if (!event.repeat && !action.matches(':disabled, [aria-disabled="true"]')) {
    action.click();
  }
}
