import type { Automation, AutomationRun, WorkflowInfo } from "@flightdeck/protocol";
import { Plus, Workflow } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/shared/feedback/index.ts";
import { focusPageTitle, useMinLoading } from "@/shared/hooks/index.ts";
import { EmptyState, ErrorState, LoadingState, Page, Stack } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { AutomationForm } from "./automation-form.tsx";
import {
  actionText,
  causeText,
  confirmOnText,
  detailText,
  triggerText,
} from "./domain/automations.ts";

/**
 * A refused read or row command is answered here: the control comes back on and the person presses it again. The banner's
 * Try again would re-send it and drop the answer, and a turn on or a delete it repeats later runs unseen (#5051).
 */
const NO_BANNER_RETRY = { retry: false } as const;

const RUN_TONE: Record<AutomationRun["status"], string> = {
  ok: "text-status-idle",
  failed: "text-status-error",
  ignored: "text-muted-foreground",
  skipped: "text-muted-foreground",
  limited: "text-status-needs-you",
  missed: "text-status-needs-you",
};

function Runs(props: Readonly<{ store: AppStore; automation: Automation; runs: AutomationRun[] }>) {
  const { store, automation } = props;
  const { t } = store.i18n;
  if (props.runs.length === 0) {
    return <p className="text-muted-foreground text-xs">{t("automationsUi.noRuns")}</p>;
  }
  return (
    // A long history scrolls inside its row; the list takes the keyboard focus so it can be scrolled.
    <Stack
      as="ul"
      gap={1}
      scrolls
      label={t("automationsUi.runs", { name: automation.name })}
      className="max-h-64 overflow-y-auto text-xs"
    >
      {props.runs.map((run) => (
        // `wrap-anywhere`: the host's text can be one long path, which would keep its width and scroll the list sideways (#4629).
        <li key={run.id} className="flex flex-wrap items-baseline gap-x-2 wrap-anywhere">
          <time dateTime={run.firedAt} className="text-muted-foreground tabular-nums">
            {store.formatDateTime(run.firedAt)}
          </time>
          <span>{causeText(t, (iso) => store.formatDateTime(iso), run)}</span>
          <strong className={RUN_TONE[run.status]}>
            {t(`automationsUi.runStatus.${run.status}` as Key)}
          </strong>
          {run.detail && <span className="text-muted-foreground">{detailText(t, run)}</span>}
        </li>
      ))}
    </Stack>
  );
}

/** A control that turned disabled drops the focus: it is on the page body, or still on a button that is off. */
function focusIsLost() {
  const at = document.activeElement;
  return !at || at === document.body || (at instanceof HTMLButtonElement && at.disabled);
}

/**
 * A project's automations: the guided creation, turning one on (after showing what it will do),
 * the history of its firings, editing and removing.
 */
export function AutomationsPage(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    projectId: string;
    projectName: string;
  }>,
) {
  const { store, hostId, projectId } = props;
  const { t } = store.i18n;
  const [automations, setAutomations] = useState<Automation[] | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowInfo[]>([]);
  /** `"new"` for the creation, an automation for its editing. */
  const [editing, setEditing] = useState<Automation | "new" | null>(null);
  const [turningOn, setTurningOn] = useState<Automation | null>(null);
  const [removing, setRemoving] = useState<Automation | null>(null);
  /** The firings of the automations whose history is open. */
  const [history, setHistory] = useState<Record<string, AutomationRun[]>>({});
  /** A load that the host refused: the page says which list and offers Try again. */
  const [failed, setFailed] = useState<"automations" | "workflows" | null>(null);
  /** The host refused the workflow list: the form must not read the empty list as "no workflow". */
  const [workflowsUnread, setWorkflowsUnread] = useState(false);
  /** A Try again read is in flight: the loading state shows even when the list is already on screen. */
  const [retrying, setRetrying] = useState(false);
  const loading = useMinLoading(retrying || (automations === null && failed === null));
  /** What the host last accepted from the form or a delete, said in a live region until the next question. */
  const [said, setSaid] = useState<{ kind: "saved" | "removed"; name: string } | null>(null);
  /** The requests in flight, as `<kind>:<id>`: a control waits for its answer before it sends again. */
  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const removeButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const newButton = useRef<HTMLButtonElement>(null);
  /**
   * Where the focus goes once a removal is answered (#4544): the row that took the pressed one's
   * place, or the pressed one again when the host refused (`gone` is empty then).
   */
  const focusAfter = useRef<{ gone: string; next: string | null } | null>(null);
  /** The removal was confirmed: the answer, not the closing dialog, decides where the focus goes. */
  const removalConfirmed = useRef(false);
  /** The switches and History buttons by their request key, to give one the focus back (#4628). */
  const controls = useRef(new Map<string, HTMLElement | null>());
  const refocus = useRef(new Set<string>());
  const control = (key: string) => (el: HTMLElement | null) => {
    if (el) controls.current.set(key, el);
    else controls.current.delete(key);
  };
  /** Where the form was opened from: when that control is gone once the form closes, the focus goes to New (#4630). */
  const opener = useRef<Element | null>(null);
  const openForm = (what: Automation | "new", from: Element) => {
    opener.current = from;
    setSaid(null);
    setEditing(what);
  };
  const guarded = async (key: string, work: () => Promise<void>) => {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    // An old answer must not describe the page this request is about to change, and a repeat of it is announced again.
    setSaid(null);
    if (!key.startsWith("remove:")) refocus.current.add(key);
    setBusy(new Set(inFlight.current));
    try {
      await work();
    } finally {
      inFlight.current.delete(key);
      setBusy(new Set(inFlight.current));
    }
  };

  const load = useCallback(async () => {
    // The page has its own error and Try again (the toast's retry would drop the answer).
    const [list, flows] = await Promise.all([
      store.hostCommand(hostId, "automation.list", { projectId }, NO_BANNER_RETRY),
      store.hostCommand(hostId, "workflow.list", { projectId }, NO_BANNER_RETRY),
    ]);
    // Without the automations there is no list to show; without the workflows the list still works.
    const workflowsFailed = flows === null ? "workflows" : null;
    setFailed(list === null ? "automations" : workflowsFailed);
    if (list) setAutomations(list.automations);
    if (flows) setWorkflows(flows.workflows);
    setWorkflowsUnread(flows === null);
  }, [store, hostId, projectId]);
  useEffect(() => {
    void load();
  }, [load]);
  // The pressed Delete went away or was off while its request ran, and took the focus with it: the
  // focus goes to the next Delete, else the New button. A person who moved on keeps their focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `busy` is the signal that a button is back on.
  useEffect(() => {
    const after = focusAfter.current;
    if (!after || automations?.some((a) => a.id === after.gone)) return;
    const el = removeButtons.current.get(after.next ?? "");
    if (el?.disabled) return;
    focusAfter.current = null;
    if (focusIsLost()) (el ?? newButton.current)?.focus();
  }, [automations, busy]);
  // The pressed switch or History is off while its request runs and takes the focus with it: once the
  // answer is in (or refused) it gets the focus back. A person who moved on keeps theirs (#4628).
  useEffect(() => {
    for (const key of refocus.current) {
      if (busy.has(key)) continue;
      refocus.current.delete(key);
      if (focusIsLost()) controls.current.get(key)?.focus();
    }
  }, [busy]);

  const replace = (automation: Automation) =>
    setAutomations((list) =>
      (list ?? []).some((a) => a.id === automation.id)
        ? (list ?? []).map((a) => (a.id === automation.id ? automation : a))
        : [...(list ?? []), automation],
    );
  const turnOff = (automation: Automation) =>
    guarded(`toggle:${automation.id}`, async () => {
      const updated = await store.hostCommand(
        hostId,
        "automation.toggle",
        { id: automation.id, enabled: false },
        NO_BANNER_RETRY,
      );
      if (updated) replace(updated);
    });
  const turnOn = (automation: Automation) => {
    setTurningOn(null);
    return guarded(`toggle:${automation.id}`, async () => {
      const updated = await store.hostCommand(
        hostId,
        "automation.toggle",
        { id: automation.id, enabled: true, confirm: true },
        NO_BANNER_RETRY,
      );
      if (updated) replace(updated);
    });
  };
  const remove = (automation: Automation) => {
    removalConfirmed.current = true;
    setRemoving(null);
    const rows = automations ?? [];
    const at = rows.findIndex((a) => a.id === automation.id);
    const neighbour = rows[at + 1] ?? rows[at - 1] ?? null;
    return guarded(`remove:${automation.id}`, async () => {
      const result = await store.hostCommand(
        hostId,
        "automation.remove",
        { id: automation.id, confirm: true },
        NO_BANNER_RETRY,
      );
      // A refusal leaves the row, so its own Delete gets the focus back once it is on again.
      focusAfter.current = result
        ? { gone: automation.id, next: neighbour?.id ?? null }
        : { gone: "", next: automation.id };
      if (result) {
        setAutomations(result.automations);
        setSaid({ kind: "removed", name: automation.name });
      }
    });
  };
  const toggleHistory = (automation: Automation) => {
    if (history[automation.id]) {
      setHistory(({ [automation.id]: _closed, ...rest }) => rest);
      return Promise.resolve();
    }
    return guarded(`history:${automation.id}`, async () => {
      const result = await store.hostCommand(
        hostId,
        "automation.runs",
        { id: automation.id },
        NO_BANNER_RETRY,
      );
      // The latest state, not the one this press saw: two answers in flight must not drop each other.
      if (result) setHistory((now) => ({ ...now, [automation.id]: result.runs }));
    });
  };

  return (
    <Page
      title={t("automationsUi.title", { project: props.projectName })}
      actions={
        <Button ref={newButton} size="sm" onClick={(e) => openForm("new", e.currentTarget)}>
          <Plus aria-hidden="true" />
          {t("automationsUi.new")}
        </Button>
      }
    >
      <div className="flex max-w-3xl flex-col gap-3">
        <div
          aria-live="polite"
          className="wrap-anywhere text-muted-foreground text-sm empty:sr-only"
        >
          {said && t(`automationsUi.${said.kind}`, { name: said.name })}
        </div>
        {failed && (
          <ErrorState
            message={t(
              failed === "workflows" ? "automationsUi.failedWorkflows" : "automationsUi.failed",
            )}
            retryLabel={t("automationsUi.retry")}
            onRetry={() => {
              focusPageTitle();
              // The alert goes while the host answers and the page shows it is reading, so a second press finds no button (#5199).
              setFailed(null);
              setRetrying(true);
              void load().finally(() => setRetrying(false));
            }}
          />
        )}
        {loading && <LoadingState label={t("automationsUi.loading")} />}
        {automations?.length === 0 && (
          <EmptyState
            icon={Workflow}
            title={t("automationsUi.empty")}
            action={
              <Button onClick={(e) => openForm("new", e.currentTarget)}>
                {t("automationsUi.emptyAction")}
              </Button>
            }
          />
        )}
        <ul aria-label={t("automationsUi.list")} className="flex flex-col gap-2">
          {(automations ?? []).map((automation) => (
            <li
              key={automation.id}
              aria-label={t("automationsUi.row", { name: automation.name })}
              className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm"
            >
              <div className="flex items-start justify-between gap-3">
                {/* `wrap-anywhere`, not `break-words`: a long word would keep its whole width as the minimum (#4543). */}
                <span className="flex min-w-0 flex-col wrap-anywhere">
                  <strong className="font-medium">{automation.name}</strong>
                  <span className="text-muted-foreground text-xs">
                    {triggerText(t, automation.trigger)}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {actionText(t, automation.action)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span
                    className={automation.enabled ? "text-status-idle" : "text-muted-foreground"}
                  >
                    {t(automation.enabled ? "automationsUi.on" : "automationsUi.off")}
                  </span>
                  <Switch
                    ref={control(`toggle:${automation.id}`)}
                    aria-label={t("automationsUi.row", { name: automation.name })}
                    checked={automation.enabled}
                    disabled={busy.has(`toggle:${automation.id}`)}
                    onCheckedChange={(on) =>
                      on ? setTurningOn(automation) : void turnOff(automation)
                    }
                  />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  {t("automationsUi.limit", { n: automation.maxRunsPerDay })}
                </Badge>
                {automation.allowExternalAuthors && (
                  <Badge variant="outline" className="text-status-needs-you">
                    {t("automationsUi.externalAuthors")}
                  </Badge>
                )}
                <span className="ml-auto flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    ref={control(`history:${automation.id}`)}
                    aria-expanded={history[automation.id] !== undefined}
                    aria-label={t(
                      history[automation.id]
                        ? "automationsUi.hideHistoryOf"
                        : "automationsUi.historyOf",
                      { name: automation.name },
                    )}
                    disabled={busy.has(`history:${automation.id}`)}
                    onClick={() => void toggleHistory(automation)}
                  >
                    {t(
                      history[automation.id]
                        ? "automationsUi.hideHistory"
                        : "automationsUi.history",
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("automationsUi.editOf", { name: automation.name })}
                    onClick={(e) => openForm(automation, e.currentTarget)}
                  >
                    {t("automationsUi.edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("automationsUi.removeOf", { name: automation.name })}
                    ref={(el) => {
                      if (el) removeButtons.current.set(automation.id, el);
                      else removeButtons.current.delete(automation.id);
                    }}
                    disabled={busy.has(`remove:${automation.id}`)}
                    onClick={() => setRemoving(automation)}
                  >
                    {t("automationsUi.remove")}
                  </Button>
                </span>
              </div>
              {history[automation.id] && (
                <Runs store={store} automation={automation} runs={history[automation.id] ?? []} />
              )}
            </li>
          ))}
        </ul>
      </div>
      {editing && (
        <AutomationForm
          store={store}
          hostId={hostId}
          projectId={projectId}
          workflows={workflows}
          workflowsUnread={workflowsUnread}
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onCloseAutoFocus={(event) => {
            if (opener.current?.isConnected) return;
            event.preventDefault();
            newButton.current?.focus();
          }}
          onSaved={(saved) => {
            replace(saved);
            setSaid({ kind: "saved", name: saved.name });
            setEditing(null);
          }}
        />
      )}
      {turningOn && (
        <ConfirmDialog
          message={confirmOnText(t, turningOn)}
          warning={turningOn.allowExternalAuthors ? t("automationsUi.confirmOnExternal") : null}
          confirmLabel={t("automationsUi.confirmOnLabel")}
          onConfirm={() => void turnOn(turningOn)}
          onCancel={() => setTurningOn(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={t("automationsUi.removeMessage", { name: removing.name })}
          confirmLabel={t("automationsUi.remove")}
          destructive
          // Radix would return the focus to the pressed Delete, which is off while the request runs and
          // gone once it succeeds: a confirmation leaves it to the answer, a cancel gives it back.
          onRestoreFocus={() => {
            if (!removalConfirmed.current) removeButtons.current.get(removing.id)?.focus();
            removalConfirmed.current = false;
          }}
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </Page>
  );
}
