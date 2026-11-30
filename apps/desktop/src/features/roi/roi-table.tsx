import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import type { Key } from "@/i18n/index";
import type { AppStore } from "@/lib/app-store";
import { useStoreSlice } from "@/lib/use-store";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { LoadingState, WideTable } from "@/shared/layout/index.ts";
import { usd } from "../costs/index.ts";
import { roiMultiple } from "./domain/roi.ts";
import { answeredHosts, failedHosts, type RoiAnswer } from "./domain/roi-answers.ts";
import { csvOf, type RoiColumn, rowsFrom, sortRows, totalsOf } from "./domain/roi-table.ts";
import { RoiReadFailed } from "./roi-read-failed.tsx";

const COLUMNS: RoiColumn[] = [
  "project",
  "cost",
  "cards",
  "prs",
  "costPerCard",
  "costPerPr",
  "hours",
  "value",
  "roi",
];
const DASH = "—";
/** The first column stays in view while the table scrolls sideways. */
const STICKY = " sticky left-0 z-1 bg-background";
/** Header and row-head cells; the first column sticks while the table scrolls sideways. */
const HEAD_CELL = "py-1 pr-3 font-medium";
const HEAD_CELL_STICKY = HEAD_CELL + STICKY;
const ROW_HEAD_CELL = "py-1 pr-3 font-normal" + STICKY;
const TOTAL_HEAD_CELL = "py-1 pr-3 text-left" + STICKY;
const money = (n: number | null, lang: string) => (n === null ? DASH : usd(n, lang));
const REFRESH_MS = 30_000;

/** The `aria-sort` of a column header: ascending or descending when it is the sorted one. */
function ariaSort(
  sort: { column: string; direction: "asc" | "desc" } | null | undefined,
  column: string,
): "ascending" | "descending" | undefined {
  if (sort?.column !== column) return undefined;
  return sort.direction === "asc" ? "ascending" : "descending";
}

/**
 * Phase 36: the project table of the Costs screen: what each project of the scope delivered for
 * what it cost. Sortable by every column; a figure that cannot be computed shows a dash, and the
 * footer adds up the rows.
 */
export function RoiTable(
  props: Readonly<{
    store: AppStore;
    hostIds: string[];
    from: string;
    to: string;
    /** The client selection of the screen. */
    selection: string;
    projectName: (projectKey: string) => string;
  }>,
) {
  const { store, from, to, selection, projectName } = props;
  const t = useT();
  /** Try again leaves with the error it answered: the focus stays in the table's region (#4810). */
  const retryFocus = useRetryFocus();
  // The money is the app's own settings: a saved rate shows at once.
  useStoreSlice(store, ["roiRevision"]);
  // Null until a host answers, so a slow read is never shown as "no project".
  const [answers, setAnswers] = useState<RoiAnswer[] | null>(null);
  const [sort, setSort] = useState<{ column: RoiColumn; direction: "asc" | "desc" } | null>(null);
  const hostKey = props.hostIds.join("|");

  // The read asked last is the one that counts: an earlier period answering late is dropped.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const all = await store.roiFigures.summaries(
      from,
      to === store.today() ? store.roiFigures.today() : to,
    );
    if (mine === latest.current) {
      setAnswers(all.filter((a) => hostKey.split("|").includes(a.hostId)));
    }
  }, [store, from, to, hostKey]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      clearInterval(timer);
      latest.current++;
    };
  }, [load]);
  const failed = failedHosts(answers ?? []);

  const scope = store.clientScope.get();
  const rows = rowsFrom({
    summaries: answeredHosts(answers ?? []),
    inScope: (key) => scope.includes(selection, key),
    moneyOf: (key) => store.roiFigures.moneyOf(key),
    nameOf: (key, name) => projectName(key) || name,
    lang: t.lang,
  });
  // Before any click the rows are sorted by cost, high to low, and the header says so.
  const order = sort ?? { column: "cost", direction: "desc" };
  const shown = sortRows(rows, order.column, order.direction);
  const totals = totalsOf(rows);
  const label = (column: RoiColumn) => t(`roiUi.table.${column}` as Key);
  const click = (column: RoiColumn) =>
    setSort(
      order.column === column
        ? { column, direction: order.direction === "asc" ? "desc" : "asc" }
        : { column, direction: "asc" },
    );

  // The file's name holds its period: the line is shown only while that period is on screen.
  const csvName = `roi-${from}_${to}.csv`;
  // The file the last press saved; a new press clears it, and a cancel leaves it clear.
  const [saved, setSaved] = useState<string | null>(null);
  const exportCsv = async () => {
    setSaved(null);
    // The cells stay plain numbers, so the file parses; the unit is in the Return on cost header.
    const header = COLUMNS.map((c) => (c === "roi" ? t("roiUi.table.roiCsv") : label(c)));
    const text = csvOf(shown, [...header, t("roiUi.table.derivation")], (row) =>
      row.figures.derivation.map((d) => t(d.key as Key, d.vars)).join("; "),
    );
    if (await store.system.saveFile(csvName, text)) setSaved(csvName);
  };

  return (
    <section
      ref={retryFocus.holder}
      tabIndex={-1}
      aria-label={t("roiUi.tableTitle")}
      className="flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium text-sm">{t("roiUi.tableTitle")}</h2>
        {rows.length > 0 && (
          <ActionButton variant="outline" size="sm" onClick={exportCsv}>
            {t("roiUi.table.exportCsv")}
          </ActionButton>
        )}
      </div>
      {rows.length > 0 && saved === csvName && (
        <InlineNotice tone="info">{t("roiUi.table.saved", { file: saved })}</InlineNotice>
      )}
      {answers === null && <LoadingState label={t("roiUi.loading")} />}
      {failed.length > 0 && (
        <RoiReadFailed store={store} hostIds={failed} onRetry={() => void retryFocus.retry(load)} />
      )}
      {/* Always in the page, so the change of its text is read out; it takes no room while empty (#5362). */}
      <output data-slot="roi-table-status" className="text-muted-foreground text-sm empty:sr-only">
        {answers !== null && rows.length === 0 && failed.length === 0 ? t("roiUi.table.empty") : ""}
      </output>
      {rows.length > 0 && (
        // Nine columns that only mean something side by side: they scroll inside the frame (#641).
        <WideTable name={t("roiUi.tableTitle")}>
          <table
            aria-label={t("roiUi.tableTitle")}
            className="w-full text-left text-sm tabular-nums"
          >
            <thead>
              <tr>
                {COLUMNS.map((column, index) => (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={ariaSort(order, column)}
                    className={index === 0 ? HEAD_CELL_STICKY : HEAD_CELL}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-auto min-h-6 px-0"
                      onClick={() => click(column)}
                    >
                      {label(column)}
                      {order.column === column &&
                        (order.direction === "asc" ? (
                          <ArrowUp aria-hidden="true" />
                        ) : (
                          <ArrowDown aria-hidden="true" />
                        ))}
                    </Button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.key} className="border-t">
                  <th scope="row" data-name-cell="" className={ROW_HEAD_CELL}>
                    {row.name}
                  </th>
                  <td className="pr-3">{usd(row.figures.costUsd, t.lang)}</td>
                  <td className="pr-3">{row.figures.cards}</td>
                  <td className="pr-3">{row.figures.prsMerged}</td>
                  <td className="pr-3">{money(row.figures.costPerCard, t.lang)}</td>
                  <td className="pr-3">{money(row.figures.costPerPr, t.lang)}</td>
                  <td className="pr-3">{row.figures.hours === 0 ? DASH : row.figures.hours}</td>
                  <td className="pr-3">{money(row.figures.valueUsd, t.lang)}</td>
                  <td className="pr-3">
                    {row.figures.roi === null ? DASH : roiMultiple(row.figures.roi, t.lang)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-medium">
                <th scope="row" className={TOTAL_HEAD_CELL}>
                  {t("roiUi.table.total")}
                </th>
                <td className="pr-3">{usd(totals.costUsd, t.lang)}</td>
                <td className="pr-3">{totals.cards}</td>
                <td className="pr-3">{totals.prsMerged}</td>
                <td className="pr-3">{money(totals.costPerCard, t.lang)}</td>
                <td className="pr-3">{money(totals.costPerPr, t.lang)}</td>
                <td className="pr-3">{totals.hours === 0 ? DASH : totals.hours}</td>
                <td className="pr-3">{money(totals.valueUsd, t.lang)}</td>
                <td className="pr-3">
                  {totals.roi === null ? DASH : roiMultiple(totals.roi, t.lang)}
                </td>
              </tr>
            </tfoot>
          </table>
        </WideTable>
      )}
    </section>
  );
}
