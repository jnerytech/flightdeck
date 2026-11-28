import type { StepRun, WorkflowInfo, WorkflowRun } from "@flightdeck/protocol";
import { formatDecimal } from "../../../i18n/format.ts";
import { type T, translator } from "../../../i18n/index.ts";
import { usd } from "../../costs/index.ts";

const PT = translator("pt-BR");

/** What a step's status reads as: one place for the screens that name it, checked against the dictionary. */
export function stepStatusLabel(status: StepRun["status"], t: T): string {
  return t(`runUi.step.${status}`);
}

/** How long a step took (or has taken so far), roughly. */
export function stepDuration(step: StepRun, now: number, t: T): string {
  const end = step.endedAt ? Date.parse(step.endedAt) : now;
  const seconds = Math.max(0, Math.round((end - Date.parse(step.startedAt)) / 1000));
  return seconds < 60
    ? t("runUi.durationSeconds", { n: seconds })
    : t("runUi.durationMinutes", { n: Math.round(seconds / 60) });
}

/** What an agent step's turns spent: `1 turno · US$ 0.50`. */
export function stepUsage(usage: NonNullable<StepRun["usage"]>, t: T = PT): string {
  return `${t("runUi.turns", { n: usage.turns })} · ${usd(usage.costUsd, t.lang)}`;
}

export interface BudgetLine {
  label: string;
  text: string;
  /** For the meter; absent when the run has no such limit. */
  value: number;
  max?: number;
}

/** Turns, minutes and estimated cost of a run against its limits. */
export function budgetLines(run: WorkflowRun, t: T = PT): BudgetLine[] {
  const { usage, budget } = run;
  const line = (label: string, value: number, shown: string, max?: number, maxShown?: string) => ({
    label,
    value,
    max,
    text:
      max === undefined
        ? t("runUi.budgetNoLimit", { label, shown })
        : t("runUi.budgetLine", { label, shown, max: maxShown ?? "" }),
  });
  return [
    line(
      t("runUi.budgetTurns"),
      usage.turns,
      String(usage.turns),
      budget.maxTurns,
      String(budget.maxTurns),
    ),
    line(
      t("runUi.budgetMinutes"),
      usage.minutes,
      formatDecimal(usage.minutes, t.lang),
      budget.maxMinutes,
      String(budget.maxMinutes),
    ),
    line(
      t("runUi.budgetCost"),
      usage.costUsd,
      usd(usage.costUsd, t.lang),
      budget.maxCostUsd,
      usd(budget.maxCostUsd ?? 0, t.lang),
    ),
  ];
}

/** What a failed run offers (issue #1219): "Run again", or why it cannot be offered now. */
export type RunAgainState =
  | { show: false }
  | { show: true; off: null | "loading" | "missing" | "untrusted" | "invalid" };

/**
 * A failed run (a stopped one ends failed too) can run again with the same workflow and inputs
 * unless the file is the problem: gone from the base branch, changed since it was trusted, or with
 * errors. `workflow` is the host's current word on that file; `known` is false until it answered.
 */
export function runAgain(
  run: Pick<WorkflowRun, "status">,
  workflow: Pick<WorkflowInfo, "trusted" | "errors"> | undefined,
  known: boolean,
): RunAgainState {
  if (run.status !== "failed") return { show: false };
  if (!known) return { show: true, off: "loading" };
  if (!workflow) return { show: true, off: "missing" };
  if (workflow.errors.length > 0) return { show: true, off: "invalid" };
  return { show: true, off: workflow.trusted ? null : "untrusted" };
}
