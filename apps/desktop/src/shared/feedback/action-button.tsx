import * as React from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { useInFlight } from "@/shared/hooks/index.ts";
import { useFieldRow } from "@/shared/layout/field-row-context.ts";
import { Spinner, WaitAnnouncement } from "./busy.tsx";

/**
 * A button that answers a click: busy at once while the work its handler started goes on (the
 * handler returns a promise, or `pending`), and a reason in plain sight when it is disabled.
 */
export function ActionButton(
  props: React.ComponentProps<typeof Button> & {
    /** The work this click started is going on: busy, disabled, a spinner. */
    pending?: boolean;
    /** What it is doing once the wait passes 3 s (default: "Still working…"). */
    stageLabel?: string;
    /** Why the button is disabled, said next to it for everyone, not only on hover. */
    disabledReason?: string;
  },
) {
  const {
    pending = false,
    stageLabel,
    disabledReason,
    onClick,
    disabled,
    children,
    ...rest
  } = props;
  const reasonId = React.useId();
  const [running, setRunning] = React.useState(false);
  // A ref too: two clicks in the same event see the first one before React renders it.
  const started = React.useRef(false);
  const busy = pending || running;
  const stage = useInFlight(busy);
  const t = useT();
  const showReason = Boolean(disabled && !busy && disabledReason);
  const row = useFieldRow();
  const inRow = row !== null;
  // In a form row the reason is a help line of the row, under the first field: its own line (#732).
  React.useEffect(() => {
    if (!row || !showReason) return;
    row.setReason(reasonId, disabledReason ?? null);
    return () => row.setReason(reasonId, null);
  }, [row, showReason, disabledReason, reasonId]);
  /** The button, when it had the focus as it was pressed: a disabled button loses it (#4826, #4845). */
  const refocus = React.useRef<HTMLElement | null>(null);
  const wasBusy = React.useRef(false);
  // Back from busy, a button that held the focus takes it again, unless the person moved it
  // elsewhere meanwhile (the focus is then not on the page body) or the button left the page. A
  // render that was never busy drops a press that started no work (a click that only set state).
  React.useEffect(() => {
    if (busy) {
      wasBusy.current = true;
      return;
    }
    const button = refocus.current;
    refocus.current = null;
    if (!wasBusy.current) return;
    wasBusy.current = false;
    const focus = document.activeElement;
    if (button?.isConnected && (focus === null || focus === document.body)) button.focus();
  });
  const handle = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (started.current) return;
    const pressed = event.currentTarget;
    refocus.current = document.activeElement === pressed ? pressed : null;
    const result = onClick?.(event) as unknown;
    if (typeof (result as PromiseLike<unknown> | undefined)?.then !== "function") return;
    started.current = true;
    setRunning(true);
    const done = () => {
      started.current = false;
      setRunning(false);
    };
    (result as PromiseLike<unknown>).then(done, done);
  };
  const button = (
    <>
      <Button
        {...rest}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        data-feedback={busy ? stage : undefined}
        aria-describedby={showReason ? reasonId : rest["aria-describedby"]}
        onClick={handle}
      >
        {(stage === "spinner" || stage === "slow") && <Spinner />}
        {children}
        {stage === "slow" && (
          <span data-stage className="font-normal text-xs opacity-80">
            {stageLabel ?? t("inFlight.stillWorking")}
          </span>
        )}
      </Button>
      <WaitAnnouncement stage={stage} slowLabel={stageLabel} />
    </>
  );
  if (!showReason || inRow) return button;
  // The reason hangs under the button and takes no height, so a row of an input and this button
  // keeps the button as tall as the input and lined up with it.
  return (
    <span className="action-with-reason action-button-box">
      {button}
      <span id={reasonId} className="action-reason">
        {disabledReason}
      </span>
    </span>
  );
}
