import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import type { AppStore, HostView } from "../../lib/app-store.ts";

/**
 * Phase 9: updating the host's daemon from the app. Behind a confirmation; "atualizando…" until
 * the host comes back on the new version, or why it did not, with the manual command.
 */
export function DaemonUpdate(props: Readonly<{ store: AppStore; host: HostView }>) {
  const t = props.store.i18n.t;
  const { store, host } = props;
  const [confirming, setConfirming] = useState(false);
  const offer = host.hostInfo?.update;
  const progress = host.daemonUpdate;
  const updatingLine = useRef<HTMLOutputElement>(null);
  const updating = progress != null && !progress.failed;
  // The confirmed Update button is gone for the "updating" line, and the focus with it (#5318).
  useEffect(() => {
    if (updating && document.activeElement === document.body) updatingLine.current?.focus();
  }, [updating]);
  if (progress?.failed) {
    return (
      <InlineNotice>
        {`${t("daemonUpdate.failed", { reason: progress.failed })} `}
        <code className="rounded bg-muted px-1 font-mono text-xs">
          flightdeckd update --from {t("daemonUpdate.binary")}
        </code>
      </InlineNotice>
    );
  }
  if (progress)
    return (
      <output ref={updatingLine} tabIndex={-1} className="text-muted-foreground text-sm">
        {t("daemonUpdate.updating")}
      </output>
    );
  const check = host.updateCheck;
  const version = offer?.available ? offer.version : null;
  return (
    <>
      {version && (
        <Button variant="outline" className="self-start" onClick={() => setConfirming(true)}>
          {t("daemonUpdate.button", { version })}
        </Button>
      )}
      {offer && (
        <div className="row-wrap">
          <ActionButton
            variant="outline"
            size="sm"
            pending={check?.busy === true}
            onClick={() => store.hostUpdate.check(host.id)}
          >
            {check?.busy ? t("daemonUpdate.checking") : t("daemonUpdate.check")}
          </ActionButton>
          <span
            className="text-muted-foreground text-sm"
            title={store.formatDateTime(offer.checkedAt)}
          >
            {t("daemonUpdate.lastCheck", { when: store.formatWhen(offer.checkedAt) })}
          </span>
          {offer.error && (
            <span className="wrap-anywhere text-sm text-status-needs-you">
              {t("daemonUpdate.lastError", { error: offer.error })}
            </span>
          )}
          {!offer.available && !offer.error && offer.version && (
            <span className="text-muted-foreground text-sm">
              {t("daemonUpdate.upToDate", { version: offer.version })}
            </span>
          )}
          {check?.failed && (
            <span role="alert" className="wrap-anywhere text-sm text-status-needs-you">
              {t("daemonUpdate.checkFailed", { reason: check.failed })}
            </span>
          )}
        </div>
      )}
      {version && confirming && (
        <ConfirmDialog
          message={t("daemonUpdate.message", { host: host.name, version })}
          confirmLabel={t("daemonUpdate.confirm")}
          onConfirm={() => {
            setConfirming(false);
            void store.hostUpdate.apply(host.id);
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
