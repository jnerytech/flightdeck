import type { HooksStatusResult } from "@flightdeck/protocol";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/context";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { ErrorState, FieldRow, Panel } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore, HostView } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { hostDownReason } from "./domain/host-down-reason.ts";

const HOOK_LABELS = {
  installed: "hostPage.hooksInstalled",
  absent: "hostPage.hooksAbsent",
  outdated: "hostPage.hooksOutdated",
} as const satisfies Record<HooksStatusResult["status"], Key>;

/**
 * The Claude Code hooks of a host: the status read, the install and uninstall, and the question
 * asked before either. The page puts `section` in Settings and `dialog` at its end; `refresh`
 * reads the status again for the Health section, which can install the hooks too.
 */
export function useHostHooks(
  store: AppStore,
  host: HostView,
): { refresh(): void; section: ReactNode; dialog: ReactNode } {
  const t = useT();
  const info = host.hostInfo;
  const [hooks, setHooks] = useState<HooksStatusResult | null>(null);
  const [confirming, setConfirming] = useState<"install" | "uninstall" | null>(null);
  // The read the host refused or never answered: never shown as "checking…" (#4537).
  const [unread, setUnread] = useState(false);
  // The write that is running, and one the host did not accept (#4538).
  const [writing, setWriting] = useState<"install" | "uninstall" | null>(null);
  const [notChanged, setNotChanged] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const buttons = useRef({
    install: null as HTMLButtonElement | null,
    uninstall: null as HTMLButtonElement | null,
  });
  // A button waits while its write runs, and a disabled one drops the focus: it comes back after.
  const refocus = useRef<"install" | "uninstall" | null>(null);
  const offline = host.status !== "online" && host.status !== "incompatible";
  const hooksKey = hooks ? HOOK_LABELS[hooks.status] : "hostPage.hooksAsking";
  // The panel offers its own Try again, so the banner's retry (which would drop the answer) stays out.
  const reads = useRef(0);
  const read = useCallback(() => {
    // Only the latest read counts: a slow older answer must not overwrite a newer one.
    const mine = ++reads.current;
    setUnread(false);
    void store.hostCommand(host.id, "hooks.status", {}, { retry: false }).then((result) => {
      if (mine !== reads.current) return;
      setUnread(result === null);
      if (result) {
        setHooks(result);
        setNotChanged(false);
      }
    });
  }, [store, host.id]);
  useEffect(() => {
    if (host.status === "online") read();
  }, [read, host.status]);
  useEffect(() => {
    if (writing !== null || refocus.current === null) return;
    const active = document.activeElement;
    // Only when the focus fell to the page: a person who moved on keeps where they went.
    if (active === null || active === document.body) buttons.current[refocus.current]?.focus();
    refocus.current = null;
  }, [writing]);
  const refresh = read;
  const settingsPath = hooks?.settingsPath ?? "~/.claude/settings.json";
  // Hooks came with the central (phase 5): shown for older daemons, hidden when not announced.
  const showHooks = host.status !== "incompatible" && hasFeature(info?.features, "central", true);
  const apply = async () => {
    const kind = confirming;
    if (kind === null) return;
    setConfirming(null);
    setNotChanged(false);
    setWriting(kind);
    refocus.current = kind;
    const result = await store.hostCommand(
      host.id,
      kind === "install" ? "hooks.install" : "hooks.uninstall",
      { confirm: true },
      { retry: false },
    );
    if (result) setHooks(result);
    else setNotChanged(true);
    setWriting(null);
    // The setup checklist reads the hooks too.
    void store.refreshSetup(host.id);
  };
  const section = showHooks && (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={t("hostPage.hooks")}
      className="outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Panel title={t("hostPage.hooks")}>
        {unread && !offline ? (
          <ErrorState
            message={t("hostPage.hooksUnread")}
            retryLabel={t("hostPage.hooksRetry")}
            onRetry={() => {
              // The pressed button goes away with the error: the focus moves to the panel first.
              panel.current?.focus();
              setUnread(false);
              read();
            }}
          />
        ) : (
          // A status: the state a write or a new read brings is announced.
          <output className="text-sm">{offline ? t("hostOffline.title") : t(hooksKey)}</output>
        )}
        {notChanged && <InlineNotice tone="error">{t("hostPage.hooksNotChanged")}</InlineNotice>}
        {/* Issue #181: nothing to install on a host that does not answer; the row says why. */}
        <FieldRow>
          <ActionButton
            ref={(button: HTMLButtonElement | null) => {
              buttons.current.install = button;
            }}
            variant="outline"
            size="sm"
            pending={writing === "install"}
            disabled={offline || writing !== null}
            disabledReason={offline ? hostDownReason(host.status, host.name, t) : undefined}
            onClick={() => setConfirming("install")}
          >
            {t("hostPage.install")}
          </ActionButton>
          <ActionButton
            ref={(button: HTMLButtonElement | null) => {
              buttons.current.uninstall = button;
            }}
            variant="outline"
            size="sm"
            pending={writing === "uninstall"}
            disabled={offline || writing !== null}
            disabledReason={offline ? hostDownReason(host.status, host.name, t) : undefined}
            onClick={() => setConfirming("uninstall")}
          >
            {t("hostPage.uninstall")}
          </ActionButton>
        </FieldRow>
      </Panel>
    </section>
  );
  const dialog = confirming && (
    <ConfirmDialog
      message={
        confirming === "install"
          ? t("hostPage.installMessage", { path: settingsPath })
          : t("hostPage.uninstallMessage", { path: settingsPath })
      }
      confirmLabel={confirming === "install" ? t("hostPage.install") : t("hostPage.uninstall")}
      destructive={confirming === "uninstall"}
      onConfirm={() => void apply()}
      onCancel={() => setConfirming(null)}
      // The pressed button is off while its write runs, so the dialog's own return would drop the focus on
      // the page: a cancel goes back to the button, and a confirmation leaves it to the effect that runs
      // when the write ends (#4997).
      onRestoreFocus={(confirmed) => {
        if (confirmed) return;
        buttons.current[confirming]?.focus();
        // The host dropped while the dialog was open: both buttons are off and take none.
        if (focusLost()) panel.current?.focus();
      }}
    />
  );
  return { refresh, section, dialog };
}
