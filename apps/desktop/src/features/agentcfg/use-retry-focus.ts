import { useEffect, useRef } from "react";

/**
 * Try again removes the button that was pressed, and the read ends with either the list or a new
 * error with a new button. The focus then goes to the first button of the panel: the list's first
 * control, or the new Try again. `settled` is false while the read runs.
 */
export function useRetryFocus(settled: boolean) {
  const holder = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!settled || !asked.current) return;
    asked.current = false;
    holder.current?.querySelector<HTMLElement>("button")?.focus();
  }, [settled]);
  return {
    holder,
    /** Call when Try again is pressed, before the read starts. */
    askFocus: () => {
      asked.current = true;
    },
  };
}
