import type { ResourceRow, ResourcesSnapshot } from "@flightdeck/protocol";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/context";
import { ActionButton, ConfirmDialog } from "@/shared/feedback/index.ts";
import { focusLost, useRetryFocus } from "@/shared/hooks/index.ts";
import { Bar, ErrorState, LoadingState, Panel, Stack } from "@/shared/layout/index.ts";
import { basename } from "@/shared/lib/index.ts";
import { formatBytes, formatDuration } from "../../i18n/format.ts";
import type { T } from "../../i18n/index.ts";
import type { AppStore, HostView } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { hostDownReason } from "./domain/host-down-reason.ts";
import { MemoryGuard } from "./memory-guard.tsx";

/** How often a panel on screen reads the host again. */
const RESOURCES_EVERY_MS = 5000;

type Level = "ok" | "high" | "critical";

/** 80% is high and 90% critical; they are said in words as well as drawn. */
function levelOf(percent: number): Level {
  if (percent >= 90) return "critical";
  return percent >= 80 ? "high" : "ok";
}

/** The line that stands in for the process table when there is nothing to list. */
function emptyNote(measured: boolean, count: number) {
  if (!measured) return "resources.notMeasured" as const;
  return count === 0 ? ("resources.empty" as const) : null;
}

function Meter(
  props: Readonly<{
    slot: string;
    label: string;
    used: number;
    total: number;
    t: T;
    lang: "en" | "pt-BR";
  }>,
) {
  const { t } = props;
  const ratio = props.total > 0 ? props.used / props.total : 0;
  const percent = Math.round(ratio * 100);
  const level = levelOf(percent);
  return (
    <div data-slot={props.slot} data-level={level} className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{props.label}</span>
        <span className="tabular-nums">{`${percent}%`}</span>
        {level !== "ok" && (
          <span className="inline-flex items-center gap-1 text-status-needs-you text-xs">
            <TriangleAlert aria-hidden="true" className="size-3" />
            {t(level === "critical" ? "resources.critical" : "resources.high")}
          </span>
        )}
      </div>
      <Bar ratio={ratio} />
      <p className="text-muted-foreground text-xs">
        {t("resources.used", {
          used: formatBytes(props.used, props.lang),
          total: formatBytes(props.total, props.lang),
        })}
      </p>
    </div>
  );
}

function Row(props: Readonly<{ row: ResourceRow; t: T; lang: "en" | "pt-BR" }>) {
  const { row, t, lang } = props;
  // No process found for it (a session the daemon does not run): a zero would be a guess (#640).
  const measured = row.processes > 0;
  const name = row.name ?? row.id;
  return (
    <tr data-slot="resources-row" data-id={row.id}>
      <td data-label={t("resources.session")}>
        <span data-slot="resources-name" title={name}>
          {name}
        </span>{" "}
        <span className="resources-kind">{t(`resources.kinds.${row.kind}`)}</span>
      </td>
      <td data-label={t("resources.project")} title={row.cwd ?? undefined}>
        {row.cwd ? basename(row.cwd) : "—"}
      </td>
      <td data-label={t("resources.memoryCol")} className="resources-num">
        {measured ? (
          formatBytes(row.rssBytes, lang)
        ) : (
          <span className="resources-kind">{t("resources.unmeasured")}</span>
        )}
      </td>
      <td data-label={t("resources.cpu")} className="resources-num">
        {row.cpuPercent === null || !measured
          ? "—"
          : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(row.cpuPercent)}%`}
      </td>
      <td
        data-label={t("resources.programs")}
        className="resources-kind"
        title={row.names.join(", ") || undefined}
      >
        {row.names.join(", ") || "—"}
      </td>
    </tr>
  );
}

/**
 * What the host's work costs it: memory and disk, each session and terminal by memory, and the
 * processes the daemon started that no session owns (ended after a confirmation). It reads only
 * while it is on screen, and only a host that announces `resources`; the numbers are names and
 * sizes, never a command line.
 */
export function HostResources(
  props: Readonly<{
    store: AppStore;
    host: HostView;
    /** The panel is on screen: it reads only then. */
    active?: boolean;
    /** Test seam: how often it reads, in ms. */
    everyMs?: number;
  }>,
) {
  const { store, host } = props;
  const t = useT();
  const lang = store.i18n.lang;
  const [snap, setSnap] = useState<ResourcesSnapshot | null>(null);
  /** The last read was refused: said in the panel while there are no numbers to show. */
  const [refused, setRefused] = useState(false);
  const [ending, setEnding] = useState<ResourcesSnapshot["orphans"][number] | null>(null);
  const retryFocus = useRetryFocus();
  /** The process being ended: when its row leaves the list, the End button that held the focus goes with it. */
  const ended = useRef<number | null>(null);
  const offered = hasFeature(host.hostInfo?.features, "resources", false);
  const reading = offered && host.status === "online" && props.active !== false;
  // A read that has not come back is not asked again: a slow host is not piled up with requests.
  const inFlight = useRef(false);
  const read = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      // A timed read: a refusal keeps the last numbers quietly, instead of an error every tick (#937).
      const next = await store.hostRequest(host.id, "resources.get", {});
      if (next.ok) setSnap(next.data);
      setRefused(!next.ok);
    } finally {
      inFlight.current = false;
    }
  }, [store, host.id]);
  useEffect(() => {
    if (!reading) return;
    void read();
    const timer = setInterval(() => void read(), props.everyMs ?? RESOURCES_EVERY_MS);
    return () => clearInterval(timer);
  }, [reading, read, props.everyMs]);
  // After the new list is on screen, so the check sees the row gone: the panel takes the focus the row
  // held, and the next Tab continues here. A focus that is on a control, or moved elsewhere, stays.
  useEffect(() => {
    if (ended.current === null || !snap || snap.orphans.some((o) => o.pid === ended.current))
      return;
    ended.current = null;
    if (focusLost()) retryFocus.holder.current?.focus();
  }, [snap, retryFocus.holder]);
  const down = host.status !== "online";
  // A confirmation for a host that stopped answering is dropped, not kept for when it is back.
  useEffect(() => {
    if (down) setEnding(null);
  }, [down]);
  if (!offered) return null;
  const rows = [...(snap?.rows ?? [])].sort((a, b) => b.rssBytes - a.rssBytes);
  const note = snap ? emptyNote(snap.measured, rows.length) : null;
  // The numbers on screen are the last ones read: the host does not answer now, so ending a process cannot work.
  return (
    <Panel title={t("resources.title")} label={t("resources.title")} slot="host-resources">
      <div
        ref={retryFocus.holder}
        tabIndex={-1}
        className="outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Stack gap={3}>
          {!snap && reading && !refused && <LoadingState label={t("resources.loading")} />}
          {!snap && refused && !down && (
            <ErrorState
              message={t("resources.unreadable")}
              retryLabel={t("resources.retry")}
              onRetry={() => {
                setRefused(false);
                void retryFocus.retry(read);
              }}
            />
          )}
          {!snap && down && (
            <p className="text-muted-foreground text-sm">{t("resources.offline")}</p>
          )}
          {snap && (
            <>
              {down && <p className="text-muted-foreground text-sm">{t("resources.stale")}</p>}
              <Meter
                slot="resources-memory"
                label={t("resources.memory")}
                used={snap.memory.totalBytes - snap.memory.freeBytes}
                total={snap.memory.totalBytes}
                t={t}
                lang={lang}
              />
              {snap.memoryPauseAt !== undefined && (
                <MemoryGuard
                  store={store}
                  host={host}
                  pauseAt={snap.memoryPauseAt}
                  onChange={(memoryPauseAt) =>
                    setSnap((current) => (current ? { ...current, memoryPauseAt } : current))
                  }
                />
              )}
              {snap.disk && (
                <Meter
                  slot="resources-disk"
                  label={t("resources.disk")}
                  used={snap.disk.totalBytes - snap.disk.freeBytes}
                  total={snap.disk.totalBytes}
                  t={t}
                  lang={lang}
                />
              )}
              {snap.loadPercent !== null && (
                <p className="text-muted-foreground text-xs">
                  {t("resources.load", { n: snap.loadPercent })}
                </p>
              )}
              {note ? (
                <p className="text-muted-foreground text-sm">{t(note)}</p>
              ) : (
                // The frame is the table's own size container: below 40 rem (--container-table) the
                // rows stack as cards, each cell under its column's name (#640, #641).
                <div data-slot="resources-table" className="resources-frame">
                  <table className="resources-table">
                    <caption className="sr-only">{t("resources.list")}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("resources.session")}</th>
                        <th scope="col">{t("resources.project")}</th>
                        <th scope="col" className="resources-num">
                          {t("resources.memoryCol")}
                        </th>
                        <th scope="col" className="resources-num">
                          {t("resources.cpu")}
                        </th>
                        <th scope="col">{t("resources.programs")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <Row key={`${row.kind}/${row.id}`} row={row} t={t} lang={lang} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {snap.orphans.length > 0 && (
                <section aria-label={t("resources.orphans")} className="flex flex-col gap-2">
                  <h4 className="font-medium text-sm">{t("resources.orphans")}</h4>
                  <p className="text-muted-foreground text-xs">{t("resources.orphansHelp")}</p>
                  <ul className="flex flex-col gap-1">
                    {snap.orphans.map((orphan) => (
                      <li
                        key={orphan.pid}
                        data-slot="resources-orphan"
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span>
                          {t("resources.orphanLine", {
                            name: orphan.name,
                            pid: orphan.pid,
                            age: formatDuration(orphan.ageSec * 1000, t),
                            memory: formatBytes(orphan.rssBytes, lang),
                          })}
                        </span>
                        <ActionButton
                          size="sm"
                          variant="outline"
                          disabled={down}
                          disabledReason={
                            down ? hostDownReason(host.status, host.name, t) : undefined
                          }
                          onClick={() => setEnding(orphan)}
                        >
                          {t("resources.end")}
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </Stack>
      </div>
      {ending && (
        <ConfirmDialog
          message={t("resources.endMessage", { pid: ending.pid, name: ending.name })}
          confirmLabel={t("resources.endTitle")}
          destructive
          onCancel={() => setEnding(null)}
          onConfirm={() => {
            const { pid, startTicks } = ending;
            ended.current = pid;
            setEnding(null);
            void store
              .hostCommand(host.id, "resources.endOrphan", { pid, startTicks })
              .then((answer) => {
                // A refusal leaves the process and its End button where they are.
                if (!answer) ended.current = null;
                return read();
              });
          }}
        />
      )}
    </Panel>
  );
}
