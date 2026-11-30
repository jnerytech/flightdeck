import { type ReactNode, useEffect, useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/i18n/context";
import { useFocusReturn } from "./focus-return.ts";

/**
 * In-app confirmation (never `window.confirm`, which blocks the webview): an AlertDialog with
 * focus trapped, Esc to cancel, and the confirming button named for what it does (red when it
 * cannot be undone).
 */
export function ConfirmDialog(
  props: Readonly<{
    message: string;
    warning?: string | null;
    /** The verb of the confirming button ("Remover host", "Encerrar sessão"…). */
    confirmLabel: string;
    /** The confirming button is red: what it does cannot be undone. */
    destructive?: boolean;
    /** What the person reads before confirming, below the message (lists, a choice). */
    children?: ReactNode;
    /** The confirming button is off: nothing to do yet, or a choice is still to be made. */
    confirmDisabled?: boolean;
    onConfirm(): void;
    onCancel(): void;
    /**
     * The dialog closed: where the focus goes. Left out, it returns to the control that held it when the
     * dialog opened, or to the content region when confirming removed that control (#4855). `confirmed` tells a
     * confirmation from a cancel, since only a confirmation may have taken the opener away.
     */
    onRestoreFocus?(confirmed: boolean): void;
  }>,
) {
  const t = useT();
  // The action closes the dialog too: only a close that was not a confirmation is a cancel.
  const confirmed = useRef(false);
  // A caller may keep the dialog open after a confirmation, off while the work goes on (`confirmDisabled`): a
  // device that declines to sign leaves it open and on again. Cancel and Esc must then cancel, not be read as the
  // end of that confirmation; while the work runs they stay inert, so a cancel never hides an action under way (#5421).
  useEffect(() => {
    if (!props.confirmDisabled) confirmed.current = false;
  }, [props.confirmDisabled]);
  const focus = useFocusReturn();
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !confirmed.current) props.onCancel();
      }}
    >
      <AlertDialogContent
        onOpenAutoFocus={focus.remember}
        onCloseAutoFocus={(event) => {
          if (!props.onRestoreFocus) return focus.restore(event);
          event.preventDefault();
          props.onRestoreFocus(confirmed.current);
        }}
      >
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle>{props.confirmLabel}</AlertDialogTitle>
          <AlertDialogDescription className="min-w-0 break-words">
            {props.message}
          </AlertDialogDescription>
          {props.warning && (
            <p className="min-w-0 wrap-anywhere text-sm text-status-needs-you">{props.warning}</p>
          )}
        </AlertDialogHeader>
        {props.children}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant={props.destructive ? "destructive" : "default"}
            disabled={props.confirmDisabled}
            onClick={() => {
              confirmed.current = true;
              props.onConfirm();
            }}
          >
            {props.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
