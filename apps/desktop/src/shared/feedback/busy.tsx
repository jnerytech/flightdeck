import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useT } from "@/i18n/context";
import type { InFlightStage } from "@/shared/hooks/index.ts";

/** The spinner of a button at work. */
export function Spinner() {
  return <Loader2 className="animate-spin" aria-hidden="true" />;
}

/**
 * What a screen reader hears of a wait: nothing under 1 s, "Working…" from 1 s and "Still working…"
 * (or `slowLabel`) from 3 s. The region is always in the page, so the change is read (#4556).
 */
export function WaitAnnouncement(props: Readonly<{ stage: InFlightStage; slowLabel?: string }>) {
  const t = useT();
  let said = "";
  if (props.stage === "spinner") said = t("inFlight.working");
  else if (props.stage === "slow") said = props.slowLabel ?? t("inFlight.stillWorking");
  return (
    // Fixed, as the wand's region is: `sr-only` is absolute, and an absolute box deep in a long page
    // (its containing block is the viewport, not the scroll area) makes the whole document scroll.
    <span
      aria-live="polite"
      data-slot="wait-announcement"
      className="sr-only"
      style={{ position: "fixed" }}
    >
      {said}
    </span>
  );
}

/** `run(task)` runs `task` unless one is running; `busy` says so (a double click does nothing). */
export function useBusy(): [boolean, (task: () => unknown) => void] {
  const [busy, setBusy] = useState(false);
  // A ref too: two calls in the same event see the first one before React renders it.
  const running = useRef(false);
  const run = (task: () => unknown) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    void Promise.resolve(task()).finally(() => {
      running.current = false;
      setBusy(false);
    });
  };
  return [busy, run];
}
