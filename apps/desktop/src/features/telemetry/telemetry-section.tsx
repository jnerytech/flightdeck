import type { TelemetryOptInStatus } from "@flightdeck/protocol";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import { ConfirmDialog } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, Inline, Panel, Stack } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import type { HostResult } from "../../lib/kernel.ts";
import { optinActions } from "./domain/optin-actions.ts";

const LABELS: Record<TelemetryOptInStatus["status"], Key> = {
  installed: "telemetry.optinInstalled",
  absent: "telemetry.optinAbsent",
  outdated: "telemetry.optinOutdated",
  conflict: "telemetry.optinConflictTitle",
};

/**
 * The host page's row for the telemetry of a plain `claude`: whether Flightdeck's exporter keys
 * are in the user's settings.json, and the install and remove that edit it, each after a
 * confirmation that names the file.
 */
export function TelemetrySection(props: Readonly<{ store: AppStore; hostId: string }>) {
  const t = useT();
  const { store, hostId } = props;
  const reasonId = useId();
  const [info, setInfo] = useState<TelemetryOptInStatus | null>(null);
  // Why the host refused the status read: the row says so itself, with its own Try again (#5225).
  // Kept as the refusal and written at render, so a language change rewrites it.
  const [failed, setFailed] = useState<Extract<HostResult<unknown>, { ok: false }> | null>(null);
  const [confirming, setConfirming] = useState<"install" | "uninstall" | null>(null);
  // The write that is out, if any: the row says so and no second one starts (#5029).
  const [working, setWorking] = useState<"install" | "uninstall" | null>(null);
  const retryFocus = useRetryFocus();

  // A retry keeps the error and its button until the host answers, so the focus is not dropped.
  // The latest request wins: a slow answer for the host just left must not show on the new one.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    // The quiet request: a banner would repeat the row's alert, with a Retry that drops the answer.
    const result = await store.hostRequest(hostId, "telemetry.status", {});
    if (mine !== latest.current) return;
    setInfo(result.ok ? result.data : null);
    setFailed(result.ok ? null : result);
  }, [store, hostId]);
  useEffect(() => {
    setInfo(null);
    setFailed(null);
    void load();
  }, [load]);

  const apply = async () => {
    const kind = confirming;
    setConfirming(null);
    if (!kind) return;
    setWorking(kind);
    try {
      const result = await store.hostCommand(
        hostId,
        kind === "install" ? "telemetry.install" : "telemetry.uninstall",
        { confirm: true },
      );
      // A refusal went to the notices; the panel asks again so it shows what is really there.
      if (result) setInfo(result);
      else void load();
    } finally {
      setWorking(null);
    }
  };

  const path = info?.settingsPath ?? "~/.claude/settings.json";
  const off = optinActions(info?.status ?? null);
  // A no-op button stays focusable (aria-disabled) so its reason can be read from it.
  const action = (kind: "install" | "uninstall") => {
    const reason = off[kind];
    const label = t(kind === "install" ? "telemetry.optinInstall" : "telemetry.optinUninstall");
    const idle = !reason && working === null;
    return (
      <Button
        variant="outline"
        size="sm"
        aria-disabled={idle ? undefined : true}
        aria-describedby={reason && reason !== "unknown" ? `${reasonId}-${kind}` : undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        onClick={() => {
          if (idle) setConfirming(kind);
        }}
      >
        {label}
      </Button>
    );
  };
  const hint = (kind: "install" | "uninstall") => {
    const reason = off[kind];
    return reason && reason !== "unknown" ? (
      <p id={`${reasonId}-${kind}`} className="text-muted-foreground text-xs">
        {t(reason)}
      </p>
    ) : null;
  };
  let statusKey = info ? LABELS[info.status] : "telemetry.optinAsking";
  if (working)
    statusKey = working === "install" ? "telemetry.optinInstalling" : "telemetry.optinRemoving";
  return (
    <section aria-label={t("telemetry.optinTitle")} ref={retryFocus.holder} tabIndex={-1}>
      <Panel title={t("telemetry.optinTitle")}>
        <Stack gap={2}>
          <p className="text-muted-foreground text-xs">{t("telemetry.optinHint")}</p>
          {/* Always mounted, so a status that appears later is announced. */}
          <output className="text-sm">{failed === null ? t(statusKey) : ""}</output>
          {failed !== null && (
            <ErrorState
              message={`${t("telemetry.optinFailed")} ${refusalText(failed.code, failed.message, t, failed)}`}
              retryLabel={t("telemetry.retry")}
              onRetry={() => void retryFocus.retry(load)}
            />
          )}
          {info && info.conflicts.length > 0 && (
            <p className="text-sm">
              {t("telemetry.optinConflict", { keys: info.conflicts.join(", ") })}
            </p>
          )}
          <Inline>
            {action("install")}
            {action("uninstall")}
          </Inline>
          {hint("install")}
          {hint("uninstall")}
        </Stack>
      </Panel>
      {confirming && (
        <ConfirmDialog
          message={t(
            confirming === "install"
              ? "telemetry.optinInstallMessage"
              : "telemetry.optinUninstallMessage",
            { path },
          )}
          confirmLabel={t(
            confirming === "install" ? "telemetry.optinInstall" : "telemetry.optinUninstall",
          )}
          destructive={confirming === "uninstall"}
          onConfirm={() => void apply()}
          onCancel={() => setConfirming(null)}
        />
      )}
    </section>
  );
}
