import type { StepRun, WorkflowRun } from "@flightdeck/protocol";
import { type ReactNode, useEffect, useReducer, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApprovalActions, GateText } from "@/features/permissions/ui.ts";
import { useT } from "@/i18n/context";
import { reasonText } from "@/i18n/errors";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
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
  return (
    <section
      aria-label={t("runUi.gate", { step: step.stepId })}
      className="mt-2 flex flex-col gap-2 rounded-lg border border-status-needs-you/50 p-3 text-sm"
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
          onApprove={() => run(() => props.onRespond(step, "approve", note))}
          onDeny={() => run(() => props.onRespond(step, "reject", note))}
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
  return (
    <section aria-label={t("runUi.run")} className="flex flex-col gap-3">
      <h3 className="font-semibold text-sm">
        {t("runUi.title", {
          name: run.workflowName,
          status: t(`runUi.status.${run.status}` as Key),
        })}
      </h3>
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
          const status = stepStatusLabel(step.status, t);
          const line = [
            step.stepId,
            t("runUi.attempt", { n: step.attempt }),
            status,
            stepDuration(step, Date.now(), t),
            ...(step.usage ? [stepUsage(step.usage, t)] : []),
          ].join(" · ");
          const opens = step.type === "check" || (step.type === "agent" && step.sessionId);
          const attempt = step.attempt > 1 ? t("runUi.attemptNote", { n: step.attempt }) : "";
          return (
            <li key={stepKey(step)}>
              {opens ? (
                <Button
                  variant="ghost"
                  size="sm"
                  // The shared button does not wrap: a long step id would push the page sideways.
                  className="h-auto whitespace-normal text-left"
                  aria-label={t("runUi.openStep", { step: step.stepId, attempt, status })}
                  onClick={() => props.onOpenStep(step)}
                >
                  {line}
                </Button>
              ) : (
                <span className="px-3 text-muted-foreground text-xs">{line}</span>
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
