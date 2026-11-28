import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors.ts";
import type { AppStore, HostView } from "@/lib/app-store";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { Panel } from "@/shared/layout/index.ts";

/**
 * The host's switch for sessions without permission prompts. Off until a person turns it on,
 * with a confirmation that names the host; turning it off asks nothing. Hidden on a daemon that
 * predates the switch.
 */
export function BypassSwitch(props: Readonly<{ store: AppStore; host: HostView }>) {
  const { store, host } = props;
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // The change that is running: its button is busy, and a busy button drops the focus (#4539).
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    // Only when the focus fell to the page: a person who moved on keeps where they went.
    if (active === null || active === document.body) button.current?.focus();
  }, [busy]);
  const allowed = host.hostInfo?.allowBypassPermissions;
  if (allowed === undefined) return null;
  const set = async (allow: boolean) => {
    setRefused(null);
    setBusy(true);
    refocus.current = true;
    try {
      // Turning it on is signed by the person's device when the host has one enrolled (#3507); off asks nothing.
      const made = allow ? await store.approval.bypassPayload(host.id) : null;
      if (made?.kind === "declined") return;
      const result = await store.hostRequest(
        host.id,
        "host.bypass",
        made?.payload ?? { allow: false, confirm: true },
      );
      if (!result.ok) {
        setRefused(refusalText(result.code, result.message, t, result));
        return;
      }
      await store.reloadHostInfo(host.id);
    } catch (error) {
      setRefused(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={t("hostPage.bypassTitle")}>
      <p className="text-muted-foreground text-xs">{t("hostPage.bypassHint")}</p>
      {/* A status: the new state is announced when the switch flips. */}
      <output className="text-sm">{t(allowed ? "hostPage.bypassOn" : "hostPage.bypassOff")}</output>
      {refused !== null && <InlineNotice tone="error">{refused}</InlineNotice>}
      <div>
        {allowed ? (
          <ActionButton ref={button} variant="outline" pending={busy} onClick={() => set(false)}>
            {t("hostPage.bypassTurnOff")}
          </ActionButton>
        ) : (
          <ActionButton
            ref={button}
            variant="outline"
            pending={busy}
            onClick={() => setAsking(true)}
          >
            {t("hostPage.bypassAllow")}
          </ActionButton>
        )}
      </div>
      {asking && (
        <ConfirmDialog
          destructive
          message={t("hostPage.bypassAllowMessage", { host: host.name })}
          confirmLabel={t("hostPage.bypassAllow")}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void set(true);
          }}
        />
      )}
    </Panel>
  );
}
