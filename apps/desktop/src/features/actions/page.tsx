import type { ActionInfo, ActionList, ActionRunInfo } from "@flightdeck/protocol";
import { Plus, Terminal } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SecretMeta } from "@/features/vault/index.ts";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { focusPageTitle, useMinLoading } from "@/shared/hooks/index.ts";
import { EmptyState, ErrorState, LoadingState, Page } from "@/shared/layout/index.ts";
import { actionIssueText, refusalText } from "../../i18n/errors.ts";
import { formatDecimal } from "../../i18n/format.ts";
import type { T } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import type { ActionSeed } from "../snippets/index.ts";
import { isProd } from "../ssh/index.ts";
import { ActionForm } from "./action-form.tsx";

/** Where the action runs, in words: this host, a named one or an SSH destination. */
function whereText(t: T, action: ActionInfo): string {
  if (action.ssh) return t("actionsUi.ssh", { destination: action.ssh });
  if (action.host) return t("actionsUi.onHost", { host: action.host });
  return t("actionsUi.here");
}

/** Whether the action uses a vault secret tagged as production. */
function usesProdSecret(action: ActionInfo, secrets: SecretMeta[]): boolean {
  const ids = new Set([...action.secrets.values, ...action.secrets.files]);
  return secrets.some((s) => ids.has(s.id) && isProd(s.tags));
}

/** One action's runs, newest first; the output is shown as the daemon masked it. */
function Runs(
  props: Readonly<{ id: string; store: AppStore; action: ActionInfo; runs: ActionRunInfo[] }>,
) {
  const { store, action } = props;
  const { t } = store.i18n;
  if (props.runs.length === 0) {
    return (
      <p id={props.id} className="text-muted-foreground text-xs">
        {t("actionsUi.noRuns")}
      </p>
    );
  }
  return (
    <ul
      id={props.id}
      aria-label={t("actionsUi.runs", { name: action.name })}
      className="flex flex-col gap-2"
    >
      {props.runs.map((run) => (
        <li key={run.id} className="flex flex-col gap-1 text-xs">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <time dateTime={run.startedAt} className="text-muted-foreground tabular-nums">
              {store.formatDateTime(run.startedAt)}
            </time>
            <span>{t(`actionsUi.requester.${run.requestedBy}`)}</span>
            <strong className={run.exitCode === 0 ? "text-status-idle" : "text-status-error"}>
              {t("actionsUi.exit", { code: run.exitCode })}
            </strong>
            <span className="text-muted-foreground tabular-nums">
              {formatDecimal(run.durationMs / 1000, t.lang)} s
            </span>
            {run.timedOut && <span>{t("actionsUi.timedOut")}</span>}
            {run.truncated && <span>{t("actionsUi.truncated")}</span>}
          </span>
          {run.output && (
            // A named region whose text a keyboard can scroll: a long unbroken line overflows the
            // row, and a screen reader says which run the text belongs to (a bare pre takes no name).
            <section
              aria-label={t("actionsUi.runOutput", {
                time: store.formatDateTime(run.startedAt),
                requester: t(`actionsUi.requester.${run.requestedBy}`),
              })}
            >
              <pre
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a long line scrolls sideways; focus lets the keyboard do it
                tabIndex={0} // NOSONAR: a region that scrolls must take focus, or the keyboard cannot scroll it (axe scrollable-region-focusable)
                className="overflow-x-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono focus-visible:outline-2 focus-visible:outline-ring"
              >
                {run.output}
              </pre>
            </section>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A project's actions: the commands that use a vault secret without Claude seeing it, each with
 * where it runs, how it asks for approval, the secrets it uses and its parameters.
 */
/** The problems of the actions file in the app's language; an older host sends only its text. */
const problemsOf = (list: ActionList, t: T): string[] =>
  list.issues ? list.issues.map((issue) => actionIssueText(issue, t)) : list.errors;

export function ActionsPage(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    projectId: string;
    projectName: string;
    /** Opens the form on a new action filled from a snippet (phase 18). */
    draft?: ActionSeed;
  }>,
) {
  const { store, hostId, projectId } = props;
  const { t } = store.i18n;
  const base = useId();
  const problemsId = `${base}-problems`;
  /** The id of an action's runs list, which its Runs button controls (by its place, so no two share one). */
  const runsId = (index: number) => `${base}-runs-${index}`;
  const [actions, setActions] = useState<ActionInfo[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  /** The runs of the actions whose history is open, by `source:name`. */
  const [history, setHistory] = useState<Record<string, ActionRunInfo[]>>({});
  const [trusting, setTrusting] = useState<ActionInfo | null>(null);
  /** `"new"` for the creation, an action made in the app for its editing. */
  const [editing, setEditing] = useState<ActionInfo | "new" | null>(props.draft ? "new" : null);
  const [removing, setRemoving] = useState<ActionInfo | null>(null);
  /** `actions.list` failed (#2609): the page says so and offers a retry, not a loading shape for good. */
  const [loadFailed, setLoadFailed] = useState(false);
  const loading = useMinLoading(actions === null && !loadFailed);
  /** Why the last Remove, Trust or Runs was refused (#4986): the toast's retry would drop the answer. */
  const [refused, setRefused] = useState<string | null>(null);
  /** What the last Trust, Save or Remove did, said by an `output` that is in the page from the start (#5466). */
  const [done, setDone] = useState<string | null>(null);
  /** The row a removal hands the focus to (`source:name`), or none for the New action button (#4987). */
  const landing = useRef<{ key: string | null } | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  // After every render: a removal that landed sets `landing`, and the next commit is the one without its row.
  useEffect(() => {
    const target = landing.current;
    if (!target) return;
    landing.current = null;
    const row = [...document.querySelectorAll<HTMLElement>("[data-action-row]")].find(
      (el) => el.dataset.actionRow === target.key,
    );
    (row?.querySelector("button") ?? newButton.current)?.focus();
  });

  /** Opens the form with the last result emptied, so a second save of the same action is said again. */
  const openForm = (what: ActionInfo | "new") => {
    setDone(null);
    setEditing(what);
  };

  const load = useCallback(async () => {
    // A retry shows the loading shape again, so the person sees it was taken.
    setLoadFailed(false);
    // The page has its own retry, so the toast offers none that would throw the answer away.
    const list = await store.hostCommand(hostId, "actions.list", { projectId }, { retry: false });
    // `hostCommand` raises the toast with the reason and answers null for a refused request.
    setLoadFailed(!list);
    if (!list) return;
    setActions(list.actions);
    setErrors(problemsOf(list, t));
  }, [store, hostId, projectId, t]);
  useEffect(() => {
    void load();
  }, [load]);

  const toggleRuns = async (action: ActionInfo) => {
    const key = `${action.source}:${action.name}`;
    if (history[key]) {
      setHistory(({ [key]: _closed, ...rest }) => rest);
      return;
    }
    setRefused(null);
    const result = await store.hostRequest(hostId, "actions.runs", {
      projectId,
      name: action.name,
    });
    if (!result.ok) return setRefused(refusalText(result.code, result.message, t, result));
    // Another action's answer may land while this one was out: write over the state as it is now.
    setHistory((open) => ({ ...open, [key]: result.data.runs }));
  };
  const remove = async (action: ActionInfo) => {
    setRemoving(null);
    setRefused(null);
    setDone(null);
    const result = await store.hostRequest(hostId, "actions.remove", {
      projectId,
      name: action.name,
    });
    if (!result.ok) return setRefused(refusalText(result.code, result.message, t, result));
    const list = actions ?? [];
    const at = list.indexOf(action);
    const next = at < 0 ? undefined : (list[at + 1] ?? list[at - 1]);
    landing.current = { key: next ? `${next.source}:${next.name}` : null };
    setActions(result.data.actions);
    setErrors(problemsOf(result.data, t));
    setDone(t("actionsUi.removeDone", { name: action.name }));
  };
  const trust = async (action: ActionInfo) => {
    setTrusting(null);
    setRefused(null);
    setDone(null);
    const result = await store.hostRequest(hostId, "actions.trust", {
      projectId,
      name: action.name,
      hash: action.hash,
    });
    if (!result.ok) return setRefused(refusalText(result.code, result.message, t, result));
    const updated = result.data;
    // The row's Trust button leaves with the trust: the focus stays in the row.
    landing.current = { key: `${updated.source}:${updated.name}` };
    setActions((list) =>
      (list ?? []).map((a) =>
        a.name === updated.name && a.source === updated.source ? updated : a,
      ),
    );
    setDone(t("actionsUi.trustDone", { name: updated.name }));
  };

  return (
    <Page
      title={t("actionsUi.title", { project: props.projectName })}
      actions={
        <Button ref={newButton} size="sm" onClick={() => openForm("new")}>
          <Plus aria-hidden="true" />
          {t("actionsUi.new")}
        </Button>
      }
    >
      <div className="flex max-w-3xl flex-col gap-3">
        <p role="note" className="text-muted-foreground text-xs">
          {t("actionsUi.sameUser")}
        </p>
        {loading && <LoadingState label={t("actionsUi.loading")} />}
        {!loading && loadFailed && (
          <ErrorState
            message={t("actionsUi.loadFailed")}
            retryLabel={t("actionsUi.retry")}
            onRetry={() => {
              focusPageTitle();
              void load();
            }}
          />
        )}
        {refused && <InlineNotice tone="error">{refused}</InlineNotice>}
        <output data-slot="actions-result" className="sr-only">
          {done}
        </output>
        {/* In the page from the first render, so what fills it after the load is announced (#5465). */}
        <output data-slot="actions-empty" className="empty:sr-only">
          {actions?.length === 0 && (
            <EmptyState
              icon={Terminal}
              title={t("actionsUi.empty")}
              action={<Button onClick={() => openForm("new")}>{t("actionsUi.emptyAction")}</Button>}
            />
          )}
        </output>
        {errors.length > 0 && (
          // An alert: what a remove or a save leaves in the file is announced as it appears.
          <section role="alert">
            <h2 id={problemsId} className="font-medium text-status-error text-xs">
              {t("actionsUi.problems")}
            </h2>
            <ul
              aria-labelledby={problemsId}
              className="flex flex-col gap-1 text-status-error text-xs"
            >
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </section>
        )}
        <ul aria-label={t("actionsUi.list")} className="flex flex-col gap-2">
          {(actions ?? []).map((action, index) => {
            const secrets = [...action.secrets.values, ...action.secrets.files];
            const params = Object.keys(action.params);
            const key = `${action.source}:${action.name}`;
            const prodHere = !action.ssh && usesProdSecret(action, store.getState().secrets);
            return (
              <li
                key={key}
                data-action-row={key}
                aria-label={t("actionsUi.row", { name: action.name })}
                className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-sm"
              >
                <strong className="action-text font-medium">{action.name}</strong>
                <span className="action-text text-muted-foreground text-xs">
                  {action.description}
                </span>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline" className="action-badge">
                    {whereText(t, action)}
                  </Badge>
                  <Badge variant="outline">{t(`actionsUi.approval.${action.approval}`)}</Badge>
                  <Badge variant="outline">{t(`actionsUi.source.${action.source}`)}</Badge>
                  <Badge
                    variant="outline"
                    className={action.trusted ? "text-status-idle" : "text-status-needs-you"}
                  >
                    {t(action.trusted ? "actionsUi.trusted" : "actionsUi.notTrusted")}
                  </Badge>
                </div>
                {secrets.length > 0 && (
                  <span className="action-text text-xs">
                    {t("actionsUi.secrets", { names: secrets.join(", ") })}
                  </span>
                )}
                <ActionButton
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  aria-label={t(history[key] ? "actionsUi.hideRuns" : "actionsUi.showRuns", {
                    name: action.name,
                  })}
                  aria-expanded={Boolean(history[key])}
                  aria-controls={history[key] ? runsId(index) : undefined}
                  onClick={() => toggleRuns(action)}
                >
                  {t(history[key] ? "actionsUi.hideRunsButton" : "actionsUi.runsButton")}
                </ActionButton>
                {history[key] && (
                  <Runs
                    id={runsId(index)}
                    store={store}
                    action={action}
                    runs={history[key] ?? []}
                  />
                )}
                {action.source === "app" && (
                  <span className="flex gap-1 self-start">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("actionsUi.edit", { name: action.name })}
                      onClick={() => openForm(action)}
                    >
                      {t("actionsUi.editButton")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("actionsUi.remove", { name: action.name })}
                      onClick={() => setRemoving(action)}
                    >
                      {t("actionsUi.removeButton")}
                    </Button>
                  </span>
                )}
                {prodHere && (
                  <span className="action-text text-status-needs-you text-xs">
                    {t("actionsUi.prodHere")}
                  </span>
                )}
                {action.changed.length > 0 && (
                  <span className="action-text text-status-needs-you text-xs">
                    {t("actionsUi.changedSince", { what: action.changed.join(", ") })}
                  </span>
                )}
                {!action.trusted && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => setTrusting(action)}
                  >
                    {t("actionsUi.trust", { name: action.name })}
                  </Button>
                )}
                {params.length > 0 && (
                  <span className="action-text text-xs">
                    {t("actionsUi.params", { names: params.join(", ") })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {editing && (
        <ActionForm
          store={store}
          hostId={hostId}
          projectId={projectId}
          initial={editing === "new" ? null : editing}
          {...(editing === "new" && props.draft ? { seed: props.draft } : {})}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setRefused(null);
            setDone(t("actionsUi.saveDone", { name: saved.name }));
            // A new action may have been opened from the empty state's button, gone by now (#5196): the saved row
            // takes the focus. An edit keeps its Edit button, which the dialog gives the focus back to.
            if (editing === "new") landing.current = { key: `${saved.source}:${saved.name}` };
            setActions((list) => [
              ...(list ?? []).filter((a) => !(a.name === saved.name && a.source === saved.source)),
              saved,
            ]);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={t("actionsUi.removeMessage", { name: removing.name })}
          confirmLabel={t("actionsUi.removeButton")}
          destructive
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
      {trusting && (
        <ConfirmDialog
          message={`${t("actionsUi.trustMessage", { name: trusting.name, run: trusting.run.join(" ") })}${
            trusting.changed.length > 0
              ? ` ${t("actionsUi.changedSince", { what: trusting.changed.join(", ") })}.`
              : ""
          }`}
          confirmLabel={t("actionsUi.trustLabel")}
          onConfirm={() => void trust(trusting)}
          onCancel={() => setTrusting(null)}
        />
      )}
    </Page>
  );
}
