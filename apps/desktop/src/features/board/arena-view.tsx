import { type Arena, type ArenaVariant, type CardDiff, StepStatus } from "@flightdeck/protocol";
import { type Ref, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { usd } from "../costs/index.ts";
import { DiffView } from "../review/ui.ts";
import { stepStatusLabel } from "../runenv/index.ts";
import { StatusBadge } from "../sessions/ui.ts";

/** A variant that has not stopped working cannot be chosen yet. */
const WORKING = new Set(["starting", "running", "awaiting_permission"]);

/** Still starting, queued or working: the comparison is not final. */
export const variantBusy = (variant: ArenaVariant) =>
  variant.queued ||
  (variant.sessionStatus !== null && WORKING.has(variant.sessionStatus)) ||
  (variant.worktreePath === null && variant.notice === null);

const duration = (ms: number | null) => {
  if (ms === null) return "—";
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
};

/** The arena's variants side by side: state, duration, cost, files, checks and their diffs. */
export function ArenaView(
  props: Readonly<{
    arena: Arena;
    loadDiff(variantId: string): Promise<CardDiff | null>;
    onChoose(variant: ArenaVariant): void;
    /** The variant whose choice the host has not answered: no variant can be chosen meanwhile (#5355). */
    pending?: string | null;
    /** Phase 20: the name of a variant's persona, by its id. */
    personaName?(id: string): string;
    /** The comparison itself, so the card can hand it the focus once the arena starts (#5168). */
    holder?: Ref<HTMLElement>;
  }>,
) {
  const t = useT();
  const { variants } = props.arena;
  const done = variants.filter((variant) => !variantBusy(variant)).length;
  // How many had stopped when the comparison appeared: a comparison that is already final says nothing (#5436).
  const first = useRef(done);
  return (
    <section
      ref={props.holder}
      tabIndex={-1}
      aria-label={t("arenaUi.comparison")}
      className="grid gap-3 focus-visible:outline-2 focus-visible:outline-ring @2xl:grid-cols-2 @7xl:grid-cols-4"
    >
      {/* Always in the page, so a screen reader says each variant that finishes under the open comparison. */}
      <output data-slot="arena-progress" className="sr-only">
        {done === first.current ? "" : t("arenaUi.progress", { done, total: variants.length })}
      </output>
      {variants.map((variant) => (
        <VariantColumn key={variant.id} variant={variant} {...props} />
      ))}
    </section>
  );
}

function VariantColumn(
  props: Readonly<{
    variant: ArenaVariant;
    loadDiff(variantId: string): Promise<CardDiff | null>;
    onChoose(variant: ArenaVariant): void;
    pending?: string | null;
    /** Phase 20: the name of a variant's persona, by its id. */
    personaName?(id: string): string;
  }>,
) {
  const t = useT();
  /** A check's status in the app language; one the app does not know stays as the host sent it. */
  const checkStatus = (status: string) => {
    const known = StepStatus.safeParse(status);
    return known.success ? stepStatusLabel(known.data, t) : status;
  };
  const { variant } = props;
  const [diff, setDiff] = useState<CardDiff | null>(null);
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  // A refused choice turns the buttons on again: the one that was pressed takes back the focus the off state dropped.
  const chooseButton = useRef<HTMLButtonElement>(null);
  const wasPending = useRef(false);
  useEffect(() => {
    const mine = props.pending === variant.id;
    const active = document.activeElement;
    if (wasPending.current && !mine && (!active || active === document.body)) {
      chooseButton.current?.focus();
    }
    wasPending.current = mine;
  }, [props.pending, variant.id]);
  // The request the screen waits for: an answer to an earlier one, or to a hidden panel, is dropped.
  const latest = useRef(0);
  // Nothing to see or to choose until the variant has its worktree and has stopped working.
  const ready = variant.worktreePath !== null;
  const toggleDiff = () => {
    setShown(!shown);
    const mine = ++latest.current;
    if (shown) {
      setAsking(false);
      return;
    }
    // The diff comes from the host: it says it is loading, and says so when the host refuses (#4562).
    setDiff(null);
    setRefused(false);
    setAsking(true);
    void props.loadDiff(variant.id).then((loaded) => {
      if (mine !== latest.current) return;
      setAsking(false);
      setDiff(loaded);
      setRefused(loaded === null);
    });
  };
  return (
    <section
      aria-label={t("arenaUi.variantName", { name: variant.label })}
      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="wrap-anywhere font-semibold">
          {t("arenaUi.variantName", { name: variant.label })}
        </h3>
        {variant.queued && <Badge variant="outline">{t("arenaUi.queued")}</Badge>}
        {variant.sessionStatus && <StatusBadge status={variant.sessionStatus} />}
      </div>
      <p className="wrap-anywhere text-muted-foreground text-xs">
        {variant.model ?? t("arenaUi.modelDefault")}
        {variant.effort && ` · ${t("arenaUi.effortValue", { effort: variant.effort })}`}
        {variant.persona &&
          ` · ${t("arenaUi.personaValue", { name: props.personaName?.(variant.persona) ?? variant.persona })}`}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{t("arenaUi.duration")}</dt>
        <dd className="tabular-nums">{duration(variant.durationMs)}</dd>
        <dt className="text-muted-foreground">{t("arenaUi.cost")}</dt>
        <dd className="tabular-nums">
          <output aria-label={t("arenaUi.costOf")}>
            {variant.costUsd === null ? "—" : usd(variant.costUsd, t.lang)}
          </output>
        </dd>
        <dt className="text-muted-foreground">{t("arenaUi.files")}</dt>
        <dd>
          {variant.files.length === 0 ? (
            <span>{t("arenaUi.noFiles")}</span>
          ) : (
            <span className="tabular-nums">
              {variant.files.length} · +{variant.files.reduce((sum, f) => sum + f.additions, 0)} −
              {variant.files.reduce((sum, f) => sum + f.deletions, 0)}
            </span>
          )}
        </dd>
        <dt className="text-muted-foreground">{t("arenaUi.checks")}</dt>
        <dd>
          {variant.checks.length === 0 ? (
            <span>{t("arenaUi.noChecks")}</span>
          ) : (
            <ul>
              {variant.checks.map((check) => (
                <li key={check.stepId} className="wrap-anywhere">
                  {check.stepId}: {checkStatus(check.status)}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
      {variant.notice && (
        <p className="wrap-anywhere text-status-needs-you text-xs">{variant.notice}</p>
      )}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!ready} onClick={toggleDiff}>
          {t(shown ? "arenaUi.hideDiff" : "arenaUi.showDiff")}
        </Button>
        <Button
          size="sm"
          // A variant that failed to start has no worktree: choosing it would remove the ones that worked (#4560).
          ref={chooseButton}
          disabled={variantBusy(variant) || !ready || (props.pending ?? null) !== null}
          onClick={() => props.onChoose(variant)}
          aria-label={t("arenaUi.choose", { name: variant.label })}
        >
          {t("arenaUi.choose", { name: variant.label })}
        </Button>
      </div>
      {shown && asking && (
        <output className="text-muted-foreground text-xs">{t("arenaUi.diffLoading")}</output>
      )}
      {shown && refused && (
        <p role="alert" className="text-status-needs-you text-xs">
          {t("arenaUi.diffFailed")}
        </p>
      )}
      {shown && diff && (
        <div className="flex flex-col gap-3">
          <ul aria-label={t("diff.changedFiles")} className="flex flex-col gap-1 text-sm">
            {diff.files.map((file) => (
              <li key={`${file.path}:${file.uncommitted}`} className="flex items-center gap-2">
                <span className="wrap-anywhere min-w-0 font-mono text-xs">{file.path}</span>
                <span className="text-muted-foreground text-xs tabular-nums">{`+${file.additions} −${file.deletions}`}</span>
                {file.uncommitted && (
                  <Badge variant="outline" className="text-status-needs-you">
                    {t("diff.uncommitted")}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
          <DiffView
            files={diff.files}
            mode="unified"
            selection={null}
            onPick={() => {}}
            composer={null}
          />
        </div>
      )}
    </section>
  );
}
