import { useEffect, useRef, useState } from "react";

/**
 * Try again removes the button that was pressed, and the read ends with either the list or a new
 * error with a new button. The focus then goes to the first button of the panel: the list's first
 * control, or the new Try again. The effect runs once per finished retry, so it also holds when the
 * panel already had data (a refetch after a save) and the read fails again.
 */
export function useRetryFocus() {
  const holder = useRef<HTMLDivElement>(null);
  const [finished, setFinished] = useState(0);
  useEffect(() => {
    if (finished === 0) return;
    holder.current?.querySelector<HTMLElement>("button")?.focus();
  }, [finished]);
  return {
    holder,
    /** Runs the read that Try again asked for and, once it is over, moves the focus. */
    retry: async (read: () => Promise<void>) => {
      await read();
      setFinished((n) => n + 1);
    },
  };
}
