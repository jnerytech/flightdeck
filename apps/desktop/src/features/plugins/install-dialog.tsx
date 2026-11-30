import type { PluginChange, PluginPreview } from "@flightdeck/protocol";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton, AppDialogContent, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState, Stack } from "@/shared/layout/index.ts";
import { InventoryView } from "./inventory-view.tsx";

export type InstallSource = { plugin: string } | { dir: string };

/**
 * Phase 26: what a plugin brings, before anything is installed. The install repeats the hash of
 * the content shown here; a command the marketplace declares is shown too, and only that one,
 * by its own sha256, is accepted. Nothing is ever installed with a blanket "yes".
 */
export function InstallDialog(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    source: InstallSource;
    onClose(): void;
    onDone(): void;
  }>,
) {
  const t = useT();
  const { store, hostId, source } = props;
  /** `undefined` until the host answers; `null` when it refused the preview. */
  const [preview, setPreview] = useState<PluginPreview | null | undefined>(undefined);
  const [change, setChange] = useState<PluginChange | null>(null);
  const retryFocus = useRetryFocus();

  // The dialog says a refusal itself, with its own Try again: a toast's retry would run the preview and drop its answer.
  const load = useCallback(async () => {
    setPreview(await store.hostCommand(hostId, "plugins.preview", source, { retry: false }));
  }, [store, hostId, source]);
  useEffect(() => {
    void load();
  }, [load]);

  const name = preview?.plugin ?? ("plugin" in source ? source.plugin : source.dir);
  const shortName = name.split("@")[0] ?? name;
  const validation = preview?.validation;
  const refused = validation !== undefined && !validation.success;
  const canInstall = preview?.hash != null && !refused && change?.outcome !== "ok";

  const install = async (acceptCommand?: string) => {
    if (!preview?.hash) return;
    // With a device enrolled, each call is signed in the system's dialog; a no sends nothing (#3516).
    let made: Awaited<ReturnType<typeof store.approval.pluginInstallPayload>>;
    try {
      made = await store.approval.pluginInstallPayload(hostId, {
        ...source,
        confirmHash: preview.hash,
        ...(acceptCommand ? { acceptCommand } : {}),
      });
    } catch (error) {
      store.reportError(error instanceof Error ? error.message : String(error));
      return;
    }
    if (made.kind === "declined") return;
    const result = await store.hostCommand(hostId, "plugins.install", made.payload);
    if (!result) return;
    setChange(result);
    if (result.outcome === "ok") {
      store.success(t("pluginsUi.installed"));
      props.onDone();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("pluginsUi.install", { name: shortName })}</DialogTitle>
          <DialogDescription>{t("pluginsUi.installHint")}</DialogDescription>
        </DialogHeader>
        {/* One holder for every state of the preview, so the focus can move once Try again is answered. */}
        <div
          ref={retryFocus.holder}
          tabIndex={-1}
          className="outline-none focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Stack gap={3}>
            {preview === undefined && <LoadingState label={t("agent.loading")} />}
            {preview === null && (
              <ErrorState
                message={t("pluginsUi.previewFailed", { name: shortName })}
                retryLabel={t("pluginsUi.retry")}
                onRetry={() => void retryFocus.retry(load)}
              />
            )}
            {preview?.hash === null && (
              <InlineNotice tone="error">
                {t("pluginsUi.noPreview", { name: shortName })}
              </InlineNotice>
            )}
            {preview?.inventory && <InventoryView inventory={preview.inventory} />}
            {refused && (
              <InlineNotice tone="error">
                {t("pluginsUi.validateRefused")} {validation?.errors.join("; ")}
              </InlineNotice>
            )}
          </Stack>
        </div>
        {change?.outcome === "needs-command-confirmation" && change.shownCommand && (
          <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
            <p>{t("pluginsUi.commandShown")}</p>
            <code className="break-all">{change.shownCommand.command}</code>
            <p className="text-muted-foreground text-xs">
              sha256: {change.shownCommand.sha256.slice(0, 12)}
            </p>
            <ActionButton size="sm" onClick={() => install(change.shownCommand?.sha256)}>
              {t("pluginsUi.acceptCommand")}
            </ActionButton>
          </div>
        )}
        {change && (change.outcome === "failed" || change.outcome === "rolled-back") && (
          <InlineNotice tone="error">{change.message}</InlineNotice>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            {t("common.cancel")}
          </Button>
          {canInstall && change?.outcome !== "needs-command-confirmation" && (
            <ActionButton onClick={() => install()}>{t("pluginsUi.installConfirm")}</ActionButton>
          )}
        </DialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
