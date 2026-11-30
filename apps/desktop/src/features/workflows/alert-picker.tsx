import type { AlertsUnavailable, RepoAlert } from "@flightdeck/protocol";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/context";
import type { Key } from "@/i18n/index";
import { AppDialogContent, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState, Stack } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";

/**
 * Issue #79: "Choose an alert" beside a workflow's `alert` input. The host reads the repository's
 * open code-scanning and Dependabot alerts with its own `gh`; picking one puts the alert's text in
 * the input, for the person to read before the card starts. Nothing is shown on a host that cannot
 * read alerts.
 */
export function AlertPicker(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    projectId: string;
    onPick(text: string): void;
  }>,
) {
  const t = useT();
  const { store, hostId, projectId } = props;
  const [open, setOpen] = useState(false);
  /** Null until the host answers. */
  const [alerts, setAlerts] = useState<RepoAlert[] | null>(null);
  const [unavailable, setUnavailable] = useState<AlertsUnavailable[]>([]);
  const [failed, setFailed] = useState(false);
  // Try again removes its own button while the read runs: the focus goes to the new state, not the dialog's frame (#5152).
  const retryFocus = useRetryFocus();
  const host = store.getState().hosts.find((h) => h.id === hostId);
  if (!hasFeature(host?.hostInfo?.features, "alerts", false)) return null;

  /** Asks the host for the alerts, showing the loading state again; opening and Try again share it. */
  const load = async () => {
    setAlerts(null);
    setUnavailable([]);
    setFailed(false);
    // The dialog has its own Try again: the toast's retry would drop the answer (#4971).
    const result = await store.hostCommand(hostId, "alert.list", { projectId }, { retry: false });
    setFailed(result === null);
    setAlerts(result?.alerts ?? null);
    setUnavailable(result?.unavailable ?? []);
  };
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void load();
  };
  const pick = (alert: RepoAlert) => {
    setOpen(false);
    props.onPick(alert.text);
  };
  /** What the answer comes to in a sentence: how many alerts, or that there are none. */
  let said = "";
  if (alerts && alerts.length > 0) said = t("alertsUi.found", { count: alerts.length });
  else if (alerts && unavailable.length === 0) said = t("alertsUi.empty");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="self-start">
          <ShieldAlert aria-hidden="true" />
          {t("alertsUi.open")}
        </Button>
      </DialogTrigger>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("alertsUi.title")}</DialogTitle>
          <DialogDescription>{t("alertsUi.intro")}</DialogDescription>
        </DialogHeader>
        <div
          ref={retryFocus.holder}
          tabIndex={-1}
          className="min-w-0 outline-none focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Stack gap={4}>
            {failed && (
              <ErrorState
                message={t("alertsUi.failed")}
                retryLabel={t("workflowsUi.retry")}
                onRetry={() => void retryFocus.retry(load)}
              />
            )}
            {!failed && alerts === null && <LoadingState label={t("alertsUi.loading")} />}
            {/* In the dialog before the answer and filled when it comes, so a screen reader hears it (#5394). */}
            <output className="empty:sr-only">
              {(said || unavailable.length > 0) && (
                <Stack gap={2}>
                  {unavailable.map((source) => (
                    <InlineNotice key={source.kind} tone="warn" live={false}>
                      {t(`alertsUi.reason.${source.reason}` as Key, {
                        source: t(`alertsUi.kind.${source.kind}` as Key),
                      })}
                    </InlineNotice>
                  ))}
                  {said && <p className="text-sm">{said}</p>}
                </Stack>
              )}
            </output>
            {alerts && alerts.length > 0 && (
              <Stack as="ul" label={t("alertsUi.list")} gap={2}>
                {alerts.map((alert) => (
                  <AlertRow key={alert.id} alert={alert} onPick={pick} />
                ))}
              </Stack>
            )}
          </Stack>
        </div>
      </AppDialogContent>
    </Dialog>
  );
}

/** One alert: its severity in words, its title and where it is, and the button that picks it. */
function AlertRow(props: Readonly<{ alert: RepoAlert; onPick(alert: RepoAlert): void }>) {
  const t = useT();
  const { alert } = props;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <Badge variant="outline">{t(`alertsUi.severity.${alert.severity}` as Key)}</Badge>
      <strong className="min-w-0 break-words">{alert.title}</strong>
      {alert.location && (
        // A path has no spaces: it breaks inside the row instead of pushing Use out of it (#4972).
        <span className="min-w-0 break-all text-muted-foreground">{alert.location}</span>
      )}
      <Button
        size="sm"
        variant="outline"
        className="ml-auto"
        aria-label={t("alertsUi.use", { title: alert.title })}
        onClick={() => props.onPick(alert)}
      >
        {t("alertsUi.useShort")}
      </Button>
    </li>
  );
}
