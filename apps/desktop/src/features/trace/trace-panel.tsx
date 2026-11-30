import type { SessionTrace, TraceNode } from "@flightdeck/protocol";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { ActionButton } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import {
  Bar,
  EmptyState,
  ErrorState,
  Inline,
  LoadingState,
  NativeSelect,
  Panel,
  Stack,
  TreeBranch,
  TreeItem,
} from "@/shared/layout/index.ts";
import { formatDuration } from "../../i18n/format.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { usd } from "../costs/index.ts";
import { nodeNumbers, nodeTitle } from "./domain/node-text.ts";
import { longest, onlyTool, toolNames } from "./domain/trace.ts";
import { TraceReplay } from "./trace-replay.tsx";

type T = ReturnType<typeof useT>;

function Node(props: Readonly<{ node: TraceNode; against: number; trace: SessionTrace; t: T }>) {
  const { node, against, trace, t } = props;
  const numbers = nodeNumbers(node, t);
  const detail = node.kind === "turn" ? null : (node.input ?? node.result);
  return (
    <TreeItem id={node.id}>
      <Inline gap={2}>
        <span className="wrap-anywhere font-medium text-sm">{nodeTitle(node, t)}</span>
        {numbers && <span className="text-muted-foreground text-xs">{numbers}</span>}
        {trace.costliest === node.id && (
          <span data-highlight="costliest" className="text-xs">
            {t("trace.costliest")}
          </span>
        )}
        {trace.slowest === node.id && (
          <span data-highlight="slowest" className="text-xs">
            {t("trace.slowest")}
          </span>
        )}
      </Inline>
      {node.kind !== "turn" && node.durationMs !== null && against > 0 && (
        <Bar ratio={node.durationMs / against} />
      )}
      {detail && <span className="wrap-anywhere text-muted-foreground text-xs">{detail}</span>}
      {node.kind !== "turn" && node.input && node.result && (
        <span className="wrap-anywhere text-muted-foreground text-xs">{node.result}</span>
      )}
      {node.children.length > 0 && (
        <TreeBranch>
          {node.children.map((child) => (
            <Node
              key={child.id}
              node={child}
              against={node.kind === "turn" ? longest(node.children) : against}
              trace={trace}
              t={t}
            />
          ))}
        </TreeBranch>
      )}
    </TreeItem>
  );
}

/**
 * The Rastro tab: the session's turns with the tools, thoughts and subagents under them, bars
 * for the time, cost and tokens per node, the costliest and the slowest marked, a filter by tool,
 * the replay and the export (`trace.get`, `trace.export`).
 */
export function TracePanel(
  props: Readonly<{ store: AppStore; hostId: string; claudeSessionId: string }>,
) {
  const t = useT();
  const { store, hostId, claudeSessionId } = props;
  const [trace, setTrace] = useState<SessionTrace | null>(null);
  const [tool, setTool] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [withContent, setWithContent] = useState(false);
  // An export is on its way: the button says so and takes no second press (#5060).
  const [exporting, setExporting] = useState(false);
  // What the last Export did: whether the file was saved, and how many fields were hidden.
  const [outcome, setOutcome] = useState<{ saved: boolean; hidden: number } | null>(null);

  // The load was refused: the tab says so and Try again asks the host once more.
  const [failed, setFailed] = useState(false);
  const retryFocus = useRetryFocus();
  // Every state sits in the same holder, so the focus can move once Try again has been answered.
  const held = (content: ReactNode) => (
    <div
      ref={retryFocus.holder}
      tabIndex={-1}
      className="outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      {content}
    </div>
  );

  const load = useCallback(async () => {
    setFailed(false);
    // The tab has its own Try again, so the toast offers none that would throw the answer away.
    const result = await store.hostCommand(
      hostId,
      "trace.get",
      { claudeSessionId },
      { retry: false },
    );
    setTrace(result);
    setFailed(result === null);
  }, [store, hostId, claudeSessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => (trace ? onlyTool(trace.turns, tool) : []), [trace, tool]);
  if (trace === null && failed) {
    return held(
      <ErrorState
        message={t("trace.loadFailed")}
        retryLabel={t("trace.retry")}
        onRetry={() => void retryFocus.retry(load)}
      />,
    );
  }
  if (trace === null) return held(<LoadingState label={t("states.loading")} />);
  if (trace.turns.length === 0) return held(<EmptyState title={t("trace.empty")} />);

  const totals = [
    trace.costUsd === null ? null : usd(trace.costUsd, t.lang),
    trace.durationMs === null ? null : formatDuration(trace.durationMs, t),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  const exportTrace = async () => {
    setOutcome(null);
    setExporting(true);
    try {
      const out = await store.hostCommand(hostId, "trace.export", {
        claudeSessionId,
        includeContent: withContent,
      });
      if (!out) return;
      // `false` when the person dismissed the save dialog: nothing was written.
      const saved = await store.system.saveFile(out.filename, out.json);
      setOutcome({ saved, hidden: out.redacted });
    } finally {
      setExporting(false);
    }
  };

  return held(
    <section aria-label={t("trace.region")}>
      <Stack gap={3}>
        <Inline gap={3}>
          <span className="text-sm">{totals}</span>
          <NativeSelect
            inline
            compact
            aria-label={t("trace.filter")}
            value={tool}
            onChange={(e) => setTool(e.target.value)}
          >
            <option value="">{t("trace.allTools")}</option>
            {toolNames(trace.turns).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={replaying}
            onClick={() => setReplaying((on) => !on)}
          >
            {t(replaying ? "trace.closeReplay" : "trace.replay")}
          </Button>
        </Inline>
        {replaying && (
          <TraceReplay
            store={store}
            hostId={hostId}
            claudeSessionId={claudeSessionId}
            trace={trace}
          />
        )}
        <Panel>
          <TreeBranch>
            {shown.map((turn) => (
              <Node
                key={turn.id}
                node={turn}
                against={longest(turn.children)}
                trace={trace}
                t={t}
              />
            ))}
          </TreeBranch>
        </Panel>
        <Panel size="sm">
          <Inline gap={3}>
            <ActionButton variant="outline" size="sm" onClick={exportTrace} pending={exporting}>
              {t(exporting ? "trace.exporting" : "trace.export")}
            </ActionButton>
            <label>
              <input
                type="checkbox"
                checked={withContent}
                onChange={(e) => {
                  setWithContent(e.target.checked);
                  setOutcome(null);
                }}
              />{" "}
              {t("trace.includeContent")}
            </label>
          </Inline>
          <p className="text-muted-foreground text-xs">
            {t(withContent ? "trace.contentNote" : "trace.structureNote")}
          </p>
          {outcome && (
            <output className="text-sm">
              {outcome.saved
                ? [
                    t("trace.saved"),
                    outcome.hidden > 0 && t("trace.exported", { n: outcome.hidden }),
                  ]
                    .filter(Boolean)
                    .join(" ")
                : t("trace.notSaved")}
            </output>
          )}
        </Panel>
      </Stack>
    </section>,
  );
}
