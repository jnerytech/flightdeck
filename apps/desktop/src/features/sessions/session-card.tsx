import { Moon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { type StateTone, StatusDot } from "@/shared/status/index.ts";
import type { HubState } from "./domain/hub.ts";
import { RuntimeBadge } from "./runtime-badge";

/** The tone of the dot of each state of a session, in every list that shows them. */
export const STATE_TONES: Record<HubState, StateTone> = {
  running: "running",
  needs_you: "needs-you",
  idle: "idle",
  ended: "ended",
  failed: "error",
};

/**
 * One session as a card: title (it opens the session), project, host, status, the last line, the
 * cost and the actions menu.
 */
export function SessionCard(
  props: Readonly<{
    title: string;
    project: string;
    host: string;
    stateLabel: string;
    tone: StateTone;
    /** What the session asked and is doing: "Pedido: … · rodando Bash". */
    line: string;
    /** The formatted cost, when the host reports one. */
    cost?: string;
    costLabel: string;
    persona?: string | null;
    /** The word for a session with no process (asleep): shown with a moon. */
    asleep?: string | null;
    /** The prompt cache countdown of an idle session, when it is on. */
    cache?: ReactNode;
    /** Phase 39: the agent's name when it is not Claude Code ("OpenCode"). */
    runtime?: string | null;
    /** The session open on the right. */
    current?: boolean;
    /** The row the keyboard is on. */
    active?: boolean;
    onOpen(): void;
    actions?: ReactNode;
  }>,
) {
  return (
    <li
      data-slot="session-card"
      aria-label={props.title}
      aria-current={props.current ? "true" : undefined}
      data-active={props.active ?? false}
      className={cn(
        "group flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3 text-sm transition-colors duration-150 hover:bg-accent data-[active=true]:bg-accent aria-[current=true]:bg-accent",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot tone={props.tone} label={props.stateLabel} />
        <button
          type="button"
          onClick={props.onOpen}
          title={props.title}
          className="min-h-6 min-w-0 flex-1 truncate text-left font-medium"
        >
          {props.title}
        </button>
        {props.actions}
      </div>
      <div className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
        <span className="min-w-0 truncate" title={props.project}>
          {props.project}
        </span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 truncate" title={props.host}>
          {props.host}
        </span>
        {props.persona && (
          <span
            className="max-w-40 min-w-0 truncate rounded bg-muted px-1 text-foreground"
            title={props.persona}
          >
            {props.persona}
          </span>
        )}
        {props.asleep && (
          <span className="inline-flex shrink-0 items-center gap-1">
            <Moon aria-hidden="true" className="size-3" />
            {props.asleep}
          </span>
        )}
        {props.cache}
        {props.runtime && <RuntimeBadge label={props.runtime} />}
        {props.cost !== undefined && (
          <output aria-label={props.costLabel} className="ml-auto shrink-0 tabular-nums">
            {props.cost}
          </output>
        )}
      </div>
      {props.line && (
        <p data-slot="card-line" className="line-clamp-2 text-muted-foreground text-xs">
          {props.line}
        </p>
      )}
    </li>
  );
}
