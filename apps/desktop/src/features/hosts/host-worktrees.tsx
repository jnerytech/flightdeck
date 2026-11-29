import type { WorktreeItem, WorktreesResult } from "@flightdeck/protocol";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState, Panel, Stack } from "@/shared/layout/index.ts";
import { formatBytes } from "../../i18n/format.ts";
import type { Key, T } from "../../i18n/index.ts";
import type { AppStore, HostView } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import {
  FILTERS,
  type Filter,
  keep,
  LOW_DISK,
  reasonText,
  type Sort,
} from "./domain/worktree-filter.ts";

function Row(
  props: Readonly<{
    item: WorktreeItem;
    t: T;
    lang: "en" | "pt-BR";
    checked: boolean;
    onToggle(): void;
  }>,
) {
  const { item, t, lang } = props;
  const name = item.branch ?? item.path;
  const protectedRow = item.blockers.length > 0;
  return (
    <li
      data-slot="worktree-row"
      data-branch={item.branch}
      className="flex flex-col gap-1 border-t py-2 text-sm"
    >
      <label className="hit-control flex min-w-0 items-center gap-2">
        <input
          type="checkbox"
          aria-label={t("worktrees.select", { name })}
          checked={props.checked}
          disabled={protectedRow}
          onChange={props.onToggle}
        />
        {/* A long name ends in an ellipsis; the whole text is in the tooltip (#4669). */}
        <span title={name} className="min-w-0 flex-1 truncate font-medium">
          {name}
        </span>
        {item.suggested && (
          <span className="rounded bg-muted px-1 text-xs">{t("worktrees.suggestedBadge")}</span>
        )}
        <span className="shrink-0 tabular-nums">
          {item.sizeBytes === null ? t("worktrees.unknown") : formatBytes(item.sizeBytes, lang)}
        </span>
      </label>
      <p className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
        {/* A name or title with no break point may shrink below its length and breaks inside it (#4685, #4877). */}
        <span className="min-w-0 break-words">{item.projectName}</span>
        {item.cardTitle && <span className="min-w-0 break-words">{item.cardTitle}</span>}
        <span>
          {Math.floor(item.idleDays) === 1
            ? t("worktrees.idleOne")
            : t("worktrees.idle", { n: Math.floor(item.idleDays) })}
        </span>
      </p>
      {protectedRow && (
        <p className="text-muted-foreground text-xs">
          {t("worktrees.kept", { reason: reasonText(item, t) })}
        </p>
      )}
    </li>
  );
}

/**
 * The cards' worktrees on a host: how big each is, whether it is safe to remove, and a removal
 * that asks first, names each branch, and never reaches one with uncommitted changes, unpushed
 * commits or a live session (the daemon looks again at the moment). Read on open and on demand: a
 * size scan is not something to repeat every few seconds.
 */
export function HostWorktrees(props: Readonly<{ store: AppStore; host: HostView }>) {
  const { store, host } = props;
  const t = useT();
  const reasonId = useId();
  const lang = store.i18n.lang;
  const [data, setData] = useState<WorktreesResult | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("age");
  const [picked, setPicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const offered = hasFeature(host.hostInfo?.features, "worktrees", false);
  const reading = offered && host.status === "online";
  // The host refused the last read: the banner says why, the panel says what it could not do.
  const [failed, setFailed] = useState(false);
  // Only the latest read speaks: a slow older answer must not undo a newer one.
  const latest = useRef(0);
  const retryFocus = useRetryFocus();
  // After a confirmed removal the Remove button is off (the ticks are gone): the focus goes to Scan again,
  // which stays in the panel, and a cancel gives it back to Remove (#4879).
  const removeButton = useRef<HTMLButtonElement>(null);
  const scanButton = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const read = useCallback(async () => {
    const mine = ++latest.current;
    setFailed(false);
    // The panel offers its own Try again and Scan again, so the banner's retry (which would drop the answer) stays out.
    const next = await store.hostCommand(host.id, "worktree.list", {}, { retry: false });
    if (mine !== latest.current) return;
    setFailed(next === null);
    if (next) setData(next);
  }, [store, host.id]);
  useEffect(() => {
    if (reading) void read();
  }, [reading, read]);
  if (!offered) return null;

  const all = data?.worktrees ?? [];
  const shown = all
    .filter(keep[filter])
    .sort((a, b) =>
      sort === "size" ? (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) : b.idleDays - a.idleDays,
    );
  // Only what is on the screen can be ticked, selected in bulk or removed.
  const removable = shown.filter((item) => item.blockers.length === 0);
  const chosen = removable.filter((item) => picked.includes(item.path));
  const toggle = (path: string) =>
    setPicked((now) => (now.includes(path) ? now.filter((p) => p !== path) : [...now, path]));
  const low = (data?.disks ?? []).find(
    (d) => d.totalBytes > 0 && d.freeBytes / d.totalBytes < LOW_DISK,
  );
  const count = all.length;
  let removeLabel = t("worktrees.remove", { n: chosen.length });
  if (chosen.length === 0) removeLabel = t("worktrees.removeNone");
  else if (chosen.length === 1) removeLabel = t("worktrees.removeOne");
  const reasonOf = (reason: string, detail?: string) =>
    reason === "failed" && detail
      ? `${t("worktrees.reasons.failed")}: ${detail}`
      : t(`worktrees.reasons.${reason}` as Key, { n: 0 });

  const describe = (item: WorktreeItem) => {
    const name = item.branch ?? item.path;
    return item.cardTitle
      ? t("worktrees.confirmItem", {
          name,
          card: item.cardTitle,
          column: item.column ? t(`kanban.columns.${item.column}` as Key) : "",
        })
      : name;
  };

  const remove = async () => {
    setRemoving(true);
    let result: Awaited<ReturnType<typeof store.hostRequest<"worktree.remove">>>;
    try {
      result = await store.hostRequest(host.id, "worktree.remove", {
        items: chosen.map((item) => ({ projectId: item.projectId, path: item.path })),
        confirm: true,
      });
    } finally {
      setRemoving(false);
    }
    // A refusal changed nothing: the ticks stay, so the same removal can be tried again.
    if (result.ok || result.code === "offline") setPicked([]);
    if (!result.ok) {
      // A lost connection leaves the removal unknown; a refusal says the host did not do it.
      setNotice(
        result.code === "offline"
          ? [t("worktrees.noAnswer")]
          : [
              `${t("worktrees.removeRefused")} ${refusalText(result.code, result.message, t, result)}`,
            ],
      );
    } else {
      const done = result.data;
      const freed = done.removed.reduce((sum, r) => sum + (r.freedBytes ?? 0), 0);
      let removedLine = "";
      if (done.removed.length > 0) {
        removedLine =
          freed > 0
            ? t("worktrees.freed", { size: formatBytes(freed, lang) })
            : t(
                done.removed.length === 1
                  ? "worktrees.removedNoSizeOne"
                  : "worktrees.removedNoSize",
                {
                  n: done.removed.length,
                },
              );
      }
      const lines = [
        removedLine,
        ...done.removed
          .filter((r) => r.branchKept)
          .map((r) =>
            t("worktrees.branchKept", {
              branch: all.find((i) => i.path === r.path)?.branch ?? r.path,
            }),
          ),
        ...done.kept.map((k) =>
          t("worktrees.keptItem", {
            branch: all.find((i) => i.path === k.path)?.branch ?? k.path,
            reason: reasonOf(k.reason, k.detail),
          }),
        ),
      ].filter(Boolean);
      setNotice(lines);
    }
    await read();
  };

  return (
    <Panel title={t("worktrees.title")} label={t("worktrees.title")} slot="host-worktrees">
      <div ref={retryFocus.holder}>
        <Stack gap={3}>
          {!data && reading && !failed && <LoadingState label={t("worktrees.loading")} />}
          {/* An offline host that was never read has nothing to show: say why (#4684). */}
          {!data && !failed && host.status === "offline" && (
            <p className="text-muted-foreground text-sm">{t("worktrees.offline")}</p>
          )}
          {!data && failed && (
            <ErrorState
              message={t("worktrees.readFailed")}
              retryLabel={t("worktrees.retry")}
              onRetry={() => void retryFocus.retry(read)}
            />
          )}
          {data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {count === 1 ? t("worktrees.countOne") : t("worktrees.count", { n: count })}
                </span>
                <ActionButton
                  ref={scanButton}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    // The lines about the last removal describe the list before this scan.
                    setNotice([]);
                    return read();
                  }}
                >
                  {t("worktrees.scan")}
                </ActionButton>
              </div>
              {failed && <InlineNotice tone="error">{t("worktrees.scanFailed")}</InlineNotice>}
              {low && (
                <p className="flex items-center gap-1 text-sm text-status-needs-you">
                  <TriangleAlert aria-hidden="true" className="size-4" />
                  {t("worktrees.lowDisk", {
                    free: formatBytes(low.freeBytes, lang),
                    total: formatBytes(low.totalBytes, lang),
                  })}
                </p>
              )}
              <fieldset
                aria-label={t("worktrees.filters")}
                className="m-0 flex flex-wrap gap-2 border-0 p-0"
              >
                {FILTERS.map((name) => (
                  <Button
                    key={name}
                    size="sm"
                    variant="outline"
                    aria-pressed={filter === name}
                    onClick={() => setFilter(name)}
                  >
                    {t(`worktrees.${name}` as Key)}
                  </Button>
                ))}
                <label className="flex items-center gap-1 text-xs">
                  {t("worktrees.sort")}
                  <select
                    aria-label={t("worktrees.sort")}
                    value={sort}
                    onChange={(e) => setSort(e.target.value as Sort)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="age">{t("worktrees.sortAge")}</option>
                    <option value="size">{t("worktrees.sortSize")}</option>
                  </select>
                </label>
              </fieldset>
              {count === 0 ? (
                <p className="text-muted-foreground text-sm">{t("worktrees.empty")}</p>
              ) : (
                <>
                  {shown.length === 0 ? (
                    // A filter can hide every row: the select buttons and the list would sit over nothing.
                    <p className="text-muted-foreground text-sm">{t("worktrees.noMatch")}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPicked(removable.filter((i) => i.suggested).map((i) => i.path))
                          }
                        >
                          {t("worktrees.selectSuggested")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPicked(removable.map((i) => i.path))}
                        >
                          {t("worktrees.selectAll")}
                        </Button>
                      </div>
                      <ul className="flex flex-col">
                        {shown.map((item) => (
                          <Row
                            key={item.path}
                            item={item}
                            t={t}
                            lang={lang}
                            checked={picked.includes(item.path)}
                            onToggle={() => toggle(item.path)}
                          />
                        ))}
                      </ul>
                      {/* The reason is a line of the panel, not ActionButton's box hung off the button: at 390 px
                      that box covered the next group (#3999, as #3862 for the host overview). */}
                      <ActionButton
                        ref={removeButton}
                        variant="destructive"
                        size="sm"
                        className="self-start"
                        disabled={chosen.length === 0 || removing}
                        aria-describedby={chosen.length === 0 ? reasonId : undefined}
                        onClick={() => {
                          confirmed.current = false;
                          setConfirming(true);
                        }}
                      >
                        {removeLabel}
                      </ActionButton>
                      {chosen.length === 0 && (
                        <p id={reasonId} className="text-muted-foreground text-xs">
                          {t("worktrees.removeNeeds")}
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {notice.length > 0 && (
            <output className="flex flex-col gap-1 text-sm">
              {notice.map((line) => (
                // A host message may name a long path with no break point (#4876).
                <span key={line} className="break-words">
                  {line}
                </span>
              ))}
            </output>
          )}
          {confirming && (
            <ConfirmDialog
              message={t("worktrees.confirm", {
                size: formatBytes(
                  chosen.reduce((sum, i) => sum + (i.sizeBytes ?? 0), 0),
                  lang,
                ),
              })}
              confirmLabel={t("worktrees.removeConfirm")}
              destructive
              onRestoreFocus={() =>
                (confirmed.current ? scanButton : removeButton).current?.focus()
              }
              onCancel={() => setConfirming(false)}
              onConfirm={() => {
                confirmed.current = true;
                setConfirming(false);
                void remove();
              }}
            >
              {/* One worktree per line, so a card title with a semicolon is not two; a long list scrolls
              inside the dialog and takes the focus, so the keys can scroll it (#4455). */}
              <Stack
                as="ul"
                gap={1}
                scrolls
                label={t("worktrees.confirmList")}
                className="worktree-confirm-list text-sm focus-visible:outline-2 focus-visible:outline-ring"
              >
                {chosen.map((item) => (
                  <li key={item.path} className="break-words">
                    {describe(item)}
                  </li>
                ))}
              </Stack>
            </ConfirmDialog>
          )}
        </Stack>
      </div>
    </Panel>
  );
}
