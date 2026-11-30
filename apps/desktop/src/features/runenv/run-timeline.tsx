import type { StepRun, WorkflowRun } from "@flightdeck/protocol";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApprovalActions, GateText } from "@/features/permissions/ui.ts";
import { useT } from "@/i18n/context";
import { reasonText } from "@/i18n/errors";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost, useBusy } from "@/shared/hooks/index.ts";
import { Inline } from "@/shared/layout/index.ts";
import { Meter } from "@/shared/status/index.ts";
import type { Key } from "../../i18n/index.ts";
import { usd } from "../costs/index.ts";
import { budgetLines, stepDuration, stepStatusLabel, stepUsage } from "./domain/runs.ts";

const stepKey = (step: StepRun) => `${step.stepId}#${step.attempt}`;

/** Turns, minutes and estimated cost against the run's budget. */
function BudgetMeter({ run }: Readonly<{ run: WorkflowRun }>) {
  const t = useT();
  return (
    <section aria-label={t("runUi.budget")} className="flex flex-col gap-1 text-sm">
      {budgetLines(run, t).map((line) => (
        <div key={line.label} className="flex items-center gap-3">
          <span className="w-56 text-muted-foreground text-xs tabular-nums">{line.text}</span>
          {line.max !== undefined && <Meter label={line.label} value={line.value} max={line.max} />}
        </div>
      ))}
    </section>
  );
}

/** An element the person can reach: not under an inert, hidden or aria-hidden branch (a dialog's backdrop page). */
const reachable = (el: HTMLElement) =>
  !el.closest("[inert],[hidden],[aria-hidden=true]") && (el.checkVisibility?.() ?? true);

/** The gates that wait in a page or dialog, in reading order, the ones the person can reach. */
const gatesIn = (home: ParentNode) =>
  Array.from(home.querySelectorAll<HTMLElement>("[data-gate-card]")).filter(reachable);

/** An open gate, answered here with an optional note. */
export function GateCard(
  props: Readonly<{
    step: StepRun;
    onRespond(step: StepRun, decision: "approve" | "reject", note: string): unknown;
  }>,
) {
  const t = useT();
  const { step } = props;
  const [note, setNote] = useState("");
  // One answer at a time: both buttons wait for it.
  const { busy, run } = useBusy();
  const root = useRef<HTMLElement>(null);
  /** An answer is on its way: the card ignores a second press and keeps what the first one noted. */
  const inFlight = useRef(false);
  /** The focus was inside the card when the answer left: the buttons go with the answer (#5122). */
  const hadFocus = useRef(false);
  /** The page or dialog that holds the card, and the gate the focus goes to once this one is gone. */
  const where = useRef<{ home: ParentNode; next: HTMLElement | undefined }>({
    home: document,
    next: undefined,
  });
  // A refused answer leaves the card waiting, and the button that had the focus turned disabled and
  // lost it meanwhile: the card takes it back, unless the person put it somewhere else.
  const keepFocus = () => {
    const at = document.activeElement;
    const stranded = focusLost() || (at instanceof HTMLButtonElement && at.disabled);
    if (hadFocus.current && stranded && root.current?.isConnected) root.current.focus();
  };
  const respond = (decision: "approve" | "reject") => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    const card = root.current;
    hadFocus.current = Boolean(card?.contains(document.activeElement));
    const home = card?.closest("[role=dialog],[data-slot=page]") ?? document;
    // The gate that follows this one, or the one before it when this is the last.
    const gates = gatesIn(home).filter((gate) => gate !== card);
    const after = gates.find((gate) => card && card.compareDocumentPosition(gate) & 4);
    where.current = { home, next: after ?? gates.at(-1) };
    return run(async () => {
      try {
        return await props.onRespond(step, decision, note);
      } finally {
        inFlight.current = false;
        keepFocus();
      }
    });
  };
  // An answered gate leaves the page with the focused button: the focus goes to the next gate that waits,
  // or to the title of the run, and a focus the person moved elsewhere stays there.
  useEffect(
    () => () => {
      if (!hadFocus.current || !focusLost()) return;
      const { home, next } = where.current;
      const title = home.querySelector<HTMLElement>("[data-run-title]");
      const target = next?.isConnected && reachable(next) ? next : gatesIn(home)[0];
      (target ?? (title && reachable(title) ? title : undefined))?.focus();
    },
    [],
  );
  return (
    <section
      ref={root}
      data-gate-card
      // A card the focus falls back to: it takes it from code, never from the Tab key.
      tabIndex={-1}
      // The person left the card on their own (a click on the page, another control): nothing to hand over.
      // A blur while the answer is on its way is the button turning disabled, not the person.
      onBlur={() => {
        if (!inFlight.current) hadFocus.current = false;
      }}
      aria-label={t("runUi.gate", { step: step.stepId })}
      className="mt-2 flex flex-col gap-2 rounded-lg border border-status-needs-you/50 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <GateText message={step.message ?? ""} output={step.output} />
      <Textarea
        aria-label={t("runUi.gateNote")}
        placeholder={t("runUi.notePlaceholder")}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Inline>
        {/* Issue #182: a gate is answered with the same Approve and Deny as a request. */}
        <ApprovalActions
          size="sm"
          // A gate has no risk: it is the workflow's own question, answered on its card.
          risk={undefined}
          pending={busy}
          onApprove={() => respond("approve")}
          onDeny={() => respond("reject")}
        />
      </Inline>
    </section>
  );
}

/**
 * A card's workflow run: status, budget and one line per step attempt. Agent and check steps
 * open (their conversation or their output) through `onOpenStep`.
 */
export function RunTimeline(
  props: Readonly<{
    run: WorkflowRun;
    /** HH:MM of an instant (the quota's reset). */
    formatTime(iso: string): string;
    onOpenStep(step: StepRun): void;
    /**
     * Answers a waiting gate in its step; a promise keeps the gate's buttons busy until the answer is
     * in. Left out when the gate is answered elsewhere (the top of the card, issue #227): the step
     * then only says it waits.
     */
    onRespond?(step: StepRun, decision: "approve" | "reject", note: string): unknown;
    /** Estimated cost of the run's sessions (phase 8); `null` when unknown. */
    costUsd?: number | null;
    /** What the person can do with the run (issue #1219: Run again), under the run's reason. */
    action?: ReactNode;
  }>,
) {
  const t = useT();
  const { run } = props;
  // A step with no end is still running: its time follows the clock once a second.
  const ticking = !run.endedAt && run.steps.some((step) => !step.endedAt);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(rerender, 1000);
    return () => clearInterval(id);
  }, [ticking]);
  const title = t("runUi.title", {
    name: run.workflowName,
    status: t(`runUi.status.${run.status}` as Key),
  });
  // The title changes when the host pushes a new status: a person who waits on the run hears it (#5410).
  // A run that is already over when the card opens says nothing, and neither does another run
  // that takes the same place. The text is the current title, so a language switch never leaves
  // the old one behind.
  const [changed, setChanged] = useState(false);
  const shown = useRef({ id: run.id, status: run.status });
  useEffect(() => {
    if (shown.current.id !== run.id) setChanged(false);
    else if (shown.current.status !== run.status) setChanged(true);
    shown.current = { id: run.id, status: run.status };
  }, [run.id, run.status]);
  return (
    <section aria-label={t("runUi.run")} className="relative flex flex-col gap-3">
      <h3
        data-run-title
        // Where the focus lands once the gate it was on is answered: from code, never the Tab key.
        tabIndex={-1}
        className="font-semibold text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {title}
      </h3>
      <output className="sr-only">{changed ? title : ""}</output>
      {typeof props.costUsd === "number" && (
        <p className="text-muted-foreground text-xs">
          {t("runUi.costLine")}{" "}
          <output aria-label={t("runUi.cost")}>{usd(props.costUsd, t.lang)}</output>
        </p>
      )}
      {run.quotaUntil ? (
        <InlineNotice>
          {t("runUi.waitingQuota", { time: props.formatTime(run.quotaUntil) })}
        </InlineNotice>
      ) : (
        run.statusReason && (
          <InlineNotice>
            {reasonText(t, run.statusReason, run.reasonKey, run.reasonParams)}
          </InlineNotice>
        )
      )}
      {props.action}
      <BudgetMeter run={run} />
      <ol aria-label={t("runUi.steps")} className="flex flex-col gap-1 text-sm">
        {run.steps.map((step) => {
          const line = [
            step.stepId,
            t("runUi.attempt", { n: step.attempt }),
            stepStatusLabel(step.status, t),
            stepDuration(step, Date.now(), t),
            ...(step.usage ? [stepUsage(step.usage, t)] : []),
          ].join(" · ");
          const opens = step.type === "check" || (step.type === "agent" && step.sessionId);
          return (
            <li key={stepKey(step)}>
              {opens ? (
                <Button
                  variant="ghost"
                  size="sm"
                  // The shared button does not wrap: a long step id would push the page sideways. Its name is
                  // its visible line, so voice control and screen readers agree with the screen (#4557).
                  className="h-auto whitespace-normal wrap-anywhere text-left"
                  onClick={() => props.onOpenStep(step)}
                >
                  {line}
                </Button>
              ) : (
                <span className="wrap-anywhere px-3 text-muted-foreground text-xs">{line}</span>
              )}
              {step.type === "gate" && step.status === "waiting" && props.onRespond && (
                <GateCard step={step} onRespond={props.onRespond} />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
