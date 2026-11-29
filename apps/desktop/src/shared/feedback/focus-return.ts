import { useRef } from "react";
import { focusLost } from "../hooks/use-page-focus.ts";

/** The app shell's content region: focusable, and never in the Tab order. */
const CONTENT_REGION = "app-content";

/**
 * A dialog opened from state has no Trigger, so Radix has no element to give the focus back to and it falls
 * to the page body when the dialog closes (#4855). `remember` (for `onOpenAutoFocus`) notes what held the
 * focus as the dialog opens; `restore` (for `onCloseAutoFocus`) puts it back. When that element is gone (the
 * confirmed action removed it, or disabled it) the focus goes to the content region instead. A focus that a choice already
 * moved to a live element is left alone.
 */
export function useFocusReturn() {
  const opener = useRef<Element | null>(null);
  return {
    remember() {
      opener.current = document.activeElement;
    },
    restore(event: Event) {
      const from = opener.current;
      const usable = from instanceof HTMLElement && from.isConnected && from !== document.body;
      if (!usable && focusLost()) {
        // Nothing of ours to give back: Radix returns it to a Trigger when the dialog has one. Whatever is
        // left lost after that goes to the content region.
        queueMicrotask(() => {
          if (focusLost()) document.getElementById(CONTENT_REGION)?.focus();
        });
        return;
      }
      event.preventDefault();
      if (!focusLost()) return;
      if (usable) from.focus();
      // The opener may be there but unable to take it (disabled while its action runs).
      if (focusLost()) document.getElementById(CONTENT_REGION)?.focus();
    },
  };
}
