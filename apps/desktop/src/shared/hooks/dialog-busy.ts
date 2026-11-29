import { createContext, useContext, useEffect } from "react";

/** A dialog that can be told its form has work in flight, so nothing closes it meanwhile (#4939). */
export const DialogBusyContext = createContext<((busy: boolean) => void) | null>(null);

/** A form's buttons say they are working: the dialog around them stays open until the answer is in. */
export function useReportBusy(busy: boolean) {
  const report = useContext(DialogBusyContext);
  useEffect(() => {
    if (!report || !busy) return;
    report(true);
    return () => report(false);
  }, [busy, report]);
}
