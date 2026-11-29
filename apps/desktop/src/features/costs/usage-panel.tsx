import type { UsageSummary } from "@flightdeck/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFormatNumber, useT } from "@/i18n/context";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState, Panel, Stack, WideTable } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { periodRange, usd } from "./domain/costs.ts";
import { groupByProject, type UsageHistoryTarget } from "./domain/usage-rows.ts";
import { UsageGroupRows } from "./usage-group.tsx";

/** What the host answered: nothing yet, a refusal, or the rows (none is an answer too). */
type Load = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; rows: Row[] };

interface Row {
  day: string;
  projectKey: string;
  costUsd: number;
  /** The day's tokens, or the SDK-era input and output pair. */
  tokens: number | [input: number, output: number];
  turns: string | null;
}

/**
 * The host's last 7 days, by day and project: from phase 8 on, the estimated cost of every
 * session read from the transcripts (`costs.summary`); before it, what the SDK reported for the
 * managed sessions (`usage.summary`).
 */
export function UsagePanel(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    online: boolean;
    costs: boolean;
    /** A row was clicked: the history of its folder (when it has one) on that day. */
    onOpenHistory?(filter: UsageHistoryTarget): void;
  }>,
) {
  const t = useT();
  const number = useFormatNumber();
  const { store, hostId, online, costs, onOpenHistory } = props;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const retryFocus = useRetryFocus();
  // The newest read wins: an answer that arrives after a host change or a newer read is dropped.
  const latest = useRef(0);
  const read = useCallback(async () => {
    const mine = ++latest.current;
    // A host change or a retry starts from loading: the previous host's rows never show under this one.
    setLoad({ kind: "loading" });
    const request: Promise<Row[] | undefined> = costs
      ? store
          .hostCommand(hostId, "costs.summary", periodRange("7d", store.today()))
          .then((summary) =>
            summary?.byDay
              .map((r) => ({ ...r, turns: null }))
              .sort((a, b) => b.day.localeCompare(a.day)),
          )
      : store.hostCommand(hostId, "usage.summary", { days: 7 }).then((usage: UsageSummary | null) =>
          usage?.rows.map((r) => ({
            ...r,
            tokens: [r.inputTokens, r.outputTokens] as [number, number],
            turns: t("usageUi.turnCount", { n: r.turns }),
          })),
        );
    const rows = await request;
    if (mine === latest.current) setLoad(rows ? { kind: "ready", rows } : { kind: "failed" });
  }, [store, hostId, costs, t]);
  useEffect(() => {
    if (!online) return;
    void read();
    return () => {
      latest.current++;
    };
  }, [online, read]);
  const rows = load.kind === "ready" ? load.rows : null;

  return (
    <section aria-label={t("usageUi.title")}>
      <Panel title={t("usageUi.title")}>
        <div ref={retryFocus.holder}>
          <Stack gap={3}>
            <p className="text-muted-foreground text-xs">
              {costs ? t("usageUi.allSessions") : t("usageUi.managedOnly")}
            </p>
            {!online && <p className="text-muted-foreground text-sm">{t("usageUi.offline")}</p>}
            {online && load.kind === "loading" && <LoadingState label={t("usageUi.loading")} />}
            {online && load.kind === "failed" && (
              <ErrorState
                message={t("usageUi.failed")}
                retryLabel={t("usageUi.retry")}
                onRetry={() => void retryFocus.retry(read)}
              />
            )}
            {online && rows?.length === 0 && (
              <p className="text-muted-foreground text-sm">{t("usageUi.empty")}</p>
            )}
            {online && rows && rows.length > 0 && (
              <WideTable name={t("usageUi.title")}>
                <table className="w-full text-left text-sm tabular-nums">
                  <thead className="text-muted-foreground text-xs">
                    <tr>
                      <th className="py-1 font-medium">{t("usageUi.day")}</th>
                      <th className="py-1 pl-4 text-right font-medium">{t("usageUi.cost")}</th>
                      <th className="py-1 pl-4 text-right font-medium">{t("usageUi.tokens")}</th>
                      {!costs && (
                        <th className="py-1 pl-4 text-right font-medium">{t("usageUi.turns")}</th>
                      )}
                    </tr>
                  </thead>
                  {groupByProject(rows).map((group) => (
                    <UsageGroupRows
                      key={group.projectKey}
                      group={group}
                      columns={costs ? 3 : 4}
                      total={usd(group.costUsd, t.lang)}
                      format={{ cost: (value) => usd(value, t.lang), number }}
                      onOpenHistory={onOpenHistory}
                    />
                  ))}
                </table>
              </WideTable>
            )}
          </Stack>
        </div>
      </Panel>
    </section>
  );
}
