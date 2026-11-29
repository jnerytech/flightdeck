import { useEffect, useRef, useState } from "react";

/** The controls a person moves to on purpose; a container that took the focus when the pressed button left is not one. */
const MOVED_ON_TO = [
  "input",
  "textarea",
  "select",
  "button",
  "a[href]",
  "[contenteditable]",
  ...[
    "combobox",
    "textbox",
    "searchbox",
    "menuitem",
    "tab",
    "option",
    "switch",
    "checkbox",
    "radio",
  ].map((role) => `[role=${role}]`),
].join(", ");

/**
 * Try again removes the button that was pressed, and the read ends with either the list or a new
 * error with a new button. The focus then goes to the button of an error that is still there, else to
 * the first enabled button of the panel: the list's first control. The effect runs once per finished retry, so it also holds when the
 * panel already had data (a refetch after a save) and the read fails again. A focus the person moved to
 * another control outside the panel meanwhile is left alone; the pressed button itself is not.
 */
export function useRetryFocus() {
  const holder = useRef<HTMLDivElement>(null);
  const [finished, setFinished] = useState(0);
  /** What had the focus when the retry started: the pressed button, which may still be mounted. */
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    if (finished === 0) return;
    // A panel with no enabled button left (every read answered, or the rest disabled) takes the focus itself when it is focusable (`tabIndex={-1}`).
    const panel = holder.current;
    // The person went on to another field outside the panel while the read ran: that focus is theirs.
    const now = document.activeElement;
    if (now?.matches(MOVED_ON_TO) && now !== pressed.current && !panel?.contains(now)) return;
    (
      panel?.querySelector<HTMLElement>("[role=alert] button:not(:disabled)") ??
      panel?.querySelector<HTMLElement>("button:not(:disabled)") ??
      panel
    )?.focus();
  }, [finished]);
  return {
    holder,
    /**
     * Runs the read that Try again asked for and, once it is over (it threw or not), moves the focus
     * (#4827). A read that throws is reported once, to the console the app log forwards: the callers
     * write `void retry(...)`, so a rethrow would be an unhandled rejection (#4843).
     */
    retry: async (read: () => Promise<void>) => {
      pressed.current = document.activeElement;
      try {
        await read();
      } catch (error) {
        console.error("Try again failed:", String(error));
      } finally {
        setFinished((n) => n + 1);
      }
    },
  };
}
