import { useEffect, useRef, useState } from "react";

/**
 * Try again removes the button that was pressed, and the read ends with either the list or a new
 * error with a new button. The focus then goes to the button of an error that is still there, else to
 * the first enabled button of the panel: the list's first control. The effect runs once per finished retry, so it also holds when the
 * panel already had data (a refetch after a save) and the read fails again.
 */
export function useRetryFocus() {
  const holder = useRef<HTMLDivElement>(null);
  const [finished, setFinished] = useState(0);
  useEffect(() => {
    if (finished === 0) return;
    // A panel with no enabled button left (every read answered, or the rest disabled) takes the focus itself when it is focusable (`tabIndex={-1}`).
    const panel = holder.current;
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
