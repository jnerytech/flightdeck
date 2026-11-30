import type { PluginChange, PluginUpdatePreview } from "@flightdeck/protocol";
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

const KINDS = ["hooks", "monitors", "skills", "agents", "commands", "mcpServers"] as const;

/**
 * Phase 26: an update, with what changes in what the plugin installs. Confirming repeats the hash
 * of the new content; what the CLI then leaves is hashed again, and undone if it differs.
 */
export function UpdateDialog(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    plugin: { id: string; name: string };
    onClose(): void;
    onDone(): void;
  }>,
) {
  const t = useT();
  const { store, hostId, plugin } = props;
  const [preview, setPreview] = useState<PluginUpdatePreview | null | undefined>(undefined);
  const [change, setChange] = useState<PluginChange | null>(null);
  const retryFocus = useRetryFocus();

  // The dialog says a refusal itself, with its own Try again: a toast's retry would run the preview and drop its answer.
  const load = useCallback(async () => {
    setPreview(
      await store.hostCommand(
        hostId,
        "plugins.previewUpdate",
        { plugin: plugin.id },
        { retry: false },
      ),
    );
  }, [store, hostId, plugin.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const update = async (acceptCommand?: string) => {
    if (!preview) return;
    // With a device enrolled, each call is signed in the system's dialog; a no sends nothing (#3516).
    let made: Awaited<ReturnType<typeof store.approval.pluginUpdatePayload>>;
    try {
      made = await store.approval.pluginUpdatePayload(hostId, {
        plugin: plugin.id,
        confirmHash: preview.to.hash,
        ...(acceptCommand ? { acceptCommand } : {}),
      });
    } catch (error) {
      store.reportError(error instanceof Error ? error.message : String(error));
      return;
    }
    if (made.kind === "declined") return;
    const result = await store.hostCommand(hostId, "plugins.update", made.payload);
    if (!result) return;
    setChange(result);
    if (result.outcome === "ok") {
      store.success(t("pluginsUi.updated"));
      props.onDone();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("pluginsUi.update", { name: plugin.name })}</DialogTitle>
          <DialogDescription>{t("pluginsUi.updateHint")}</DialogDescription>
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
                message={t("pluginsUi.noUpdatePreview")}
                retryLabel={t("pluginsUi.retry")}
                onRetry={() => void retryFocus.retry(load)}
              />
            )}
            {preview && (
              <div className="flex flex-col gap-3 wrap-anywhere">
                {preview.unchanged ? (
                  <p className="text-sm">{t("pluginsUi.upToDate")}</p>
                ) : (
                  <>
                    <p className="text-sm">
                      {preview.from.version} → {preview.to.version}
                    </p>
                    <ul className="flex flex-col gap-1 text-sm">
                      {KINDS.flatMap((kind) => [
                        ...preview.diff[kind].added.map((item) => ({ way: "in", kind, item })),
                        ...preview.diff[kind].removed.map((item) => ({ way: "out", kind, item })),
                      ]).map(({ way, kind, item }) => (
                        <li key={`${way}/${kind}/${item}`}>
                          {way === "in" ? t("pluginsUi.diffIn") : t("pluginsUi.diffOut")} ·{" "}
                          {t(`pluginsUi.diff.${kind}`)}: {item}
                        </li>
                      ))}
                    </ul>
                    <InventoryView inventory={preview.inventory} />
                  </>
                )}
              </div>
            )}
          </Stack>
        </div>
        {change?.outcome === "needs-command-confirmation" && change.shownCommand && (
          <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
            <p>{t("pluginsUi.commandShown")}</p>
            <code className="break-all">{change.shownCommand.command}</code>
            <ActionButton size="sm" onClick={() => update(change.shownCommand?.sha256)}>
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
          {preview &&
            !preview.unchanged &&
            change?.outcome !== "needs-command-confirmation" &&
            change?.outcome !== "rolled-back" && (
              <ActionButton onClick={() => update()}>{t("pluginsUi.updateConfirm")}</ActionButton>
            )}
        </DialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
